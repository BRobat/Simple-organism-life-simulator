import { Random } from './random.ts';

/**
 * Every gene is a number from 0 to 1. The first block builds the body, the second drives behaviour,
 * and the markers do nothing but define colour and therefore who counts as kin.
 */
export const GENES = [
    'size', 'speed', 'swimming', 'climbing', 'attack', 'armor', 'vision', 'photosynthesis',
    'diet', 'lifespan', 'fertility', 'immunity',
    'aggression', 'fear', 'social', 'waterAffinity',
    'red', 'green', 'blue',
] as const;

export type GeneName = typeof GENES[number];
export const GENE_COUNT = GENES.length;
export const G = Object.fromEntries(GENES.map((name, i) => [name, i])) as Record<GeneName, number>;
export const FIRST_MARKER = G.red;

/** Genes that compete for the same tissue. Together they can use at most BODY_BUDGET. */
export const BUDGETED: GeneName[] = ['speed', 'swimming', 'climbing', 'attack', 'armor', 'vision', 'photosynthesis'];
export const BODY_BUDGET = 2.4;

export const MAX_VISION = 1.5;
/** Small bodies lose heat faster than they can eat: below 0.75, being tiny is inefficient. */
const HEAT_LOSS = 0.4;
const LONGEVITY = 2200;
/** How much a slow life slows movement. */
const SLUGGISH = 0.4;

/** What a genome amounts to in the world. Speeds are world units per tick, energy costs are per tick. */
export interface Traits {
    radius: number;
    mass: number;
    maxHp: number;
    maxEnergy: number;
    walkSpeed: number;
    swimSpeed: number;
    /** 0 to 1. Below SAFE_SWIM a critter drowns in deep water, above SAFE_LAND it dries out on land. */
    swim: number;
    /** Steepest slope (rise over run) it can walk up. */
    maxSlope: number;
    damage: number;
    /** Share of incoming damage that armor absorbs. */
    armor: number;
    vision: number;
    photoGain: number;
    plantGain: number;
    meatGain: number;
    /** Tempo of living: metabolism, eating, growing and breeding all scale with it. */
    pace: number;
    upkeep: number;
    /** How fast it can take in energy, from any source. */
    appetite: number;
    /** 0 to 1, against catching a disease and against what it does. */
    resistance: number;
    lifespan: number;
    litter: number;
    /** Share of adult size that offspring start with. */
    birthSize: number;
}

export type TraitName = keyof Traits;
export const SAFE_SWIM = 0.3;
export const SAFE_LAND = 0.6;

/**
 * Genome to body. The trade-offs live here, and there are three kinds:
 *  - budget: body genes share BODY_BUDGET, so pushing one up shrinks the others;
 *  - conflict: some pairs directly work against each other (fins do not climb, shells do not swim);
 *  - upkeep: everything that is built has to be fed.
 */
export function express(genes: ArrayLike<number>, offset = 0): Traits {
    const g = (name: GeneName) => genes[offset + G[name]];
    let spent = 0;
    for (const name of BUDGETED) spent += g(name);
    const share = Math.min(1, BODY_BUDGET / spent);

    const size = g('size');
    const speed = g('speed') * share;
    const swimming = g('swimming') * share;
    const climbing = g('climbing') * share;
    const attack = g('attack') * share;
    const shell = g('armor') * share;
    const eyes = g('vision') * share;
    const leaves = g('photosynthesis') * share;
    const diet = g('diet');
    const slow = g('lifespan');
    const fertility = g('fertility');
    const immunity = g('immunity');

    const radius = 0.045 + 0.08 * size;
    const mass = (radius / 0.085) ** 2;
    const pace = 1.35 - 0.7 * slow;
    const vigor = 1.2 - SLUGGISH * slow;
    const swim = swimming * (1 - 0.4 * climbing) * (1 - 0.35 * shell);
    const grip = climbing * (1 - 0.75 * swimming) * (1 - 0.4 * size);

    return {
        radius,
        mass,
        maxHp: (25 + 75 * size) * (1 + 0.3 * shell),
        maxEnergy: 15 + 55 * mass,
        walkSpeed: (0.011 + 0.034 * speed) * (1 - 0.6 * swimming) * (1 - 0.35 * shell) * (1 - 0.25 * size) * (1 - 0.45 * leaves) * vigor,
        swimSpeed: (0.004 + 0.042 * swim) * (0.65 + 0.5 * speed) * (1 - 0.3 * leaves) * vigor,
        swim,
        maxSlope: 0.3 + 1.7 * grip,
        damage: (1.5 + 24 * attack) * (0.5 + 0.8 * size),
        armor: 0.8 * shell,
        vision: 0.4 + (MAX_VISION - 0.4) * eyes,
        photoGain: leaves * (1 - 0.6 * shell) * (1 - 0.4 * attack) * (1 - 0.5 * diet),
        plantGain: (1 - diet) ** 1.7 * (1 - 0.5 * attack) * (1 - 0.7 * leaves),
        meatGain: diet ** 1.7 * (1 - 0.95 * leaves),
        pace,
        upkeep: mass ** HEAT_LOSS * pace * (0.4 + 0.45 * speed + 0.3 * swimming + 0.3 * climbing + 0.4 * attack
            + 0.35 * shell + 0.2 * eyes + 0.2 * leaves + 0.35 * immunity),
        resistance: immunity,
        appetite: mass ** 0.75 * pace,
        lifespan: 1800 + LONGEVITY * slow - 1000 * fertility,
        litter: 1 + Math.floor(fertility * 3.999),
        birthSize: 0.7 - 0.35 * fertility,
    };
}

export function randomGenes(random: Random, out: Float32Array, offset: number): void {
    for (let g = 0; g < GENE_COUNT; g++) out[offset + g] = random.next();
    // food chains need far more eaters of plants than eaters of meat
    out[offset + G.diet] **= 2;
}

/** What can be released by hand: everyone different, a new family with a way of life, or relatives of a living critter. */
export const RELEASES = ['mixed', 'sunFeeders', 'plantEaters', 'meatEaters', 'copies'] as const;
export type Release = typeof RELEASES[number];

/** Random genes of someone who lives off the given food, on land or in water. */
export function founderGenes(random: Random, out: Float32Array, offset: number, food: Release, water: boolean): void {
    const set = (name: GeneName, from: number, to: number) => { out[offset + G[name]] = from + (to - from) * random.next(); };
    // the budget can shrink fins below what is safe, so try again until the body fits the place
    for (let attempt = 0; attempt < 50; attempt++) {
        randomGenes(random, out, offset);
        if (water) { set('swimming', 0.7, 1); set('climbing', 0, 0.1); set('armor', 0, 0.2); }
        else set('swimming', 0, 0.15);
        set('waterAffinity', water ? 0.8 : 0, water ? 1 : 0.2);
        if (food === 'sunFeeders') { set('photosynthesis', 0.7, 1); set('diet', 0, 0.2); set('attack', 0, 0.2); }
        else if (food === 'plantEaters') { set('photosynthesis', 0, 0.08); set('diet', 0, 0.12); set('attack', 0, 0.3); }
        else if (food === 'meatEaters') {
            set('photosynthesis', 0, 0.05); set('diet', 0.88, 1); set('attack', 0.5, 0.9); set('speed', 0.5, 0.9); set('aggression', 0.6, 1);
        }
        const { swim } = express(out, offset);
        if (water ? swim >= SAFE_SWIM : swim <= SAFE_LAND) return;
    }
}

/** Copies a parent's genes, mixing in the other parent's when there is one, with mutation. */
export function inherit(random: Random, genes: Float32Array, a: number, b: number, child: number): void {
    for (let g = 0; g < GENE_COUNT; g++) {
        const parent = b >= 0 && random.next() < 0.5 ? b : a;
        let value = genes[parent + g];
        // markers drift slowly, so that relatives keep recognising each other for many generations
        if (g >= FIRST_MARKER) value += random.normal() * 0.008;
        else if (random.next() < 0.02) value += random.normal() * 0.18;
        else value += random.normal() * 0.02;
        genes[child + g] = value < 0 ? -value : value > 1 ? 2 - value : value;
    }
}
