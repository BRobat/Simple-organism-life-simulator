import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BUDGETED, G, GENE_COUNT, SAFE_LAND, SAFE_SWIM, express } from '../src/Engine/Simulation/genes.ts';
import type { TraitName, Traits } from '../src/Engine/Simulation/genes.ts';
import { DEFAULT_SETTINGS, Simulation } from '../src/Engine/Simulation/simulation.ts';
import type { SimulationSettings } from '../src/Engine/Simulation/simulation.ts';
import { STRIDE, SnapshotWriter, describe, pick } from '../src/Engine/Simulation/snapshot.ts';
import { Terrain, faceDirection } from '../src/Engine/Simulation/terrain.ts';

const settings = (overrides: Partial<SimulationSettings> = {}): SimulationSettings => ({
    ...DEFAULT_SETTINGS, seed: 3, organisms: 800, maxPopulation: 3000, radius: 7, ...overrides,
});

const run = (simulation: Simulation, ticks: number) => {
    for (let t = 0; t < ticks; t++) simulation.step();
    return simulation;
};

const genome = (overrides: Record<string, number> = {}) => {
    const genes = new Float32Array(GENE_COUNT).fill(0.5);
    for (const name in overrides) genes[G[name as keyof typeof G]] = overrides[name];
    return genes;
};

test('water setting is the share of the surface below sea level', () => {
    for (const seed of [1, 2]) {
        for (const water of [0, 0.3, 0.8, 1]) {
            const { heights } = new Terrain(settings({ seed, water }));
            const wet = heights.filter((h) => h < 0).length / heights.length;
            assert.ok(Math.abs(wet - water) < 0.01, `asked for ${water}, got ${wet}`);
        }
    }
});

test('height lookup matches the grid vertices, and faces meet without cracks', () => {
    const terrain = new Terrain(settings());
    const n = terrain.resolution, d = [0, 0, 0];
    let v = 0;
    for (let face = 0; face < 6; face++) {
        for (let b = 0; b <= n; b++) {
            for (let a = 0; a <= n; a++, v++) {
                faceDirection(face, 2 * a / n - 1, 2 * b / n - 1, d);
                const h = terrain.heightAt(d[0], d[1], d[2]);
                assert.ok(Math.abs(h - terrain.heights[v]) < 1e-3, `face ${face} (${a}, ${b}): ${h} vs ${terrain.heights[v]}`);
            }
        }
    }
});

test('no gene is free: raising any body gene makes something better and something worse', () => {
    const good: TraitName[] = ['maxHp', 'maxEnergy', 'walkSpeed', 'swimSpeed', 'maxSlope', 'damage', 'armor', 'vision',
        'photoGain', 'plantGain', 'meatGain', 'lifespan', 'litter', 'birthSize', 'appetite', 'resistance'];
    const bad: TraitName[] = ['upkeep'];
    for (const name of [...BUDGETED, 'size', 'diet', 'lifespan', 'fertility', 'immunity'] as const) {
        for (const [from, to] of [[0.1, 0.4], [0.4, 0.7], [0.7, 1]]) {
            const before = express(genome({ [name]: from })), after = express(genome({ [name]: to }));
            const change = (trait: keyof Traits) => after[trait] - before[trait];
            const better = good.some((t) => change(t) > 1e-6) || bad.some((t) => change(t) < -1e-6);
            const worse = good.some((t) => change(t) < -1e-6) || bad.some((t) => change(t) > 1e-6);
            assert.ok(better && worse, `${name} ${from} -> ${to}: better ${better}, worse ${worse}`);
        }
    }
});

test('swimming costs climbing and walking, and climbing costs swimming', () => {
    const swimmer = express(genome({ swimming: 0.9, climbing: 0.3 }));
    const climber = express(genome({ swimming: 0.3, climbing: 0.9 }));
    assert.ok(swimmer.swimSpeed > climber.swimSpeed);
    assert.ok(swimmer.maxSlope < climber.maxSlope);
    assert.ok(swimmer.walkSpeed < climber.walkSpeed);
});

test('on a water world only swimmers are left, on a dry world only walkers', () => {
    const wet = run(new Simulation(settings({ water: 1 })), 800);
    const dry = run(new Simulation(settings({ water: 0 })), 800);
    assert.ok(wet.population > 0 && dry.population > 0);
    for (let k = 0; k < wet.population; k++) assert.ok(wet.traits.swim[wet.alive[k]] > SAFE_SWIM - 0.1);
    for (let k = 0; k < dry.population; k++) assert.ok(dry.traits.swim[dry.alive[k]] < SAFE_LAND + 0.1);
    assert.ok(wet.deaths[3] > 0, 'someone drowned');
});

test('the same seed replays the same world', () => {
    const a = run(new Simulation(settings()), 400), b = run(new Simulation(settings()), 400);
    assert.equal(a.population, b.population);
    assert.deepEqual(a.x, b.x);
    assert.deepEqual(a.genes, b.genes);
    assert.notDeepEqual(run(new Simulation(settings({ seed: 4 })), 400).x, a.x);
});

test('bookkeeping survives births, deaths and a full house', () => {
    const s = new Simulation(settings({ organisms: 600, maxPopulation: 700 }));
    for (let round = 0; round < 15; round++) {
        run(s, 100);
        const deaths = s.deaths.reduce((sum, d) => sum + d, 0);
        assert.equal(s.population, 600 + s.births - deaths);
        assert.ok(s.population <= 700);
        const ids = s.alive.subarray(0, s.population);
        assert.equal(new Set(ids).size, s.population);
        assert.equal(new Set(s.dead.subarray(0, s.corpses)).size, s.corpses);
        for (const i of ids) {
            assert.ok(s.uid[i] > 0);
            const values = [s.x[i], s.y[i], s.z[i], s.hx[i], s.energy[i], s.hp[i]];
            assert.ok(values.every(Number.isFinite), `critter ${i}: ${values}`);
            const r = Math.hypot(s.x[i], s.y[i], s.z[i]);
            const ground = s.terrain.radius + Math.max(0, s.terrain.heightAt(s.x[i], s.y[i], s.z[i]));
            assert.ok(Math.abs(r - ground) < 1e-3, 'stands on the surface');
        }
        assert.ok(s.vegetation.every((v) => v >= 0 && v < 1.5));
    }
    assert.ok(s.births > 0 && s.deaths[2] > 0, 'births and kills happened');
});

for (const seed of [1, 2, 5]) {
    test(`an ecosystem lasts and keeps its variety (seed ${seed})`, () => {
        const s = run(new Simulation(settings({ seed, radius: 12, organisms: 3000, maxPopulation: 12000 })), 5000);
        const { stats } = new SnapshotWriter(s).write(new Float32Array(s.capacity * 2 * STRIDE), 0);
        assert.ok(stats.population > 800, `population ${stats.population}`);
        for (const group of ['sunFeeders', 'grazers', 'meatEaters', 'swimming'] as const) {
            assert.ok(stats[group] > 20, `${group}: ${stats[group]}`);
        }
        for (const name of ['size', 'swimming', 'climbing', 'diet'] as const) {
            let sum = 0, squares = 0;
            for (let k = 0; k < s.population; k++) {
                const value = s.genes[s.alive[k] * GENE_COUNT + G[name]];
                sum += value; squares += value * value;
            }
            const deviation = Math.sqrt(squares / s.population - (sum / s.population) ** 2);
            assert.ok(deviation > 0.1, `${name} converged: ${deviation}`);
        }
    });
}

test('clicking finds the critter under the ray, but not through the planet', () => {
    const s = new Simulation(settings({ organisms: 1 }));
    const i = s.alive[0], r = Math.hypot(s.x[i], s.y[i], s.z[i]);
    const up = [s.x[i] / r, s.y[i] / r, s.z[i] / r];
    const at = (d: number) => up.map((c) => c * d) as [number, number, number];
    assert.equal(pick(s, at(30), at(-1)), s.uid[i]);
    assert.equal(pick(s, at(-30), at(1)), 0);
    assert.equal(describe(s, s.uid[i])?.uid, s.uid[i]);
    assert.equal(describe(s, 999), undefined);
});

test('land is mostly plains, with real mountains too', () => {
    for (const seed of [1, 2, 5]) {
        const { heights, resolution: n, radius } = new Terrain(settings({ seed, radius: 16 }));
        const spacing = radius * Math.PI / 2 / n, slopes: number[] = [];
        for (let v = 0; v < heights.length; v++) {
            const column = v % (n + 1), row = Math.floor(v / (n + 1)) % (n + 1);
            if (heights[v] <= 0 || column === n || row === n) continue;
            slopes.push(Math.hypot(heights[v + 1] - heights[v], heights[v + n + 1] - heights[v]) / spacing);
        }
        const share = (test: (slope: number) => boolean) => slopes.filter(test).length / slopes.length;
        assert.ok(share((slope) => slope < 0.25) > 0.5, `plains: ${share((slope) => slope < 0.25)}`);
        assert.ok(share((slope) => slope > 0.8) > 0.05, `steep: ${share((slope) => slope > 0.8)}`);
    }
});

test('disease spreads in a crowd, kills, and immunity helps', () => {
    const outcome = (immunity: number) => {
        const s = new Simulation(settings({ radius: 6, organisms: 1500, maxPopulation: 1500, volcanoes: 0, disease: 0 }));
        // one big family, some of it sick
        for (let k = 0; k < s.population; k++) {
            const i = s.alive[k];
            for (const marker of ['red', 'green', 'blue'] as const) s.genes[i * GENE_COUNT + G[marker]] = 0.5;
            s.traits.resistance[i] = immunity;
            if (k % 30 === 0) s.sick[i] = 200;
        }
        const infected = new Set(Array.from(s.alive).filter((i) => s.sick[i] > 0));
        for (let t = 0; t < 150; t++) {
            s.step();
            for (let k = 0; k < s.population; k++) if (s.sick[s.alive[k]] > 0) infected.add(s.alive[k]);
        }
        const caught = infected.size;
        return { caught, died: run(s, 250).deaths[5] };
    };
    const weak = outcome(0), strong = outcome(1);
    assert.ok(weak.caught > 150, `caught ${weak.caught}`);
    assert.ok(weak.died > 0);
    assert.ok(strong.caught < weak.caught / 2 && strong.died < weak.died, JSON.stringify({ weak, strong }));
});

test('without disease and volcanoes nobody dies of them', () => {
    const s = run(new Simulation(settings({ disease: 0, volcanoes: 0 })), 1500);
    assert.equal(s.deaths[5] + s.deaths[6], 0);
    assert.equal(s.volcanoes.eruptions, 0);
});

test('a volcano raises the ground, burns it, darkens the sky and leaves it fertile', () => {
    const s = new Simulation(settings({ volcanoes: 1 }));
    // not every spot is lower than a new cone: take one at or below the plains
    do s.volcanoes.erupt(); while (s.terrain.heightAt(...s.volcanoes.direction) > 0.2);
    const [x, y, z] = s.volcanoes.direction;
    // on the flank, since the centre is a crater
    const flank = [x + 0.03, y + 0.03, z] as const;
    const before = s.terrain.heightAt(...flank);
    run(s, 460);
    assert.ok(s.terrain.heightAt(...flank) > before + 0.05);
    assert.ok(s.volcanoes.heat[s.terrain.cell] > 0.5);
    assert.ok(s.volcanoes.ash > 0.9);
    for (let k = 0; k < s.population; k++) {
        const i = s.alive[k], r = Math.hypot(s.x[i], s.y[i], s.z[i]);
        const ground = s.terrain.radius + Math.max(0, s.terrain.heightAt(s.x[i], s.y[i], s.z[i]));
        assert.ok(Math.abs(r - ground) < 1e-3, 'everyone stands on the new ground');
    }
    s.terrain.heightAt(...flank);
    const cell = s.terrain.cell;
    run(s, 2800);
    assert.ok(s.volcanoes.heat[cell] < 0.1, 'cooled');
    assert.ok(s.terrain.capacity[cell] > 0.4, 'fertile');
});
