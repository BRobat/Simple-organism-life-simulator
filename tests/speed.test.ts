import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groundOf } from '../src/Engine/Simulation/ground.ts';
import { DAY_LENGTH, DEFAULT_SETTINGS, Simulation, dayOf } from '../src/Engine/Simulation/simulation.ts';
import { STRIDE, SnapshotWriter } from '../src/Engine/Simulation/snapshot.ts';

const grown = (ticks: number) => {
    const s = new Simulation({ ...DEFAULT_SETTINGS, seed: 5, radius: 10, organisms: 600, plants: 1500, maxPopulation: 1500, maxPlants: 3001 });
    for (let k = 0; k < ticks; k++) s.step();
    return s;
};

/** These are not about critters, or they are lists of ids. */
const OTHERS = ['alive', 'dead', 'freeCritters', 'freeCorpses', 'gridIds', 'meat', 'corpseMeat', 'corpseRadius', 'corpseColor', 'corpseBody'];

/** Everything that is kept for each id, by who has it. Found by size, so that nothing new can be forgotten. */
function everyone(s: Simulation): Map<number, Record<string, unknown>> {
    const n = s.capacity, all = s as unknown as Record<string, unknown>;
    const kept = [...Object.entries(all), ...Object.entries(s.traits)].filter(([name, values]) =>
        ArrayBuffer.isView(values) && (values as Float32Array).length % n === 0 && !OTHERS.includes(name)) as [string, Float32Array][];
    assert.ok(kept.length > 80, `only ${kept.length} found`);
    return new Map(Array.from(s.alive.subarray(0, s.population), (i) => [s.uid[i], Object.fromEntries(kept.map(([name, values]) => {
        // the second half of some belongs to corpses
        const size = ['x', 'y', 'z', 'uid', 'cell'].includes(name) ? 1 : values.length / n;
        const own = Array.from(values.subarray(i * size, (i + 1) * size));
        // who it is after is another id, so what counts is who that is
        if (name === 'target' || name === 'mate') return [name, own[0] < 0 ? -1 : s.uid[own[0]]];
        return [name, own];
    }))]));
}

test('new ids change nothing about anybody', () => {
    const s = grown(700), before = everyone(s), corpses = s.corpses;
    s.tidy();
    assert.deepEqual(everyone(s), before);
    assert.equal(s.corpses, corpses);
    const used = new Set(s.alive.subarray(0, s.population)), free = (s as unknown as { freeCritters: Int32Array }).freeCritters.subarray(0, s.capacity - s.population);
    assert.equal(used.size, s.population);
    for (const id of free) { assert.ok(!used.has(id)); assert.equal(s.uid[id], 0); used.add(id); }
    assert.equal(used.size, s.capacity);
});

test('those who live close to each other are close in memory', () => {
    const s = grown(300);
    const gap = () => {
        let sum = 0;
        const ids = Array.from(s.alive.subarray(0, s.population)).filter((i) => !s.traits.rooted[i]).sort((a, b) => a - b);
        for (let k = 1; k < ids.length; k++) sum += Math.hypot(s.x[ids[k]] - s.x[ids[k - 1]], s.y[ids[k]] - s.y[ids[k - 1]], s.z[ids[k]] - s.z[ids[k - 1]]);
        return sum / ids.length;
    };
    for (let k = 0; k < 100; k++) s.step();
    s.tidy();
    assert.ok(gap() < 3, `${gap()} apart on a planet of radius 10`);
});

test('walking goes on where it was when ids change', () => {
    const s = grown(200), writer = new SnapshotWriter(s), size = (s.settings.maxPopulation + s.capacity) * STRIDE;
    const read = () => {
        const out = new Float32Array(size);
        writer.write(out, 0);
        const ids = Array.from(s.alive.subarray(0, s.population)).filter((i) => !s.traits.rooted[i]);
        return new Map(ids.map((i, k) => [s.uid[i], out.slice(k * STRIDE, (k + 1) * STRIDE)]));
    };
    read();
    for (let k = 0; k < 20; k++) s.step();
    const before = read();
    s.step();
    s.tidy();
    const after = read();
    let same = 0;
    for (const [uid, now] of after) {
        const then = before.get(uid);
        if (!then) continue;
        same++;
        // where it was last time, and how it stood
        assert.deepEqual([...now.subarray(0, 3)], [...then.subarray(4, 7)]);
        assert.equal(now[32], then[33]);
        assert.ok(now[8] * then[8] + now[9] * then[9] + now[10] * then[10] > 0.9, 'turned around at once');
    }
    assert.ok(same > 100);
});

test('a full planet is filed by place now and then, and plays out the same every time', () => {
    const play = () => {
        const s = new Simulation({ ...DEFAULT_SETTINGS, seed: 5, organisms: 1500, plants: 5000 });
        for (let k = 0; k < 250; k++) s.step();
        return s;
    };
    const a = play(), b = play();
    assert.equal(a.tidied, 1);
    assert.deepEqual(a.uid, b.uid);
    assert.deepEqual(a.energy, b.energy);
});

test('the ground is described cell by cell', () => {
    const s = grown(100), { soil, moisture, heat, veins, filth } = groundOf(s);
    for (let c = 0; c < s.patchOf.length; c += 37) {
        const p = s.patchOf[c];
        assert.equal(soil[c], Math.floor(Math.min(255, s.soil[p] * 160)));
        assert.equal(filth[c], Math.floor(Math.min(255, s.filth[p] * 100)));
        assert.equal(veins[c], Math.min(15, Math.floor(s.coal[p])) * 16 + Math.min(15, Math.floor(s.ore[p])));
        assert.equal(heat[c], Math.floor(s.disasters.heat[c] * 255));
        assert.equal(moisture[c], Math.floor(Math.min(1, s.terrain.moisture[c] + s.water[p]) * 255));
    }
});

test('days are counted from one', () => {
    assert.deepEqual([0, DAY_LENGTH - 1, DAY_LENGTH, 10 * DAY_LENGTH].map(dayOf), [1, 1, 2, 11]);
});
