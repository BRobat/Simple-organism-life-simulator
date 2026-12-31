import { Random } from './random.ts';

/**
 * Every gene is a number from 0 to 1, in plants and animals alike. The first block builds the body, the second drives behaviour,
 * the third only shows in those who have taken root, and the markers do nothing but define colour and therefore who counts as kin.
 */
export const GENES = [
    'size', 'speed', 'swimming', 'climbing', 'attack', 'armor', 'vision', 'photosynthesis',
    'diet', 'lifespan', 'fertility', 'immunity',
    'aggression', 'fear', 'social', 'waterAffinity',
    'roots', 'height', 'fruit', 'poison',
    'hands', 'upright', 'brain',
    'red', 'green', 'blue',
] as const;

export type GeneName = typeof GENES[number];
export const GENE_COUNT = GENES.length;
export const G = Object.fromEntries(GENES.map((name, i) => [name, i])) as Record<GeneName, number>;
export const FIRST_MARKER = G.red;

/** Genes that compete for the same tissue. Together they can use at most BODY_BUDGET. */
export const BUDGETED: GeneName[] = ['speed', 'swimming', 'climbing', 'attack', 'armor', 'vision', 'photosynthesis', 'hands', 'brain'];
export const BODY_BUDGET = 2.5;

/** With more roots than this a critter stays where it is: a plant, a mushroom, or something that waits for prey. */
export const ROOTED = 0.5;
/** Genes that compete in a rooted body. */
export const PLANT_BUDGETED: GeneName[] = [
    'speed', 'swimming', 'climbing', 'attack', 'armor', 'vision', 'photosynthesis', 'height', 'fruit', 'poison',
];
export const PLANT_BUDGET = 2.6;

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

    /** 1 for those who have taken root, 0 for those who walk or swim. */
    rooted: number;
    /** How far the roots or threads reach for food, or how much they help a sun feeder that rests. */
    roots: number;
    /** Full height of a plant, in world units. */
    tall: number;
    /** 0 to 1: how well a plant gets by without rain, and how well it stands cold. */
    drought: number;
    hardy: number;
    /** Energy in its fruit when they are ripe. */
    fruit: number;
    /** 0 to 1: how badly it agrees with those who eat it. */
    poison: number;

    /** 0 to 1: how far it sits up on its hind legs. */
    upright: number;
    /** 0 to 1: how well it can hold and handle things. At 0 it cannot at all. */
    grasp: number;
    /** 0 to 1: how quickly it finds out and learns what things are good for. */
    wits: number;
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
    if (genes[offset + G.roots] > ROOTED) return expressRooted(genes, offset);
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
    const roots = g('roots');
    const hands = g('hands') * share;
    const brain = g('brain') * share;
    // two legs free the other two, and give a better view. They are slower, less sure of foot and show the belly
    const upright = g('upright') * (1 - 0.8 * swimming);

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
        walkSpeed: (0.011 + 0.034 * speed) * (1 - 0.6 * swimming) * (1 - 0.35 * shell) * (1 - 0.25 * size) * (1 - 0.45 * leaves) * (1 - 1.2 * roots) * (1 - 0.2 * upright) * vigor,
        swimSpeed: (0.004 + 0.042 * swim) * (0.65 + 0.5 * speed) * (1 - 0.3 * leaves) * (1 - 1.2 * roots) * vigor,
        swim,
        maxSlope: 0.3 + 1.7 * grip * (1 - 0.25 * upright),
        damage: (1.5 + 24 * attack) * (0.5 + 0.8 * size),
        armor: 0.8 * shell * (1 - 0.25 * upright),
        vision: Math.min(MAX_VISION, (0.4 + (MAX_VISION - 0.4) * eyes) * (1 + 0.25 * upright)),
        photoGain: leaves * (1 - 0.6 * shell) * (1 - 0.4 * attack) * (1 - 0.5 * diet),
        plantGain: (1 - diet) ** 1.7 * (1 - 0.5 * attack) * (1 - 0.7 * leaves),
        meatGain: diet ** 1.7 * (1 - 0.95 * leaves),
        pace,
        upkeep: mass ** HEAT_LOSS * pace * (0.4 + 0.45 * speed + 0.3 * swimming + 0.3 * climbing + 0.4 * attack
            + 0.35 * shell + 0.2 * eyes + 0.2 * leaves + 0.35 * immunity + 0.1 * hands + 0.25 * brain),
        resistance: immunity,
        appetite: mass ** 0.75 * pace,
        lifespan: 1800 + LONGEVITY * slow - 1000 * fertility,
        litter: 1 + Math.floor(fertility * 3.999),
        birthSize: 0.7 - 0.35 * fertility,
        rooted: 0, roots, tall: 0, drought: 0, hardy: 0, fruit: 0, poison: 0,
        upright,
        // paws that are needed for walking are clumsy, and fins hold nothing
        grasp: Math.max(0, Math.min(1, (hands - 0.08) / 0.4)) * (0.4 + 0.6 * upright) * (1 - 0.8 * swimming) * (1 - 0.3 * shell),
        wits: brain,
    };
}

/**
 * The same genes in a body that has taken root. Fins let it live in water, armor becomes thick skin and thorns that
 * also hold water, a good grip holds on to cold mountains, and attack makes a trap. Speed and eyes are only a burden.
 */
function expressRooted(genes: ArrayLike<number>, offset: number): Traits {
    const g = (name: GeneName) => genes[offset + G[name]];
    let spent = 0;
    for (const name of PLANT_BUDGETED) spent += g(name);
    const share = Math.min(1, PLANT_BUDGET / spent);

    const size = g('size'), diet = g('diet'), slow = g('lifespan'), fertility = g('fertility');
    const wood = g('height') * share, leaves = g('photosynthesis') * share, shell = g('armor') * share;
    const attack = g('attack') * share, grip = g('climbing') * share, swim = g('swimming') * share;
    const fruit = g('fruit') * share, poison = g('poison') * share, idle = (g('speed') + g('vision')) * share;

    // the crown: how wide it is, and with that how much light it catches
    const radius = (0.05 + 0.075 * size) * (1 + 0.9 * wood);
    const area = (radius / 0.085) ** 2;
    const tall = 0.05 + 0.05 * size + 0.95 * wood ** 1.6 * (0.55 + 0.45 * size);
    const mass = area * (0.6 + 0.4 * leaves) + 1.8 * tall * wood;
    const pace = 1.35 - 0.7 * slow;

    return {
        radius, mass, pace, swim, tall, poison,
        maxHp: (12 + 26 * mass) * (1 + 0.3 * shell),
        maxEnergy: 12 + 30 * mass,
        walkSpeed: 0, swimSpeed: 0, maxSlope: 0,
        damage: attack > 0.25 ? 2 + 26 * attack : 0,
        armor: 0.85 * shell,
        vision: 0,
        photoGain: leaves * (1 - 0.35 * shell) * (1 - 0.35 * attack) * (1 - 0.6 * diet),
        plantGain: 0,
        meatGain: diet ** 1.7 * (1 - 0.9 * leaves),
        upkeep: pace * (area * (0.12 + 0.18 * leaves + 0.2 * shell + 0.25 * grip + 0.3 * swim + 0.45 * attack + 0.3 * poison + 0.35 * idle
            + 0.1 * g('immunity')) + 0.5 * tall * wood),
        appetite: area ** 0.75 * pace,
        resistance: g('immunity'),
        lifespan: (2600 + 1.6 * LONGEVITY * slow - 1000 * fertility) * (1 + 2.2 * wood),
        litter: 1 + Math.floor(fertility * 4.999),
        birthSize: 0.3 - 0.15 * fertility,
        rooted: 1,
        roots: (g('roots') - ROOTED) / (1 - ROOTED),
        drought: shell,
        hardy: Math.min(1, grip * 1.3),
        fruit: fruit > 0.15 ? 26 * fruit * (0.4 + 0.6 * area) : 0,
        upright: 0, grasp: 0, wits: 0,
    };
}

export function randomGenes(random: Random, out: Float32Array, offset: number): void {
    for (let g = 0; g < GENE_COUNT; g++) out[offset + g] = random.next();
    // food chains need far more eaters of plants than eaters of meat
    out[offset + G.diet] **= 2;
    // everyone starts out on their feet
    out[offset + G.roots] *= 0.35;
    // clever hands are something to evolve
    out[offset + G.hands] *= 0.4;
    out[offset + G.brain] *= 0.4;
    out[offset + G.upright] *= 0.4;
}

/** What can be released by hand: everyone different, a new family with a way of life, or relatives of a living critter. */
export const RELEASES = ['mixed', 'plants', 'mushrooms', 'sunFeeders', 'plantEaters', 'meatEaters', 'copies', 'design'] as const;
export type Release = typeof RELEASES[number];

/** Random genes of someone who lives off the given food, on land or in water. */
export function founderGenes(random: Random, out: Float32Array, offset: number, food: Release, water: boolean): void {
    if (food === 'plants' || food === 'mushrooms') return plantGenes(random, out, offset, water, food === 'mushrooms');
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

/** Random genes of someone with roots, who lives off light or off the dead. The rest of the body can be anything. */
export function plantGenes(random: Random, out: Float32Array, offset: number, water: boolean, mushroom = false): void {
    const set = (name: GeneName, from: number, to: number) => { out[offset + G[name]] = from + (to - from) * random.next(); };
    for (let g = 0; g < GENE_COUNT; g++) out[offset + g] = random.next();
    set('roots', 0.7, 1);
    // what nobody with roots needs, and what is rare
    for (const name of ['speed', 'vision', 'aggression', 'hands', 'upright', 'brain'] as const) set(name, 0, 0.12);
    for (const name of ['armor', 'attack', 'climbing', 'poison', 'fruit'] as const) out[offset + G[name]] **= 2;
    out[offset + G.height] **= 1.5;
    if (water) { set('swimming', 0.6, 0.9); set('climbing', 0, 0.1); } else set('swimming', 0, 0.12);
    set('waterAffinity', water ? 0.8 : 0, water ? 1 : 0.2);
    if (mushroom) {
        set('photosynthesis', 0, 0.05); set('diet', 0.85, 1); set('height', 0, 0.35); set('attack', 0, 0.1); set('armor', 0, 0.1);
    } else {
        set('photosynthesis', 0.65, 1); set('diet', 0, 0.2); set('attack', 0, 0.15);
        // leaves are green, more or less
        set('red', 0.1, 0.5); set('green', 0.5, 0.95); set('blue', 0.05, 0.45);
    }
}

/** Copies a parent's genes, mixing in the other parent's when there is one, with mutation. */
export function inherit(random: Random, genes: Float32Array, a: number, b: number, child: number, out = genes): void {
    for (let g = 0; g < GENE_COUNT; g++) {
        const parent = b >= 0 && random.next() < 0.5 ? b : a;
        let value = genes[parent + g];
        // markers drift slowly, so that relatives keep recognising each other for many generations
        if (g >= FIRST_MARKER) value += random.normal() * 0.008;
        else if (random.next() < 0.02) value += random.normal() * 0.18;
        else value += random.normal() * 0.02;
        out[child + g] = value < 0 ? -value : value > 1 ? 2 - value : value;
    }
    const was = genes[a + G.roots] > ROOTED, is = out[child + G.roots] > ROOTED;
    if (was !== is) transform(random, out, child, is);
}

/** Few children of plants that lose their roots manage to stand up. */
const STANDS_UP = 0.1;

/**
 * Taking root, or getting up again, is a new way of life. Legs and eyes wither in someone who never moves,
 * and what only plants use has been drifting in animals and starts small.
 */
function transform(random: Random, genes: Float32Array, o: number, rooted: boolean): void {
    const between = (from: number, to: number) => from + (to - from) * random.next();
    if (rooted) {
        genes[o + G.roots] = between(0.6, 0.8);
        for (const name of ['speed', 'vision', 'aggression', 'hands', 'upright', 'brain'] as const) genes[o + G[name]] *= 0.15;
        for (const name of ['height', 'fruit', 'poison', 'attack'] as const) genes[o + G[name]] **= 2;
    } else if (random.next() < STANDS_UP) {
        genes[o + G.roots] = between(0.1, 0.35);
        for (const name of ['speed', 'vision'] as const) genes[o + G[name]] = between(0.3, 0.7);
        for (const name of ['hands', 'upright', 'brain'] as const) genes[o + G[name]] = between(0, 0.3);
    } else {
        genes[o + G.roots] = between(ROOTED + 0.01, ROOTED + 0.1);
    }
}
