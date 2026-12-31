import { BODY_SHAPE, writeBody } from './body.ts';
import { FIRST_MARKER, G, GENE_COUNT, SAFE_LAND, SAFE_SWIM, express, founderGenes, inherit, randomGenes } from './genes.ts';
import type { TraitName, Traits } from './genes.ts';
import { Grid } from './grid.ts';
import { Random } from './random.ts';
import { Terrain } from './terrain.ts';
import type { Brush, Vec3 } from './terrain.ts';
import type { Release } from './genes.ts';
import type { TerrainSettings } from './terrain.ts';
import { BLAST, BURNING, Disasters } from './disasters.ts';

export interface SimulationSettings extends TerrainSettings {
    organisms: number;
    /** Births stop at this population. */
    maxPopulation: number;
    gravity: number;
    /** How often diseases break out. 0 turns them off. */
    disease: number;
    /** How often volcanoes erupt. 0 turns them off. */
    volcanoes: number;
}

export const DEFAULT_SETTINGS: SimulationSettings = {
    seed: 1,
    organisms: 5000,
    maxPopulation: 20000,
    radius: 16,
    water: 0.5,
    mountains: 1,
    gravity: 1,
    disease: 1,
    volcanoes: 1,
};

export const TICKS_PER_SECOND = 30;
export const DAY_LENGTH = 3000;

/** Critters look around and decide every few ticks, in turns. They move and act every tick. */
const THINK_INTERVAL = 4;
/** Neighbours considered per decision. Keeps dense crowds from getting quadratic. */
const MAX_NEIGHBOURS = 48;
const GRID_CELL = 0.8;
/** Vegetation is regrown in this many slices, one per tick. */
const VEG_SLICES = 60;

// Energy economy, per tick unless noted
const UPKEEP = 0.045;
const MOVE_COST = 0.03;
const PHOTO_INCOME = 1.3;
const SHADE = 120;             // how much crowding cuts sunlight
const SHADE_RANGE = 0.6;
const GRAZE_RATE = 0.55;
const PLANT_ENERGY = 240;      // per unit of area at full growth
const REGROWTH = 0.0014;       // share of standing crop
const FEED_RATE = 2.2;
const MEAT_PER_MASS = 60;
const CORPSE_DECAY = 0.0012;

// Disease. Strains fit the family they come from, so a species that takes over is an easy target.
const CONTAGION_RANGE = 0.4;
const CONTAGION = 0.12;        // chance per look at a sick relative
const STRANGER_CONTAGION = 0.25; // relative to family
const OUTBREAK = 1e-7;         // chance per look and per neighbour that a new disease starts
const SICK_TICKS = 260;
const SICK_DAMAGE = 0.2;
/** Heat left in lava after each tick. */
const COOLING = 0.9965;
const RECOVERED_TICKS = 1500;  // protected after getting well

/** Critters whose colors differ less than this are one species. */
export const KIN_DISTANCE_SQ = 0.16 ** 2;
const ATTACK_COOLDOWN = 12;
const ALARM_TICKS = 45;
const EFFECT_TICKS = 10;

export const Activity = { REST: 0, WANDER: 1, GRAZE: 2, HUNT: 3, FEED: 4, FLEE: 5, FIGHT: 6 } as const;
export const Effect = { NONE: 0, ATTACK: 1, HURT: 2, BIRTH: 3 } as const;
export const CAUSES = ['hunger', 'age', 'killed', 'drowned', 'driedOut', 'disease', 'burned', 'meteorite'] as const;
const Cause = { HUNGER: 0, AGE: 1, KILLED: 2, DROWNED: 3, DRIED: 4, DISEASE: 5, BURNED: 6, METEORITE: 7 } as const;

type TraitArrays = Record<TraitName, Float32Array>;

/**
 * The whole ecosystem. Knows nothing about rendering or the DOM: it runs in a worker, and in Node for tests.
 *
 * State is one flat array per property. Critters use ids [0, capacity) and corpses
 * [capacity, 2 * capacity), so both share the position arrays and the neighbour grid.
 */
export class Simulation {
    readonly settings: SimulationSettings;
    readonly terrain: Terrain;
    readonly capacity: number;
    readonly random: Random;
    readonly disasters: Disasters;

    tick = 0;
    population = 0;
    corpses = 0;
    births = 0;
    readonly deaths = new Int32Array(CAUSES.length);

    // live ids, critters and corpses separately
    readonly alive: Int32Array;
    readonly dead: Int32Array;

    // critters and corpses
    readonly x: Float32Array;
    readonly y: Float32Array;
    readonly z: Float32Array;

    // critters
    readonly genes: Float32Array;
    readonly traits: TraitArrays;
    readonly uid: Int32Array;
    readonly hx: Float32Array;
    readonly hy: Float32Array;
    readonly hz: Float32Array;
    readonly energy: Float32Array;
    readonly hp: Float32Array;
    readonly age: Float32Array;
    /** Current size as a share of adult size. */
    readonly growth: Float32Array;
    /** Lifetime energy by source, three per critter: sun, plants, meat. */
    readonly eaten: Float32Array;
    readonly inWater: Uint8Array;
    /** Above 0: ticks of illness left. Below 0: ticks of protection left. */
    readonly sick: Int16Array;
    readonly activity: Uint8Array;
    readonly effect: Uint8Array;
    readonly generation: Int32Array;
    private readonly effectTime: Uint8Array;
    private readonly height: Float32Array;
    private readonly cell: Int32Array;     // terrain cell it stands on
    private readonly strength: Float32Array;
    private readonly throttle: Float32Array;
    private readonly wx: Float32Array; // where it wants to go
    private readonly wy: Float32Array;
    private readonly wz: Float32Array;
    private readonly target: Int32Array;
    private readonly targetUid: Int32Array;
    private readonly cooldown: Float32Array;
    private readonly broodCooldown: Float32Array;
    private readonly alarm: Uint8Array;
    private readonly kin: Uint8Array;
    private readonly shade: Float32Array;
    private readonly mate: Int32Array;

    // corpses, indexed by id - capacity
    readonly meat: Float32Array;
    /** Meat it had at first. */
    readonly corpseMeat: Float32Array;
    readonly corpseRadius: Float32Array;
    readonly corpseColor: Float32Array;
    /** What it looked like when it died, see body.ts. */
    readonly corpseBody: Float32Array;

    readonly vegetation: Float32Array;
    private readonly cellEnergy: number;

    private readonly freeCritters: Int32Array;
    private readonly freeCorpses: Int32Array;
    private readonly grid: Grid;
    private readonly gridIds: Int32Array;
    private nextUid = 1;
    private sunX = 1;
    private sunZ = 0;

    constructor(settings: SimulationSettings) {
        this.settings = settings;
        this.terrain = new Terrain(settings);
        this.random = new Random(settings.seed + 7);

        const n = this.capacity = Math.max(1, settings.maxPopulation, settings.organisms);
        const f = (size = n) => new Float32Array(size);
        this.alive = new Int32Array(n);
        this.dead = new Int32Array(n);
        this.x = f(2 * n); this.y = f(2 * n); this.z = f(2 * n);
        this.genes = f(n * GENE_COUNT);
        this.traits = Object.fromEntries(
            Object.keys(express(new Float32Array(GENE_COUNT).fill(0.5))).map((name) => [name, f()])
        ) as TraitArrays;
        this.uid = new Int32Array(2 * n);
        this.cell = new Int32Array(n);
        this.strength = f();
        this.hx = f(); this.hy = f(); this.hz = f();
        this.wx = f(); this.wy = f(); this.wz = f();
        this.energy = f(); this.hp = f(); this.age = f(); this.growth = f();
        this.height = f(); this.throttle = f(); this.shade = f();
        this.cooldown = f(); this.broodCooldown = f();
        this.eaten = f(3 * n);
        this.inWater = new Uint8Array(n);
        this.sick = new Int16Array(n);
        this.activity = new Uint8Array(n);
        this.effect = new Uint8Array(n);
        this.effectTime = new Uint8Array(n);
        this.alarm = new Uint8Array(n);
        this.kin = new Uint8Array(n);
        this.generation = new Int32Array(n);
        this.target = new Int32Array(n).fill(-1);
        this.targetUid = new Int32Array(n);
        this.mate = new Int32Array(n).fill(-1);
        this.meat = f(); this.corpseMeat = f(); this.corpseRadius = f(); this.corpseColor = f(n * 3); this.corpseBody = f(n * BODY_SHAPE);
        this.freeCritters = Int32Array.from({ length: n }, (_, i) => n - 1 - i);
        this.freeCorpses = Int32Array.from({ length: n }, (_, i) => 2 * n - 1 - i);

        this.grid = new Grid(settings.radius + this.terrain.ceiling + 0.1, GRID_CELL, 2 * n);
        this.gridIds = new Int32Array(2 * n);

        const { capacity, resolution } = this.terrain;
        this.vegetation = capacity.map((c) => c * 0.7);
        this.cellEnergy = PLANT_ENERGY * 4 * Math.PI * settings.radius ** 2 / (6 * resolution ** 2);

        this.disasters = new Disasters(this.terrain, new Random(settings.seed + 13), settings.volcanoes);
        this.populate();
    }

    private populate(): void {
        for (let k = 0; k < this.settings.organisms; k++) {
            const i = this.freeCritters[this.capacity - 1 - this.population];
            randomGenes(this.random, this.genes, i * GENE_COUNT);
            const swim = express(this.genes, i * GENE_COUNT).swim;
            // give founders a fair start: look a few times for a spot where they can live
            let x = 0, y = 0, z = 1;
            for (let attempt = 0; attempt < 12; attempt++) {
                y = this.random.signed();
                const angle = this.random.next() * Math.PI * 2, ring = Math.sqrt(1 - y * y);
                x = ring * Math.cos(angle); z = ring * Math.sin(angle);
                const h = this.terrain.heightAt(x, y, z);
                if (h < 0 ? swim >= SAFE_SWIM : swim <= SAFE_LAND) break;
            }
            this.spawn(i, x, y, z, 1, 0.6);
            // stagger ages, or the founders would all die of old age together
            this.age[i] = this.random.next() * 0.5 * this.traits.lifespan[i];
        }
    }

    /**
     * Releases up to `count` critters around a place, a direction of length 1. All but `mixed` are one family,
     * which suits the place: swimmers in water, walkers on land. `parent` is the uid to make copies of.
     * Returns how many there was room for.
     */
    release(kind: Release, at: Vec3, size: number, count: number, parent = 0): number {
        const { random, terrain, genes } = this, limit = Math.min(this.capacity, this.settings.maxPopulation);
        const original = kind === 'copies' ? this.uid.subarray(0, this.capacity).indexOf(parent) : -1;
        if (kind === 'copies' && (parent <= 0 || original < 0)) return 0;
        const wet = terrain.heightAt(...at) < 0;
        let first = original, released = 0;
        for (; released < count && this.population < limit; released++) {
            const i = this.freeCritters[this.capacity - 1 - this.population], g = i * GENE_COUNT;
            if (first >= 0) inherit(random, genes, first * GENE_COUNT, -1, g);
            else founderGenes(random, genes, g, kind, wet);
            if (kind !== 'mixed' && first < 0) first = i;

            // near the shore, look for a spot on the right side of it
            let x = at[0], y = at[1], z = at[2];
            const spread = size * 0.7 / terrain.radius;
            for (let attempt = 0; attempt < 12; attempt++) {
                x = at[0] + random.signed() * spread; y = at[1] + random.signed() * spread; z = at[2] + random.signed() * spread;
                if (original >= 0 || terrain.heightAt(x, y, z) < 0 === wet) break;
            }
            this.spawn(i, x, y, z, 1, 0.6);
            this.age[i] = random.next() * 0.3 * this.traits.lifespan[i];
        }
        return released;
    }

    /** Brings slot i to life. Its genes must already be written. (x, y, z) is any vector towards its place. */
    private spawn(i: number, x: number, y: number, z: number, growth: number, energyShare: number): void {
        const traits: Traits = express(this.genes, i * GENE_COUNT);
        for (const name in traits) this.traits[name as TraitName][i] = traits[name as TraitName];

        this.alive[this.population++] = i;
        this.uid[i] = this.nextUid++;
        this.growth[i] = growth;
        this.energy[i] = energyShare * traits.maxEnergy;
        this.hp[i] = traits.maxHp * growth;
        this.age[i] = 0;
        this.cooldown[i] = 0;
        this.broodCooldown[i] = 0;
        this.alarm[i] = this.kin[i] = this.effect[i] = this.effectTime[i] = 0;
        this.shade[i] = 0;
        this.sick[i] = 0;
        this.throttle[i] = 0.4;
        this.activity[i] = Activity.WANDER;
        this.target[i] = this.mate[i] = -1;
        this.generation[i] = 0;
        this.hx[i] = this.random.signed();
        this.hy[i] = this.random.signed();
        this.hz[i] = this.random.signed();
        this.wx[i] = this.wy[i] = this.wz[i] = 0;
        // until it has eaten, judge it by what its body is made for
        this.eaten[i * 3] = traits.photoGain;
        this.eaten[i * 3 + 1] = traits.plantGain;
        this.eaten[i * 3 + 2] = traits.meatGain;
        this.strength[i] = this.menace(i);
        this.place(i, x, y, z);
    }

    /** Puts a critter on the ground, or on the water surface, and keeps its heading tangent. */
    private place(i: number, x: number, y: number, z: number): void {
        const inverse = 1 / Math.sqrt(x * x + y * y + z * z);
        x *= inverse; y *= inverse; z *= inverse;
        const h = this.terrain.heightAt(x, y, z);
        const r = this.terrain.radius + (h > 0 ? h : 0);
        this.height[i] = h;
        this.cell[i] = this.terrain.cell;
        this.x[i] = x * r; this.y[i] = y * r; this.z[i] = z * r;
        this.inWater[i] = h < -0.04 ? 1 : 0;
        const dot = this.hx[i] * x + this.hy[i] * y + this.hz[i] * z;
        const hx = this.hx[i] - dot * x, hy = this.hy[i] - dot * y, hz = this.hz[i] - dot * z;
        const length = Math.sqrt(hx * hx + hy * hy + hz * hz) || 1;
        this.hx[i] = hx / length; this.hy[i] = hy / length; this.hz[i] = hz / length;
    }

    get sunAngle(): number {
        return this.tick / DAY_LENGTH * Math.PI * 2;
    }

    step(): void {
        this.tick++;
        this.sunX = Math.cos(this.sunAngle);
        this.sunZ = Math.sin(this.sunAngle);

        for (const { direction, reach, impact } of this.disasters.step(this.vegetation)) {
            if (impact) this.blast(direction, reach);
            this.settle(direction, reach);
        }
        this.regrow();
        this.decay();

        // The grid may lag a few ticks: queries test real positions, and nobody gets far in that time.
        if (this.tick % THINK_INTERVAL === 1) {
            this.gridIds.set(this.alive.subarray(0, this.population));
            this.gridIds.set(this.dead.subarray(0, this.corpses), this.population);
            this.grid.build(this.gridIds, this.population + this.corpses, this.x, this.y, this.z);
        }

        // Backwards, because a death swaps the last critter into its place, and newborns are added at the end.
        const { alive, uid } = this;
        for (let k = this.population - 1; k >= 0; k--) {
            const i = alive[k];
            if ((uid[i] + this.tick) % THINK_INTERVAL === 0) this.think(i);
            const cause = this.live(i);
            if (cause >= 0) this.die(k, cause);
        }
    }

    /** Puts everyone around a place back on the ground after it has moved. */
    private settle(direction: Vec3, reach: number): void {
        const near = (id: number) => this.distanceTo(id, direction) < reach + 0.1;
        for (let k = 0; k < this.population; k++) {
            const i = this.alive[k];
            if (near(i)) this.place(i, this.x[i], this.y[i], this.z[i]);
        }
        for (let k = 0; k < this.corpses; k++) {
            const id = this.dead[k];
            if (!near(id)) continue;
            const x = this.x[id], y = this.y[id], z = this.z[id];
            const r = (this.terrain.radius + Math.max(0, this.terrain.heightAt(x, y, z))) / Math.sqrt(x * x + y * y + z * z);
            this.x[id] = x * r; this.y[id] = y * r; this.z[id] = z * r;
        }
    }

    /** Distance along the surface from a body to a direction of length 1. */
    private distanceTo(id: number, [cx, cy, cz]: Vec3): number {
        const x = this.x[id], y = this.y[id], z = this.z[id];
        return Math.acos(Math.min(1, (x * cx + y * cy + z * cz) / Math.sqrt(x * x + y * y + z * z))) * this.terrain.radius;
    }

    /** A meteorite kills everyone where it lands, and hurts those around. */
    private blast(direction: Vec3, reach: number): void {
        const crater = reach / BLAST;
        // backwards, since a death swaps the last critter into its place
        for (let k = this.population - 1; k >= 0; k--) {
            const i = this.alive[k], distance = this.distanceTo(i, direction);
            if (distance > reach) continue;
            const force = Math.min(1, (reach - distance) / (reach - crater));
            this.hp[i] -= force * this.traits.maxHp[i] * this.growth[i];
            this.show(i, Effect.HURT);
            this.alarm[i] = ALARM_TICKS;
            if (this.hp[i] <= 0) this.die(k, Cause.METEORITE);
        }
    }

    /** One dab with a terrain brush, see Terrain.sculpt(). */
    sculpt(brush: Brush, at: Vec3, size: number, amount: number, target?: number): void {
        this.terrain.sculpt(brush, at, size, amount, target);
        this.settle(at, size);
    }

    private regrow(): void {
        const { heat, ash } = this.disasters;
        const { vegetation } = this, { capacity } = this.terrain;
        const slice = this.tick % VEG_SLICES;
        const rate = REGROWTH * VEG_SLICES * (1 - 0.4 * ash);
        for (let c = slice; c < vegetation.length; c += VEG_SLICES) {
            const v = vegetation[c], max = capacity[c];
            if (heat[c] > 0) {
                heat[c] = heat[c] < 0.01 ? 0 : heat[c] * COOLING ** VEG_SLICES;
                if (heat[c] > 0.1) { vegetation[c] = 0; continue; }
            }
            if (max < 0.01) { vegetation[c] = v * 0.9; continue; }
            // the constant lets bare ground seed itself again
            vegetation[c] = v + (v + 0.03) * rate * (1 - v / max);
        }
    }

    private decay(): void {
        const n = this.capacity;
        for (let k = this.corpses - 1; k >= 0; k--) {
            const id = this.dead[k], c = id - n;
            this.meat[c] -= CORPSE_DECAY * (this.meat[c] + 8);
            if (this.meat[c] > 0.5) continue;
            this.dead[k] = this.dead[--this.corpses];
            this.freeCorpses[n - 1 - this.corpses] = id;
            this.uid[id] = 0;
        }
    }

    /** True while the critter's target still exists. */
    private hasTarget(i: number): boolean {
        const t = this.target[i];
        return t >= 0 && this.uid[t] === this.targetUid[i];
    }

    private setTarget(i: number, id: number): void {
        this.target[i] = id;
        this.targetUid[i] = id >= 0 ? this.uid[id] : 0;
    }

    /** Fighting strength right now: how hard it hits times how much it can take. Cached in `strength`. */
    private menace(i: number): number {
        const t = this.traits;
        return t.damage[i] * this.growth[i] * this.hp[i] / (1.05 - t.armor[i]);
    }

    /** Looks around and decides where to go and what for. */
    private think(i: number): void {
        const { x, y, z, genes, traits: t, grid, uid, capacity: n, terrain, random, meat, growth } = this;
        const gi = i * GENE_COUNT;
        const px = x[i], py = y[i], pz = z[i];
        const vision = t.vision[i], visionSq = vision * vision;
        const size = t.radius[i] * growth[i];
        const hunger = 1 - Math.min(1, this.energy[i] / t.maxEnergy[i]);
        const aggression = genes[gi + G.aggression];
        const fear = genes[gi + G.fear];
        const social = genes[gi + G.social];
        const red = genes[gi + G.red], green = genes[gi + G.green], blue = genes[gi + G.blue];
        const healthy = this.sick[i] === 0;
        const myMenace = this.strength[i] = this.menace(i), myMeat = t.meatGain[i], mySwim = t.swim[i];

        let fleeX = 0, fleeY = 0, fleeZ = 0, danger = 0;
        let kinX = 0, kinY = 0, kinZ = 0, kin = 0;
        let pushX = 0, pushY = 0, pushZ = 0;
        let shade = 0;
        let crowd = 0, exposure = 0;
        let best = -1, bestScore = 0;
        let mate = -1, mateSq = 0.4 * 0.4;
        let budget = MAX_NEIGHBOURS;

        const x0 = grid.coordinate(px - vision), x1 = grid.coordinate(px + vision);
        const y0 = grid.coordinate(py - vision), y1 = grid.coordinate(py + vision);
        const z0 = grid.coordinate(pz - vision), z1 = grid.coordinate(pz + vision);
        // Scan from a random corner: when the budget runs out, no direction is systematically blind.
        const flipY = random.next() < 0.5, flipZ = random.next() < 0.5;

        scan:
        for (let zz = z0; zz <= z1; zz++) {
            const cz = flipZ ? z1 + z0 - zz : zz;
            for (let yy = y0; yy <= y1; yy++) {
                const row = (cz * grid.dim + (flipY ? y1 + y0 - yy : yy)) * grid.dim;
                const end = grid.start[row + x1 + 1];
                for (let s = grid.start[row + x0]; s < end; s++) {
                    const j = grid.items[s];
                    if (j === i || uid[j] === 0) continue;
                    const dx = x[j] - px, dy = y[j] - py, dz = z[j] - pz;
                    const dSq = dx * dx + dy * dy + dz * dz;
                    if (dSq > visionSq) continue;
                    if (budget-- === 0) break scan;
                    const d = Math.sqrt(dSq) + 1e-4;

                    if (j >= n) {
                        const score = myMeat * (0.3 + hunger) * Math.min(1.5, meat[j - n] / 25) / (d + 0.3);
                        if (score > bestScore && myMeat > 0.08 && hunger > 0.05) { bestScore = score; best = j; }
                        continue;
                    }

                    const gj = j * GENE_COUNT;
                    const other = t.radius[j] * growth[j];
                    const contact = size + other;
                    if (d < contact * 1.15) {
                        pushX -= dx / d; pushY -= dy / d; pushZ -= dz / d;
                    }
                    // Leaves shade leaves, so sun feeders do well when rare and hold themselves back when common.
                    // Taller neighbours take most of the light, shorter ones hardly matter.
                    if (d < SHADE_RANGE) shade += (SHADE_RANGE - d) * (0.02 + t.photoGain[j]) * 2 * other * other / (other + size);

                    const dr = genes[gj + G.red] - red, dg = genes[gj + G.green] - green, db = genes[gj + G.blue] - blue;
                    const related = dr * dr + dg * dg + db * db < KIN_DISTANCE_SQ;
                    if (healthy && d < CONTAGION_RANGE) {
                        crowd++;
                        if (this.sick[j] > 0) exposure += related ? 1 : STRANGER_CONTAGION;
                    }
                    if (related) {
                        kin++;
                        kinX += dx; kinY += dy; kinZ += dz;
                        if (dSq < mateSq && growth[j] >= 0.95) { mateSq = dSq; mate = j; }
                        if (social > 0.4) {
                            if (this.alarm[j] > 0) {
                                // panic spreads through a herd
                                const w = social * fear;
                                fleeX += this.hx[j] * w; fleeY += this.hy[j] * w; fleeZ += this.hz[j] * w;
                                danger += 0.25 * w;
                            }
                            // packs join a hunt that has started
                            const prey = this.target[j];
                            if (prey >= 0 && prey < n && myMeat > 0.2 && this.hasTarget(j) && hunger > 0.2) {
                                const score = myMeat * social * 0.8 / (d + 0.4);
                                if (score > bestScore) { bestScore = score; best = prey; }
                            }
                        }
                        continue;
                    }

                    const odds = myMenace / (myMenace + this.strength[j] + 1e-3);
                    const hunted = this.target[j] === i && this.targetUid[j] === uid[i];
                    if (hunted || (t.meatGain[j] > 0.25 && this.activity[j] === Activity.HUNT && odds < 0.55)) {
                        const w = (hunted ? 2 : 0.7) * (1 - odds) * (1 - d / vision * 0.5);
                        fleeX -= dx / d * w; fleeY -= dy / d * w; fleeZ -= dz / d * w;
                        danger += w;
                    }

                    // do not chase what cannot be followed
                    if (this.inWater[j] ? mySwim < SAFE_SWIM : mySwim > SAFE_LAND) continue;
                    let drive = myMeat * hunger * 1.3 * (0.4 + aggression);
                    // the aggressive also clear rivals off their patch, for no direct gain
                    if (aggression > 0.6 && d < 0.4) drive += (aggression - 0.6) * 0.5;
                    if (drive > 0.05) {
                        // herds are harder to attack
                        const score = drive * odds * odds * (0.4 + growth[j] * t.mass[j]) / ((d + 0.3) * (1 + 0.12 * this.kin[j]));
                        if (score > bestScore) { bestScore = score; best = j; }
                    }
                }
            }
        }

        this.kin[i] = kin;
        this.shade[i] = shade;
        this.mate[i] = mate;
        if (healthy && crowd > 0) {
            const risk = (exposure * CONTAGION + crowd * crowd * OUTBREAK * this.settings.disease) * (1 - 0.9 * t.resistance[i]);
            if (random.next() < risk) this.sick[i] = SICK_TICKS;
        }

        const r = Math.sqrt(px * px + py * py + pz * pz);
        const ux = px / r, uy = py / r, uz = pz / r;
        const hx = this.hx[i], hy = this.hy[i], hz = this.hz[i];
        // side = up x heading
        const sx = uy * hz - uz * hy, sy = uz * hx - ux * hz, sz = ux * hy - uy * hx;

        let wx = 0, wy = 0, wz = 0;
        let activity: number = Activity.WANDER;
        let throttle = 0.4;

        const scared = danger * (0.25 + 1.5 * fear) > 0.45;
        const fighting = this.alarm[i] > 0 && this.hasTarget(i) && this.target[i] < n;
        if (scared && !fighting) {
            this.setTarget(i, -1);
            this.alarm[i] = Math.max(this.alarm[i], 10);
            wx = fleeX * 3; wy = fleeY * 3; wz = fleeZ * 3;
            throttle = 1;
            activity = Activity.FLEE;
        } else if (fighting || best >= 0) {
            if (!fighting) this.setTarget(i, best);
            const j = this.target[i];
            const dx = x[j] - px, dy = y[j] - py, dz = z[j] - pz;
            const d = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-4;
            wx = dx / d * 2; wy = dy / d * 2; wz = dz / d * 2;
            const reached = d < size + (j < n ? t.radius[j] * growth[j] : 0) + 0.03;
            activity = j >= n ? Activity.FEED : fighting || myMeat < 0.15 ? Activity.FIGHT : Activity.HUNT;
            throttle = reached ? 0 : j >= n ? 0.7 : 1;
        } else {
            this.setTarget(i, -1);
        }

        // Feel out the ground ahead, to the left and to the right.
        const reach = 0.2 + 0.3 * vision;
        const here = this.height[i];
        const affinity = genes[gi + G.waterAffinity] * 2 - 1;
        const appetite = activity === Activity.WANDER ? t.plantGain[i] * (0.15 + hunger) * 8 : 0;
        const maxSlope = t.maxSlope[i] / this.settings.gravity;
        for (let side = -1; side <= 1; side++) {
            const f = side === 0 ? 1 : 0.6, l = side * 0.8;
            const dx = hx * f + sx * l, dy = hy * f + sy * l, dz = hz * f + sz * l;
            const h = terrain.heightAt(px + dx * reach, py + dy * reach, pz + dz * reach);
            let value = appetite * this.vegetation[terrain.cell];
            if (this.disasters.heat[terrain.cell] > BURNING) value -= 8;
            if (h > 0) {
                const slope = (h - Math.max(0, here)) / reach;
                if (slope > maxSlope * 0.8) value -= 2.5;
                else if (slope > 0) value -= 0.5 * slope / maxSlope;
                // stranded swimmers want back in, whatever their instincts say
                if (mySwim > SAFE_LAND) value -= 1.5;
                value -= affinity * 0.6;
            } else {
                if (mySwim < SAFE_SWIM && h < -0.04) value -= 5 + (here < 0 ? h - here : 0) * 8;
                value += affinity * 0.6;
            }
            wx += dx * value; wy += dy * value; wz += dz * value;
        }

        if (activity === Activity.WANDER) {
            const crop = this.vegetation[this.cell[i]];
            if (t.plantGain[i] > 0.15 && crop > 0.12 && hunger > 0.05) {
                activity = Activity.GRAZE;
                throttle = 0.35 - 0.25 * crop;
            } else if (t.photoGain[i] > 0.2) {
                // leaves work best standing in the sun, away from the shade of others, and sleep at night
                activity = Activity.REST;
                throttle = shade > 0.08 ? 0.3 : 0.05;
            } else if (hunger < 0.15) {
                activity = Activity.REST;
                throttle = 0.1;
            } else {
                throttle = 0.45 + 0.35 * hunger;
            }
            if (t.photoGain[i] > 0.1) {
                const w = t.photoGain[i] * 0.6;
                wx += this.sunX * w; wz += this.sunZ * w;
            }
            const turn = random.signed() * 0.9;
            wx += hx * 0.5 + sx * turn; wy += hy * 0.5 + sy * turn; wz += hz * 0.5 + sz * turn;
        }

        if (kin > 0) {
            const w = (social * 2 - 1) * 0.9 / (kin * vision);
            wx += kinX * w; wy += kinY * w; wz += kinZ * w;
        }
        if (pushX !== 0 || pushY !== 0) {
            wx += pushX * 1.2; wy += pushY * 1.2; wz += pushZ * 1.2;
            if (activity !== Activity.FEED && activity !== Activity.HUNT && activity !== Activity.FIGHT) throttle = Math.max(throttle, 0.4);
        }

        const dot = wx * ux + wy * uy + wz * uz;
        wx -= dot * ux; wy -= dot * uy; wz -= dot * uz;
        const length = Math.sqrt(wx * wx + wy * wy + wz * wz) || 1;
        this.wx[i] = wx / length; this.wy[i] = wy / length; this.wz[i] = wz / length;
        this.throttle[i] = throttle;
        this.activity[i] = activity;
    }

    private light(px: number, pz: number, r: number): number {
        const light = (px * this.sunX + pz * this.sunZ) / r;
        return light > 0 ? light : 0;
    }

    /** Share of sunlight that gets through the ash of all disasters. */
    private sky(i: number): number {
        let light = 1;
        for (const { ash, direction } of this.disasters.active) {
            if (ash < 0.02) continue;
            const near = (this.x[i] * direction[0] + this.y[i] * direction[1] + this.z[i] * direction[2]) / this.terrain.radius;
            if (near > 0.2) light = Math.min(light, 1 - 0.85 * ash * Math.min(1, (near - 0.2) * 2.5));
        }
        return light;
    }

    /** One tick of a critter's life. Returns the cause of death, or -1. */
    private live(i: number): number {
        const t = this.traits, { energy, hp, growth } = this;
        if (hp[i] <= 0) return Cause.KILLED;
        if (++this.age[i] > t.lifespan[i]) return Cause.AGE;
        if (this.alarm[i] > 0) this.alarm[i]--;
        if (this.effectTime[i] > 0 && --this.effectTime[i] === 0) this.effect[i] = Effect.NONE;

        const pace = t.pace[i], maxEnergy = t.maxEnergy[i];
        const body = growth[i] * growth[i];              // current share of adult mass
        const appetite = t.appetite[i] * growth[i];
        let e = energy[i] - UPKEEP * t.upkeep[i] * body * (this.activity[i] === Activity.REST ? 0.5 : 1);

        // income
        if (e < maxEnergy) {
            if (t.photoGain[i] > 0.02) {
                const r = this.terrain.radius;
                const sun = PHOTO_INCOME * t.photoGain[i] * appetite * this.light(this.x[i], this.z[i], r) * this.sky(i) / (1 + SHADE * this.shade[i]);
                this.eaten[i * 3] += sun;
                e += sun;
            }
            if (t.plantGain[i] > 0.05) {
                const c = this.cell[i], crop = this.vegetation[c];
                // sparse ground is slow to graze, and so is grazing on the run
                const bite = Math.min(crop * 0.5 * this.cellEnergy,
                    GRAZE_RATE * t.plantGain[i] * appetite * crop / (crop + 0.15) * (1 - 0.6 * this.throttle[i]));
                this.vegetation[c] = crop - bite / this.cellEnergy;
                this.eaten[i * 3 + 1] += bite;
                e += bite;
            }
        }

        if (this.cooldown[i] > 0) this.cooldown[i] -= pace;
        if (this.target[i] >= 0) e = this.engage(i, e, appetite);
        e -= this.move(i, body);

        if (this.sick[i] !== 0) {
            if (this.sick[i] < 0) this.sick[i]++;
            else {
                hp[i] -= SICK_DAMAGE * (1 - 0.8 * t.resistance[i]);
                if (hp[i] <= 0) { energy[i] = e; return Cause.DISEASE; }
                if (--this.sick[i] === 0) this.sick[i] = -RECOVERED_TICKS;
            }
        }
        if (this.disasters.heat[this.cell[i]] > BURNING) {
            hp[i] -= 2;
            if (hp[i] <= 0) { energy[i] = e; return Cause.BURNED; }
        }

        // the wrong element kills, the faster the worse the body fits it
        if (this.height[i] < -0.1) {
            const lack = SAFE_SWIM - t.swim[i];
            if (lack > 0) {
                hp[i] -= 0.15 + 2.5 * lack;
                if (hp[i] <= 0) { energy[i] = e; return Cause.DROWNED; }
            }
        } else if (this.height[i] > 0) {
            const excess = t.swim[i] - SAFE_LAND;
            if (excess > 0) {
                hp[i] -= 0.1 + 2 * excess;
                if (hp[i] <= 0) { energy[i] = e; return Cause.DRIED; }
            }
        }

        if (e <= 0) {
            e = 0;
            hp[i] -= 0.4;
            if (hp[i] <= 0) { energy[i] = 0; return Cause.HUNGER; }
        } else {
            const full = t.maxHp[i] * growth[i];
            if (hp[i] < full && e > maxEnergy * 0.2 && this.sick[i] <= 0) { hp[i] = Math.min(full, hp[i] + 0.05 * pace); e -= 0.03 * pace; }
            if (growth[i] < 1) {
                if (e > maxEnergy * 0.15) {
                    const grown = Math.min(1 - growth[i], 0.0015 * pace);
                    growth[i] += grown;
                    hp[i] += grown * t.maxHp[i];
                    e -= grown * t.mass[i] * 30;
                }
            } else if (this.broodCooldown[i] > 0) {
                this.broodCooldown[i] -= pace;
            } else if (e > maxEnergy * 0.75 && this.population < this.settings.maxPopulation) {
                e = this.breed(i, e);
            }
        }
        energy[i] = e < maxEnergy ? e : maxEnergy;
        return -1;
    }

    /** Attack or eat the current target when it is within reach. Returns the new energy. */
    private engage(i: number, e: number, appetite: number): number {
        if (!this.hasTarget(i)) { this.target[i] = -1; return e; }
        const t = this.traits, j = this.target[i], n = this.capacity;
        const dx = this.x[j] - this.x[i], dy = this.y[j] - this.y[i], dz = this.z[j] - this.z[i];
        const other = j < n ? t.radius[j] * this.growth[j] : 0;
        const reach = t.radius[i] * this.growth[i] + other + 0.04;
        if (dx * dx + dy * dy + dz * dz > reach * reach) return e;

        if (j >= n) {
            const bite = Math.min(this.meat[j - n], FEED_RATE * appetite);
            this.meat[j - n] -= bite;
            this.eaten[i * 3 + 2] += bite * t.meatGain[i];
            return e + bite * t.meatGain[i];
        }

        if (this.cooldown[i] > 0 || this.hp[j] <= 0) return e;
        this.cooldown[i] = ATTACK_COOLDOWN;
        this.show(i, Effect.ATTACK);
        this.show(j, Effect.HURT);
        const social = this.genes[j * GENE_COUNT + G.social];
        // kin around the victim get in the way
        const damage = t.damage[i] * this.growth[i] * (1 - t.armor[j]) / (1 + 0.1 * social * Math.min(8, this.kin[j]));
        this.hp[j] -= damage;
        this.alarm[j] = ALARM_TICKS;
        // hit back if brave or strong enough, otherwise run
        const courage = this.genes[j * GENE_COUNT + G.aggression] + 0.5 - this.genes[j * GENE_COUNT + G.fear];
        if (this.menace(j) * courage > this.menace(i) * 0.5) this.setTarget(j, i);
        else this.setTarget(j, -1);
        return e - 0.35 * t.mass[i];
    }

    private show(i: number, effect: number): void {
        this.effect[i] = effect;
        this.effectTime[i] = EFFECT_TICKS;
    }

    /** Turns and moves a critter. Returns the energy it took. */
    private move(i: number, body: number): number {
        const t = this.traits, terrain = this.terrain;
        const turn = this.throttle[i] > 0.8 ? 0.35 : 0.15;
        const hx = this.hx[i] += this.wx[i] * turn;
        const hy = this.hy[i] += this.wy[i] * turn;
        const hz = this.hz[i] += this.wz[i] * turn;
        const inverse = 1 / (Math.sqrt(hx * hx + hy * hy + hz * hz) || 1);

        const swimming = this.inWater[i] === 1;
        const top = (swimming ? t.swimSpeed[i] : t.walkSpeed[i]) * (0.5 + 0.5 * this.growth[i]);
        let speed = top * this.throttle[i];
        if (speed < 1e-4) return 0;

        const px = this.x[i], py = this.y[i], pz = this.z[i], gravity = this.settings.gravity;
        let effort = 1;
        const step = speed * inverse;
        const next = terrain.heightAt(px + hx * step, py + hy * step, pz + hz * step);
        const slope = ((next > 0 ? next : 0) - (this.height[i] > 0 ? this.height[i] : 0)) / speed;
        if (slope > 0) {
            const steep = slope * gravity / t.maxSlope[i];
            if (steep >= 1) {
                // too steep: slide along the wall, first to one side and then to the other
                const side = (this.uid[i] & 1) === 0 ? 0.6 : -0.6;
                const r = Math.sqrt(px * px + py * py + pz * pz);
                this.hx[i] = hx * -0.3 + (py * hz - pz * hy) / r * side;
                this.hy[i] = hy * -0.3 + (pz * hx - px * hz) / r * side;
                this.hz[i] = hz * -0.3 + (px * hy - py * hx) / r * side;
                this.place(i, px, py, pz);
                return MOVE_COST * body * t.mass[i] * 0.5;
            }
            speed *= 1 - 0.75 * steep;
            effort += 2.5 * steep;
        }
        const scaled = speed * inverse;
        this.place(i, px + hx * scaled, py + hy * scaled, pz + hz * scaled);
        const drive = this.throttle[i];
        return MOVE_COST * body * t.mass[i] * drive * drive * effort * (0.4 + top * 25);
    }

    private breed(i: number, e: number): number {
        const t = this.traits, n = this.capacity, random = this.random;
        const partner = this.mate[i];
        const paired = partner >= 0 && this.uid[partner] !== 0;
        const litter = t.litter[i];
        // cloning works anywhere but wastes more; finding a partner is what being social buys
        const share = 0.6 * e * (paired ? 0.9 : 0.7) / litter;
        for (let c = 0; c < litter && this.population < n && this.population < this.settings.maxPopulation; c++) {
            const child = this.freeCritters[n - 1 - this.population];
            inherit(random, this.genes, i * GENE_COUNT, paired ? partner * GENE_COUNT : -1, child * GENE_COUNT);
            const spread = 0.12;
            this.spawn(child, this.x[i] + random.signed() * spread, this.y[i] + random.signed() * spread,
                this.z[i] + random.signed() * spread, t.birthSize[i], 0);
            this.energy[child] = Math.min(share, t.maxEnergy[child]);
            this.generation[child] = this.generation[i] + 1;
            this.births++;
        }
        this.broodCooldown[i] = 200;
        this.show(i, Effect.BIRTH);
        return e * 0.4;
    }

    private die(k: number, cause: number): void {
        const n = this.capacity, i = this.alive[k];
        this.deaths[cause]++;

        if (this.corpses < n) {
            const id = this.freeCorpses[n - 1 - this.corpses], c = id - n;
            this.dead[this.corpses++] = id;
            this.uid[id] = this.nextUid++;
            this.x[id] = this.x[i]; this.y[id] = this.y[i]; this.z[id] = this.z[i];
            const body = this.growth[i] * this.growth[i];
            this.meat[c] = this.traits.mass[i] * body * MEAT_PER_MASS + this.energy[i] * 0.5;
            this.corpseMeat[c] = this.meat[c];
            this.corpseRadius[c] = this.traits.radius[i] * this.growth[i];
            for (let m = 0; m < 3; m++) this.corpseColor[c * 3 + m] = this.genes[i * GENE_COUNT + FIRST_MARKER + m];
            writeBody(this, i, this.corpseBody, c * BODY_SHAPE);
        }

        this.uid[i] = 0;
        this.alive[k] = this.alive[--this.population];
        this.freeCritters[n - 1 - this.population] = i;
    }
}
