import { G, GENE_COUNT, GENES } from './genes.ts';
import type { GeneName, Traits } from './genes.ts';
import { BODY_SHAPE, writeBody } from './body.ts';
import { CAUSES, KIN_DISTANCE_SQ } from './simulation.ts';
import type { Simulation } from './simulation.ts';
import type { Vec3 } from './terrain.ts';

/** Floats per rendered body. The layout matches the attributes in World/critters.ts. */
export const STRIDE = 28;

/** Bits of the state float. */
export const StateBit = { WATER: 1, CORPSE: 2, SELECTED: 4, ASLEEP: 8, SICK: 16, EFFECT: 32 } as const;

export interface Stats {
    tick: number;
    population: number;
    corpses: number;
    births: number;
    deaths: Record<typeof CAUSES[number], number>;
    /** Head count by main food source. */
    sunFeeders: number;
    grazers: number;
    meatEaters: number;
    swimming: number;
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
}

/**
 * Packs what the renderer needs into one flat buffer. Every record has the previous and the current position,
 * so the GPU can interpolate and motion stays smooth whatever the tick rate is.
 */
export class SnapshotWriter {
    private readonly simulation: Simulation;
    private readonly previous: Float32Array;
    private readonly phase: Float32Array;
    private readonly seen: Int32Array;

    constructor(simulation: Simulation) {
        this.simulation = simulation;
        this.previous = new Float32Array(simulation.capacity * 3);
        this.phase = new Float32Array(simulation.capacity);
        this.seen = new Int32Array(simulation.capacity);
    }

    /** Fills `out` and returns the number of records and the totals. */
    write(out: Float32Array, selected: number): { count: number; stats: Stats } {
        const s = this.simulation, { x, y, z, genes, traits, uid, capacity } = s;
        const { previous, phase, seen } = this;
        let sunFeeders = 0, grazers = 0, meatEaters = 0, swimming = 0, sick = 0;
        let o = 0;

        for (let k = 0; k < s.population; k++, o += STRIDE) {
            const i = s.alive[k], p = i * 3, g = i * GENE_COUNT;
            if (seen[i] !== uid[i]) {
                seen[i] = uid[i];
                previous[p] = x[i]; previous[p + 1] = y[i]; previous[p + 2] = z[i];
                phase[i] = uid[i] % 7;
            }
            const radius = traits.radius[i] * s.growth[i];
            const dx = x[i] - previous[p], dy = y[i] - previous[p + 1], dz = z[i] - previous[p + 2];
            const moved = Math.sqrt(dx * dx + dy * dy + dz * dz);
            // One hop per half turn. When it stops moving it still finishes the hop, to not hang in the air.
            // The cap keeps hops readable when the simulation runs faster than the screen.
            const rest = Math.PI - phase[i] % Math.PI;
            const advance = moved > 0.0015 ? Math.min(0.9, moved / radius * 0.75) : rest < Math.PI - 0.01 ? Math.min(0.35, rest) : 0;

            out[o] = previous[p]; out[o + 1] = previous[p + 1]; out[o + 2] = previous[p + 2];
            phase[i] += advance;
            if (phase[i] > 200 * Math.PI) phase[i] -= 200 * Math.PI;
            out[o + 3] = advance;
            out[o + 4] = previous[p] = x[i];
            out[o + 5] = previous[p + 1] = y[i];
            out[o + 6] = previous[p + 2] = z[i];
            out[o + 7] = radius;
            out[o + 8] = s.hx[i]; out[o + 9] = s.hy[i]; out[o + 10] = s.hz[i];
            out[o + 11] = phase[i];
            out[o + 12] = genes[g + G.red]; out[o + 13] = genes[g + G.green]; out[o + 14] = genes[g + G.blue];
            out[o + 15] = (s.inWater[i] ? StateBit.WATER : 0) + (uid[i] === selected ? StateBit.SELECTED : 0)
                + (s.activity[i] === 0 ? StateBit.ASLEEP : 0) + (s.sick[i] > 0 ? StateBit.SICK : 0) + s.effect[i] * StateBit.EFFECT;
            writeBody(s, i, out, o + 16);
            out[o + 27] = s.activity[i];

            const sun = s.eaten[p], plants = s.eaten[p + 1], meat = s.eaten[p + 2];
            if (sun > plants && sun > meat) sunFeeders++;
            else if (plants > meat) grazers++;
            else meatEaters++;
            swimming += s.inWater[i];
            if (s.sick[i] > 0) sick++;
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
            out[o + 27] = Math.min(1, s.meat[c] / Math.min(6, s.corpseMeat[c] * 0.5));
        }

        return {
            count: s.population + s.corpses,
            stats: {
                tick: s.tick, population: s.population, corpses: s.corpses, births: s.births,
                deaths: Object.fromEntries(CAUSES.map((name, c) => [name, s.deaths[c]])) as Stats['deaths'],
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
        const reach = s.traits.radius[i] * s.growth[i] * 2;
        if (px * px + py * py + pz * pz - along * along < reach * reach) { nearest = along; found = s.uid[i]; }
    }
    return found;
}
