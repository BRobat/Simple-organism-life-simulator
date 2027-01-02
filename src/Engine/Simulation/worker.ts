import { PLANT_STRIDE } from './body.ts';
import { ITEM_STRIDE } from './items.ts';
import { MAX_FUEL, STRUCTURE_STRIDE } from './structures.ts';
import { groundOf } from './ground.ts';
import type { FromWorker, ToWorker } from './protocol.ts';
import { Simulation, TICKS_PER_SECOND } from './simulation.ts';
import { STRIDE, SnapshotWriter, describe, pick, successor, trace } from './snapshot.ts';

/** Longest stretch of ticks before the worker looks at its messages again. */
const MAX_SLICE_MS = 30;
/** Milliseconds between two pictures of the animals, of the ground with all that lies and stands on it, and of the plants. */
const CALM = { animals: 1000 / 30, ground: 500, plants: 250 };
/** Every picture takes time from the simulation, so there are fewer when it is meant to run fast. */
const FAST = { animals: 1000 / 12, ground: 1500, plants: 750 };
/** Longest that it works without a break. */
const BREAK_MS = 100;
const HEIGHTS_MS = 60;
/** What critters dig is little and goes on all the time. */
const EARTH_MS = 1500;

const post = (message: FromWorker, transfer: Transferable[] = []) =>
    (self as unknown as Worker).postMessage(message, transfer);

let simulation: Simulation | undefined;
let writer: SnapshotWriter;
let speed = 1;
let selected = 0;
let following = false;
/** Buffers not in use by the renderer. When there are none it is behind, and snapshots are skipped. */
let buffers: ArrayBuffer[] = [];
let plantBuffers: ArrayBuffer[] = [];

let last = 0, owed = 0, lastSnapshot = 0, lastGround = 0, lastPlants = 0, lastHeights = 0, rested = 0;
let dirty = true, dirtyPlants = true;
let terrainVersion = 0, earth = 0;
let rate = 0, rateTicks = 0, rateSince = 0;

self.onmessage = (event: MessageEvent<ToWorker>) => {
    const message = event.data;
    if (message.type === 'start') {
        simulation = new Simulation(message.settings);
        writer = new SnapshotWriter(simulation);
        terrainVersion = simulation.terrain.version;
        earth = 0;
        speed = message.speed;
        const bodies = message.settings.maxPopulation + simulation.capacity, plants = simulation.capacity;
        const bytes = bodies * STRIDE * 4, plantBytes = plants * PLANT_STRIDE * 4;
        plantBuffers = [new ArrayBuffer(plantBytes), new ArrayBuffer(plantBytes)];
        buffers = Array.from({ length: 4 }, () => new ArrayBuffer(bytes));
        const { radius, resolution, heights, moisture } = simulation.terrain;
        post({ type: 'terrain', terrain: { radius, resolution, heights, moisture }, bodies, plants });
        last = rateSince = performance.now();
        loop();
    } else if (message.type === 'speed') {
        speed = message.speed;
    } else if (message.type === 'recycle') {
        (message.plants ? plantBuffers : buffers).push(message.buffer);
    } else if (!simulation) {
        return;
    } else if (message.type === 'sculpt') {
        simulation.sculpt(message.brush, message.at, message.size, message.amount, message.target);
        dirty = true;
    } else if (message.type === 'disaster') {
        if (message.kind === 'volcano') simulation.disasters.erupt(message.at, message.size);
        else simulation.disasters.strike(message.at, message.size);
        dirty = true;
    } else if (message.type === 'release') {
        simulation.release(message.kind, message.at, message.size, message.count, selected, message.design, message.memes);
        dirty = dirtyPlants = true;
    } else if (message.type === 'follow') {
        following = message.on;
    } else {
        dirtyPlants = true;
        lastPlants = 0;
        selected = pick(simulation, message.origin, message.direction);
        dirty = true;
    }
};

/** Goes on at once. A timeout would rest for 4 ms each time, whatever it is asked for. */
const again = new MessageChannel();
again.port1.onmessage = loop;

function loop(): void {
    const s = simulation!, every = speed > 1 ? FAST : CALM;
    const now = performance.now();
    owed += (now - last) / 1000 * TICKS_PER_SECOND * speed;
    last = now;

    while (owed >= 1) {
        const followed = following ? trace(s, selected) : undefined;
        s.step();
        if (followed && s.uid.indexOf(selected) < 0) selected = successor(s, followed);
        owed--;
        rateTicks++;
        dirty = dirtyPlants = true;
        if (performance.now() - now > MAX_SLICE_MS) {
            // too much to simulate in real time: slow down instead of falling further behind
            owed = Math.min(owed, 1);
            break;
        }
    }

    const done = performance.now();
    if (done - rateSince > 1000) {
        rate = rateTicks * 1000 / (done - rateSince);
        rateTicks = 0;
        rateSince = done;
    }
    if (dirty && buffers.length > 0 && done - lastSnapshot > every.animals - 4) {
        lastSnapshot = done;
        dirty = false;
        const buffer = buffers.pop()!;
        const { count, stats } = writer.write(new Float32Array(buffer), selected);
        post({
            type: 'snapshot', buffer, count, stats, rate, disasters: s.disasters.state,
            sunAngle: s.sunAngle, selected: describe(s, selected),
        }, [buffer]);
    }
    if (dirtyPlants && plantBuffers.length > 0 && done - lastPlants > every.plants) {
        lastPlants = done;
        dirtyPlants = false;
        const buffer = plantBuffers.pop()!;
        post({ type: 'plants', buffer, count: writer.writePlants(new Float32Array(buffer), selected) }, [buffer]);
    }
    if (done - lastGround > every.ground) {
        lastGround = done;
        const { items } = s, lying = new Float32Array(items.count * ITEM_STRIDE);
        for (let k = 0, o = 0; k < items.count; k++, o += ITEM_STRIDE) {
            const id = items.ids[k];
            lying[o] = items.x[id]; lying[o + 1] = items.y[id]; lying[o + 2] = items.z[id];
            lying[o + 3] = items.kind[id] + id * 0.618034 % 1;
        }
        post({ type: 'items', items: lying, room: items.capacity }, [lying.buffer]);
        const { structures: huts } = s, standing = new Float32Array(huts.count * STRUCTURE_STRIDE);
        for (let k = 0; k < huts.count; k++) {
            const id = huts.ids[k];
            standing.set([huts.x[id], huts.y[id], huts.z[id], huts.wood[id], huts.stone[id], huts.store[id] / huts.room(id),
                huts.uid[id] * 0.618034 % 1, huts.kind[id],
                huts.fuel[id] / MAX_FUEL * 0.99 + (huts.burning(id, s.tick) ? 1 : 0), huts.machine[id] + (huts.runs(id, s.tick) ? 0.5 : 0), huts.pots[id]], k * STRUCTURE_STRIDE);
        }
        post({ type: 'structures', structures: standing, room: huts.capacity }, [standing.buffer]);
        const ground = groundOf(s);
        post({ type: 'ground', ...ground }, Object.values(ground).map((cells) => cells.buffer));
    }
    if ((s.terrain.version !== terrainVersion && done - lastHeights > HEIGHTS_MS) || (s.earth !== earth && done - lastHeights > EARTH_MS)) {
        earth = s.earth;
        lastHeights = done;
        terrainVersion = s.terrain.version;
        dirtyPlants = true;
        const heights = s.terrain.heights.slice();
        post({ type: 'heights', heights }, [heights.buffer]);
    }
    // but some do rest, or messages from the page might never get their turn
    if (owed >= 1 && done - rested < BREAK_MS) again.port2.postMessage(0);
    else {
        rested = done;
        setTimeout(loop, 4);
    }
}
