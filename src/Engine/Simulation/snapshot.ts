import { M, MEMES, MEME_COUNT } from './culture.ts';
import { PEOPLES } from './war.ts';
import { Item, SKILLS } from './items.ts';
import { CRAFT_COUNT, EXPERT } from './crafts.ts';
import { headOf, isJoined } from './materials.ts';
import { HOUSES } from './structures.ts';
import type { House } from './structures.ts';
import { G, GENE_COUNT, GENES } from './genes.ts';
import type { GeneName, Traits } from './genes.ts';
import { BODY_SHAPE, PLANT_STRIDE, writeBody, writePlant } from './body.ts';
import { Gait, refile } from './gait.ts';
import { CAUSES, KIN_DISTANCE_SQ } from './simulation.ts';
import type { Simulation } from './simulation.ts';
import type { Vec3 } from './terrain.ts';

/** Floats per rendered body. The layout matches the attributes in World/critters.ts. */
export const STRIDE = 36;

/** Bits of the state float. */
export const StateBit = { WATER: 1, CORPSE: 2, SELECTED: 4, ASLEEP: 8, SICK: 16, EFFECT: 32 } as const;

export interface Stats {
    tick: number;
    /** Animals alive. */
    population: number;
    plants: number;
    plantBirths: number;
    plantDeaths: number;
    /** Plants that were eaten up. */
    plantsEaten: number;
    tookRoot: number;
    pulledUp: number;
    /** Plants by kind. The rest are herbs and bushes. */
    trees: number;
    cacti: number;
    seaweeds: number;
    mushrooms: number;
    traps: number;
    corpses: number;
    births: number;
    deaths: Record<typeof CAUSES[number], number>;
    /** Head count by main food source. */
    sunFeeders: number;
    grazers: number;
    meatEaters: number;
    swimming: number;
    /** Animals by the colour of their sign, and the mean of each meme among those who have it, with their number. */
    peoples: number[];
    customs: number[];
    carriers: number[];
    ideas: number;
    /** Mean filth where the animals are. */
    filth: number;
    /** Pairs of peoples at war, animals killed by another people, raids that got something, and houses burnt by raiders. */
    wars: [number, number][];
    fallen: number;
    raids: number;
    razed: number;
    /** Huts that stand, animals at home in one right now, energy in all stores, and earth moved so far. */
    huts: number;
    /** The same by kind, see HOUSES. */
    houses: number[];
    atHome: number;
    inStore: number;
    earth: number;
    copied: number;
    gifts: number;
    planted: number;
    /** Tools made of two things, ever and in use. */
    joined: number;
    joinedHeld: number;
    flaked: number;
    potted: number;
    /** Skills worked out from what others left in a house. */
    studied: number;
    woven: number;
    alloyed: number;
    trades: number;
    /** How many have something on their back, and are good at each of CRAFTS. */
    worn: number;
    experts: number[];
    fields: number;
    milked: number;
    /** Animals that hold something, and how many know each skill: the use of a stone, a stick and a bone, fire, mining, smelting, mills and steam. */
    holding: number;
    knowing: number[];
    discoveries: number;
    lessons: number;
    /** What lies on the ground, by ITEMS. */
    lying: number[];
    /** Hearths that burn right now, energy in the wood and coal at all of them, and houses that burnt down. */
    fires: number;
    fuel: number;
    burntDown: number;
    /** Machines that stand, and how thick the smoke in the air is, 0 to 1. */
    mills: number;
    engines: number;
    smog: number;
    /** Pieces of coal and ore dug out, copper made so far, and animals that hold a copper tool. */
    mined: number;
    smelted: number;
    copper: number;
    sick: number;
    eruptions: number;
    /** Meteorites that have hit. */
    impacts: number;
}

export interface CritterInfo {
    uid: number;
    genes: Record<GeneName, number>;
    traits: Traits;
    energy: number;
    hp: number;
    age: number;
    growth: number;
    generation: number;
    activity: number;
    sick: boolean;
    /** What kind of plant it is, if it is one. */
    plant?: PlantKind;
    /** Energy in ripe fruit. */
    ripe: number;
    wears: number;
    /** By CRAFTS, 0 to 1. */
    practice: number[];
    /** See Item, and one bit for each use it knows. */
    holding: number;
    knows: number;
    /** The hut it lives in: sticks, stones and energy in the store. */
    home?: { house: House; den: boolean; work: number; wood: number; stone: number; store: number; fuel: number; burning: boolean; machine: number; runs: boolean };
    /** By MEMES, -1 for those it has not got. */
    memes: number[];
}

export type PlantKind = 'mushroom' | 'trap' | 'seaweed' | 'tree' | 'cactus' | 'herb';

/** The kinds have no meaning to the simulation: they are names for what the genes happen to make. */
export function plantKind({ traits: t, inWater }: Pick<Simulation, 'traits' | 'inWater'>, i: number): PlantKind {
    if (t.meatGain[i] > t.photoGain[i]) return t.damage[i] > 0 ? 'trap' : 'mushroom';
    if (inWater[i]) return 'seaweed';
    if (t.tall[i] > 0.32) return 'tree';
    return t.armor[i] > 0.3 ? 'cactus' : 'herb';
}

/**
 * Packs what the renderer needs into one flat buffer. Every record has the previous and the current position,
 * so the GPU can interpolate and motion stays smooth whatever the tick rate is.
 */
export class SnapshotWriter {
    private readonly simulation: Simulation;
    private readonly previous: Float32Array;
    private readonly gait: Gait;
    private tick: number;
    /** Who had each id in the latest snapshot, and how often ids had changed by then. */
    private readonly seen: Int32Array;
    private tidied: number;

    constructor(simulation: Simulation) {
        this.simulation = simulation;
        this.previous = new Float32Array(simulation.capacity * 3);
        this.gait = new Gait(simulation.capacity);
        this.tick = simulation.tick;
        this.seen = new Int32Array(simulation.capacity);
        this.tidied = simulation.tidied;
    }

    /** Finds everyone again after they got new ids. */
    private follow(): void {
        const { simulation: s, seen, previous, gait } = this, old = new Map<number, number>();
        for (let i = 0; i < seen.length; i++) if (seen[i] > 0) old.set(seen[i], i);
        const from = Int32Array.from(seen, (_, i) => s.uid[i] > 0 ? old.get(s.uid[i]) ?? -1 : -1);
        refile(previous, from);
        gait.refile(from);
        for (let i = 0; i < seen.length; i++) seen[i] = from[i] < 0 ? 0 : s.uid[i];
        this.tidied = s.tidied;
    }

    /** Packs all plants, which stand still and so need no previous position. Returns their number. */
    writePlants(out: Float32Array, selected: number): number {
        const s = this.simulation;
        let o = 0;
        for (let k = 0; k < s.population; k++) {
            const i = s.alive[k];
            if (s.traits.rooted[i] === 0) continue;
            writePlant(s, i, selected, out, o);
            o += PLANT_STRIDE;
        }
        return o / PLANT_STRIDE;
    }

    /** Fills `out` with all animals and corpses, and returns the number of records and the totals. */
    write(out: Float32Array, selected: number): { count: number; stats: Stats } {
        const s = this.simulation, { x, y, z, genes, traits, uid, capacity } = s;
        if (s.tidied !== this.tidied) this.follow();
        const { previous, gait, seen } = this, ticks = s.tick - this.tick;
        this.tick = s.tick;
        let filth = 0;
        let sunFeeders = 0, grazers = 0, meatEaters = 0, swimming = 0, sick = 0, holding = 0, atHome = 0, inStore = 0, fires = 0, fuel = 0, copper = 0, joinedHeld = 0, worn = 0;
        const experts = new Array<number>(CRAFT_COUNT).fill(0);
        const houses = HOUSES.map(() => 0), machines = [0, 0, 0];
        for (let k = 0; k < s.structures.count; k++) {
            const id = s.structures.ids[k];
            inStore += s.structures.store[id];
            fuel += s.structures.fuel[id];
            if (s.structures.burning(id, s.tick)) fires++;
            machines[s.structures.machine[id]]++;
            houses[s.structures.kind[id]]++;
        }
        const peoples = new Array<number>(PEOPLES).fill(0), customs = MEMES.map(() => 0), carriers = MEMES.map(() => 0);
        const knowing = new Array<number>(SKILLS).fill(0);
        const plants = { tree: 0, cactus: 0, seaweed: 0, mushroom: 0, trap: 0, herb: 0 };
        let o = 0;

        for (let k = 0; k < s.population; k++) {
            const i = s.alive[k], p = i * 3, g = i * GENE_COUNT;
            if (traits.rooted[i] === 1) { plants[plantKind(s, i)]++; continue; }
            if (seen[i] !== uid[i]) {
                seen[i] = uid[i];
                previous[p] = x[i]; previous[p + 1] = y[i]; previous[p + 2] = z[i];
                gait.start(s, i);
            }
            gait.step(s, i, x[i] - previous[p], y[i] - previous[p + 1], z[i] - previous[p + 2], ticks);
            out[o] = previous[p]; out[o + 1] = previous[p + 1]; out[o + 2] = previous[p + 2];
            out[o + 3] = gait.advance[i];
            out[o + 4] = previous[p] = x[i];
            out[o + 5] = previous[p + 1] = y[i];
            out[o + 6] = previous[p + 2] = z[i];
            out[o + 7] = traits.radius[i] * s.growth[i];
            out[o + 8] = gait.facing[p]; out[o + 9] = gait.facing[p + 1]; out[o + 10] = gait.facing[p + 2];
            out[o + 11] = gait.phase[i];
            out[o + 32] = gait.posed[i]; out[o + 33] = gait.pose[i]; out[o + 34] = gait.turn[i]; out[o + 35] = gait.climb[i];
            out[o + 12] = genes[g + G.red]; out[o + 13] = genes[g + G.green]; out[o + 14] = genes[g + G.blue];
            out[o + 15] = (s.inWater[i] ? StateBit.WATER : 0) + (uid[i] === selected ? StateBit.SELECTED : 0)
                + (s.activity[i] === 0 ? StateBit.ASLEEP : 0) + (s.sick[i] > 0 ? StateBit.SICK : 0) + s.effect[i] * StateBit.EFFECT;
            writeBody(s, i, out, o + 16);
            out[o + 27] = s.activity[i];
            const sign = s.memes[i * MEME_COUNT + M.sign];
            if (sign >= 0) {
                out[o + 28] = 1 + sign;
                peoples[Math.floor(sign * PEOPLES) % PEOPLES]++;
            }
            for (let m = 0; m < MEME_COUNT; m++) {
                const meme = s.memes[i * MEME_COUNT + m];
                if (meme >= 0) { customs[m] += meme; carriers[m]++; }
            }
            // what is on the back: 1 for a cloak, 2 for a basket
            out[o + 31] = s.holding[i] + 256 * (s.wears[i] === Item.CLOAK ? 1 : s.wears[i] === Item.BASKET ? 2 : 0) + (s.tick - s.usedAt[i] < 12 ? 0.5 : 0);

            const sun = s.eaten[p], leaves = s.eaten[p + 1], meat = s.eaten[p + 2];
            if (sun > leaves && sun > meat) sunFeeders++;
            else if (leaves > meat) grazers++;
            else meatEaters++;
            swimming += s.inWater[i];
            filth += s.filth[s.patchOf[s.cell[i]]];
            if (s.shelter[i] > 0) atHome++;
            if (s.holding[i] > 0) holding++;
            if (headOf(s.holding[i]) === Item.COPPER) copper++;
            if (isJoined(s.holding[i])) joinedHeld++;
            if (s.wears[i] > 0) worn++;
            for (let c = 0; c < CRAFT_COUNT; c++) if (s.practice[i * CRAFT_COUNT + c] > EXPERT) experts[c]++;
            for (let kind = 0; kind < SKILLS; kind++) knowing[kind] += s.knows[i] >> kind & 1;
            if (s.sick[i] > 0) sick++;
            o += STRIDE;
        }

        for (let k = 0; k < s.corpses; k++, o += STRIDE) {
            const id = s.dead[k], c = id - capacity;
            out[o] = out[o + 4] = x[id];
            out[o + 1] = out[o + 5] = y[id];
            out[o + 2] = out[o + 6] = z[id];
            out[o + 3] = 0;
            out[o + 7] = s.corpseRadius[c];
            // lies in a direction of its own
            const angle = s.uid[id] * 2.4;
            out[o + 8] = Math.cos(angle); out[o + 9] = Math.sin(angle); out[o + 10] = Math.sin(angle * 1.7); out[o + 11] = 0;
            out[o + 12] = s.corpseColor[c * 3]; out[o + 13] = s.corpseColor[c * 3 + 1]; out[o + 14] = s.corpseColor[c * 3 + 2];
            out[o + 15] = StateBit.CORPSE;
            out.set(s.corpseBody.subarray(c * BODY_SHAPE, (c + 1) * BODY_SHAPE), o + 16);
            // how fresh it is, and how much of it still shows: the last bit sinks into the ground
            out[o + 25] = s.meat[c] / s.corpseMeat[c];
            out[o + 31] = 0;
            out.fill(0, o + 32, o + STRIDE);
            // those that died in water lie right on its surface
            if (x[id] ** 2 + y[id] ** 2 + z[id] ** 2 < (s.terrain.radius + 1e-4) ** 2) out[o + 32] = out[o + 33] = Gait.AFLOAT;
            out[o + 27] = Math.min(1, s.meat[c] / Math.min(6, s.corpseMeat[c] * 0.5));
        }

        return {
            count: o / STRIDE,
            stats: {
                tick: s.tick, population: s.animals, plants: s.plants, corpses: s.corpses, births: s.births,
                deaths: Object.fromEntries(CAUSES.map((name, c) => [name, s.deaths[c]])) as Stats['deaths'],
                plantBirths: s.plantBirths, plantDeaths: s.plantDeaths, plantsEaten: s.plantsEaten, tookRoot: s.tookRoot, pulledUp: s.pulledUp,
                trees: plants.tree, cacti: plants.cactus, seaweeds: plants.seaweed, mushrooms: plants.mushroom, traps: plants.trap,
                peoples, customs: customs.map((sum, m) => carriers[m] ? sum / carriers[m] : 0), carriers,
                filth: filth / Math.max(1, s.animals), wars: s.feuds.wars(peoples), fallen: s.fallen, raids: s.raids, razed: s.razed,
                huts: s.structures.count - s.structures.dens(), houses, atHome, inStore, earth: s.earth,
                ideas: s.ideas, copied: s.copied, gifts: s.gifts, planted: s.planted, joined: s.joined, joinedHeld, flaked: s.flaked, potted: s.potted, studied: s.studied, woven: s.woven, alloyed: s.alloyed, trades: s.trades, worn, experts, fields: s.fields, milked: s.milked,
                holding, knowing, discoveries: s.discoveries, lessons: s.lessons, lying: Array.from(s.items.counts.subarray(1)),
                fires, fuel, burntDown: s.burntDown, mills: machines[1], engines: machines[2], smog: s.smog, mined: s.mined, smelted: s.smelted, copper,
                sunFeeders, grazers, meatEaters, swimming, sick, eruptions: s.disasters.eruptions, impacts: s.disasters.impacts,
            },
        };
    }
}

/** Everything about one living critter, or undefined when it has died. */
export function describe(s: Simulation, uid: number): CritterInfo | undefined {
    const i = s.uid.subarray(0, s.capacity).indexOf(uid);
    if (uid <= 0 || i < 0) return undefined;
    return {
        uid,
        genes: Object.fromEntries(GENES.map((name, g) => [name, s.genes[i * GENE_COUNT + g]])) as CritterInfo['genes'],
        traits: Object.fromEntries(Object.entries(s.traits).map(([name, values]) => [name, values[i]])) as unknown as Traits,
        energy: s.energy[i], hp: s.hp[i], age: s.age[i], growth: s.growth[i],
        generation: s.generation[i], activity: s.activity[i], sick: s.sick[i] > 0,
        plant: s.traits.rooted[i] ? plantKind(s, i) : undefined, ripe: s.ripe[i],
        holding: s.holding[i], knows: s.knows[i], wears: s.wears[i],
        practice: Array.from(s.practice.subarray(i * CRAFT_COUNT, (i + 1) * CRAFT_COUNT)),
        home: s.homeOf(i) >= 0 ? { house: HOUSES[s.structures.kind[s.home[i]]], den: s.structures.isDen(s.home[i]), work: s.structures.work[s.home[i]], wood: s.structures.wood[s.home[i]], stone: s.structures.stone[s.home[i]], store: s.structures.store[s.home[i]], fuel: s.structures.fuel[s.home[i]], burning: s.structures.burning(s.home[i], s.tick), machine: s.structures.machine[s.home[i]], runs: s.structures.runs(s.home[i], s.tick) } : undefined,
        memes: Array.from(s.memes.subarray(i * MEME_COUNT, (i + 1) * MEME_COUNT)),
    };
}

export interface Trace {
    uid: number;
    color: Vec3;
    at: Vec3;
}

/** What is needed to find a critter's relatives after it has died, or undefined when it already has. */
export function trace(s: Simulation, uid: number): Trace | undefined {
    const i = s.uid.subarray(0, s.capacity).indexOf(uid);
    if (uid <= 0 || i < 0) return undefined;
    const g = i * GENE_COUNT;
    return { uid, color: [s.genes[g + G.red], s.genes[g + G.green], s.genes[g + G.blue]], at: [s.x[i], s.y[i], s.z[i]] };
}

/** Uid of a living critter of the same species, or 0 when it has died out. */
export function successor(s: Simulation, { color, at }: Trace): number {
    let found = 0, best = Infinity;
    for (let k = 0; k < s.population; k++) {
        const i = s.alive[k], g = i * GENE_COUNT;
        const dr = s.genes[g + G.red] - color[0], dg = s.genes[g + G.green] - color[1], db = s.genes[g + G.blue] - color[2];
        if (dr * dr + dg * dg + db * db >= KIN_DISTANCE_SQ) continue;
        // someone close by, but rather not someone who is about to die as well
        const score = Math.hypot(s.x[i] - at[0], s.y[i] - at[1], s.z[i] - at[2])
            + 2 * s.age[i] / s.traits.lifespan[i] + (s.sick[i] > 0 ? 2 : 0);
        if (score < best) { best = score; found = s.uid[i]; }
    }
    return found;
}

/** Uid of the first living critter a ray meets, or 0. The direction must have length 1. */
export function pick(s: Simulation, origin: Vec3, direction: Vec3): number {
    const [ox, oy, oz] = origin, [dx, dy, dz] = direction;
    // whatever is behind the planet cannot be clicked
    const r = s.terrain.radius * 0.99;
    const b = ox * dx + oy * dy + oz * dz;
    const disc = b * b - (ox * ox + oy * oy + oz * oz - r * r);
    let nearest = disc > 0 ? -b - Math.sqrt(disc) : Infinity;
    let found = 0;
    for (let k = 0; k < s.population; k++) {
        const i = s.alive[k];
        const px = s.x[i] - ox, py = s.y[i] - oy, pz = s.z[i] - oz;
        const along = px * dx + py * dy + pz * dz;
        if (along < 0 || along > nearest) continue;
        // generous, since they are small and on the move
        let reach = s.traits.radius[i] * s.growth[i] * 2, ax = px, ay = py, az = pz, depth = along;
        if (s.traits.rooted[i]) {
            // plants are clicked on the crown
            const lift = 1 + s.traits.tall[i] * s.growth[i] * 0.7 / s.terrain.radius;
            ax = s.x[i] * lift - ox; ay = s.y[i] * lift - oy; az = s.z[i] * lift - oz;
            depth = ax * dx + ay * dy + az * dz;
            reach *= 0.6;
        }
        if (depth < nearest && ax * ax + ay * ay + az * az - depth * depth < reach * reach) { nearest = depth; found = s.uid[i]; }
    }
    return found;
}
