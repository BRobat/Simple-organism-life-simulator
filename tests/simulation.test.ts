import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Ray, Sphere, Vector3 } from 'three';
import { BUDGETED, G, GENE_COUNT, PLANT_BUDGETED, ROOTED, SAFE_LAND, SAFE_SWIM, express, inherit } from '../src/Engine/Simulation/genes.ts';
import type { TraitName, Traits } from '../src/Engine/Simulation/genes.ts';
import { DEFAULT_SETTINGS, Simulation } from '../src/Engine/Simulation/simulation.ts';
import { M, MEME_COUNT, bend, foresight, samePeople } from '../src/Engine/Simulation/culture.ts';
import { DENS, HOUSES, Machine, MAX_FUEL, MAX_WOOD, QUALITIES, houseFor } from '../src/Engine/Simulation/structures.ts';
import { ALL_SKILLS, ITEMS, Item, Skill, Use } from '../src/Engine/Simulation/items.ts';
import { EDGE, LENGTH, RAW, TOUGH, blow, fired, join, remains, struck, worked } from '../src/Engine/Simulation/materials.ts';
import { CRAFT_COUNT, Craft, apprentice, exercise } from '../src/Engine/Simulation/crafts.ts';
import { offer, price, put, space } from '../src/Engine/Simulation/trade.ts';
import { Feuds, PEOPLES, WAR } from '../src/Engine/Simulation/war.ts';
import { Random } from '../src/Engine/Simulation/random.ts';
import { PLANT_STRIDE } from '../src/Engine/Simulation/body.ts';
import type { SimulationSettings } from '../src/Engine/Simulation/simulation.ts';
import { TURN_RATE } from '../src/Engine/Simulation/gait.ts';
import { STRIDE, SnapshotWriter, describe, pick, plantKind, successor, trace } from '../src/Engine/Simulation/snapshot.ts';
import { beyondHorizon } from '../src/Engine/World/horizon.ts';
import Rig from '../src/Engine/rig.ts';
import { groundNormal } from '../src/Engine/World/ground-normal.ts';
import { groundInView } from '../src/Engine/World/ground-in-view.ts';
import { Terrain, faceDirection } from '../src/Engine/Simulation/terrain.ts';

const settings = (overrides: Partial<SimulationSettings> = {}): SimulationSettings => ({
    ...DEFAULT_SETTINGS, seed: 3, organisms: 800, maxPopulation: 3000, plants: 1500, maxPlants: 4000, radius: 7, ...overrides,
});

const run = (simulation: Simulation, ticks: number) => {
    for (let t = 0; t < ticks; t++) simulation.step();
    return simulation;
};

const genome = (overrides: Record<string, number> = {}) => {
    const genes = new Float32Array(GENE_COUNT).fill(0.5);
    genes[G.roots] = 0.1;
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
        'photoGain', 'plantGain', 'meatGain', 'lifespan', 'litter', 'birthSize', 'appetite', 'resistance',
        'tall', 'drought', 'hardy', 'fruit', 'poison', 'grasp', 'wits'];
    const bad: TraitName[] = ['upkeep'];
    const others = ['size', 'diet', 'lifespan', 'fertility', 'immunity', 'fat', 'thrift'] as const;
    const cases = [
        ...[...BUDGETED, ...others, 'upright' as const].map((name) => ({ name, roots: 0.1 })),
        // legs and eyes are the exception: no use at all to a plant
        ...[...PLANT_BUDGETED, ...others].filter((name) => name !== 'speed' && name !== 'vision').map((name) => ({ name, roots: 0.8 })),
    ];
    for (const { name, roots } of cases) {
        for (const [from, to] of [[0.1, 0.4], [0.4, 0.7], [0.7, 1]]) {
            const before = express(genome({ roots, [name]: from })), after = express(genome({ roots, [name]: to }));
            const change = (trait: keyof Traits) => after[trait] - before[trait];
            const better = good.some((t) => change(t) > 1e-6) || bad.some((t) => change(t) < -1e-6);
            const worse = good.some((t) => change(t) < -1e-6) || bad.some((t) => change(t) > 1e-6);
            assert.ok(better && worse, `${roots > ROOTED ? 'plant' : 'animal'} ${name} ${from} -> ${to}: better ${better}, worse ${worse}`);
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
    for (let k = 0; k < wet.population; k++) if (!wet.traits.rooted[wet.alive[k]]) assert.ok(wet.traits.swim[wet.alive[k]] > SAFE_SWIM - 0.1);
    for (let k = 0; k < dry.population; k++) if (!dry.traits.rooted[dry.alive[k]]) assert.ok(dry.traits.swim[dry.alive[k]] < SAFE_LAND + 0.1);
    assert.ok(wet.deaths[3] > 0, 'someone drowned');
});

test('looking at a critter does not change it', () => {
    const s = run(new Simulation(settings()), 50), i = s.alive.find((c) => !s.traits.rooted[c])!;
    // a hut that is no longer there: only the critter itself may give it up
    s.home[i] = 0;
    s.homeUid[i] = 12345;
    assert.equal(describe(s, s.uid[i])!.home, undefined);
    assert.equal(s.home[i], 0);
});

test('the same seed replays the same world', () => {
    const a = run(new Simulation(settings()), 400), b = run(new Simulation(settings()), 400);
    assert.equal(a.population, b.population);
    assert.deepEqual(a.x, b.x);
    assert.deepEqual(a.genes, b.genes);
    assert.notDeepEqual(run(new Simulation(settings({ seed: 4 })), 400).x, a.x);
});

test('bookkeeping survives births, deaths and a full house', () => {
    const s = new Simulation(settings({ organisms: 600, maxPopulation: 700, maxPlants: 1600 }));
    for (let round = 0; round < 15; round++) {
        run(s, 100);
        const deaths = s.deaths.reduce((sum, d) => sum + d, 0);
        assert.equal(s.animals, 600 + s.births - deaths);
        assert.equal(s.plants, 1500 + s.plantBirths - s.plantDeaths);
        assert.ok(s.animals <= 700 && s.plants <= 1600);
        assert.equal(Array.from(s.alive.subarray(0, s.population)).filter((i) => s.traits.rooted[i]).length, s.plants);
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
        assert.ok(s.soil.every((v) => v >= 0 && v <= 2) && s.litter.every((v) => v >= 0 && v <= 2));
    }
    assert.ok(s.births > 0 && s.deaths[2] > 0, 'births and kills happened');
});

for (const seed of [1, 2, 5]) {
    test(`an ecosystem lasts and keeps its variety (seed ${seed})`, () => {
        const s = run(new Simulation(settings({ seed, radius: 15, organisms: 1200, maxPopulation: 6000, plants: 7000, maxPlants: 12000 })), 5000);
        const { stats } = new SnapshotWriter(s).write(new Float32Array(s.capacity * 2 * STRIDE), 0);
        // the first random crowd eats more than grows, so this is close to the low point
        assert.ok(stats.population > 200, `population ${stats.population}`);
        assert.ok(stats.plants > 1500, `plants ${stats.plants}`);
        for (const kind of ['trees', 'cacti', 'seaweeds', 'mushrooms'] as const) assert.ok(stats[kind] > 30, `${kind}: ${stats[kind]}`);
        for (const [group, least] of [['sunFeeders', 20], ['grazers', 20], ['meatEaters', 2], ['swimming', 20]] as const) {
            assert.ok(stats[group] > least, `${group}: ${stats[group]}`);
        }
        for (const name of ['size', 'swimming', 'climbing', 'diet'] as const) {
            let sum = 0, squares = 0;
            for (let k = 0; k < s.population; k++) {
                if (s.traits.rooted[s.alive[k]]) continue;
                const value = s.genes[s.alive[k] * GENE_COUNT + G[name]];
                sum += value; squares += value * value;
            }
            const deviation = Math.sqrt(squares / s.animals - (sum / s.animals) ** 2);
            assert.ok(deviation > 0.1, `${name} converged: ${deviation}`);
        }
    });
}

test('clicking finds the critter under the ray, but not through the planet', () => {
    const s = new Simulation(settings({ organisms: 1, plants: 0 }));
    const i = s.alive[0], r = Math.hypot(s.x[i], s.y[i], s.z[i]);
    const up = [s.x[i] / r, s.y[i] / r, s.z[i] / r];
    const at = (d: number) => up.map((c) => c * d) as [number, number, number];
    assert.equal(pick(s, at(30), at(-1)), s.uid[i]);
    assert.equal(pick(s, at(-30), at(1)), 0);
    assert.equal(describe(s, s.uid[i])?.uid, s.uid[i]);
    assert.equal(describe(s, 999), undefined);
});

test('nobody who can be seen is taken for hidden behind the horizon', () => {
    const { terrain } = new Simulation(settings({ radius: 16, organisms: 0 }));
    const d = terrain.vertexDirections, R = terrain.radius;
    let hidden = 0, checked = 0;
    for (let v = 0; v < terrain.heights.length; v += 97) {
        const o = v * 3, r = R + Math.max(0, terrain.heights[v]);
        // cameras low and high, all around
        for (const far of [1.17, 1.6, 3.2]) {
            for (let turn = 0; turn < 7; turn++) {
                const c = [Math.cos(turn) * far * R, Math.sin(turn * 2.1) * 0.4 * far * R, Math.sin(turn) * far * R];
                const height = Math.hypot(...c), ray = [0, 1, 2].map((k) => c[k] - d[o + k] * r), length = Math.hypot(...ray);
                checked++;
                if (!beyondHorizon(R, height, r, length)) continue;
                hidden++;
                // then the planet has to be in between: the closest approach of the line to its centre
                const along = Math.max(0, Math.min(1, -(d[o] * ray[0] + d[o + 1] * ray[1] + d[o + 2] * ray[2]) * r / length ** 2));
                assert.ok(Math.hypot(...[0, 1, 2].map((k) => d[o + k] * r + ray[k] * along)) < R, 'could be seen');
            }
        }
    }
    assert.ok(hidden > checked * 0.3, `still skips what is hidden: ${hidden} of ${checked}`);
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
        const s = new Simulation(settings({ radius: 6, organisms: 1500, maxPopulation: 1500, plants: 0, volcanoes: 0, disease: 0 }));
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
    assert.equal(s.disasters.eruptions, 0);
});

test('a volcano raises the ground, burns it, darkens the sky and leaves it fertile', () => {
    const s = new Simulation(settings({ volcanoes: 1 }));
    const [x, y, z] = lowland(s);
    s.disasters.erupt([x, y, z]);
    // on the flank, since the centre is a crater
    const flank = [x + 0.03, y + 0.03, z] as const;
    const before = s.terrain.heightAt(...flank);
    run(s, 460);
    assert.ok(s.terrain.heightAt(...flank) > before + 0.05);
    assert.ok(s.disasters.heat[s.terrain.cell] > 0.5);
    assert.ok(s.disasters.ash > 0.9);
    for (let k = 0; k < s.population; k++) {
        const i = s.alive[k], r = Math.hypot(s.x[i], s.y[i], s.z[i]);
        const ground = s.terrain.radius + Math.max(0, s.terrain.heightAt(s.x[i], s.y[i], s.z[i]));
        assert.ok(Math.abs(r - ground) < 1e-3, 'everyone stands on the new ground');
    }
    s.terrain.heightAt(...flank);
    const cell = s.terrain.cell;
    run(s, 2800);
    assert.ok(s.disasters.heat[cell] < 0.1, 'cooled');
    assert.ok(s.soil[s.patchOf[cell]] > 1, 'fertile');
});

/** Direction of a spot on low land. */
function lowland({ terrain }: Simulation): [number, number, number] {
    const d = terrain.vertexDirections;
    const v = terrain.heights.findIndex((h) => h > 0.02 && h < 0.2);
    const length = Math.hypot(d[v * 3], d[v * 3 + 1], d[v * 3 + 2]);
    return [d[v * 3] / length, d[v * 3 + 1] / length, d[v * 3 + 2] / length];
}

const allOnGround = (s: Simulation) => {
    for (let k = 0; k < s.population; k++) {
        const i = s.alive[k];
        const ground = s.terrain.radius + Math.max(0, s.terrain.heightAt(s.x[i], s.y[i], s.z[i]));
        assert.ok(Math.abs(Math.hypot(s.x[i], s.y[i], s.z[i]) - ground) < 1e-3, 'stands on the ground');
    }
};

test('a meteorite digs a crater with a rim and kills everyone in it', () => {
    const s = new Simulation(settings({ volcanoes: 0, disease: 0, organisms: 2000, maxPopulation: 2000 }));
    const at = lowland(s), size = 1.5, before = s.terrain.heights.slice();
    s.disasters.strike(at, size);
    run(s, 74);
    assert.deepEqual(s.terrain.heights, before, 'nothing happens before it lands');
    run(s, 1);
    let deepest = 0, rim = 0, inside = 0;
    s.terrain.verticesNear(at, size * 1.9, (v, distance) => {
        const change = s.terrain.heights[v] - before[v];
        if (distance < size * 0.3) deepest = Math.min(deepest, change);
        else if (distance > size) rim = Math.max(rim, change);
    });
    for (let k = 0; k < s.population; k++) {
        const i = s.alive[k], r = Math.hypot(s.x[i], s.y[i], s.z[i]);
        const cos = (s.x[i] * at[0] + s.y[i] * at[1] + s.z[i] * at[2]) / r;
        // a seed may already have blown in
        if (s.age[i] > 0 && Math.acos(Math.min(1, cos)) * s.terrain.radius < size * 0.8) inside++;
    }
    assert.ok(deepest < -0.4 && rim > 0.1, JSON.stringify({ deepest, rim }));
    assert.equal(inside, 0);
    assert.ok(s.deaths[7] > 0);
    assert.equal(s.disasters.impacts, 1);
    allOnGround(s);
});

test('brushes raise, lower, level and smooth the ground without cracks between cube faces', () => {
    const s = new Simulation(settings({ volcanoes: 0 }));
    const { terrain } = s;
    // on an edge of the cube, where two faces share their vertices
    const edge: [number, number, number] = [Math.SQRT1_2, Math.SQRT1_2, 0], size = 1.5;
    const widestGap = () => {
        const shared = new Map<string, number>(), d = terrain.vertexDirections;
        let widest = 0;
        for (let v = 0; v < terrain.heights.length; v++) {
            const key = [0, 1, 2].map((k) => Math.round(d[v * 3 + k] * 1e4) + 0).join();
            widest = Math.max(widest, Math.abs((shared.get(key) ?? terrain.heights[v]) - terrain.heights[v]));
            shared.set(key, terrain.heights[v]);
        }
        return widest;
    };
    const gap = widestGap();
    const start = terrain.heightAt(...edge);
    for (let k = 0; k < 20; k++) s.sculpt('raise', edge, size, 0.05);
    assert.ok(terrain.heightAt(...edge) > start + 0.3);
    allOnGround(s);
    for (let k = 0; k < 60; k++) s.sculpt('level', edge, size, 0.5, 0.3);
    assert.ok(Math.abs(terrain.heightAt(...edge) - 0.3) < 0.02);
    for (let k = 0; k < 100; k++) s.sculpt('lower', edge, size, 0.05);
    assert.ok(terrain.heightAt(...edge) >= terrain.floor - 1e-6 && terrain.heightAt(...edge) < -0.5);

    const roughness = () => {
        let sum = 0;
        terrain.verticesNear(edge, size, (v) => { sum += Math.abs(terrain.heights[v] - terrain.heights[v + 1]); });
        return sum;
    };
    const rough = roughness();
    for (let k = 0; k < 40; k++) s.sculpt('smooth', edge, size, 0.8);
    assert.ok(roughness() < rough);
    allOnGround(s);

    assert.ok(widestGap() <= gap + 1e-3, `cracks between faces: ${widestGap()}, was ${gap}`);
});

test('an empty planet stays empty until critters are released, who suit the place and their food', () => {
    const s = run(new Simulation(settings({ organisms: 0, plants: 0, volcanoes: 0, disease: 0 })), 200);
    assert.equal(s.population, 0);
    const d = s.terrain.vertexDirections;
    const deep = s.terrain.heights.findIndex((h) => h < -0.6);
    const sea: [number, number, number] = [d[deep * 3], d[deep * 3 + 1], d[deep * 3 + 2]];
    const from = (start: number) => Array.from(s.alive.subarray(start, s.population));

    assert.equal(s.release('sunFeeders', sea, 1, 15), 15);
    for (const i of from(0)) {
        assert.ok(s.height[i] < 0 && s.traits.swim[i] > SAFE_SWIM - 0.15, 'swimmers in the sea');
        assert.ok(s.traits.photoGain[i] > s.traits.plantGain[i] && s.traits.photoGain[i] > s.traits.meatGain[i]);
    }
    assert.equal(s.release('meatEaters', lowland(s), 1, 15), 15);
    const hunters = from(15);
    for (const i of hunters) {
        assert.ok(s.height[i] >= 0 && s.traits.swim[i] < SAFE_LAND + 0.15, 'walkers on land');
        assert.ok(s.traits.meatGain[i] > s.traits.plantGain[i] && s.traits.meatGain[i] > s.traits.photoGain[i]);
    }
    allOnGround(s);

    // copies resemble the original, and need one
    assert.equal(s.release('copies', lowland(s), 1, 5, s.uid[hunters[0]]), 5);
    for (const i of from(30)) assert.ok(Math.abs(s.genes[i * GENE_COUNT + G.red] - s.genes[hunters[0] * GENE_COUNT + G.red]) < 0.1);
    assert.equal(s.release('copies', sea, 1, 5, 999999), 0);

    // someone from the builder keeps exactly the genes it was given
    const design = genome({ roots: 0.9, height: 0.8 }), before = s.population;
    assert.equal(s.release('design', lowland(s), 1, 3, 0, design), 3);
    for (const i of from(before)) assert.deepEqual(s.genes.subarray(i * GENE_COUNT, (i + 1) * GENE_COUNT), design);
    assert.equal(s.plants, 3);
    assert.equal(s.release('design', sea, 1, 3), 0, 'no genes, nobody');
    assert.equal(s.release('mixed', sea, 2, 99999), 3000 - 35, 'up to the population limit');

    // plants have a limit of their own, and are the kind that suits the place
    const land = s.population;
    assert.equal(s.release('plants', lowland(s), 1, 15), 15);
    assert.equal(s.release('plants', sea, 1, 15), 15);
    assert.equal(s.release('mushrooms', lowland(s), 1, 15), 15);
    // relatives differ a little, so now and then one of them is something else
    const odd = from(land).filter((i, k) => {
        assert.equal(s.traits.rooted[i], 1);
        const kind = plantKind(s, i);
        return !(k < 15 ? ['herb', 'tree', 'cactus'].includes(kind) : kind === (k < 30 ? 'seaweed' : 'mushroom'));
    });
    assert.ok(odd.length <= 2, odd.map((i) => plantKind(s, i)).join(' '));
    run(s, 300);
});

test('bodies fade away instead of vanishing, and everyone who dies leaves one', () => {
    const s = new Simulation({ ...DEFAULT_SETTINGS, seed: 4, radius: 5, organisms: 300, maxPopulation: 1000, plants: 0, maxPlants: 0 });
    const writer = new SnapshotWriter(s), out = new Float32Array(s.capacity * 2 * STRIDE);
    let living = new Set<number>(), shown = new Map<number, number>();
    let faded = 0, eaten = 0;
    for (let tick = 0; tick < 4000; tick++) {
        s.step();
        writer.write(out, 0);
        const alive = new Set(Array.from(s.alive.subarray(0, s.population), (i) => s.uid[i]));
        const bodies = new Map<number, number>();
        for (let k = 0; k < s.corpses; k++) bodies.set(s.uid[s.dead[k]], out[(s.population + k) * STRIDE + 27]);
        const died = [...living].filter((uid) => !alive.has(uid)).length;
        const added = [...bodies.keys()].filter((uid) => !shown.has(uid)).length;
        if (tick > 0) assert.ok(added >= died, `${died} died but ${added} bodies appeared`);
        for (const [uid, left] of shown) if (!bodies.has(uid)) left < 0.2 ? faded++ : eaten++;
        living = alive;
        shown = bodies;
    }
    // a newborn is only a mouthful
    assert.ok(faded > 100 && eaten < faded * 0.12, `${faded} faded, ${eaten} vanished at once`);
});

test('when a followed critter dies, one of the same species takes its place', () => {
    const s = new Simulation(settings({ organisms: 0, plants: 0, radius: 6 })), at = lowland(s);
    s.release('plantEaters', at, 1, 12);
    s.release('sunFeeders', at, 1, 12);
    const family = Array.from(s.alive.subarray(0, 12)), first = s.uid[family[0]];
    const followed = trace(s, first)!;
    assert.ok(followed);
    s.hp[family[0]] = 0;
    s.step();
    assert.equal(trace(s, first), undefined);
    const next = successor(s, followed);
    assert.ok(family.slice(1).some((i) => s.uid[i] === next), 'not a relative');
    for (const i of family) s.hp[i] = 0;
    s.step();
    assert.equal(successor(s, followed), 0, 'strangers do not count');
});

test('the camera turns around a point on the ground, stays above it and keeps up with a runner', () => {
    const camera = new PerspectiveCamera(35, 1.5, 0.1, 1000), rig = new Rig(camera), { terrain } = new Simulation(settings({ organisms: 0 }));
    const height = (x: number, y: number, z: number) => terrain.heightAt(x, y, z);
    const { radius } = terrain;
    const settle = (target?: Vector3) => { for (let i = 0; i < 240; i++) rig.update(1 / 60, height, target); };
    const above = () => camera.position.length() - radius - Math.max(0, height(...camera.position.toArray()));
    rig.frame(radius);
    settle();
    rig.turn(1, 0);
    rig.zoom(0.1);
    settle();
    assert.ok(rig.tilt > 0.5, 'the closer view looks straight down');
    const focus = rig.focus.clone();
    for (let i = 0; i < 12; i++) {
        rig.turn(Math.PI / 6, 0.2);
        settle();
        assert.ok(focus.distanceTo(rig.focus) < 1e-6, 'turning moved the point');
        assert.ok(above() > 0.1, 'under ground');
        const view = camera.getWorldDirection(new Vector3()), spot = focus.clone().multiplyScalar(radius + Math.max(0, height(...focus.toArray())));
        assert.ok(new Vector3().crossVectors(view, spot.sub(camera.position)).length() < 0.01, 'the point left the middle');
    }
    for (let i = 0; i < 300; i++) {
        rig.move(0.3, 0.2);
        rig.update(1 / 60, height);
        assert.ok(above() > 0.1 && Number.isFinite(camera.position.x));
    }
    // as fast as the fastest critter at the highest speed, straight over a pole
    rig.approach(2);
    const runner = new Vector3();
    for (let i = 0; i < 600; i++) {
        const angle = i / 60 * 1.8;
        runner.set(Math.sin(angle), Math.cos(angle), 0.01);
        runner.setLength(radius + Math.max(0, height(...runner.toArray())));
        rig.update(1 / 60, height, runner);
        assert.ok(Math.abs(rig.heading.length() - 1) < 1e-6 && Math.abs(rig.heading.dot(rig.focus)) < 1e-6);
    }
    assert.ok(runner.clone().normalize().angleTo(rig.focus) * radius < 0.05, 'fell behind');
});

test('the shadow map covers all the ground in view, from orbit and from close by', () => {
    const camera = new PerspectiveCamera(35, 1.5, 0.1, 1000), rig = new Rig(camera), radius = 12;
    rig.frame(radius);
    const flat = () => 0;
    for (const factor of [1, 0.3, 0.3, 0.3]) {
        rig.zoom(factor);
        for (let i = 0; i < 200; i++) rig.update(1 / 60, flat);
        const view = groundInView(camera, radius), point = new Vector3();
        let seen = 0;
        for (let x = -0.95; x < 1; x += 0.1) {
            for (let y = -0.95; y < 1; y += 0.1) {
                const direction = new Vector3(x, y, 0.5).unproject(camera).sub(camera.position).normalize();
                if (!new Ray(camera.position, direction).intersectSphere(new Sphere(new Vector3(), radius), point)) continue;
                seen++;
                assert.ok(point.distanceTo(view.center) < view.radius * 1.1 + 0.3, `${point.distanceTo(view.center)} of ${view.radius}`);
            }
        }
        assert.ok(seen > 50);
    }
});

test('the ground is shaded without seams between the faces of the cube', () => {
    const { terrain } = new Simulation(settings({ organisms: 0, radius: 6 })), side = terrain.resolution + 1;
    const shared = new Map<string, [number, number, number][]>(), d = terrain.vertexDirections;
    let steepest = 1;
    for (let v = 0; v < terrain.heights.length; v++) {
        const normal = groundNormal(terrain, v), up = normal[0] * d[v * 3] + normal[1] * d[v * 3 + 1] + normal[2] * d[v * 3 + 2];
        assert.ok(Math.abs(Math.hypot(...normal) - 1) < 1e-9 && up > 0, 'not facing out of the ground');
        steepest = Math.min(steepest, up);
        const a = v % (side * side) % side, b = Math.floor(v % (side * side) / side);
        if (a > 0 && b > 0 && a < side - 1 && b < side - 1) continue;
        const key = [0, 1, 2].map((m) => Math.round(d[v * 3 + m] * 1e4)).join();
        shared.set(key, [...(shared.get(key) ?? []), normal]);
    }
    assert.ok(steepest < 0.8, 'mountains look flat');
    let pairs = 0;
    for (const [first, ...rest] of shared.values()) {
        for (const other of rest) {
            pairs++;
            assert.ok(first[0] * other[0] + first[1] * other[1] + first[2] * other[2] > 0.995, 'a seam');
        }
    }
    assert.ok(pairs > side * 11);
});

test('plants stay where they are, live off light, water and soil, and spread', () => {
    const s = new Simulation(settings({ organisms: 0, disease: 0, volcanoes: 0, maxPlants: 9000 }));
    const places = new Map(Array.from(s.alive.subarray(0, s.population), (i) => [s.uid[i], [s.x[i], s.y[i], s.z[i]]]));
    run(s, 3000);
    let old = 0;
    for (const i of s.alive.subarray(0, s.population)) {
        const place = places.get(s.uid[i]);
        if (!place) continue;
        old++;
        assert.deepEqual([s.x[i], s.y[i], s.z[i]], place);
    }
    assert.ok(old > 100 && s.plantBirths > 300, `${old} left, ${s.plantBirths} sprouted`);
    assert.ok(s.plants < 7000, 'they run out of room before they reach the limit');
    // nothing is used up for ever
    const soil = s.soil.reduce((sum, value) => sum + value, 0) / s.soil.length;
    assert.ok(soil > 0.2 && soil < 1, `soil ${soil}`);
});

test('grazing strips a grown plant but does not kill it, and it grows back', () => {
    const s = new Simulation(settings({ organisms: 0, plants: 0, disease: 0, volcanoes: 0 })), at = lowland(s);
    // a harmless bush in a good spot
    const bush = genome({ roots: 0.8, photosynthesis: 0.8, lifespan: 0.6, height: 0.1, immunity: 0.3, diet: 0, swimming: 0, climbing: 0.05,
        attack: 0, armor: 0, poison: 0, fruit: 0, speed: 0, vision: 0 });
    s.release('design', at, 0.5, 1, 0, bush);
    const plant = s.alive[0], t = s.traits;
    t.lifespan[plant] = 1e6; t.tall[plant] = 0.05; t.litter[plant] = 0;
    s.release('plantEaters', at, 0.6, 12);
    for (const i of s.alive.subarray(1, s.population)) { s.energy[i] = t.maxEnergy[i] * 0.2; t.vision[i] = 1; }
    const uid = s.uid[plant];
    let least = Infinity;
    for (let tick = 0; tick < 500; tick++) { s.step(); least = Math.min(least, s.hp[plant] / t.maxHp[plant]); }
    assert.equal(s.uid[plant], uid, 'still there');
    assert.ok(least < 0.5, `stripped down to ${least}`);
    assert.ok(least > 0.1, `a stump is left: ${least}`);
    for (const i of s.alive.slice(0, s.population)) if (i !== plant) s.hp[i] = 0;
    s.energy[plant] = t.maxEnergy[plant];
    // leaves cost as much as they feed, so that takes a while
    run(s, 4000);
    assert.ok(s.hp[plant] / t.maxHp[plant] > least + 0.2, `grew back from ${least} to ${s.hp[plant] / t.maxHp[plant]}`);
});

test('critters can become plants and the other way round, but the way there is hard', () => {
    const random = new Random(1), genes = new Float32Array(GENE_COUNT * 2);
    const crossings = (roots: number) => {
        let crossed = 0;
        for (let k = 0; k < 20000; k++) {
            genes.set(genome({ roots }));
            inherit(random, genes, 0, -1, GENE_COUNT);
            const child = express(genes, GENE_COUNT);
            if (child.rooted === (roots > ROOTED ? 1 : 0)) continue;
            crossed++;
        }
        return crossed;
    };
    const up = crossings(ROOTED - 0.01), down = crossings(ROOTED + 0.01);
    assert.ok(up > 100 && down > 100, `possible both ways: ${up} took root, ${down} stood up`);
    // but a body halfway is good at neither, whichever side it comes from
    const at = (roots: number) => express(genome({ roots, speed: 0.5, photosynthesis: 0.5 }));
    assert.ok(at(ROOTED - 0.02).walkSpeed < 0.3 * at(0).walkSpeed && at(ROOTED + 0.02).photoGain < 0.4 * at(0.9).photoGain);
});

test('animals carry the seeds of the fruit they eat', () => {
    const s = new Simulation(settings({ organisms: 0, plants: 0, disease: 0, volcanoes: 0 })), at = lowland(s), t = s.traits;
    s.release('plants', at, 0.8, 12);
    const parents = Array.from(s.alive.subarray(0, s.population));
    s.release('plantEaters', at, 0.8, 20);
    for (let tick = 0; tick < 1500; tick++) {
        for (const i of parents) { t.litter[i] = 0; t.lifespan[i] = 1e6; s.hp[i] = t.maxHp[i]; s.ripe[i] = 20; }
        // or one of the animals' own children may take root
        for (const i of s.alive.subarray(0, s.population)) if (!t.rooted[i]) s.genes[i * GENE_COUNT + G.roots] = 0;
        s.step();
    }
    const sprouts = Array.from(s.alive.subarray(0, s.population)).filter((i) => t.rooted[i] && !parents.includes(i));
    assert.ok(s.plantBirths > 0, 'nothing sprouted');
    for (const i of sprouts) assert.ok(parents.some((p) => Math.abs(s.genes[i * GENE_COUNT + G.red] - s.genes[p * GENE_COUNT + G.red]) < 0.05), 'whose child is it?');
    for (const i of sprouts) assert.ok(s.generation[i] > 0);
});

test('mushrooms live off the dead and starve without them', () => {
    // all of one release are a family, and some families are weak
    const left = (litter: number) => [3, 4, 5].reduce((sum, seed) => {
        const s = new Simulation(settings({ seed, organisms: 0, plants: 0, disease: 0, volcanoes: 0 })), at = lowland(s);
        s.release('mushrooms', at, 1.5, 40);
        for (const i of s.alive.subarray(0, 40)) s.traits.lifespan[i] = 1e6;
        // with nothing to do they rest, so starving takes a while
        for (let tick = 0; tick < 6000; tick++) { s.litter.fill(litter); s.step(); }
        return sum + s.population;
    }, 0);
    const fed = left(0.5), starved = left(0);
    assert.ok(fed >= 100 && starved < fed / 4, `${fed} with litter, ${starved} without`);
});

test('plants go to the page in a snapshot of their own', () => {
    const s = run(new Simulation(settings()), 50), writer = new SnapshotWriter(s);
    const out = new Float32Array(s.capacity * PLANT_STRIDE), uid = s.uid[Array.from(s.alive).find((i) => s.traits.rooted[i])!];
    assert.equal(writer.writePlants(out, uid), s.plants);
    assert.ok(out.subarray(0, s.plants * PLANT_STRIDE).every(Number.isFinite));
    const { count, stats } = writer.write(new Float32Array(s.capacity * 2 * STRIDE), 0);
    assert.equal(count, s.animals + s.corpses);
    assert.equal(stats.population + stats.plants, s.population);
    assert.ok(describe(s, uid)?.plant);
});

test('bodies turn and step smoothly, however much the simulation turns them about', () => {
    const s = run(new Simulation(settings()), 200), writer = new SnapshotWriter(s), out = new Float32Array(s.capacity * 2 * STRIDE);
    const before = new Map<number, number[]>();
    let walked = 0;
    for (let t = 0; t < 60; t++) {
        const ticks = t % 4 === 3 ? 2 : 1;
        run(s, ticks);
        writer.write(out, 0);
        const animals = Array.from(s.alive.subarray(0, s.population)).filter((i) => !s.traits.rooted[i]), now = new Map<number, number[]>();
        animals.forEach((i, k) => {
            const r = Array.from(out.subarray(k * STRIDE, (k + 1) * STRIDE)), last = before.get(s.uid[i]);
            assert.ok(r.every(Number.isFinite));
            assert.ok(Math.abs(Math.hypot(r[8], r[9], r[10]) - 1) < 1e-4, 'faces somewhere');
            now.set(s.uid[i], r);
            if (!last) return;
            const turned = Math.acos(Math.min(1, r[8] * last[8] + r[9] * last[9] + r[10] * last[10]));
            assert.ok(turned < TURN_RATE * ticks + 0.03, `turned by ${turned}`);
            // the legs go on from where they were, and the pose as well
            assert.ok(Math.abs(Math.sin((last[11] + r[3] - r[11]) / 2)) < 1e-4, 'the legs jumped');
            assert.equal(r[32], last[33]);
            if (r[3] > 0.1) walked++;
        });
        before.clear();
        for (const [uid, r] of now) before.set(uid, r);
    }
    assert.ok(walked > 1000, `${walked} steps`);
});

test('stones, sticks and bones lie on dry ground and never run over', () => {
    const s = run(new Simulation(settings()), 3000), { items } = s;
    const counts = [...items.counts].map(() => 0);
    for (let k = 0; k < items.count; k++) {
        const id = items.ids[k], x = items.x[id], y = items.y[id], z = items.z[id];
        counts[items.kind[id] & 15]++;
        const h = s.terrain.heightAt(x, y, z);
        assert.ok(h > -1e-3, 'on land');
        assert.ok(Math.abs(Math.hypot(x, y, z) - s.terrain.radius - h) < 2e-2, 'on the ground');
    }
    assert.deepEqual(counts, [...items.counts], 'the counts are right');
    assert.equal(new Set(items.ids.subarray(0, items.count)).size, items.count);
    assert.ok(counts[0] === 0 && counts.slice(1, 6).every((count) => count > 0 && count <= items.capacity / ITEMS.length), `${counts}`);
});

test('a tool helps only those who hold it and know what it is for', () => {
    const s = new Simulation(settings({ organisms: 0, plants: 0 })), at = lowland(s);
    s.release('design', at, 0.5, 1, 0, genome({ hands: 0.9, upright: 0.9, swimming: 0, armor: 0 }));
    s.release('design', at, 0.5, 1, 0, genome({ armor: 1, hands: 0, brain: 0 }));
    s.release('design', at, 0.5, 1, 0, genome({ roots: 0.9, height: 1, size: 0.9, swimming: 0, climbing: 0, attack: 0, armor: 0, fruit: 0, poison: 0 }));
    const [user, turtle, tree] = s.alive, inside = s as unknown as Record<'armorAgainst' | 'withinReach' | 'menace', (i: number, j?: number) => number>;
    const cases = [
        [Item.STONE, Use.CRACK, () => -inside.armorAgainst(user, turtle)],
        [Item.STICK, Use.REACH, () => inside.withinReach(user, tree)],
        [Item.BONE, Use.HIT, () => inside.menace(user)],
    ] as const;
    s.growth[tree] = 1;
    for (const [kind, use, benefit] of cases) {
        s.holding[user] = 0; s.knows[user] = 7;
        const bare = benefit();
        s.holding[user] = kind; s.knows[user] = 7 & ~use;
        assert.equal(benefit(), bare, 'holding is not enough');
        s.knows[user] = use;
        assert.ok(benefit() > bare * (bare < 0 ? 0.9 : 1.1), `${kind}: ${bare} -> ${benefit()}`);
    }
});

test('what a joined tool does follows from what it is made of', () => {
    const { STONE, STICK, BONE, COAL, COPPER } = Item, axe = join(STONE, STICK), strong = 2;
    assert.equal(axe, join(STICK, STONE), 'the order does not matter');
    // a handle makes an edge better, and a weight on a long arm hits harder
    assert.ok(EDGE[axe] > EDGE[STONE] && LENGTH[axe] >= LENGTH[STICK] && blow(axe, strong) > blow(STONE, strong) + blow(STICK, strong));
    // but the small can hardly swing it, a lump of coal at the end is of little use, and two sticks only get longer
    assert.ok(blow(axe, 0.3) < 0.5 * blow(axe, strong) && EDGE[join(STICK, COAL)] < 0.3 && LENGTH[join(STICK, STICK)] > 1.2 && EDGE[join(STICK, STICK)] < 0.1);
    // copper outlives its handle
    assert.equal(TOUGH[join(COPPER, STICK)], 1);
    assert.equal(remains(join(COPPER, STICK)), COPPER);
    assert.equal(remains(axe), 0);
    for (let a = 1; a <= RAW; a++) for (let b = 1; b <= RAW; b++) assert.ok(join(a, b) < 256 && Number.isFinite(blow(join(a, b), 1)) && TOUGH[join(a, b)] > 0);
    assert.ok(blow(BONE, strong) > blow(STONE, strong), 'a bone is a better club');
});

test('blows and fire change things, each in its own way', () => {
    const { STONE, STICK, FLAKE, ORE, COPPER, CLAY, POT } = Item;
    assert.equal(struck(STONE), FLAKE);
    assert.equal(struck(join(STONE, STICK)), join(FLAKE, STICK), 'the handle stays on');
    assert.ok(EDGE[FLAKE] > EDGE[STONE] && TOUGH[FLAKE] < TOUGH[STONE], 'sharper, but it does not last');
    assert.deepEqual([fired(ORE), fired(CLAY), fired(STONE), struck(CLAY)], [COPPER, POT, 0, 0]);

    const { s, i, hut } = household(50, ALL_SKILLS, CLAY), { structures: h } = s;
    s.memes[i * MEME_COUNT + M.storing] = 1;
    const before = h.room(hut);
    for (let t = 0; t < 900 && h.pots[hut] === 0; t++) { s.energy[i] = 0.9 * s.traits.maxEnergy[i]; s.step(); }
    assert.equal(s.potted, 1);
    assert.equal(h.pots[hut], 1);
    assert.ok(h.room(hut) > before);
});

test('teachers tell what they know, and a house teaches when they are gone', () => {
    const { s, i, hut } = household(0, 0);
    s.structures.traces[hut] = Skill.MINING;
    for (let t = 0; t < 3000 && s.knows[i] === 0; t++) { s.energy[i] = 0.9 * s.traits.maxEnergy[i]; s.growth[i] = 1; s.step(); }
    assert.ok((s.knows[i] & Skill.MINING) !== 0 && s.studied >= 1);
    // what somebody does at home leaves traces, and a new house has none
    const inside = s as unknown as { demonstrate(i: number, skill: number): void, oneOf(skills: number): number };
    inside.demonstrate(i, Skill.FIRE);
    assert.equal(s.structures.traces[hut], Skill.MINING | Skill.FIRE);
    s.structures.removeAt(0);
    assert.equal(s.structures.traces[s.structures.found(s.x[i], s.y[i], s.z[i], 0.1, 0.4, 0, 0)], 0);
    assert.equal(inside.oneOf(0), 0);
    const picked = new Set(Array.from({ length: 60 }, () => inside.oneOf(Skill.FIRE | Skill.STEAM)));
    assert.deepEqual([...picked].sort((a, b) => a - b), [Skill.FIRE, Skill.STEAM]);
});

test('who knows how joins what it holds with what it finds', () => {
    const tools = [0, Skill.JOINING].map((skill) => {
        const s = new Simulation(settings({ organisms: 0, plants: 0, disease: 0, volcanoes: 0 })), at = lowland(s);
        s.release('design', at, 0.4, 6, 0, genome({ hands: 0.9, upright: 0.8, brain: 0.05, diet: 0.9, swimming: 0, armor: 0, photosynthesis: 0, fertility: 0 }));
        for (const i of s.alive.subarray(0, 6)) {
            s.knows[i] = 7 | skill; s.holding[i] = Item.STONE; s.age[i] = 0;
            s.items.add(Item.STICK, s.x[i], s.y[i], s.z[i], 5000);
        }
        run(s, 200);
        return s;
    });
    assert.equal(tools[0].joined, 0);
    assert.ok(tools[1].joined > 0);
    assert.ok(Array.from(tools[1].holding).includes(join(Item.STONE, Item.STICK)));
});

test('clever hands pick things up, tricks are learned by watching, and nobody is born with them', () => {
    const learned = (shown: boolean, brain: number) => {
        const s = new Simulation(settings({ organisms: 0, plants: 0, disease: 0, volcanoes: 0 })), at = lowland(s);
        s.release('design', at, 0.4, 10, 0, genome({ hands: 0.9, brain, swimming: 0, armor: 0, diet: 0.1, fertility: 0 }));
        assert.ok(s.knows.every((known) => known === 0));
        const teacher = s.alive[0];
        for (let tick = 0; tick < 150; tick++) {
            if (shown) { s.holding[teacher] = Item.STICK; s.knows[teacher] = s.shows[teacher] = Use.REACH; s.usedAt[teacher] = s.tick; }
            s.step();
        }
        return s.lessons;
    };
    assert.equal(learned(false, 0.9), 0);
    assert.equal(learned(true, 0), 0, 'no brain, no lesson');
    assert.ok(learned(true, 0.9) > 0);

    const s = new Simulation(settings({ organisms: 0, plants: 0 })), at = lowland(s);
    s.release('design', at, 0.4, 5, 0, genome({ hands: 0.9, brain: 0.9, swimming: 0, armor: 0 }));
    for (const i of s.alive.subarray(0, 5)) s.items.add(Item.BONE, s.x[i], s.y[i], s.z[i], 5000);
    run(s, 60);
    const holder = [...s.alive.subarray(0, s.population)].find((i) => s.holding[i] > 0);
    assert.ok(holder !== undefined, 'somebody took one');
    // and it falls when its owner dies
    const kind = s.holding[holder], before = s.items.counts[kind];
    s.hp[holder] = 0;
    s.step();
    assert.ok(s.items.counts[kind] >= before, 'left behind');
});

test('memes spread by copying, only to those with a brain, and are not inherited', () => {
    const spread = (brain: number, seed = 1) => {
        const s = new Simulation(settings({ seed, organisms: 0, plants: 0, disease: 0, volcanoes: 0 })), at = lowland(s);
        s.release('design', at, 0.4, 20, 0, genome({ brain, photosynthesis: 0.9, diet: 0, swimming: 0, armor: 0, attack: 0, fear: 0, social: 0.9 }));
        assert.ok(s.memes.every((meme) => meme === -1), 'nobody is born with any');
        const teacher = s.alive[0];
        s.memes.fill(0.9, teacher * MEME_COUNT, (teacher + 1) * MEME_COUNT);
        run(s, 600);
        const signs = Array.from(s.alive.subarray(0, s.population)).filter((i) => i !== teacher).map((i) => s.memes[i * MEME_COUNT + M.sign]).filter((sign) => sign >= 0);
        return { signs, copied: s.copied };
    };
    assert.deepEqual(spread(0), { signs: [], copied: 0 });
    // somebody may found a people of its own before the teacher comes by, so look at a few worlds
    const worlds = Array.from({ length: 12 }, (_, k) => k + 1).map((seed) => spread(1, seed)), signs = worlds.flatMap((world) => world.signs), copied = worlds.reduce((sum, world) => sum + world.copied, 0);
    assert.ok(copied > 10 && signs.length > 5, `${copied} copied, ${signs.length} with a sign`);
    assert.ok(signs.filter((sign) => samePeople(sign, 0.9)).length > signs.length * 0.7, 'mostly the same people');
});

test('culture bends instinct as far as the brain allows, and friends share food without making any', () => {
    assert.equal(bend(0.2, -1, 1), 0.2, 'no meme, only instinct');
    assert.equal(bend(0.2, 1, 0), 0.2, 'no brain, only instinct');
    assert.ok(bend(0.2, 1, 1) > bend(0.2, 1, 0.4) && bend(0.2, 1, 0.4) > 0.2);
    assert.ok(samePeople(0.98, 0.02) && !samePeople(0.2, 0.5) && !samePeople(-1, -1));

    const share = (sharing: number) => {
        const s = new Simulation(settings({ organisms: 0, plants: 0, disease: 0, volcanoes: 0 })), at = lowland(s);
        s.release('design', at, 0.1, 6, 0, genome({ brain: 1, photosynthesis: 0, diet: 0.5, swimming: 0, armor: 0, attack: 0, social: 1, fear: 0 }));
        const everyone = Array.from(s.alive.subarray(0, s.population)), max = s.traits.maxEnergy[everyone[0]];
        everyone.forEach((i, k) => { s.growth[i] = 1; s.broodCooldown[i] = 1e6; s.energy[i] = max * (k < 3 ? 0.95 : 0.1); s.memes.fill(sharing, i * MEME_COUNT, (i + 1) * MEME_COUNT); });
        const total = () => everyone.reduce((sum, i) => sum + s.energy[i], 0), before = total();
        run(s, 40);
        assert.ok(total() <= before, 'no energy from nothing');
        return s.gifts;
    };
    assert.equal(share(0), 0);
    assert.ok(share(0.9) > 0);
});

/** A village of critters that know how to build, on a planet with trees. */
const village = (memes: Partial<Record<keyof typeof M, number>>, genes: Record<string, number> = {}, seed = 4) => {
    const s = new Simulation(settings({ seed, organisms: 0, disease: 0, volcanoes: 0 }));
    const culture = new Float32Array(MEME_COUNT).fill(-1);
    culture[M.sign] = 0.4;
    for (const name in memes) culture[M[name as keyof typeof M]] = memes[name as keyof typeof M]!;
    const design = genome({ hands: 0.8, upright: 0.7, brain: 0.8, diet: 0.1, armor: 0, attack: 0, climbing: 0.1, swimming: 0.1, photosynthesis: 0.05, aggression: 0.1, ...genes });
    return { s, release: (at: [number, number, number]) => s.release('design', at, 1.2, 40, 0, design, culture) };
};

test('a design can come with a culture, but not without a brain', () => {
    for (const [brain, expected] of [[0.8, 0.9], [0, -1]]) {
        const { s, release } = village({ building: 0.9 }, { brain });
        const before = s.population;
        release(lowland(s));
        for (const i of s.alive.subarray(before, s.population)) assert.ok(Math.abs(s.memes[i * MEME_COUNT + M.building] - expected) < 1e-6);
    }
});

test('builders put up huts and mend them, others do not, and empty huts fall apart', () => {
    const idle = village({});
    idle.release(lowland(idle.s));
    run(idle.s, 300);
    assert.equal(idle.s.structures.count, idle.s.structures.dens(), 'dens at most');

    const { s, release } = village({ building: 0.95, storing: 0.9 });
    release(lowland(s));
    let sheltered = 0;
    for (let t = 0; t < 2500; t++) {
        s.step();
        for (const i of s.alive.subarray(0, s.population)) if (s.shelter[i] > 0) sheltered++;
    }
    const { structures: huts } = s;
    assert.ok(huts.count > 2, `${huts.count} huts`);
    for (const id of huts.ids.subarray(0, huts.count)) {
        assert.ok(huts.wood[id] > 0 && huts.wood[id] <= MAX_WOOD && huts.store[id] >= 0 && huts.store[id] <= huts.room(id) + 40);
        const h = s.terrain.heightAt(huts.x[id], huts.y[id], huts.z[id]);
        assert.ok(h > -0.03 && Math.abs(Math.hypot(huts.x[id], huts.y[id], huts.z[id]) - s.terrain.radius - h) < 0.05, 'stands on the ground');
    }
    assert.ok(sheltered > 100, `at home for ${sheltered} ticks`);

    for (const i of s.alive.slice(0, s.population)) if (!s.traits.rooted[i]) s.hp[i] = 0;
    s.step();
    for (const id of huts.ids.subarray(0, huts.count)) huts.wood[id] = Math.min(huts.wood[id], 0.6);
    // the best built stand for twice as long as others
    run(s, 8000);
    assert.equal(huts.count, 0, 'ruins are gone');
});

test('those without hands dig holes and those with a stick make nests, whatever their brain', () => {
    for (const [genes, holding, den] of [[{ hands: 0, attack: 0.6 }, 0, 'burrow'], [{ hands: 0.8, attack: 0 }, Item.STICK, 'nest']] as const) {
        const { s, release } = village({}, { brain: 0, ...genes });
        release(lowland(s));
        const animals = () => Array.from(s.alive.subarray(0, s.population)).filter((i) => !s.traits.rooted[i]);
        const made = () => Array.from(s.structures.ids.subarray(0, s.structures.count), (id) => HOUSES[s.structures.kind[id]]);
        let slept = 0;
        for (let t = 0; t < 2000; t++) {
            for (const i of animals()) { if (holding > 0 && t < 300) s.holding[i] = holding; s.energy[i] = Math.max(s.energy[i], 0.6 * s.traits.maxEnergy[i]); }
            s.step();
            for (const i of animals()) if (s.shelter[i] > 0) slept++;
        }
        assert.ok(s.denned > 0 && made().includes(den), `${den}: ${made().join()}`);
        assert.ok(slept > 100, `${slept} ticks inside`);
        assert.equal(s.built, 0, 'and nobody builds a house without a brain');
    }
});

test('the better the heads that build it, the better the house, and a den is worse than either', () => {
    assert.ok(foresight(0.1) === 0 && foresight(0.3) > 0 && foresight(0.6) === 1);
    const { s, hut } = household(0, 0), h = s.structures;
    h.work[hut] = 0;
    const simple = h.comfort(hut), lasts = h.sturdy(hut);
    for (let k = 0; k < 20; k++) h.add(hut, true, 1);
    assert.ok(h.work[hut] > 0.5 && h.work[hut] <= 1);
    assert.ok(h.comfort(hut) > 1.5 * simple && h.sturdy(hut) > 1.3 * lasts);
    h.kind[hut] = HOUSES.indexOf('burrow'); h.work[hut] = 0;
    assert.ok(h.isDen(hut) && h.comfort(hut) < simple);
});

test('a good sleep lasts into the day, and wears off', () => {
    const { s, i, hut } = household(0, 0);
    s.rested[i] = 1;
    s.home[i] = -1; s.structures.removeAt(0);
    run(s, 300);
    assert.ok(s.rested[i] > 0.7 && s.rested[i] < 0.95, `${s.rested[i]}`);
    assert.equal(s.structures.uid[hut], 0);
});

test('a hut shelters its people, and drowns when the ground sinks', () => {
    const { s, release } = village({ building: 0.95 });
    const at = lowland(s);
    release(at);
    run(s, 1500);
    const count = s.structures.count, id = s.structures.ids[0], { x, y, z } = s.structures, length = Math.hypot(x[id], y[id], z[id]);
    assert.ok(count > 0);
    s.sculpt('lower', [x[id] / length, y[id] / length, z[id] / length], 1, 2);
    assert.ok(s.structures.count < count);
});

test('critters move earth without leaving cracks, and everybody stays on the ground', () => {
    const { s, release } = village({ building: 0.95, earthworks: 0.95 }), before = s.terrain.heights.slice();
    release(lowland(s));
    run(s, 2560);
    assert.ok(s.earth > 1, `moved ${s.earth}`);
    assert.ok(s.terrain.heights.some((h, v) => h !== before[v]));
    allOnGround(s);
    // vertices on the edges of the cube's faces exist more than once, so they must not move
    const { terrain } = s, side = terrain.resolution + 1;
    for (let v = 0; v < before.length; v++) {
        const a = v % side, b = Math.floor(v / side) % side;
        if (a === 0 || b === 0 || a === side - 1 || b === side - 1) assert.equal(terrain.heights[v], before[v]);
    }
});

test('what a people builds depends on what it believes in', () => {
    const cases = [
        [{}, 'tent'], [{ caution: 0.9 }, 'fort'], [{ sharing: 0.9 }, 'longhouse'], [{ storing: 0.9 }, 'granary'], [{ earthworks: 0.9 }, 'earthHouse'],
    ] as const;
    for (const [beliefs, house] of cases) {
        const memes = new Float32Array(MEME_COUNT).fill(-1);
        for (const [name, value] of Object.entries(beliefs)) memes[M[name as keyof typeof M]] = value;
        assert.equal(HOUSES[houseFor(memes, 0)], house);
    }
    // every kind is better than a tent at something
    for (const house of HOUSES.slice(1, DENS)) {
        const q = QUALITIES[house], tent = QUALITIES.tent;
        assert.ok(q.walls > tent.walls || q.comfort > tent.comfort || q.room > tent.room || q.lasts > tent.lasts, house);
    }
    // a few houses on one planet can be anybody's
    const kinds = [3, 4, 5].flatMap((seed) => {
        const { s, release } = village({ building: 0.95, caution: 0.95 }, {}, seed);
        release(lowland(s));
        run(s, 1000);
        return Array.from(s.structures.ids.subarray(0, s.structures.count), (id) => HOUSES[s.structures.kind[id]]).filter((kind) => HOUSES.indexOf(kind) < DENS);
    });
    assert.ok(kinds.length > 0 && kinds.filter((kind) => kind === 'fort').length > kinds.length / 2, kinds.join());
});

/** One critter at home in a finished house, with fuel at the hearth. */
const household = (fuel: number, skills: number, holding = 0, seed = 4) => {
    const s = new Simulation(settings({ seed, organisms: 0, plants: 0, disease: 0, volcanoes: 0 })), at = lowland(s), memes = new Float32Array(MEME_COUNT).fill(-1);
    memes[M.sign] = 0.4;
    memes[M.fire] = memes[M.mining] = 1;
    s.release('design', at, 0.1, 1, 0, genome({ hands: 0.8, upright: 0.7, brain: 0.8, diet: 0.1, armor: 0, swimming: 0, photosynthesis: 0, fertility: 0 }), memes);
    const i = s.alive[0], hut = s.structures.found(s.x[i], s.y[i], s.z[i], s.height[i], 0.4, 0, 0);
    s.structures.wood[hut] = MAX_WOOD;
    s.structures.stone[hut] = 8;
    s.structures.fuel[hut] = fuel;
    s.home[i] = hut; s.homeUid[i] = s.structures.uid[hut];
    s.knows[i] = skills; s.holding[i] = holding;
    s.age[i] = 0;
    return { s, i, hut };
};

test('fire needs fuel and somebody who knows how, and turns fuel into warmth and cooked food', () => {
    for (const [fuel, skills, burns] of [[50, Skill.FIRE, true], [0, Skill.FIRE, false], [50, 0, false]] as const) {
        const { s, i, hut } = household(fuel, skills), { structures: huts } = s;
        huts.store[hut] = 60;
        s.energy[i] = 0.3 * s.traits.maxEnergy[i];
        let lit = false, warm = 0;
        for (let t = 0; t < 200; t++) { s.step(); lit ||= huts.burning(hut, s.tick); warm = Math.max(warm, s.shelter[i]); }
        assert.equal(lit, burns);
        assert.equal(warm > 1, burns);
        assert.ok(burns ? huts.fuel[hut] < fuel : huts.fuel[hut] === fuel);
        assert.ok(huts.fuel[hut] >= 0 && huts.fuel[hut] <= MAX_FUEL);
    }
});

test('ore and fuel make copper, which does the work of a stone and a bone but not of a stick', () => {
    const { s, i, hut } = household(50, Skill.FIRE | Skill.SMELTING, Item.ORE);
    for (let t = 0; t < 400 && s.smelted === 0; t++) { s.energy[i] = 0.9 * s.traits.maxEnergy[i]; s.step(); }
    assert.equal(s.smelted, 1);
    assert.equal(s.holding[i], Item.COPPER);
    // practice saves fuel, but never more than 40 %
    assert.ok(s.structures.fuel[hut] <= 50 - 12 * 0.6);
    const inside = s as unknown as { gets(i: number, use: number): number };
    s.knows[i] = ALL_SKILLS;
    assert.ok(inside.gets(i, Use.CRACK) > 0.5 && inside.gets(i, Use.HIT) > 0.5 && inside.gets(i, Use.REACH) < 0.25);
});

test('miners dig coal and ore out of veins on land, which run out', () => {
    const { s, i } = household(20, Skill.FIRE | Skill.MINING, Item.STONE), { patchOf } = s as unknown as { patchOf: Int32Array };
    for (let p = 0, d = s.terrain.cellDirections; p < s.coal.length; p++) {
        const c = patchOf.indexOf(p) * 3;
        if (s.coal[p] + s.ore[p] > 0) assert.ok(s.terrain.heightAt(d[c], d[c + 1], d[c + 2]) > -0.3);
    }
    const here = patchOf[s.cell[i]];
    s.coal.fill(0); s.ore.fill(0);
    s.coal[here] = 3;
    for (let t = 0; t < 3000 && s.coal[here] >= 1; t++) {
        s.energy[i] = 0.9 * s.traits.maxEnergy[i];
        if (s.holding[i] !== Item.STONE) s.holding[i] = Item.STONE;
        for (const id of s.structures.ids.subarray(0, 1)) s.structures.fuel[id] = 20;
        s.step();
    }
    assert.ok(s.mined >= 2 && s.coal[here] < 1 && s.coal[here] >= 0, `${s.mined} dug, ${s.coal[here]} left`);
});

test('copper becomes a mill, which waters the land for as long as somebody lives there', () => {
    // on a planet where the house is not right at the beach
    const { s, i, hut } = household(20, ALL_SKILLS & ~Skill.STEAM, Item.COPPER, 2);
    s.memes[i * MEME_COUNT + M.industry] = 1;
    const alone = () => { s.energy[i] = 0.9 * s.traits.maxEnergy[i]; s.step(); };
    for (let t = 0; t < 600 && s.structures.machine[hut] === Machine.NONE; t++) alone();
    assert.equal(s.structures.machine[hut], Machine.MILL);
    assert.equal(s.holding[i], 0, 'the axe is used up');
    s.structures.wood[hut] = MAX_WOOD;
    for (let t = 0; t < 640; t++) { s.structures.usedAt[hut] = s.tick; alone(); }
    const wet = s.water.reduce((sum, water) => sum + water, 0);
    assert.ok(wet > 1 && s.water.every((water) => water >= 0 && water <= 1));
    s.structures.removeAt(0);
    run(s, 3000);
    assert.ok(s.water.reduce((sum, water) => sum + water, 0) < wet * 0.7, 'it dries up');
});

test('an engine burns coal to dig more, makes copper and smoke, and stands still when the ground is empty', () => {
    const { s, hut } = household(50, 0), { structures: huts } = s;
    huts.machine[hut] = Machine.ENGINE;
    s.coal.fill(5); s.ore.fill(5);
    const work = (ticks: number) => { for (let t = 0; t < ticks; t++) { huts.usedAt[hut] = s.tick; huts.wood[hut] = MAX_WOOD; s.step(); } };
    const left = () => s.coal.reduce((sum, c) => sum + c, 0) + s.ore.reduce((sum, c) => sum + c, 0), before = left();
    work(6400);
    assert.ok(s.mined > 5 && s.smelted > 0 && s.smog > 0 && s.smog <= 1);
    // a few lumps also come to light by themselves
    assert.ok(before - left() >= s.mined);
    assert.ok(huts.fuel[hut] >= 0 && huts.fuel[hut] <= MAX_FUEL);
    allOnGround(s);

    s.coal.fill(0);
    work(4000);
    assert.equal(huts.runs(hut, s.tick), huts.fuel[hut] > 0);
    huts.fuel[hut] = 0;
    assert.ok(!huts.runs(hut, s.tick));
});

test('smoke takes light from everybody', () => {
    const { s, i } = household(0, 0), inside = s as unknown as { sky(i: number): number };
    assert.equal(inside.sky(i), 1);
    s.smog = 1;
    assert.ok(inside.sky(i) < 0.6);
    run(s, 3000);
    assert.ok(s.smog < 0.9, 'it clears');
});

test('peoples remember who hurt them, and forget again', () => {
    const feuds = new Feuds();
    feuds.stir(0.1, 0.6, 0.5);
    assert.ok(feuds.between(0.1, 0.6) >= WAR);
    assert.equal(feuds.between(0.6, 0.1), 0);
    // nobody hates their own, nor those without a sign
    feuds.stir(0.1, 0.12, 1);
    assert.equal(feuds.between(0.1, 0.12), 0);
    assert.equal(feuds.between(0.1, -1), 0);
    const heads = new Array(PEOPLES).fill(0);
    assert.deepEqual(feuds.wars(heads), []);
    heads.fill(5);
    assert.deepEqual(feuds.wars(heads), [[1, 7]]);
    for (let k = 0; k < 100; k++) feuds.fade();
    assert.deepEqual(feuds.wars(heads), []);
});

/** Two peoples of plant eaters next to each other, with a hut each. The first are the raiders. */
const neighbours = (customs: Record<string, number>, skills = 0, seed = 4) => {
    const s = new Simulation(settings({ seed, organisms: 0, plants: 0, disease: 0, volcanoes: 0 })), at = lowland(s), length = Math.hypot(...at);
    const genes = genome({ brain: 0.9, diet: 0.1, armor: 0.2, swimming: 0, photosynthesis: 0, fertility: 0, aggression: 0.2, fear: 0.3 });
    const huts = [0.2, 0.7].map((sign, side) => {
        const place = at.map((v, k) => v / length * s.terrain.radius + (k === 0 ? side * 0.9 : 0)) as [number, number, number];
        const memes = new Float32Array(MEME_COUNT).fill(-1);
        memes[M.sign] = sign;
        // no family either
        genes[G.red] = side;
        if (side === 0) for (const [name, value] of Object.entries(customs)) memes[M[name as keyof typeof M]] = value;
        const before = s.population;
        s.release('design', place, 0.3, 8, 0, genes, memes);
        const i = s.alive[before], hut = s.structures.found(s.x[i], s.y[i], s.z[i], 0.1, sign, 0, 0);
        s.structures.wood[hut] = MAX_WOOD;
        for (let k = before; k < s.population; k++) { s.knows[s.alive[k]] = skills; s.age[s.alive[k]] = 0; }
        return hut;
    });
    const live = (ticks: number, done = () => false) => {
        for (let t = 0; t < ticks && !done(); t++) {
            // nobody goes hungry, so whatever they do is not about food, and nobody rich enough to have young
            for (const i of s.alive.subarray(0, s.population)) s.energy[i] = 0.7 * s.traits.maxEnergy[i];
            s.step();
        }
    };
    return { s, huts, live };
};

test('two peoples live in peace until there is a reason, and then fight', () => {
    // the fierce think that strangers at their door are reason enough
    const border = neighbours({ fierceness: 1 });
    border.live(900);
    assert.ok(border.s.fallen > 0);
    // who falls in so small a war is luck, so there are a few of them
    let calm = 0, fallen = 0, killed = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
        const peace = neighbours({}, 0, seed), war = neighbours({}, 0, seed);
        peace.live(900);
        war.s.feuds.values.fill(1);
        war.live(1800);
        calm += peace.s.fallen;
        fallen += war.s.fallen;
        killed += war.s.deaths[2];
    }
    // somebody hot-headed is always around
    assert.ok(calm < 4 && fallen > 2 * calm + 6, `${calm} fell in peace, ${fallen} in the war`);
    assert.ok(fallen > 0.8 * killed);
});

test('traders swap what both houses have too much of, and take to it', () => {
    const { s, huts: [ours, theirs], live } = neighbours({ trading: 1 }), h = s.structures;
    h.pots[ours] = 4; h.stone[ours] = 0;
    h.pots[theirs] = 0; h.stone[theirs] = 9;
    live(6000, () => s.trades > 0 && h.stone[ours] > 0 && h.pots[theirs] > 0);
    assert.ok(s.trades > 0, 'a bargain');
    assert.ok(h.pots[theirs] > 0 && h.stone[ours] > 0, 'both sides got something');
    assert.ok(h.pots[ours] + h.pots[theirs] <= 4 && h.stone[ours] + h.stone[theirs] <= 9, 'nothing comes out of nowhere');
    const { practice } = s;
    assert.ok(practice.some((value, k) => k % CRAFT_COUNT === Craft.TRADE && value > 0.2), 'and somebody got better at it');
});

test('a price falls with what a house has, and nobody buys what is as dear at home', () => {
    const { s, huts: [a, b] } = neighbours({}), h = s.structures;
    for (const id of [a, b]) { h.store[id] = h.fuel[id] = h.stone[id] = h.pots[id] = 0; h.wood[id] = 3; h.shelf.fill(0, id * 16, id * 16 + 16); }
    assert.equal(offer(h, a, b, 6).count, 0);
    const dear = price(h, a, Item.POT);
    put(h, a, Item.POT, 4);
    assert.ok(price(h, a, Item.POT) < dear);
    assert.deepEqual([offer(h, a, b, 6).good, offer(h, a, b, 2).count, offer(h, b, a, 6).count], [Item.POT, 2, 0]);
    assert.ok(offer(h, a, b, 6, price(h, a, Item.POT) * 1.5).count <= 1, 'no more than the other side pays for');
    assert.equal(space(h, a, Item.POT), 0);
});

test('practice makes masters, who pass a part of it on', () => {
    const practice = new Float32Array(CRAFT_COUNT * 2);
    for (let k = 0; k < 10; k++) exercise(practice, 0, Craft.DIG);
    assert.ok(practice[Craft.DIG] > 0.8 && practice[Craft.DIG] < 1);
    const master = practice[Craft.DIG];
    for (let k = 0; k < 20; k++) apprentice(practice, 0, CRAFT_COUNT);
    assert.ok(practice[CRAFT_COUNT + Craft.DIG] > 0.5 && practice[CRAFT_COUNT + Craft.DIG] < master, 'but not all of it');
    for (let k = 0; k < 20; k++) exercise(practice, 0, Craft.HANDS);
    assert.ok(practice[Craft.DIG] < 0.5 * master, 'who does something else forgets');
});

test('hands make baskets and cloaks, which are worn, and two metals make bronze', () => {
    assert.deepEqual([worked(Item.FIBRE), worked(Item.HIDE), worked(Item.STONE)], [Item.BASKET, Item.CLOAK, 0]);
    assert.equal(fired(join(Item.COPPER, Item.ORE)), Item.BRONZE);
    assert.ok(EDGE[Item.BRONZE] > EDGE[Item.COPPER] && TOUGH[Item.BRONZE] > TOUGH[Item.COPPER]);
    const { s, i } = household(0, Skill.WEAVING, Item.HIDE);
    for (let t = 0; t < 3000 && s.wears[i] === 0; t++) {
        s.energy[i] = 0.9 * s.traits.maxEnergy[i];
        if (s.holding[i] === 0) s.holding[i] = Item.HIDE;
        s.step();
    }
    assert.equal(s.wears[i], Item.CLOAK);
    assert.ok(s.woven > 0 && s.practice[i * CRAFT_COUNT + Craft.HANDS] > 0);
});

test('raiders carry home what others have in store, and are hated for it', () => {
    const { s, huts: [ours, theirs], live } = neighbours({ raiding: 1 });
    s.structures.store[theirs] = 80;
    live(3000, () => s.structures.store[ours] > 0);
    assert.ok(s.raids > 0 && s.structures.store[ours] > 0, `${s.raids} raids`);
    assert.ok(s.structures.store[theirs] < 80);
    assert.ok(s.feuds.between(0.7, 0.2) > 0);
    assert.equal(s.razed, 0, 'nobody burns the house of those they have nothing against');
});

test('raiders without food to find take the fuel, and burn the houses of their enemies', () => {
    const { s, huts: [, theirs] } = neighbours({ raiding: 1, fierceness: 1 }, Skill.FIRE), inside = s as unknown as { plunder(i: number, hunger: number, party: number): number, raidUid: Int32Array };
    const i = s.alive[0], { structures: huts } = s, uid = huts.uid[theirs];
    s.traits.grasp[i] = 1;
    const visit = () => {
        s.x[i] = huts.x[theirs]; s.y[i] = huts.y[theirs]; s.z[i] = huts.z[theirs];
        s.raid[i] = theirs; inside.raidUid[i] = uid; s.loot[i] = s.holding[i] = 0;
        inside.plunder(i, 0.3, -1);
    };
    huts.fuel[theirs] = 80;
    for (let t = 0; t < 5 && s.raids === 0; t++) visit();
    assert.equal(s.holding[i], Item.COAL);
    assert.equal(huts.fuel[theirs], 50);
    assert.equal(s.razed, 0, 'no war yet');
    s.feuds.values.fill(1);
    for (let t = 0; t < 50 && s.razed === 0; t++) { huts.store[theirs] = 40; visit(); }
    assert.equal(s.razed, 1);
    assert.equal(huts.uid[theirs], 0);
});

test('filth gathers where many live, is washed away, and keeps families small', () => {
    const crowd = (count: number, dirt: number) => {
        const s = new Simulation(settings({ seed: 4, organisms: 0, plants: 0, disease: 0, volcanoes: 0 })), at = lowland(s);
        s.release('design', at, 0.3, count, 0, genome({ diet: 0.1, armor: 0, swimming: 0, photosynthesis: 0, brain: 0 }));
        for (let t = 0; t < 700; t++) {
            if (dirt > 0) s.filth.fill(dirt);
            for (const i of s.alive.subarray(0, s.population)) if (!s.traits.rooted[i]) s.energy[i] = 0.9 * s.traits.maxEnergy[i];
            s.step();
        }
        return s;
    };
    const total = (s: Simulation) => s.filth.reduce((sum, f) => sum + f, 0);
    const few = crowd(5, 0), clean = crowd(20, 0);
    assert.ok(total(clean) > total(few) && total(few) > 0);
    assert.ok(crowd(20, 3).births < clean.births * 0.8, 'fewer young in the dirt');
    // when they are gone it goes too
    const s = new Simulation(settings({ organisms: 0, plants: 0, volcanoes: 0 }));
    s.filth.fill(1);
    run(s, 3000);
    assert.ok(s.filth.every((f) => f >= 0 && f < 0.3));
});

test('planters carry seeds home, and good crops win', () => {
    const { s, huts: [home], live } = neighbours({ planting: 1 }), inside = s as unknown as { seeds: Float32Array, carried: Int16Array, seedWorth: Float32Array };
    const seed = genome({ roots: 0.9, photosynthesis: 0.8, fruit: 0.8 }), i = s.alive[0], { structures: h } = s;
    inside.seeds.set(seed, i * GENE_COUNT);
    inside.carried[i] = 30;
    s.home[i] = home;
    s.homeUid[i] = h.uid[home];
    live(1500, () => s.planted > 0);
    assert.equal(s.fields, 1);
    const plant = Array.from(s.alive.subarray(0, s.population)).find((j) => s.traits.rooted[j] === 1)!;
    assert.ok(Math.hypot(s.x[plant] - h.x[home], s.y[plant] - h.y[home], s.z[plant] - h.z[home]) < 1.05);
});

test('herders live off the milk of others and leave them alive', () => {
    const [herders, others] = [1, -1].map((habit) => {
        const { s } = neighbours({ herding: habit });
        const all = Array.from(s.alive.subarray(0, s.population)), mine = all.filter((i) => s.genes[i * GENE_COUNT + G.red] === 0);
        for (let t = 0; t < 300; t++) {
            for (const i of all) s.energy[i] = (mine.includes(i) ? 0.4 : 0.9) * s.traits.maxEnergy[i];
            s.step();
        }
        return s;
    });
    assert.equal(others.milked, 0);
    assert.ok(herders.milked > 10, `${herders.milked}`);
    assert.equal(herders.deaths[2], 0);
});

test('the cleanly sweep the ground around them', () => {
    const [clean, dirty] = [1, -1].map((habit) => {
        const { s, live } = neighbours({ cleanliness: habit });
        s.filth.fill(1);
        const i = s.alive[0];
        live(200);
        return s.filth[s.patchOf[s.cell[i]]];
    });
    assert.ok(clean < dirty, `${clean} against ${dirty}`);
});

test('the sun gives an area only so much, however many leaves there are, and the setting decides how much', () => {
    const left = (sunlight: number, count: number) => {
        const s = new Simulation(settings({ organisms: 0, plants: 0, disease: 0, volcanoes: 0, sunlight }));
        s.release('design', lowland(s), 1.5, count, 0, genome({ roots: 0.8, photosynthesis: 0.8, lifespan: 0.6, height: 0.1, immunity: 0.3, diet: 0,
            swimming: 0, climbing: 0.05, attack: 0, armor: 0, poison: 0, fruit: 0, speed: 0, vision: 0 }));
        for (const i of s.alive.subarray(0, s.population)) { s.growth[i] = 1; s.hp[i] = s.traits.maxHp[i]; s.traits.lifespan[i] = 1e6; s.broodCooldown[i] = 1e6; }
        return run(s, 3000).population;
    };
    const few = left(1, 20), many = left(1, 400), bright = left(3, 400);
    assert.ok(few / 20 > 4 * many / 400, `${few} of 20 and ${many} of 400 had enough`);
    assert.ok(bright > many * 1.3, `${bright} under a strong sun, ${many} under ours`);
});

test('a plant is worth what it cost to grow, so a small one is a small meal', () => {
    const meal = (size: number) => {
        const s = new Simulation(settings({ organisms: 0, plants: 0, disease: 0, volcanoes: 0 })), at = lowland(s), t = s.traits;
        s.release('design', at, 0.1, 1, 0, genome({ roots: 0.9, size, height: 0.1, poison: 0, armor: 0, fruit: 0, swimming: 0, photosynthesis: 0.5, attack: 0, diet: 0 }));
        const plant = s.alive[0];
        s.growth[plant] = 1; s.hp[plant] = t.maxHp[plant]; t.photoGain[plant] = 0; t.litter[plant] = 0; t.lifespan[plant] = 1e6;
        s.release('plantEaters', at, 0.4, 10);
        const eaters = Array.from(s.alive.subarray(1, s.population));
        let eaten = 0;
        for (let k = 0; k < 900; k++) {
            for (const i of eaters) { s.energy[i] = t.maxEnergy[i] * 0.3; s.hp[i] = t.maxHp[i]; t.vision[i] = 1; t.plantGain[i] = 1; t.lifespan[i] = 1e6; }
            s.step();
        }
        for (const i of eaters) eaten += s.eaten[i * 3 + 1];
        // it can turn its reserves into new leaves
        return { eaten, mass: t.mass[plant], worth: 50 * t.mass[plant] + t.maxEnergy[plant] };
    };
    const small = meal(0.05), large = meal(0.95);
    assert.ok(small.eaten > 0 && large.eaten > small.eaten * 2, `${small.eaten} from ${small.mass}, ${large.eaten} from ${large.mass}`);
    assert.ok(small.eaten <= small.worth, `no more than went into it: ${small.eaten}`);
});

test('reserves and thrift are genes that anybody can have, whatever it eats, and both have a price', () => {
    for (const diet of [0, 1]) for (const roots of [0.1, 0.9]) {
        const of = (genes: Record<string, number>) => express(genome({ diet, roots, ...genes }));
        const lean = of({ fat: 0.1 }), fat = of({ fat: 0.9 }), lavish = of({ thrift: 0.1 }), thrifty = of({ thrift: 0.9 });
        assert.ok(fat.maxEnergy > lean.maxEnergy * 1.8 && thrifty.upkeep < lavish.upkeep * 0.75);
        assert.ok(roots > ROOTED ? fat.photoGain < lean.photoGain : fat.walkSpeed < lean.walkSpeed);
        assert.ok(thrifty.appetite < lavish.appetite);
    }
    // what somebody eats changes neither
    assert.equal(express(genome({ diet: 0 })).maxEnergy, express(genome({ diet: 1 })).maxEnergy);
    assert.equal(express(genome({ diet: 0 })).upkeep, express(genome({ diet: 1 })).upkeep);
});

test('energy only comes from the sun: without it, what all bodies and stores hold together never grows', () => {
    const s = new Simulation(settings({ seed: 5, organisms: 1500, plants: 3000, sunlight: 0, volcanoes: 0 }));
    run(s, 130);
    const total = () => {
        let sum = 0;
        for (const i of s.alive.subarray(0, s.population)) sum += s.energyIn(i) + s.loot[i];
        for (const id of s.dead.subarray(0, s.corpses)) sum += s.meat[id - s.capacity];
        for (const id of s.structures.ids.subarray(0, s.structures.count)) sum += s.structures.store[id];
        return sum;
    };
    const first = total(), births = s.births;
    for (let t = 0, before = first; t < 1500; t++) {
        // mushrooms live off what is left over, which is not counted here
        s.litter.fill(0);
        // what living costs would hide a leak
        s.traits.upkeep.fill(0);
        s.step();
        const now = total();
        assert.ok(now <= before + 1e-4 * first, `tick ${t}: ${before} became ${now}`);
        before = now;
    }
    assert.ok(s.births > births + 20, `${s.births - births} born meanwhile`);
});

test('a body holds what it took to grow it, and the young get no more than their parents give', () => {
    for (const roots of [0.1, 0.9]) {
        const s = new Simulation(settings({ organisms: 0, plants: 0, disease: 0, volcanoes: 0, sunlight: 0 })), t = s.traits;
        s.release('design', lowland(s), 0.1, 1, 0, genome({ roots, swimming: 0, fertility: 0.5, brain: 0, hands: 0, fruit: 0, diet: 0 }));
        run(s, 130);
        const one = s.alive[0];
        // as a child: whatever it grows comes out of its reserves
        s.growth[one] = 0.3; s.hp[one] = t.maxHp[one] * (roots > ROOTED ? 0.09 : 0.3);
        for (let k = 0; k < 3000 && s.population === 1; k++) {
            t.upkeep[one] = 0; t.lifespan[one] = 1e6;
            s.energy[one] = t.maxEnergy[one] * (s.growth[one] < 1 ? 0.6 : 1);
            const before = s.energyIn(one);
            s.step();
            let after = 0;
            for (const i of s.alive.subarray(0, s.population)) after += s.energyIn(i);
            assert.ok(after <= before * 1.0001, `${roots > ROOTED ? 'plant' : 'animal'} at size ${s.growth[one]}, ${s.population} alive: ${before} became ${after}`);
        }
        assert.ok(s.growth[one] === 1 && s.population > 1, `grew to ${s.growth[one]}, ${s.population} alive`);
    }
});

test('a house takes up ground: nothing sprouts in it, and what grows there has to be cleared first', () => {
    const { s, i, hut } = household(0, 0), { structures: huts } = s, { size } = QUALITIES[HOUSES[huts.kind[hut]]];
    const from = (j: number) => Math.hypot(s.x[j] - huts.x[hut], s.y[j] - huts.y[hut], s.z[j] - huts.z[hut]);
    const plants = () => Array.from(s.alive.subarray(0, s.population)).filter((j) => s.traits.rooted[j] === 1 && s.hp[j] > 0);
    const covers = huts.covers;
    const within = (solid: boolean) => {
        huts.covers = solid ? covers : () => false;
        for (const j of plants()) s.hp[j] = 0;
        const r = Math.hypot(huts.x[hut], huts.y[hut], huts.z[hut]);
        s.release('plants', [huts.x[hut] / r, huts.y[hut] / r, huts.z[hut] / r], 0.9, 80);
        for (let t = 0; t < 600; t++) { s.energy[i] = s.traits.maxEnergy[i]; s.step(); }
        return plants().filter((j) => from(j) < size).length;
    };
    assert.ok(within(false) > 0, 'they would grow there otherwise');
    assert.equal(within(true), 0);
    assert.ok(plants().length > 5, `${plants().length} plants`);

    // the ground next to it: somebody fit clears it with much effort, and a tired one cannot
    const clear = (s as unknown as { clear(i: number, x: number, y: number, z: number, kind: number): boolean }).clear.bind(s);
    const j = plants().sort((a, b) => from(a) - from(b))[0], at = [s.x[j], s.y[j], s.z[j]] as const;
    s.energy[i] = 0.01;
    assert.equal(clear(i, ...at, 0), false);
    assert.ok(s.hp[j] > 0);
    const before = s.energy[i] = 1e4;
    assert.equal(clear(i, ...at, 0), true);
    assert.equal(s.hp[j], 0);
    assert.ok(s.energy[i] < before);
});
