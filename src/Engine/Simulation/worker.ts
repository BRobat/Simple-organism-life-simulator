import type { FromWorker, ToWorker } from './protocol.ts';
import { Simulation, TICKS_PER_SECOND } from './simulation.ts';
import { STRIDE, SnapshotWriter, describe, pick, successor, trace } from './snapshot.ts';

/** Longest stretch of ticks before the worker looks at its messages again. */
const MAX_SLICE_MS = 30;
const SNAPSHOT_MS = 1000 / 30;
const VEGETATION_MS = 500;
const HEIGHTS_MS = 60;

const post = (message: FromWorker, transfer: Transferable[] = []) =>
    (self as unknown as Worker).postMessage(message, transfer);

let simulation: Simulation | undefined;
let writer: SnapshotWriter;
let speed = 1;
let selected = 0;
let following = false;
/** Buffers not in use by the renderer. When there are none it is behind, and snapshots are skipped. */
let buffers: ArrayBuffer[] = [];

let last = 0, owed = 0, lastSnapshot = 0, lastVegetation = 0, lastHeights = 0;
let dirty = true;
let terrainVersion = 0;
let rate = 0, rateTicks = 0, rateSince = 0;

self.onmessage = (event: MessageEvent<ToWorker>) => {
    const message = event.data;
    if (message.type === 'start') {
        simulation = new Simulation(message.settings);
        writer = new SnapshotWriter(simulation);
        terrainVersion = simulation.terrain.version;
        speed = message.speed;
        const bytes = simulation.capacity * 2 * STRIDE * 4;
        buffers = [new ArrayBuffer(bytes), new ArrayBuffer(bytes), new ArrayBuffer(bytes)];
        const { radius, resolution, heights, capacity } = simulation.terrain;
        post({ type: 'terrain', terrain: { radius, resolution, heights, capacity }, capacity: simulation.capacity });
        last = rateSince = performance.now();
        loop();
    } else if (message.type === 'speed') {
        speed = message.speed;
    } else if (message.type === 'recycle') {
        buffers.push(message.buffer);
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
        simulation.release(message.kind, message.at, message.size, message.count, selected);
        dirty = true;
    } else if (message.type === 'follow') {
        following = message.on;
    } else {
        selected = pick(simulation, message.origin, message.direction);
        dirty = true;
    }
};

function loop(): void {
    const s = simulation!;
    const now = performance.now();
    owed += (now - last) / 1000 * TICKS_PER_SECOND * speed;
    last = now;

    while (owed >= 1) {
        const followed = following ? trace(s, selected) : undefined;
        s.step();
        if (followed && s.uid.indexOf(selected) < 0) selected = successor(s, followed);
        owed--;
        rateTicks++;
        dirty = true;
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
    if (dirty && buffers.length > 0 && done - lastSnapshot > SNAPSHOT_MS - 4) {
        lastSnapshot = done;
        dirty = false;
        const buffer = buffers.pop()!;
        const { count, stats } = writer.write(new Float32Array(buffer), selected);
        post({
            type: 'snapshot', buffer, count, stats, rate, disasters: s.disasters.state,
            sunAngle: s.sunAngle, selected: describe(s, selected),
        }, [buffer]);
    }
    if (done - lastVegetation > VEGETATION_MS) {
        lastVegetation = done;
        const vegetation = Uint8Array.from(s.vegetation, (v) => Math.min(255, v * 255));
        const heat = Uint8Array.from(s.disasters.heat, (v) => v * 255);
        post({ type: 'vegetation', vegetation, heat }, [vegetation.buffer, heat.buffer]);
    }
    if (s.terrain.version !== terrainVersion && done - lastHeights > HEIGHTS_MS) {
        lastHeights = done;
        terrainVersion = s.terrain.version;
        const heights = s.terrain.heights.slice();
        post({ type: 'heights', heights }, [heights.buffer]);
    }
    setTimeout(loop, owed >= 1 ? 0 : 4);
}
