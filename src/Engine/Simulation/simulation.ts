import { BODY_SHAPE, writeBody } from './body.ts';
import { FIRST_MARKER, G, GENE_COUNT, ROOTED, SAFE_LAND, SAFE_SWIM, express, founderGenes, inherit, plantGenes, randomGenes } from './genes.ts';
import type { TraitName, Traits } from './genes.ts';
import { M, MEME_COUNT, bend, copyMeme, foresight, inventMeme, reason, samePeople } from './culture.ts';
import { Feuds, WAR } from './war.ts';
import type { MemeName } from './culture.ts';
import { Grid } from './grid.ts';
import { ALL_SKILLS, Item, Items, SKILLS, Skill, Use } from './items.ts';
import { ALL_KINDS, BURNS, EDGE, KINDS, LENGTH, RAW, TOUGH, blow, fired, haftOf, headOf, isJoined, isMetal, join, remains, struck, worked } from './materials.ts';
import { CRAFT_COUNT, Craft, apprentice, exercise } from './crafts.ts';
import { FOOD, SHELF, offer, price, put, space } from './trade.ts';
import { HOUSES, MAX_FUEL, MAX_POTS, MAX_STONE, MAX_WOOD, Machine, QUALITIES, Structures, houseFor } from './structures.ts';
import { Noise } from './noise.ts';
import { Random } from './random.ts';
import { Terrain } from './terrain.ts';
import type { Brush, Vec3 } from './terrain.ts';
import type { Release } from './genes.ts';
import type { TerrainSettings } from './terrain.ts';
import { BLAST, BURNING, Disasters } from './disasters.ts';

export interface SimulationSettings extends TerrainSettings {
    /** Animals and plants to begin with. */
    organisms: number;
    plants: number;
    /** No more animals or plants are born than this. */
    maxPopulation: number;
    maxPlants: number;
    gravity: number;
    /** How often diseases break out. 0 turns them off. */
    disease: number;
    /** How often volcanoes erupt. 0 turns them off. */
    volcanoes: number;
    /** Sunlight per area. All life feeds on it in the end, so it decides how crowded the planet gets. */
    sunlight: number;
}

export const DEFAULT_SETTINGS: SimulationSettings = {
    seed: 1,
    organisms: 3000,
    plants: 18000,
    maxPopulation: 15000,
    maxPlants: 30000,
    radius: 24,
    water: 0.5,
    mountains: 1,
    gravity: 1,
    disease: 1,
    volcanoes: 1,
    sunlight: 1,
};

export const TICKS_PER_SECOND = 30;
export const DAY_LENGTH = 3000;
/** The first day is day 1. */
export const dayOf = (tick: number) => Math.floor(tick / DAY_LENGTH) + 1;

/** Critters look around and decide every few ticks, in turns. They move and act every tick. */
const THINK_INTERVAL = 4;
/** Neighbours considered per decision. Keeps dense crowds from getting quadratic. */
const MAX_NEIGHBOURS = 48;
const GRID_CELL = 0.8;
/** Plants stand still, so they live in strides of this many ticks, in turns, and are filed again only now and then. */
const PLANT_INTERVAL = 16;
const PLANT_GRID_INTERVAL = 24;
const PLANT_CELL = 0.5;
/** They look at their neighbours once in this many strides. */
const SHADE_INTERVAL = 4;
/** Soil recovers in this many slices, one per tick. */
const SOIL_SLICES = 60;
/** Terrain cells along each side of a patch of soil. */
const SOIL_CELLS = 4;

// Energy economy, per tick unless noted
const UPKEEP = 0.035;
const MOVE_COST = 0.03;
const PHOTO_INCOME = 1.3;
const SUN_POWER = 7;          // energy that the noon sun gives a unit of area per tick, for all leaves there together
const SUN_PATCHES = 2;         // patches of soil along each side of the areas it is shared in
const UNDERGROWTH = 0.15;      // how high leaves on the ground count as
const SUN_INTERVAL = 64;       // ticks between two counts of the leaves
const SHADE = 120;             // how much crowding cuts sunlight
const SHADE_RANGE = 0.6;
const GRAZE_RATE = 0.9;
/** Share of a grown plant that grazing cannot get at, from which it grows back. Sprouts are eaten whole. */
const STUMP = 0.2;
const SPROUT = 0.4;
const REGROWTH = 0.004;       // share of the leaves per tick
/** Plants considered when looking for food. */
const MAX_PLANTS = 40;
const FEED_RATE = 2.2;
const MEAT_PER_MASS = 80;      // energy in a body, which is also what it takes to grow one

// Plants, per tick unless noted
const LEAF_INCOME = 8;
const ROT_INCOME = 0.75;       // what mushrooms get out of damp litter
const PLANT_UPKEEP = 0.33;
const DORMANT = 0.08;          // share of the upkeep that is left at night
const NIGHT_RESERVE = 0.3;    // share of its reserves that a plant does not spend on new leaves
const ROT_YIELD = 0.6;         // there is less in it than in fresh meat
const CROWDING = 3;            // how much taller neighbours cut the light
const MUSHROOM_ROOM = 0.18;   // the same for mushrooms
const ELBOW_ROOM = 0.185;     // no seed sprouts closer than this to another plant, and further from wide ones
const GROWTH_COST = 50;        // energy for each unit of mass
const RIPENING = 0.0012;       // share of the full fruit
const SEEDLING = 0.05;         // room a carried seed needs beside a house
const SEED_SIZE = 0.2;         // of a grown plant
const SEED_RESERVE = 0.25;     // share of a grown plant's reserves
const SEED_LIFE = 700;         // ticks an animal carries a seed for, at most

// Soil. Plants draw on it, and weathering rock and litter put it back. Litter is everything that was alive:
// carcasses, droppings and dead plants. It rots by itself, and faster with mushrooms.
const SOIL_ENERGY = 2400;       // energy that plants can make out of a unit of area of rich soil
const WEATHERING = 0.001;
const ROT = 0.0012;            // share of the litter that turns into soil
const DROPPINGS = 0.6;        // share of what is eaten
const CORPSE_DECAY = 0.0005;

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

// Things and what they are used for. Everybody has to find out alone, or see somebody else do it.
const ITEM_DENSITY = 5.6;      // most of them per unit of area
const FIBRE_FALLS = 0.004;     // chance per stride of a grown plant that is no tree
const HIDE_REMAINS = 0.35;     // chance per carcass, for a big one
const WEAVES = 0.02;           // chance per look around with something soft in hand
const WEAVING_FOUND = 0.012;   // the same for somebody clever who does not know how
const CLOAK_WARMS = 0.25;      // share of the upkeep it saves in the cold, and 0.4 of that where it is warm
const CLOAK_STOPS = 0.12;      // share of a blow
const WORK = 0.1;              // what a moment of work teaches, next to a finished piece
const WORN_OUT = 0.0003;       // chance per look around
const TRIES = 0.15;            // how keen somebody clever is who has never traded
const TRADE_RANGE = 3.5;
const TRIP_CHANCE = 0.2;       // chance per look around that the keenest trader leaves
const LOAD = 2;                // portions in bare paws
const BASKET_HOLDS = 4;        // and that many more on the back
const GOODWILL = 0.08;         // how much of a grudge a trade makes up for
const CLAY_APPEARS = 0.5;      // the same on shores
const SHAPING_FOUND = 0.5;     // chance that somebody clever sees how sharp the pieces of a broken stone are
const POTS_KEEP = 0.5;         // how much slower food rots for each pot
const STONES_APPEAR = 0.5;     // per tick, when there are none
const STICK_FALLS = 0.007;     // chance per stride of a grown tree
const BONE_REMAINS = 0.35;     // chance per carcass
const STICK_LIFE = 7000;
const BONE_LIFE = 5000;
const STONE_LIFE = 40000;
const ITEM_SIGHT = 0.8;        // share of its sight within which it notices what lies around
const DIG_HUNGER = 0.7;        // whoever is hungrier than this has other worries than digging
const DISCOVERY = 0.05;        // chance per use, for somebody very clever who does not know yet
const IMITATION = 0.3;         // chance per look at somebody who shows how
const TELLING = 0.1;           // chance per look around that a neighbour explains something, among those with culture
const YOUTH = 2;               // times faster the young learn
const STUDY = 0.02;            // chance per look around at home to understand something that others have done there
const SHOWING = 25;            // ticks a use can be seen
const WEAR = 0.012;            // chance per blow that a tool breaks. Bites come every tick, and count for less
const EASY = 10;                // hitting with a thing is so obvious that it is found out this much faster
const SWAP = 1.2;              // times better something has to be to put down what is in the hand
const DIGS = 0.45;             // how hard a thing has to be to dig ore with
const NO_USE = 0.2;            // whoever holds something as bad as this for the job does not even try
const JOIN_FOUND = 0.02;       // chance per try to find out how two things hold together

// Huts, and shaping the land around them.
const HUT_DENSITY = 0.3;       // most of them per unit of area
const HUT_SPACING = 0.55;
const HOME_RANGE = 2.2;        // how far away a home is still a home
const ABANDONED = 600;         // ticks that a hut has to stand empty before others may move in
const BREAKS_OFF = 0.03;       // chance per bite of a tree that a builder takes a stick with it
const FOUNDING = 0.02;         // chance per look around to start a hut, with a stick in hand
const WOOD_LASTS = 5000;       // ticks per stick, and per stone
const STONE_LASTS = 20000;
const STORE_ROT = 0.0002;      // per tick
const DIG_STEP = 0.02;
const DIG_CHANCE = 0.4;       // per look around
const DIG_COST = 2.5;          // energy per unit of height
const EDIT_INTERVAL = 64;
/** Ticks between two times that everyone is filed by place, see `tidy`. */
const TIDY_INTERVAL = 240;
/** With fewer critters than this, all of them are close enough in memory anyway. */
const TIDY_FROM = 4000;

// Fire. Wood and coal are stored energy: a hearth turns them into warmth, cooked food and copper.
const STICK_FUEL = 6;
const COAL_FUEL = 30;
const BURN = 0.008;            // per tick
const DEN_CHANCE = 0.03;       // chance per look around to settle down in a den
const DEN_SPACING = 0.4;
const DEN_COST = 0.05;         // share of its energy
const CLEARING = 0.1;          // work to clear a plant away, as a share of what it took to grow
const CLEARS = 0.15;           // share of its energy somebody puts into that before it looks for another place
const LEAVES_HOME = 0.0007;    // chance per look around
const CONVINCES = 0.03;        // chance per look around in a good house to start to like building
const TIRES = 0.9993;          // share of a good rest that is left after a tick: half of it lasts for half a minute
const FRESH = 0.25;            // how much less the well rested need
const NURSERY = 1;             // and how much faster their young grow, without eating more
const CLEAN = 0.6;             // share of the squalor it keeps out
const HEIRLOOM = 0.7;          // how much less gets lost when they have young
const DEVOTED = 0.2;           // and how much more of their energy they give them
const WARMTH = 0.6;            // that much more shelter
const COOKING = 0.5;           // extra energy out of a meal, paid by the fire
const SMOKE = 0.3;             // how fast food rots over a fire, relative to usual
const FIRE_GUARD = 0.2;        // animals are afraid of it
const SPARKS = 0.0015;         // chance per 64 ticks that it sets the house on fire, without stones around it
const FIRE_FOUND = 0.008;      // chance per look around, for somebody clever who has a home and a stone in hand
const LAVA_SHOWS = 0.05;       // the same with a stick on hot rock

// Ore and coal lie in veins under some patches of the land, and run out.
const VEIN_SIZE = 14;          // pieces in the best patches
const OUTCROPS = 0.15;         // share of the room that lumps fill which come to light by themselves
const MINING_FOUND = 0.08;     // chance per look around, for somebody clever who makes fire, with a stone on top of a vein
const SMELTING_FOUND = 0.01;   // the same at a fire with ore in hand
const MINE_CHANCE = 0.25;      // per look around
const MINE_COST = 0.5;         // energy per piece
const MINE_RANGE = 2.6;        // from home
const PIT = 0.05;              // how much deeper a pit gets with each piece
const SMELT_FUEL = 12;
const LUMP_LIFE = 20000;
const COPPER_LIFE = 80000;

// Machines. Each is made out of a copper axe, and stands next to a house.
const MILLS_FOUND = 0.02;      // chance per look around, for somebody clever at home with copper in hand
const STEAM_FOUND = 0.02;      // the same for who knows mills and has a good fire
const STEAM_FUEL = 40;         // needed to start an engine
const MILL_SPACING = 1.6;
const ENGINE_SPACING = 3;
const MILL_RANGE = 1.3;        // how far its water gets
const WATER_RISES = 0.05;      // per 64 ticks
const WATER_DRIES = 0.00015;   // per tick
const ENGINE_BURN = 0.03;      // per tick, on top of the hearth
const ENGINE_DIGS = 0.4;       // chance per 64 ticks
const ENGINE_RANGE = 2.2;
const SMOKE_ROOM = 14;         // fuel that it takes to fill the air above a unit of area
const SMOG_CLEARS = 0.00005;   // share per tick
const SMOG_DIMS = 0.45;        // share of the sunlight that the thickest smog takes

// Filth. Everybody leaves some, and where too many live it makes them ill and few are born.
const FILTH = 0.0015;          // per look around, for a body of mass 1 on a unit of area
const CARRION = 0.05;          // per unit of rotting meat
const FILTH_FADES = 0.0005;    // share per tick on dry land. Rain doubles it
const TIDE = 4;                // times faster in the sea
const PLAGUE = 0.0006;         // chance per look around to fall ill where the filth is 1
const BARREN = 6;              // that many times longer between broods there. It hardly matters while the place is half clean
const MANURE = 0.1;            // soil out of filth
const SQUALOR = 0.1;           // health lost per tick for everything above 1, the weakest first
const FIELD = 1;               // how far around a home seeds are sown
const MILK = 0.9;              // energy per tick, next to 0.9 for leaves and 2.2 for meat
const MILK_YIELD = 0.8;        // and what is left of it in who drinks it
const MILK_LEFT = 0.4;         // share of its energy below which an animal gives none
const SWEEPS = 0.03;           // share of it that the cleanest dig in per look around

// War. A grudge grows with everything one people suffers from another, and fades when nothing happens.
const BLOW = 0.004;            // per hit
const DEATH = 0.06;
const PREY = 0.1;              // share of that when it is only about food
const THEFT = 0.25;
const ALLIES = 0.25;           // strength that each friend around adds
const RAID_RANGE = 4;
const RAID_CHANCE = 0.06;      // per look around
const BORDER = 0.5;            // how close the fierce let a stranger come, around their homes
const RAID_WORTH = 8;          // energy that there has to be
const LOOT = 0.6;              // most that one can carry, as a share of its own energy
const TORCH = 0.7;             // chance that a raider who can make fire burns the house of an enemy

/** Ticks that a kind lies around, by Item. */
const LIFE = [0, STONE_LIFE, STICK_LIFE, BONE_LIFE, LUMP_LIFE, LUMP_LIFE, COPPER_LIFE, LUMP_LIFE, STONE_LIFE, STONE_LIFE, STICK_LIFE, STICK_LIFE, STICK_LIFE, STICK_LIFE, COPPER_LIFE];
/** What is worked by hand, and what it becomes. */
const SOFT = [[Item.FIBRE, Item.BASKET], [Item.HIDE, Item.CLOAK]] as const;
const lifeOf = (kind: number) => isJoined(kind) ? Math.min(LIFE[headOf(kind)], LIFE[haftOf(kind)]) : LIFE[kind];

/** Critters whose colors differ less than this are one species. */
export const KIN_DISTANCE_SQ = 0.16 ** 2;
const ATTACK_COOLDOWN = 12;
const ALARM_TICKS = 45;
const EFFECT_TICKS = 10;

export const Activity = { REST: 0, WANDER: 1, GRAZE: 2, HUNT: 3, FEED: 4, FLEE: 5, FIGHT: 6, GROW: 7, DORMANT: 8, RAID: 9, TEND: 10, TRADE: 11 } as const;
export const Effect = { NONE: 0, ATTACK: 1, HURT: 2, BIRTH: 3 } as const;
export const CAUSES = ['hunger', 'age', 'killed', 'drowned', 'driedOut', 'disease', 'burned', 'meteorite'] as const;
const Cause = { HUNGER: 0, AGE: 1, KILLED: 2, DROWNED: 3, DRIED: 4, DISEASE: 5, BURNED: 6, METEORITE: 7 } as const;

type TraitArrays = Record<TraitName, Float32Array>;

// Puts the values of `order[i]` at i. There is one of these for each width, because a loop that meets only one kind of array is several times faster.
function gather4(values: Uint32Array, order: Int32Array, size: number): void {
    const old = values.slice();
    for (let i = 0, to = 0; i < order.length; i++) for (let from = order[i] * size, end = from + size; from < end; from++) values[to++] = old[from];
}
function gather2(values: Uint16Array, order: Int32Array): void {
    const old = values.slice();
    for (let i = 0; i < order.length; i++) values[i] = old[order[i]];
}
function gather1(values: Uint8Array, order: Int32Array): void {
    const old = values.slice();
    for (let i = 0; i < order.length; i++) values[i] = old[order[i]];
}

type Movable = Float32Array | Int32Array | Int16Array | Uint16Array | Uint8Array;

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
    /** Everyone alive, and how many of them are plants. */
    population = 0;
    plants = 0;
    corpses = 0;
    /** Of animals. Plants come and go by the thousands, so theirs are counted apart. */
    births = 0;
    plantBirths = 0;
    plantDeaths = 0;
    plantsEaten = 0;
    /** Plants born to animals, and animals born to plants. */
    tookRoot = 0;
    pulledUp = 0;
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
    readonly cell: Int32Array;             // terrain cell it stands on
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

    readonly items: Items;
    /** What an animal has in its hands, see Item, and the uses it knows, one bit each. */
    readonly holding: Uint8Array;
    readonly knows: Uint16Array;
    /** What it has on its back, by Item. */
    readonly wears: Uint8Array;
    /** How good it is at each of CRAFTS, 0 to 1. */
    readonly practice: Float32Array;
    /** Goods a trader carries, and how many. */
    private readonly cargo: Uint8Array;
    private readonly load: Uint8Array;
    /** 3 on the way home to load up, 1 on the way to the other house, 2 on the way back, and which house that is. */
    private readonly trip: Uint8Array;
    private readonly dest: Int32Array;
    private readonly destUid: Int32Array;
    private readonly nearby = new Int32Array(24);
    /** Tick at which it last used its tool, for others to see. */
    readonly usedAt: Int32Array;
    /** The item it is on its way to, or -1. */
    private readonly wanted: Int32Array;
    /** The skill it showed last, at `usedAt`. */
    readonly shows: Uint16Array;
    /** The patch it goes to for ore or coal, or -1. */
    private readonly mine: Int32Array;
    /** Pieces of coal and ore left per patch of soil. */
    readonly coal: Float32Array;
    readonly ore: Float32Array;
    readonly structures: Structures;
    /** The hut an animal lives in, or -1, and how well that shelters it right now, from weather and from enemies. */
    readonly home: Int32Array;
    private readonly homeUid: Int32Array;
    readonly shelter: Float32Array;
    /** How well it slept: the shelter it had, which wears off over the day. */
    readonly rested: Float32Array;
    private readonly guard: Float32Array;
    /** Huts ever built, energy put into stores, earth moved. */
    built = 0;
    stored = 0;
    earth = 0;
    /** Pieces dug out of the ground, copper made, and houses lost to their own hearth, so far. */
    mined = 0;
    smelted = 0;
    burntDown = 0;
    /** Machines put up so far, and how thick the smoke in the air is, 0 to 1. */
    invented = 0;
    smog = 0;
    /** What peoples hold against each other. Animals killed by another people in a fight, raids that got something, houses burnt by raiders. */
    readonly feuds = new Feuds();
    fallen = 0;
    raids = 0;
    razed = 0;
    /** The hut an animal is on its way to rob, or -1, and the energy it carries home from there. */
    readonly raid: Int32Array;
    private readonly raidUid: Int32Array;
    readonly loot: Float32Array;
    /** Friends around it. */
    private readonly allies: Uint8Array;
    /** Filth per patch of soil. 1 is what makes a place unhealthy. */
    readonly filth: Float32Array;
    private readonly patchArea: number;
    /** Water that mills bring, per patch of soil, 0 to 1. It adds to the rain. */
    readonly water: Float32Array;
    /** What everybody has picked up from others, MEME_COUNT values each, see culture.ts. */
    readonly memes: Float32Array;
    /** Memes thought up and taken over from others, meals given away, seeds sown with care. */
    ideas = 0;
    copied = 0;
    gifts = 0;
    planted = 0;
    /** Tools put together out of two things. */
    joined = 0;
    /** Skills learned from what others left behind in a house. */
    studied = 0;
    /** Stones split into sharp flakes, and pots made. */
    flaked = 0;
    potted = 0;
    /** Baskets and cloaks made, bronze cast, and bargains between houses. */
    woven = 0;
    alloyed = 0;
    trades = 0;
    /** Nests and holes made. */
    denned = 0;
    /** Of those, how many near a home. */
    fields = 0;
    /** Energy milked from living animals. */
    milked = 0;
    /** Uses found out alone, and seen from others. */
    discoveries = 0;
    lessons = 0;
    private readonly worth = new Float32Array(KINDS);
    /** Next to that, 1 for what it would rather join with what it holds than swap it for. */
    private readonly joins = new Uint8Array(KINDS);

    /** Energy ripe in the fruit of a plant. */
    readonly ripe: Float32Array;
    /** The seed an animal has eaten: ticks until it drops, and its genes. */
    private readonly carried: Int16Array;
    /** How much fruit the plant bore that a carried seed is from. */
    private readonly seedWorth: Float32Array;
    /** 1 while an animal wants the milk of its target, and not its meat. */
    private readonly milks: Uint8Array;
    private readonly seeds: Float32Array;
    private readonly seedGeneration: Int32Array;

    /** Nutrients per patch of soil, 1 is rich, and the patch every terrain cell belongs to. */
    readonly soil: Float32Array;
    /** Light that the leaves in each stretch of ground could use since the last count, times their height, and the share of it they get for each unit of height. */
    private readonly leaves: Float32Array;
    /** Which of these areas a patch of soil belongs to, and how large they are. */
    private readonly sunOf: Int32Array;
    private readonly sunArea: Float32Array;
    readonly sunShare: Float32Array;
    /** Dead matter on each patch, in the same unit. */
    readonly litter: Float32Array;
    readonly patchOf: Int32Array;
    private readonly patchCell: Int32Array;
    private readonly patchEnergy: number;

    private readonly freeCritters: Int32Array;
    private readonly freeCorpses: Int32Array;
    private readonly grid: Grid;
    private readonly plantGrid: Grid;
    private readonly gridIds: Int32Array;
    /** How many times everyone got a new id, see `tidy`. */
    tidied = 0;
    private nextUid = 1;
    private sunX = 1;
    private sunZ = 0;

    constructor(settings: SimulationSettings) {
        this.settings = settings;
        this.terrain = new Terrain(settings);
        this.random = new Random(settings.seed + 7);

        const n = this.capacity = Math.max(1, settings.maxPopulation, settings.organisms) + Math.max(0, settings.maxPlants, settings.plants);
        const f = (size = n) => new Float32Array(size);
        this.alive = new Int32Array(n);
        this.dead = new Int32Array(n);
        this.x = f(2 * n); this.y = f(2 * n); this.z = f(2 * n);
        this.genes = f(n * GENE_COUNT);
        this.traits = Object.fromEntries(
            Object.keys(express(new Float32Array(GENE_COUNT).fill(0.5))).map((name) => [name, f()])
        ) as TraitArrays;
        this.uid = new Int32Array(2 * n);
        this.cell = new Int32Array(2 * n);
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
        this.wears = new Uint8Array(n); this.practice = new Float32Array(n * CRAFT_COUNT);
        this.cargo = new Uint8Array(n); this.load = new Uint8Array(n); this.trip = new Uint8Array(n); this.dest = new Int32Array(n); this.destUid = new Int32Array(n);
        this.holding = new Uint8Array(n); this.knows = new Uint16Array(n);
        this.memes = new Float32Array(n * MEME_COUNT).fill(-1);
        this.home = new Int32Array(n).fill(-1); this.homeUid = new Int32Array(n);
        this.shelter = f(); this.rested = f(); this.guard = f();
        this.structures = new Structures(Math.ceil(HUT_DENSITY * 4 * Math.PI * settings.radius ** 2), settings.radius + this.terrain.ceiling + 0.1);
        this.usedAt = new Int32Array(n).fill(-SHOWING); this.wanted = new Int32Array(n).fill(-1);
        this.shows = new Uint16Array(n); this.mine = new Int32Array(n).fill(-1);
        this.raid = new Int32Array(n).fill(-1); this.raidUid = new Int32Array(n); this.loot = new Float32Array(n); this.allies = new Uint8Array(n);
        this.items = new Items(Math.ceil(ITEM_DENSITY * 4 * Math.PI * settings.radius ** 2), settings.radius + this.terrain.ceiling + 0.1);
        this.seedWorth = f(); this.milks = new Uint8Array(n);
        this.ripe = f(); this.carried = new Int16Array(n); this.seeds = f(n * GENE_COUNT); this.seedGeneration = new Int32Array(n);
        this.freeCritters = Int32Array.from({ length: n }, (_, i) => n - 1 - i);
        this.freeCorpses = Int32Array.from({ length: n }, (_, i) => 2 * n - 1 - i);

        this.grid = new Grid(settings.radius + this.terrain.ceiling + 0.1, GRID_CELL, 2 * n);
        this.gridIds = new Int32Array(2 * n);

        this.plantGrid = new Grid(settings.radius + this.terrain.ceiling + 0.1, PLANT_CELL, n);

        const { resolution } = this.terrain, side = Math.ceil(resolution / SOIL_CELLS), patches = 6 * side * side;
        this.soil = f(patches);
        this.litter = f(patches).fill(0.05);
        this.patchCell = new Int32Array(patches);
        this.patchOf = new Int32Array(6 * resolution * resolution);
        for (let c = 0; c < this.patchOf.length; c++) {
            const a = c % resolution, b = Math.floor(c / resolution) % resolution, face = Math.floor(c / resolution ** 2);
            const patch = this.patchOf[c] = (face * side + Math.floor(b / SOIL_CELLS)) * side + Math.floor(a / SOIL_CELLS);
            if (a % SOIL_CELLS === SOIL_CELLS >> 1 && b % SOIL_CELLS === SOIL_CELLS >> 1) this.patchCell[patch] = c;
        }
        for (let p = 0; p < patches; p++) this.soil[p] = this.bedrock(p);
        this.coal = f(patches); this.ore = f(patches);
        this.water = f(patches);
        this.layVeins();
        // a tree needs more ground than one patch, so the sun is shared over a few of them
        const wide = Math.ceil(side / SUN_PATCHES);
        this.sunOf = Int32Array.from({ length: patches }, (_, p) => {
            const a = p % side, b = Math.floor(p / side) % side, face = Math.floor(p / side ** 2);
            return (face * wide + Math.floor(b / SUN_PATCHES)) * wide + Math.floor(a / SUN_PATCHES);
        });
        this.leaves = new Float32Array(6 * wide * wide);
        this.sunShare = new Float32Array(6 * wide * wide).fill(1);
        this.sunArea = new Float32Array(6 * wide * wide);
        for (const field of this.sunOf) this.sunArea[field] += 4 * Math.PI * settings.radius ** 2 / patches;
        this.patchArea = 4 * Math.PI * settings.radius ** 2 / patches;
        this.filth = new Float32Array(patches);
        this.patchEnergy = SOIL_ENERGY * this.patchArea;

        this.disasters = new Disasters(this.terrain, new Random(settings.seed + 13), settings.volcanoes);
        this.populate();
        for (let k = this.items.capacity; k > 0; k--) this.addStone();
    }

    /** Coal lies under the lowlands and copper under the hills, both in clusters. */
    private layVeins(): void {
        const { terrain, coal, ore, patchCell } = this, noise = new Noise(this.settings.seed + 211), d = terrain.cellDirections;
        const often = terrain.radius / 1.1;
        for (let p = 0; p < patchCell.length; p++) {
            const o = patchCell[p] * 3, x = d[o], y = d[o + 1], z = d[o + 2], h = terrain.heightAt(x, y, z) / terrain.scale;
            if (h < 0.02) continue;
            const seam = noise.at(x * often, y * often, z * often) - (h < 0.3 ? 0.5 : 0.75);
            const lode = noise.at(x * often + 40, y * often + 40, z * often + 40) - (h > 0.2 ? 0.45 : 0.7);
            if (seam > 0) coal[p] = Math.ceil(VEIN_SIZE * Math.min(1, 0.3 + seam * 3));
            if (lode > 0) ore[p] = Math.ceil(VEIN_SIZE * Math.min(1, 0.3 + lode * 3));
        }
    }

    private populate(): void {
        const { organisms, plants } = this.settings, { random, terrain, genes } = this;
        for (let k = 0; k < organisms + plants; k++) {
            const i = this.freeCritters[this.capacity - 1 - this.population], g = i * GENE_COUNT;
            let x = 0, y = 0, z = 1;
            const anywhere = () => {
                y = random.signed();
                const angle = random.next() * Math.PI * 2, ring = Math.sqrt(1 - y * y);
                x = ring * Math.cos(angle); z = ring * Math.sin(angle);
                return terrain.heightAt(x, y, z);
            };
            // give founders a fair start: look a few times for a spot where they can live
            if (k < plants) {
                let h = anywhere();
                for (let attempt = 0; attempt < 12 && (h < -0.5 || terrain.cold[terrain.cell] > 0.6); attempt++) h = anywhere();
                plantGenes(random, genes, g, h < 0, random.next() < 0.06);
            } else {
                randomGenes(random, genes, g);
                const swim = express(genes, g).swim;
                for (let attempt = 0; attempt < 12; attempt++) if (anywhere() < 0 ? swim >= SAFE_SWIM : swim <= SAFE_LAND) break;
            }
            this.spawn(i, x, y, z, k < plants ? 0.3 + 0.7 * random.next() : 1, 0.6);
            // stagger ages, or the founders would all die of old age together
            this.age[i] = random.next() * 0.5 * this.traits.lifespan[i];
        }
    }

    /**
     * Releases up to `count` critters around a place, a direction of length 1. All but `mixed` are one family,
     * which suits the place: swimmers in water, walkers on land. `parent` is the uid to make copies of, and `design` the genes of someone made in the builder,
     * with the `memes` they start out with.
     * Returns how many there was room for.
     */
    release(kind: Release, at: Vec3, size: number, count: number, parent = 0, design?: Float32Array, memes?: Float32Array): number {
        const { random, terrain, genes } = this, { settings } = this;
        const original = kind === 'copies' ? this.uid.subarray(0, this.capacity).indexOf(parent) : -1;
        if (kind === 'copies' && (parent <= 0 || original < 0)) return 0;
        if (kind === 'design' && design?.length !== GENE_COUNT) return 0;
        const wet = terrain.heightAt(...at) < 0;
        let first = original, released = 0;
        for (; released < count; released++) {
            if (this.population >= this.capacity) break;
            const i = this.freeCritters[this.capacity - 1 - this.population], g = i * GENE_COUNT;
            if (kind === 'design') genes.set(design!, g);
            else if (first >= 0) inherit(random, genes, first * GENE_COUNT, -1, g);
            else founderGenes(random, genes, g, kind, wet);
            if (genes[g + G.roots] > ROOTED ? this.plants >= settings.maxPlants : this.animals >= settings.maxPopulation) break;
            if (kind !== 'mixed' && first < 0) first = i;

            // near the shore, look for a spot on the right side of it
            let x = at[0], y = at[1], z = at[2];
            const spread = size * 0.7 / terrain.radius;
            for (let attempt = 0; attempt < 12; attempt++) {
                x = at[0] + random.signed() * spread; y = at[1] + random.signed() * spread; z = at[2] + random.signed() * spread;
                if (genes[g + G.roots] > ROOTED && this.builtOver(x, y, z, SEEDLING)) continue;
                if (original >= 0 || terrain.heightAt(x, y, z) < 0 === wet) break;
            }
            this.spawn(i, x, y, z, 1, 0.6);
            if (kind === 'design' && memes?.length === MEME_COUNT && reason(this.traits.wits[i]) > 0) this.memes.set(memes, i * MEME_COUNT);
            this.age[i] = random.next() * 0.3 * this.traits.lifespan[i];
        }
        return released;
    }

    /** Brings slot i to life, as an animal or as a plant. Its genes must already be written. (x, y, z) is any vector towards its place. */
    private spawn(i: number, x: number, y: number, z: number, growth: number, energyShare: number): void {
        const traits: Traits = express(this.genes, i * GENE_COUNT);
        for (const name in traits) this.traits[name as TraitName][i] = traits[name as TraitName];

        this.alive[this.population++] = i;
        if (traits.rooted) this.plants++;
        this.ripe[i] = this.carried[i] = this.milks[i] = 0;
        this.holding[i] = this.knows[i] = this.wears[i] = this.load[i] = this.trip[i] = 0;
        this.practice.fill(0, i * CRAFT_COUNT, (i + 1) * CRAFT_COUNT);
        this.home[i] = -1;
        this.shelter[i] = this.guard[i] = this.rested[i] = 0;
        this.memes.fill(-1, i * MEME_COUNT, (i + 1) * MEME_COUNT);
        this.usedAt[i] = -SHOWING;
        this.wanted[i] = this.mine[i] = this.raid[i] = -1;
        this.loot[i] = this.allies[i] = 0;
        this.shows[i] = 0;
        this.uid[i] = this.nextUid++;
        this.growth[i] = growth;
        this.energy[i] = energyShare * traits.maxEnergy;
        this.hp[i] = traits.maxHp * (traits.rooted ? growth * growth : growth);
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
        this.inWater[i] = h < (this.traits.rooted[i] === 1 ? 0 : -0.04) ? 1 : 0;
        const dot = this.hx[i] * x + this.hy[i] * y + this.hz[i] * z;
        const hx = this.hx[i] - dot * x, hy = this.hy[i] - dot * y, hz = this.hz[i] - dot * z;
        const length = Math.sqrt(hx * hx + hy * hy + hz * hz) || 1;
        this.hx[i] = hx / length; this.hy[i] = hy / length; this.hz[i] = hz / length;
    }

    /** Everyone who is not rooted. */
    get animals(): number {
        return this.population - this.plants;
    }

    get sunAngle(): number {
        return this.tick / DAY_LENGTH * Math.PI * 2;
    }

    step(): void {
        this.tick++;
        this.sunX = Math.cos(this.sunAngle);
        this.sunZ = Math.sin(this.sunAngle);

        for (const { direction, reach, impact } of this.disasters.step()) {
            if (impact) this.blast(direction, reach);
            this.settle(direction, reach);
        }
        this.weather();
        this.decay();
        this.scatter();
        this.weatherHuts();
        if (this.tick % EDIT_INTERVAL === 0) this.settleEdits();

        if (this.tick % TIDY_INTERVAL === 0 && this.population > TIDY_FROM) this.tidy();

        // The grid may lag a few ticks: queries test real positions, and nobody gets far in that time.
        if (this.tick % THINK_INTERVAL === 1) {
            const count = this.gather(0);
            this.gridIds.set(this.dead.subarray(0, this.corpses), count);
            this.grid.build(this.gridIds, count + this.corpses, this.x, this.y, this.z);
        }
        if (this.tick % PLANT_GRID_INTERVAL === 2) { this.items.index(); this.structures.index(); }
        // a slot may have changed hands since then, which whoever reads the grid has to check
        if (this.tick % PLANT_GRID_INTERVAL === 1) this.plantGrid.build(this.gridIds, this.gather(1), this.x, this.y, this.z);

        // Backwards, because a death swaps the last critter into its place, and newborns are added at the end.
        const { alive, uid } = this, { rooted } = this.traits;
        for (let k = this.population - 1; k >= 0; k--) {
            const i = alive[k];
            if (rooted[i] === 1) {
                if ((uid[i] + this.tick) % PLANT_INTERVAL === 0) {
                    const cause = this.grow(i);
                    if (cause >= 0) this.die(k, cause);
                }
                continue;
            }
            if ((uid[i] + this.tick) % THINK_INTERVAL === 0) this.think(i);
            const cause = this.live(i);
            if (cause >= 0) this.die(k, cause);
        }
    }

    /** Everything there is to know about a critter that is filed under its id, with the number of values each has. */
    private perCritter(): [Movable, number][] {
        const one: Movable[] = [
            ...Object.values(this.traits), this.hx, this.hy, this.hz, this.wx, this.wy, this.wz, this.energy, this.hp, this.age, this.growth,
            this.height, this.strength, this.throttle, this.shade, this.cooldown, this.broodCooldown, this.inWater, this.sick, this.activity,
            this.effect, this.effectTime, this.alarm, this.kin, this.generation, this.target, this.targetUid, this.mate, this.wears, this.cargo,
            this.load, this.trip, this.dest, this.destUid, this.holding, this.knows, this.home, this.homeUid, this.shelter, this.rested, this.guard,
            this.usedAt, this.wanted, this.shows, this.mine, this.raid, this.raidUid, this.loot, this.allies, this.seedWorth, this.milks, this.ripe,
            this.carried, this.seedGeneration,
            // corpses follow in these, and stay where they are
            this.x, this.y, this.z, this.uid, this.cell,
        ];
        return [...one.map((values): [Movable, number] => [values, 1]),
            [this.eaten, 3], [this.genes, GENE_COUNT], [this.seeds, GENE_COUNT], [this.memes, MEME_COUNT], [this.practice, CRAFT_COUNT]];
    }

    /**
     * Gives everyone a new id, so that those who live close to each other are also close in memory. Most of the time goes into
     * looking at neighbours, and that is faster when they are not spread all over it. Only `uid` still tells who is who.
     */
    tidy(): void {
        const { alive, population, capacity: n, target, mate, freeCritters } = this, { rooted } = this.traits, moved = new Int32Array(n);
        // animals first, area by area, and then plants in the same way
        const areas = this.leaves.length, place = (i: number) => this.sunOf[this.patchOf[this.cell[i]]] + rooted[i] * areas;
        const start = new Int32Array(2 * areas + 1), order = new Int32Array(population);
        let top = 0;
        for (let k = 0; k < population; k++) { start[place(alive[k]) + 1]++; top = Math.max(top, alive[k] + 1); }
        for (let a = 0; a < 2 * areas; a++) start[a + 1] += start[a];
        for (let k = 0; k < population; k++) order[moved[alive[k]] = start[place(alive[k])]++] = alive[k];
        // free ids come after them
        for (let k = 0; k < n - population; k++) moved[freeCritters[k]] = n - 1 - k;

        for (const [values, size] of this.perCritter()) {
            const { buffer, byteOffset: at, BYTES_PER_ELEMENT: bytes } = values, length = top * size;
            if (bytes === 4) gather4(new Uint32Array(buffer, at, length), order, size);
            else if (bytes === 2) gather2(new Uint16Array(buffer, at, length), order);
            else gather1(new Uint8Array(buffer, at, length), order);
        }
        this.uid.fill(0, population, n);
        for (let i = 0; i < population; i++) {
            if (target[i] >= 0 && target[i] < n) target[i] = moved[target[i]];
            if (mate[i] >= 0) mate[i] = moved[mate[i]];
        }
        for (const grid of [this.grid, this.plantGrid]) grid.rename(moved);
        for (let k = 0; k < n - population; k++) freeCritters[k] = n - 1 - k;
        for (let k = 0; k < population; k++) alive[k] = k;
        this.tidied++;
    }

    /** Lists all animals, or all plants, in `gridIds`. */
    private gather(rooted: number): number {
        let count = 0;
        for (let k = 0; k < this.population; k++) {
            const i = this.alive[k];
            if (this.traits.rooted[i] === rooted) this.gridIds[count++] = i;
        }
        return count;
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
        const { items } = this;
        for (let k = items.count - 1; k >= 0; k--) {
            const id = items.ids[k], x = items.x[id], y = items.y[id], z = items.z[id], length = Math.sqrt(x * x + y * y + z * z);
            if (Math.acos(Math.min(1, (x * direction[0] + y * direction[1] + z * direction[2]) / length)) * this.terrain.radius > reach + 0.1) continue;
            const h = this.terrain.heightAt(x, y, z), r = (this.terrain.radius + h) / length;
            if (h < 0) { items.removeAt(k); continue; }
            items.x[id] = x * r; items.y[id] = y * r; items.z[id] = z * r;
        }
        this.settleHuts();
    }

    /** Huts follow the ground, and are lost when it sinks into the sea. */
    private settleHuts(): void {
        const { structures: s, terrain } = this;
        for (let k = s.count - 1; k >= 0; k--) {
            const id = s.ids[k], h = terrain.heightAt(s.x[id], s.y[id], s.z[id]);
            if (h < -0.03) { this.collapse(k); continue; }
            const r = (terrain.radius + h) / Math.sqrt(s.x[id] ** 2 + s.y[id] ** 2 + s.z[id] ** 2);
            s.x[id] *= r; s.y[id] *= r; s.z[id] *= r;
            s.height[id] = h;
        }
    }

    /** Puts everybody and everything back on the ground where critters have moved it. */
    private settleEdits(): void {
        const { terrain, items } = this, { edited } = terrain;
        if (terrain.edits === 0) return;
        for (let k = 0; k < this.population; k++) {
            const i = this.alive[k];
            if (edited[this.cell[i]]) this.place(i, this.x[i], this.y[i], this.z[i]);
        }
        for (let k = 0; k < this.corpses; k++) {
            const id = this.dead[k];
            if (!edited[this.cell[id]]) continue;
            const x = this.x[id], y = this.y[id], z = this.z[id];
            const r = (terrain.radius + Math.max(0, terrain.heightAt(x, y, z))) / Math.sqrt(x * x + y * y + z * z);
            this.x[id] = x * r; this.y[id] = y * r; this.z[id] = z * r;
        }
        for (let k = items.count - 1; k >= 0; k--) {
            const id = items.ids[k], x = items.x[id], y = items.y[id], z = items.z[id], h = terrain.heightAt(x, y, z);
            if (!edited[terrain.cell]) continue;
            if (h < 0) { items.removeAt(k); continue; }
            const r = (terrain.radius + h) / Math.sqrt(x * x + y * y + z * z);
            items.x[id] = x * r; items.y[id] = y * r; items.z[id] = z * r;
        }
        this.settleHuts();
        edited.fill(0);
        terrain.edits = 0;
    }

    /** The signs of all animals. */
    private *signs(): Generator<number> {
        for (let k = 0; k < this.population; k++) if (this.traits.rooted[this.alive[k]] === 0) yield this.memes[this.alive[k] * MEME_COUNT + M.sign];
    }

    /** Huts fall apart unless somebody keeps mending them, and fire takes them at once. */
    private weatherHuts(): void {
        if (this.tick % 64 === 0) this.feuds.fade(this.signs());
        const { structures: s, terrain } = this;
        for (let k = s.count - 1 - this.tick % 64; k >= 0; k -= 64) {
            const id = s.ids[k];
            // nobody sweeps the leaves out of an empty one
            const neglect = this.tick - s.usedAt[id] > ABANDONED ? 3 : 1;
            s.wood[id] -= 64 / WOOD_LASTS * neglect / s.sturdy(id) * (0.5 + 0.5 * s.finished(id));
            s.stone[id] = Math.max(0, s.stone[id] - 64 / STONE_LASTS);
            const burning = s.burning(id, this.tick);
            const rotten = s.store[id] * STORE_ROT * 64 * s.qualities(id).rot * (burning ? SMOKE : 1) / (1 + POTS_KEEP * s.pots[id]);
            terrain.heightAt(s.x[id], s.y[id], s.z[id]);
            s.store[id] -= rotten;
            this.litterAt(terrain.cell, rotten);
            if (burning) {
                this.burn(id, 64 * BURN);
                if (s.qualities(id).burns && this.random.next() < SPARKS * (1 - s.stone[id] / MAX_STONE)) {
                    this.burntDown++;
                    this.collapse(k);
                    continue;
                }
            }
            if (s.runs(id, this.tick)) this.work(id);
            if (s.wood[id] <= 0.3 || (this.disasters.heat[terrain.cell] > BURNING && s.qualities(id).burns)) this.collapse(k);
        }
    }

    /** Takes fuel out of a hearth and puts the smoke into the air. */
    private burn(id: number, amount: number): void {
        const { fuel } = this.structures, burnt = Math.min(fuel[id], amount);
        fuel[id] -= burnt;
        this.smog = Math.min(1, this.smog + burnt / (SMOKE_ROOM * 4 * Math.PI * this.settings.radius ** 2));
    }

    /** What a machine gets done in 64 ticks. */
    private work(id: number): void {
        const { structures: s, terrain, random, coal, ore, patchCell } = this, x = s.x[id], y = s.y[id], z = s.z[id];
        const near = (reach: number) => {
            const h = terrain.heightAt(x + random.signed() * reach, y + random.signed() * reach, z + random.signed() * reach);
            return h > 0 ? this.patchOf[terrain.cell] : -1;
        };
        if (s.machine[id] === Machine.MILL) {
            for (let k = 0; k < 8; k++) {
                const p = near(MILL_RANGE);
                if (p >= 0) this.water[p] = Math.min(1, this.water[p] + WATER_RISES);
            }
            return;
        }
        this.burn(id, 64 * ENGINE_BURN);
        if (random.next() >= ENGINE_DIGS) return;
        // it feeds itself first, and makes copper out of what is left
        const hungry = s.fuel[id] <= MAX_FUEL - COAL_FUEL, vein = hungry ? coal : ore;
        if (!hungry && s.fuel[id] < SMELT_FUEL) return;
        for (let attempt = 0; attempt < 12; attempt++) {
            const p = near(ENGINE_RANGE);
            if (p < 0 || vein[p] < 1) continue;
            vein[p]--;
            this.mined++;
            const o = patchCell[p] * 3, d = terrain.cellDirections, spread = 0.2 / terrain.radius;
            const px = d[o] + random.signed() * spread, py = d[o + 1] + random.signed() * spread, pz = d[o + 2] + random.signed() * spread;
            this.earth += terrain.dig(px, py, pz, Math.max(0.04, terrain.heightAt(px, py, pz) - 2 * PIT), 2 * PIT);
            if (hungry) { s.fuel[id] += COAL_FUEL; return; }
            this.burn(id, SMELT_FUEL);
            this.smelted++;
            const ax = x + random.signed() * 0.3, ay = y + random.signed() * 0.3, az = z + random.signed() * 0.3, h = terrain.heightAt(ax, ay, az);
            const r = (terrain.radius + h) / Math.sqrt(ax * ax + ay * ay + az * az);
            if (h > 0) this.items.add(Item.COPPER, ax * r, ay * r, az * r, COPPER_LIFE);
            return;
        }
    }

    /** Somebody at home with copper in hand may turn it into a machine, or find out how. */
    private tinker(i: number, home: number): void {
        const { structures: s, random, traits: t } = this, keen = this.habit(i, 'industry'), knows = this.knows[i], curious = t.wits[i] * (1 + 4 * keen);
        if (this.holding[i] !== Item.COPPER || s.machine[home] !== Machine.NONE || s.finished(home) < 1) return;
        const hot = s.burning(home, this.tick) && s.fuel[home] >= STEAM_FUEL;
        if ((knows & Skill.MILLS) === 0) {
            if (random.next() < MILLS_FOUND * curious) this.discover(i, Skill.MILLS);
        } else if ((knows & Skill.STEAM) === 0 && hot && random.next() < STEAM_FOUND * curious) this.discover(i, Skill.STEAM);
        if (random.next() >= 0.1 * keen) return;
        const x = s.x[home], y = s.y[home], z = s.z[home];
        const machine = knows & Skill.STEAM && s.fuel[home] >= STEAM_FUEL && !s.hasNear(Machine.ENGINE, x, y, z, ENGINE_SPACING) ? Machine.ENGINE
            : knows & Skill.MILLS && !s.hasNear(Machine.MILL, x, y, z, MILL_SPACING) ? Machine.MILL : Machine.NONE;
        if (machine === Machine.NONE) return;
        s.machine[home] = machine;
        this.holding[i] = 0;
        this.demonstrate(i, machine === Machine.MILL ? Skill.MILLS : Skill.STEAM);
        this.invented++;
    }

    /** Rain, and what mills add to it. */
    private moistureAt(cell: number): number {
        return Math.min(1, this.terrain.moisture[cell] + this.water[this.patchOf[cell]]);
    }

    /** What was in the store rots, and the stones lie around again. */
    private collapse(k: number): void {
        const { structures: s, terrain, random } = this, id = s.ids[k];
        terrain.heightAt(s.x[id], s.y[id], s.z[id]);
        this.litterAt(terrain.cell, s.store[id]);
        for (let c = Math.floor(s.stone[id]); c > 0; c--) {
            const x = s.x[id] + random.signed() * 0.15, y = s.y[id] + random.signed() * 0.15, z = s.z[id] + random.signed() * 0.15;
            const h = terrain.heightAt(x, y, z), r = (terrain.radius + h) / Math.sqrt(x * x + y * y + z * z);
            if (h > 0) this.items.add(Item.STONE, x * r, y * r, z * r, STONE_LIFE);
        }
        const ground = Math.max(0, terrain.heightAt(s.x[id], s.y[id], s.z[id])), scale = (terrain.radius + ground) / Math.hypot(s.x[id], s.y[id], s.z[id]);
        for (let kind = 1; kind < 16; kind++) for (let c = s.shelf[id * 16 + kind]; c > 0; c--) this.items.add(kind, s.x[id] * scale, s.y[id] * scale, s.z[id] * scale, lifeOf(kind));
        s.removeAt(k);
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

    /** What a patch of soil has without any life on it. The deep sea floor is poor. */
    private bedrock(patch: number): number {
        const d = this.terrain.cellDirections, o = this.patchCell[patch] * 3;
        const h = this.terrain.heightAt(d[o], d[o + 1], d[o + 2]);
        return h < 0 ? 0.7 * Math.exp(h / 0.8) : 0.6;
    }

    /** Lava cools and soil goes back to what the rock below gives. */
    /** The sun gives all ground the same. Where there are more leaves than that feeds, each gets its share, and the tall ones a bigger one. */
    private shareSun(): void {
        const { leaves, sunShare, sunArea } = this, power = SUN_POWER * this.settings.sunlight * SUN_INTERVAL;
        for (let p = 0; p < leaves.length; p++) sunShare[p] = power * sunArea[p] / (leaves[p] + 1e-6);
        leaves.fill(0);
    }

    private weather(): void {
        if (this.tick % SUN_INTERVAL === 0) this.shareSun();
        const { heat, enriched } = this.disasters, { soil } = this, slice = this.tick % SOIL_SLICES;
        for (let c = slice; c < heat.length; c += SOIL_SLICES) {
            if (heat[c] > 0) heat[c] = heat[c] < 0.01 ? 0 : heat[c] * COOLING ** SOIL_SLICES;
        }
        this.smog *= 1 - SMOG_CLEARS;
        for (let p = slice; p < soil.length; p += SOIL_SLICES) {
            if (this.water[p] > 0) this.water[p] = Math.max(0, this.water[p] - WATER_DRIES * SOIL_SLICES);
            if (this.filth[p] > 0) {
                const cell = this.patchCell[p], d = this.terrain.cellDirections, wet = this.terrain.heightAt(d[cell * 3], d[cell * 3 + 1], d[cell * 3 + 2]) < 0;
                this.filth[p] *= Math.max(0, 1 - FILTH_FADES * SOIL_SLICES * (wet ? TIDE : 1 + this.moistureAt(cell)));
            }
            const rotten = this.litter[p] * ROT * SOIL_SLICES;
            this.litter[p] -= rotten;
            // rich soil only washes out slowly
            const lack = this.bedrock(p) - soil[p];
            soil[p] = Math.min(2, soil[p] + rotten + lack * (lack > 0 ? 1 : 0.15) * WEATHERING * SOIL_SLICES);
        }
        for (const c of enriched) {
            soil[this.patchOf[c]] = 1.6;
            // volcanoes bring up new ore
            if (this.random.next() < 0.05) this.ore[this.patchOf[c]] = Math.min(VEIN_SIZE, this.ore[this.patchOf[c]] + 3);
        }
        enriched.length = 0;
    }

    /** Leaves something that was alive on the ground. */
    private litterAt(cell: number, energy: number): void {
        const patch = this.patchOf[cell];
        this.litter[patch] = Math.min(2, this.litter[patch] + energy / this.patchEnergy);
    }

    private decay(): void {
        const n = this.capacity;
        for (let k = this.corpses - 1; k >= 0; k--) {
            const id = this.dead[k], c = id - n;
            const rotten = Math.min(this.meat[c], CORPSE_DECAY * (this.meat[c] + 8));
            this.meat[c] -= rotten;
            this.litterAt(this.cell[id], rotten);
            this.filth[this.patchOf[this.cell[id]]] += CARRION * rotten / 100 / this.patchArea;
            if (this.meat[c] > 0.5) continue;
            if (this.random.next() < BONE_REMAINS * this.items.room(Item.BONE)) this.drop(Item.BONE, id, BONE_LIFE);
            if (this.corpseRadius[c] > 0.07 && this.random.next() < HIDE_REMAINS * this.items.room(Item.HIDE)) this.drop(Item.HIDE, id, STICK_LIFE);
            this.dead[k] = this.dead[--this.corpses];
            this.freeCorpses[n - 1 - this.corpses] = id;
            this.uid[id] = 0;
        }
    }

    /** New stones come to light, and things on the ground rot away. */
    private scatter(): void {
        const { items } = this;
        if (this.random.next() < STONES_APPEAR * items.room(Item.STONE)) this.addStone();
        if (this.random.next() < CLAY_APPEARS * items.room(Item.CLAY)) this.addClay();
        this.outcrop();
        // each is looked at once in 64 ticks
        for (let k = items.count - 1 - this.tick % 64; k >= 0; k -= 64) {
            const id = items.ids[k];
            this.terrain.heightAt(items.x[id], items.y[id], items.z[id]);
            const cell = this.terrain.cell;
            const burnt = this.disasters.heat[cell] > BURNING && BURNS[items.kind[id]] > 0;
            if ((items.left[id] -= 64) > 0 && !burnt) continue;
            if (items.kind[id] === Item.STICK) this.litterAt(cell, 4);
            items.removeAt(k);
        }
    }

    /** Now and then a lump comes to light on top of a vein. The rest has to be dug out. */
    private outcrop(): void {
        const { random, items, terrain } = this, p = Math.floor(random.next() * this.patchCell.length);
        for (const [kind, vein] of [[Item.COAL, this.coal], [Item.ORE, this.ore]] as const) {
            if (vein[p] <= 0 || items.room(kind) < 1 - OUTCROPS) continue;
            const o = this.patchCell[p] * 3, d = terrain.cellDirections, spread = 0.1 / terrain.radius;
            const x = d[o] + random.signed() * spread, y = d[o + 1] + random.signed() * spread, z = d[o + 2] + random.signed() * spread;
            const h = terrain.heightAt(x, y, z), r = (terrain.radius + h) / Math.sqrt(x * x + y * y + z * z);
            if (h > 0 && items.add(kind, x * r, y * r, z * r, LUMP_LIFE)) vein[p] = Math.max(0, vein[p] - 0.2);
        }
    }

    /** Tries one random spot for a stone. They lie in the mountains and where a volcano was, and seldom elsewhere. */
    /** Clay settles where land and water meet. */
    private addClay(): void {
        const { random, terrain } = this;
        const y = random.signed(), angle = random.next() * Math.PI * 2, ring = Math.sqrt(1 - y * y);
        const x = ring * Math.cos(angle), z = ring * Math.sin(angle), h = terrain.heightAt(x, y, z), r = terrain.radius + h;
        if (h > 0 && h < 0.12) this.items.add(Item.CLAY, x * r, y * r, z * r, LUMP_LIFE);
    }

    private addStone(): void {
        const { random, terrain } = this;
        const y = random.signed(), angle = random.next() * Math.PI * 2, ring = Math.sqrt(1 - y * y);
        const x = ring * Math.cos(angle), z = ring * Math.sin(angle), h = terrain.heightAt(x, y, z);
        if (h <= 0.02) return;
        const chance = Math.max(0.2, Math.min(1, h / terrain.scale / 0.35), this.disasters.heat[terrain.cell] > 0.02 ? 1 : 0);
        const r = terrain.radius + h;
        if (random.next() < chance) this.items.add(Item.STONE, x * r, y * r, z * r, STONE_LIFE);
    }

    /** Leaves a thing next to a body. In water it is lost. */
    private drop(kind: number, id: number, life: number, spread = 0.03): void {
        const { random, terrain } = this;
        const x = this.x[id] + random.signed() * spread, y = this.y[id] + random.signed() * spread, z = this.z[id] + random.signed() * spread;
        const h = terrain.heightAt(x, y, z), scale = (terrain.radius + h) / Math.sqrt(x * x + y * y + z * z);
        if (h > 0) this.items.add(kind, x * scale, y * scale, z * scale, life);
    }

    /** What each kind of thing is worth to a critter, by how it lives. What it does not know yet only makes it curious. */
    private judge(i: number): Float32Array {
        const t = this.traits, { worth } = this, curious = t.wits[i];
        const plants = t.plantGain[i], meat = t.meatGain[i], brave = this.genes[i * GENE_COUNT + G.aggression];
        const use = (skill: number) => this.knows[i] & skill ? 1 : 0.6 * curious, strength = this.might(i);
        const cracks = (0.5 * plants + 0.7 * meat) * use(Use.CRACK) / 0.7, reaches = plants * use(Use.REACH) / 0.7, hits = (meat + 0.3 * brave) * use(Use.HIT);
        const value = (kind: number) => cracks * EDGE[kind] + reaches * LENGTH[kind] + hits * blow(kind, strength), held = this.holding[i];
        for (const kind of ALL_KINDS) worth[kind] = kind <= 3 || kind === Item.FLAKE || isJoined(kind) ? value(kind) : 0;
        const { structures: s } = this, home = this.houseOf(i), builds = this.builds(i), fire = this.knows[i] & Skill.FIRE ? this.habit(i, 'fire') : 0;
        worth[Item.COAL] = home >= 0 && s.fuel[home] < MAX_FUEL - COAL_FUEL ? 1.5 * fire : 0;
        // at first only because it glitters
        const firing = 1 + 1.5 * this.practice[i * CRAFT_COUNT + Craft.FIRE];
        const hot = home >= 0 && s.fuel[home] >= SMELT_FUEL, trades = this.habit(i, 'trading'), room = (kind: number) => home >= 0 && s.shelf[home * 16 + kind] < SHELF;
        worth[Item.ORE] = hot ? Math.max(0.6 * curious, this.habit(i, 'mining')) * firing : room(Item.ORE) ? 0.5 * Math.max(trades, this.habit(i, 'mining')) : 0;
        // clay is only good for what fire makes of it
        const pots = home >= 0 && s.pots[home] < MAX_POTS ? this.habit(i, 'storing') : 0;
        worth[Item.POT] = pots * 1.5;
        worth[Item.CLAY] = home >= 0 && s.fuel[home] >= SMELT_FUEL ? Math.max(0.3 * curious, pots) * firing : 0;
        // soft things for the back, and for the shelf by those who are good at it
        const deft = this.practice[i * CRAFT_COUNT + Craft.HANDS], able = this.knows[i] & Skill.WEAVING ? 1 : 0.4 * curious;
        for (const [raw, made] of SOFT) {
            const spare = room(made) ? 0.6 * deft + 0.3 * trades : 0, gain = this.gain(i, made);
            worth[raw] = able * Math.max(gain, spare);
            worth[made] = Math.max(gain, spare);
        }
        if (home >= 0 && this.mines(i)) worth[Item.STONE] += this.habit(i, 'mining') * (1 + this.practice[i * CRAFT_COUNT + Craft.DIG]);
        worth[Item.COPPER] = 0.5 * curious + 1.5 * (worth[Item.STONE] + worth[Item.BONE]);
        worth[Item.BRONZE] = 1.3 * worth[Item.COPPER];
        if (home >= 0 && s.fuel[home] < MAX_FUEL / 2) worth[Item.STICK] += fire;
        if (builds > 0) {
            if (home < 0 || s.wood[home] < MAX_WOOD - 1) worth[Item.STICK] += builds;
            if (home >= 0 && s.stone[home] < MAX_STONE - 1) worth[Item.STONE] += builds;
        }
        if (held > 0) {
            // with full hands only what is better than this counts, or what would make a better tool of it
            const now = worth[held], skilled = isJoined(held) ? 0 : this.knows[i] & Skill.JOINING ? 1 : 0.5 * curious;
            for (const kind of ALL_KINDS) {
                // some things only become good in the fire
                const made = skilled > 0 && kind <= RAW ? join(held, kind) : 0, cast = hot ? fired(made) : 0;
                const gain = made > 0 ? Math.max(value(made) - now, cast > 0 ? worth[cast] - now : 0) * skilled : 0;
                worth[kind] = Math.max(0, gain, worth[kind] - now * SWAP);
                this.joins[kind] = gain > 0 && gain >= worth[kind] ? 1 : 0;
            }
        }
        return worth;
    }

    /** Fear, courage and the like: instinct, bent by culture. */
    private temper(i: number, gene: number, meme: MemeName): number {
        return bend(this.genes[i * GENE_COUNT + gene], this.memes[i * MEME_COUNT + M[meme]], reason(this.traits.wits[i]));
    }

    /** The hut it lives in, as long as that stands and belongs to its people, or -1. Changes nothing, so it is safe for whoever watches. */
    homeOf(i: number): number {
        const home = this.home[i], { structures: s } = this;
        return home >= 0 && s.uid[home] === this.homeUid[i] && this.belongs(i, s.sign[home]) ? home : -1;
    }

    /** A den is for whoever lives in it. Children belong where they were born, and the grown to their people. */
    private belongs(i: number, house: number): boolean {
        const sign = this.memes[i * MEME_COUNT + M.sign];
        return house < 0 || samePeople(house, sign) || (sign < 0 && this.growth[i] < 1);
    }

    /** Its home, if that is a house and not just a den. */
    private houseOf(i: number): number {
        const home = this.homeOf(i);
        return home >= 0 && !this.structures.isDen(home) ? home : -1;
    }

    /** The same, but who has lost its hut forgets it for good. */
    private keepHome(i: number): number {
        return this.home[i] = this.homeOf(i);
    }

    /** How much it would like something on its back. */
    private suitsBack(i: number, kind: number): number {
        return kind === Item.CLOAK ? 0.45 : kind === Item.BASKET ? 0.15 + 0.9 * Math.max(this.habit(i, 'trading'), 0.5 * this.habit(i, 'raiding')) : 0;
    }

    private gain(i: number, kind: number): number {
        return Math.max(0, this.suitsBack(i, kind) - this.suitsBack(i, this.wears[i]));
    }

    private settleIn(i: number, home: number): void {
        this.home[i] = home;
        if (home >= 0) this.homeUid[i] = this.structures.uid[home];
    }

    /** Looks for an empty den, or makes one: a nest of what it has in its hands, or a hole dug with claws. Needs no culture and hardly any brain. */
    private findDen(i: number, hunger: number): number {
        const { structures: s, random, traits: t } = this, x = this.x[i], y = this.y[i], z = this.z[i];
        if (hunger > 0.6 || this.height[i] < 0.05 || random.next() >= DEN_CHANCE) return -1;
        let den = s.nearest(x, y, z, HOME_RANGE / 2, -1, this.tick - ABANDONED / 2, true);
        if (den < 0) {
            const kind = this.holding[i], weaves = kind === Item.STICK || kind === Item.FIBRE;
            // the heavy need a bigger hole
            if (!weaves && random.next() >= (0.1 + this.genes[i * GENE_COUNT + G.attack]) / (1 + t.mass[i])) return -1;
            if (s.dens() >= s.capacity / 2 || s.nearest(x, y, z, DEN_SPACING) >= 0) return -1;
            const house = HOUSES.indexOf(weaves ? 'nest' : 'burrow');
            if (s.count >= s.capacity || !this.clear(i, x, y, z, house)) return -1;
            den = s.found(x, y, z, this.height[i], -1, house, this.tick);
            if (den < 0) return -1;
            if (weaves) this.holding[i] = 0;
            this.energy[i] *= 1 - DEN_COST;
            this.denned++;
        }
        this.settleIn(i, den);
        return den;
    }

    /** How wide a grown plant is where it stands. Trees have slim trunks, and bushes are as wide as their leaves. */
    private stem(j: number): number {
        const t = this.traits;
        return t.radius[j] * Math.min(1, t.radius[j] / t.tall[j]);
    }

    /**
     * Clears the ground for a house of this kind. The more has grown there the more work it is, and an edge makes it easier.
     * Returns whether the ground is free. When it is too much work, everything stays as it was.
     */
    private clear(i: number, x: number, y: number, z: number, kind: number): boolean {
        const { plantGrid: grid, traits: t, uid, hp } = this, { size } = QUALITIES[HOUSES[kind]], reach = size + 0.3, inTheWay: number[] = [];
        let work = 0;
        for (let cz = grid.coordinate(z - reach); cz <= grid.coordinate(z + reach); cz++) {
            for (let cy = grid.coordinate(y - reach); cy <= grid.coordinate(y + reach); cy++) {
                const row = (cz * grid.dim + cy) * grid.dim, end = grid.start[row + grid.coordinate(x + reach) + 1];
                for (let s = grid.start[row + grid.coordinate(x - reach)]; s < end; s++) {
                    const j = grid.items[s];
                    if (uid[j] === 0 || t.rooted[j] === 0 || hp[j] <= 0) continue;
                    if ((this.x[j] - x) ** 2 + (this.y[j] - y) ** 2 + (this.z[j] - z) ** 2 >= (size + this.stem(j)) ** 2) continue;
                    inTheWay.push(j);
                    work += hp[j] * this.richness(j);
                }
            }
        }
        work *= CLEARING / (1 + this.gets(i, Use.CRACK));
        if (work > CLEARS * this.energy[i]) return false;
        this.energy[i] -= work;
        for (const j of inTheWay) {
            // it is left to rot where it stood
            this.litterAt(this.cell[j], hp[j] * this.richness(j));
            hp[j] = 0;
        }
        return true;
    }

    /** The young stay at home until they get hungry. */
    private staysIn(i: number, hunger: number): boolean {
        return this.growth[i] < 1 && hunger < 0.5;
    }

    /** Sleeps, heals and raises its young there, and keeps it in order. Returns the den if it wants to go there, or -1. */
    private denLife(i: number, den: number, hunger: number, dark: boolean): number {
        const { structures: s } = this, d = Math.sqrt((s.x[den] - this.x[i]) ** 2 + (s.y[den] - this.y[i]) ** 2 + (s.z[den] - this.z[i]) ** 2);
        // sooner or later the young leave, and others just wander too far
        if (d > HOME_RANGE || (this.growth[i] >= 1 && this.random.next() < LEAVES_HOME)) return this.home[i] = -1;
        const { inside } = s.qualities(den);
        if (d < inside) {
            s.usedAt[den] = this.tick;
            s.wood[den] = 1;
            this.shelter[i] = s.comfort(den);
            this.guard[i] = s.guard(den);
        }
        return d > inside * 0.6 && ((dark && hunger < 0.8) || this.sick[i] > 0 || this.staysIn(i, hunger)) ? den : -1;
    }

    /** Life in and around a hut: building, storing, eating from the store. Returns the hut it wants to go to now, or -1. */
    private homeLife(i: number, hunger: number, dark: boolean): number {
        const { structures: s, random, energy, traits: t } = this, px = this.x[i], py = this.y[i], pz = this.z[i];
        const sign = this.memes[i * MEME_COUNT + M.sign], builds = this.builds(i), kind = this.holding[i];
        let home = this.keepHome(i);
        if (home >= 0 && s.isDen(home)) {
            // whoever finds a house of its people moves, and whoever can plan makes one of the den
            const house = sign >= 0 && random.next() < 0.03 ? s.nearest(px, py, pz, HOME_RANGE, sign, this.tick - ABANDONED, false) : -1;
            if (house < 0 && !(kind === Item.STICK && random.next() < FOUNDING * builds)) return this.denLife(i, home, hunger, dark);
            if (house >= 0) {
                this.settleIn(i, home = house);
                if (!samePeople(s.sign[home], sign)) s.sign[home] = sign;
            } else {
                const plan = houseFor(this.memes, i * MEME_COUNT);
                if (!this.clear(i, s.x[home], s.y[home], s.z[home], plan)) return this.denLife(i, home, hunger, dark);
                s.kind[home] = plan;
                s.sign[home] = sign;
                s.wood[home] = 1;
                s.work[home] = foresight(t.wits[i]);
                this.holding[i] = 0;
                this.built++;
            }
        }
        if (home < 0) {
            if (random.next() < 0.15) {
                if (sign >= 0) home = s.nearest(px, py, pz, HOME_RANGE, sign, this.tick - ABANDONED, false);
                this.settleIn(i, home);
                // who moves into an empty hut paints it anew
                if (home >= 0 && !samePeople(s.sign[home], sign)) s.sign[home] = sign;
            }
            // nobody around has one, so somebody has to begin
            if (home < 0 && kind === Item.STICK && this.height[i] > 0.02 && random.next() < FOUNDING * builds && s.nearest(px, py, pz, HUT_SPACING, undefined, 0, false) < 0) {
                const plan = houseFor(this.memes, i * MEME_COUNT);
                if (s.count >= s.capacity || !this.clear(i, px, py, pz, plan)) return -1;
                home = s.found(px, py, pz, this.height[i], sign, plan, this.tick);
                if (home < 0) return -1;
                s.work[home] = foresight(t.wits[i]);
                this.settleIn(i, home);
                this.holding[i] = 0;
                this.built++;
            }
            if (home < 0) return this.findDen(i, hunger);
        }
        const d = Math.sqrt((s.x[home] - px) ** 2 + (s.y[home] - py) ** 2 + (s.z[home] - pz) ** 2);
        // a trader on its way has not moved out
        if (d > HOME_RANGE * 1.5 && this.trip[i] === 0) return this.home[i] = -1;
        if (EDGE[kind] >= DIGS && (this.knows[i] & (Skill.FIRE | Skill.MINING)) === Skill.FIRE && this.coal[this.patchOf[this.cell[i]]] + this.ore[this.patchOf[this.cell[i]]] > 0
            && random.next() < MINING_FOUND * t.wits[i] * (1 + 4 * this.habit(i, 'mining'))) this.discover(i, Skill.MINING);
        if (EDGE[kind] >= DIGS && (this.knows[i] & Skill.FIRE) === 0 && random.next() < FIRE_FOUND * t.wits[i] * (1 + 4 * this.habit(i, 'fire'))) this.discover(i, Skill.FIRE);
        // a miner needs the stone for itself
        const missing = kind === Item.STICK ? s.wood[home] < MAX_WOOD - 1 : kind === Item.STONE && s.stone[home] < MAX_STONE - 1 && !this.mines(i);
        const fire = this.knows[i] & Skill.FIRE ? this.habit(i, 'fire') : 0, heat = kind === Item.STICK ? STICK_FUEL : kind === Item.COAL ? COAL_FUEL : 0;
        const smelts = fired(kind) > 0 && s.fuel[home] >= SMELT_FUEL, potted = kind === Item.POT && s.pots[home] < MAX_POTS && this.habit(i, 'storing') > 0;
        const spare = (kind === Item.CLOAK || kind === Item.BASKET || (kind === Item.ORE && !smelts)) && s.shelf[home * 16 + kind] < SHELF;
        const delivers = (builds > 0 && missing) || (fire > 0 && heat > 0 && s.fuel[home] <= MAX_FUEL - heat) || smelts || potted || spare;
        const inside = s.qualities(home).inside;
        if (d < inside) {
            s.usedAt[home] = this.tick;
            if (this.loot[i] > 0) {
                // the store first, and what does not fit is for the hero
                const kept = Math.min(this.loot[i], Math.max(0, s.room(home) - s.store[home]));
                s.store[home] += kept;
                energy[i] = Math.min(t.maxEnergy[i], energy[i] + this.loot[i] - kept);
                this.loot[i] = 0;
            }
            this.shelter[i] = s.comfort(home);
            if (t.grasp[i] > 0 && random.next() < STUDY * t.wits[i] * (this.growth[i] < 1 ? YOUTH : 1)) {
                const skill = this.oneOf(s.traces[home] & ~this.knows[i]);
                if (skill > 0) { this.learn(i, skill); this.studied++; }
            }
            this.guard[i] = s.guard(home);
            // whoever lives well in a house wants to have one
            if (reason(t.wits[i]) > 0 && random.next() < CONVINCES * s.comfort(home)) {
                const own = i * MEME_COUNT + M.building;
                this.memes[own] += (1 - this.memes[own]) * (this.memes[own] < 0 ? 0.7 : 0.2);
            }
            this.tendFire(i, home, dark || smelts || (hunger > 0.55 && s.store[home] > 0));
            this.tinker(i, home);
            this.browse(i, home);
            // a miner without a tool pulls a stone out of the wall
            if (this.holding[i] === 0 && kind === 0 && s.stone[home] > 0 && t.grasp[i] > 0 && this.mines(i) && random.next() < 0.1) {
                s.stone[home]--;
                this.holding[i] = Item.STONE;
            }
            if (smelts) this.smelt(i, home);
            else if (delivers) {
                if (spare) s.shelf[home * 16 + kind]++;
                else if (potted) s.pots[home]++;
                else if (builds > 0 && missing) s.add(home, kind === Item.STONE, foresight(t.wits[i]));
                else s.fuel[home] += heat;
                this.holding[i] = 0;
            }
            if (hunger < 0.4) {
                const gift = Math.min(0.15 * this.habit(i, 'storing') * energy[i], s.room(home) - s.store[home]);
                if (gift > 0) { energy[i] -= gift; s.store[home] += gift; this.stored += gift; }
            } else if (hunger > 0.55 && s.store[home] > 0) {
                const meal = Math.min(0.15 * t.maxEnergy[i], s.store[home]);
                s.store[home] -= meal;
                const cooked = s.burning(home, this.tick) ? Math.min(COOKING * meal, s.fuel[home]) : 0;
                s.fuel[home] -= cooked;
                energy[i] += meal + cooked;
            }
        }
        const planting = this.carried[i] > 0 ? this.habit(i, 'planting') : 0;
        if (planting > 0 && d > inside && d < FIELD && random.next() < planting && this.roomAt(px, py, pz, ELBOW_ROOM) && !s.covers(px, py, pz, ELBOW_ROOM)) this.carried[i] = 1;
        const wants = delivers || (planting > 0 && d > FIELD * 0.8 && random.next() < planting) || this.loot[i] > 0 || (kind === Item.COPPER && s.machine[home] === Machine.NONE && s.finished(home) >= 1 && this.habit(i, 'industry') > 0) || (dark && hunger < 0.8) || this.sick[i] > 0 || this.staysIn(i, hunger) || (hunger > 0.5 && s.store[home] > 4);
        return wants && d > inside * 0.6 ? home : -1;
    }

    /** Looks what is on the shelf at home, and puts there what it can do without. */
    private browse(i: number, home: number): void {
        const { structures: s, random } = this, o = home * 16;
        if (this.traits.grasp[i] === 0 || random.next() >= 0.1) return;
        for (const [, made] of SOFT) if (s.shelf[o + made] > 0 && this.gain(i, made) > 0) {
            s.shelf[o + made]--;
            const old = this.wears[i];
            this.wears[i] = made;
            if (old > 0 && s.shelf[o + old] < SHELF) s.shelf[o + old]++;
        }
        const kind = this.holding[i];
        if (isMetal(kind)) {
            // a smith can make another one
            if (s.shelf[o + kind] < SHELF && random.next() < this.practice[i * CRAFT_COUNT + Craft.FIRE]) { s.shelf[o + kind]++; this.holding[i] = 0; }
        } else if (kind === 0) {
            if (s.shelf[o + Item.ORE] > 0 && s.fuel[home] >= SMELT_FUEL && (this.knows[i] & Skill.SMELTING) !== 0) {
                s.shelf[o + Item.ORE]--;
                this.holding[i] = Item.ORE;
                return;
            }
            for (const tool of [Item.BRONZE, Item.COPPER, Item.FLAKE]) if (s.shelf[o + tool] > 0 && this.judge(i)[tool] > 0.3) {
                s.shelf[o + tool]--;
                this.holding[i] = tool;
                return;
            }
        }
    }

    /** Carries what its house has plenty of to one that lacks it, and brings back what is short at home. Returns the hut it is on its way to, or -1. */
    private barter(i: number, hunger: number): number {
        const { structures: s, random, feuds } = this, o = i * CRAFT_COUNT, home = this.houseOf(i);
        const from = (id: number) => Math.sqrt((s.x[id] - this.x[i]) ** 2 + (s.y[id] - this.y[i]) ** 2 + (s.z[id] - this.z[i]) ** 2);
        const load = LOAD + (this.wears[i] === Item.BASKET ? BASKET_HOLDS : 0) + Math.floor(2 * this.practice[o + Craft.TRADE]);
        if (this.trip[i] === 0) {
            // somebody clever may try it once, and takes to it when it pays
            const habit = Math.max(this.habit(i, 'trading'), this.traits.grasp[i] > 0 ? TRIES * this.traits.wits[i] : 0);
            if (habit <= 0 || home < 0 || hunger > 0.6 || s.count < 2 || random.next() >= TRIP_CHANCE * habit * (1 + 2 * this.practice[o + Craft.TRADE])) return -1;
            // it goes where both sides gain the most
            let best = 0;
            for (let k = s.around(s.x[home], s.y[home], s.z[home], TRADE_RANGE, this.nearby) - 1; k >= 0; k--) {
                const other = this.nearby[k];
                if (other === home || feuds.between(s.sign[other], s.sign[home]) >= WAR) continue;
                const there = offer(s, home, other, load), back = offer(s, other, home, load, there.count * price(s, other, there.good)), worth = Math.min(there.gain, back.gain);
                if (worth > best) { best = worth; this.dest[i] = other; this.destUid[i] = s.uid[other]; }
            }
            if (best === 0) return -1;
            this.trip[i] = 3;
        }
        if (home < 0) { this.unload(i); return -1; }
        const other = this.dest[i];
        // its things are still there
        s.usedAt[home] = this.tick;
        exercise(this.practice, o, Craft.TRADE, WORK / 4);
        if (this.trip[i] === 3) {
            // first home, to load up
            if (hunger > 0.75 || s.uid[other] !== this.destUid[i] || random.next() < 0.002) { this.trip[i] = 0; return -1; }
            if (from(home) > s.qualities(home).inside) return home;
            const { good, count } = offer(s, home, other, load);
            this.trip[i] = count > 0 ? 1 : 0;
            if (count === 0) return -1;
            put(s, home, good, -count);
            this.cargo[i] = good; this.load[i] = count;
        }
        if (this.trip[i] === 1 && (s.uid[other] !== this.destUid[i] || random.next() < 0.002)) this.trip[i] = 2;
        const goal = this.trip[i] === 1 ? other : home;
        if (from(goal) > s.qualities(goal).inside) return goal;
        if (this.trip[i] === 1) {
            this.trip[i] = 2;
            const paid = Math.min(this.load[i], space(s, other, this.cargo[i])), worth = paid * price(s, other, this.cargo[i]);
            const back = offer(s, other, home, load, worth);
            if (paid > 0 && back.count > 0) {
                put(s, other, this.cargo[i], paid);
                put(s, other, back.good, -back.count);
                this.cargo[i] = back.good; this.load[i] = back.count;
                this.trades++;
                const own = i * MEME_COUNT + M.trading;
                if (reason(this.traits.wits[i]) > 0) this.memes[own] = Math.min(1, Math.max(0.3, this.memes[own]) + 0.1);
                exercise(this.practice, o, Craft.TRADE, 2);
                feuds.soothe(s.sign[other], s.sign[home], GOODWILL);
                feuds.soothe(s.sign[home], s.sign[other], GOODWILL);
                // it sees how others live
                const skill = random.next() < this.traits.wits[i] ? this.oneOf(s.traces[other] & ~this.knows[i]) : 0;
                if (skill > 0 && this.traits.grasp[i] > 0) { this.learn(i, skill); this.studied++; }
            }
            return home;
        }
        if (this.load[i] > 0) put(s, home, this.cargo[i], Math.min(this.load[i], space(s, home, this.cargo[i])));
        this.load[i] = this.trip[i] = 0;
        return -1;
    }

    /** A trader without a home, or a dead one, leaves everything where it stands. */
    private unload(i: number): void {
        for (let k = 0; k < this.load[i]; k++) {
            if (this.cargo[i] === FOOD) this.litterAt(this.cell[i], 10);
            else this.drop(this.cargo[i], i, lifeOf(this.cargo[i]), 0.08);
        }
        this.load[i] = this.trip[i] = 0;
    }

    /** Goes and robs the store of another people. Returns the hut it is on its way to, or -1. */
    private plunder(i: number, hunger: number, party: number): number {
        const { structures: s, random, feuds } = this, habit = this.habit(i, 'raiding'), sign = this.memes[i * MEME_COUNT + M.sign];
        if (habit < 0.2 || this.loot[i] > 0 || hunger > 0.75) return this.raid[i] = -1;
        const px = this.x[i], py = this.y[i], pz = this.z[i];
        let goal = this.raid[i];
        if (goal >= 0 && (s.uid[goal] !== this.raidUid[i] || s.worth(goal) < RAID_WORTH / 2 || samePeople(sign, s.sign[goal]) || random.next() < 0.01)) goal = -1;
        if (goal < 0) {
            // nobody goes alone when the others do not feel like it, but one who leaves takes friends along
            if (party >= 0 && random.next() < habit) goal = this.raid[party];
            else if (this.allies[i] > 1 && random.next() < RAID_CHANCE * habit) goal = s.richest(px, py, pz, RAID_RANGE, sign, RAID_WORTH);
            if (goal >= 0 && samePeople(sign, s.sign[goal])) goal = -1;
            this.raid[i] = goal;
            if (goal < 0) return -1;
            this.raidUid[i] = s.uid[goal];
        }
        const d = Math.sqrt((s.x[goal] - px) ** 2 + (s.y[goal] - py) ** 2 + (s.z[goal] - pz) ** 2);
        if (d > RAID_RANGE * 1.5) return this.raid[i] = -1;
        if (d > s.qualities(goal).inside) return goal;
        const taken = Math.min(s.store[goal], LOOT * this.traits.maxEnergy[i] * (this.wears[i] === Item.BASKET ? 1.5 : 1));
        s.store[goal] -= taken;
        this.loot[i] = taken;
        if (taken < RAID_WORTH / 2 && this.traits.grasp[i] > 0 && !isMetal(this.holding[i]) && !isJoined(this.holding[i])) {
            // no food, so whatever burns
            const kind = s.fuel[goal] >= COAL_FUEL ? Item.COAL : s.fuel[goal] >= STICK_FUEL ? Item.STICK : 0;
            if (kind > 0) {
                if (this.holding[i] > 0) this.drop(this.holding[i], i, lifeOf(this.holding[i]));
                this.holding[i] = kind;
                s.fuel[goal] -= kind === Item.COAL ? COAL_FUEL : STICK_FUEL;
            }
        }
        this.raids++;
        feuds.stir(s.sign[goal], sign, THEFT);
        if (this.knows[i] & Skill.FIRE && s.qualities(goal).burns && feuds.between(sign, s.sign[goal]) >= WAR
            && random.next() < TORCH * this.temper(i, G.aggression, 'fierceness') * (1 - s.stone[goal] / MAX_STONE)) {
            this.razed++;
            feuds.stir(s.sign[goal], sign, 2 * THEFT);
            this.collapse(s.ids.indexOf(goal));
        }
        return this.raid[i] = -1;
    }

    /** Lights the hearth, or keeps the fire going, and enjoys the warmth. */
    private tendFire(i: number, home: number, needed: boolean): void {
        const { structures: s } = this;
        const burns = s.burning(home, this.tick);
        if (needed && s.fuel[home] > 0 && (burns || this.knows[i] & Skill.FIRE)) {
            s.litAt[home] = this.tick;
            if (this.knows[i] & Skill.FIRE) this.demonstrate(i, Skill.FIRE);
        }
        if (!burns) return;
        this.shelter[i] += WARMTH;
        this.guard[i] = Math.min(1, this.guard[i] + FIRE_GUARD);
    }

    /** A hot fire turns ore into copper and clay into pots, for those who know how. */
    private smelt(i: number, home: number): void {
        const { structures: s, random } = this, skill = this.knows[i] & Skill.SMELTING;
        if (!s.burning(home, this.tick)) return;
        const craft = this.practice[i * CRAFT_COUNT + Craft.FIRE];
        exercise(this.practice, i * CRAFT_COUNT, Craft.FIRE, WORK);
        if (random.next() >= (skill ? 0.1 * (1 + 2 * craft) : SMELTING_FOUND * this.traits.wits[i])) return;
        if (!skill) this.discover(i, Skill.SMELTING);
        s.fuel[home] -= SMELT_FUEL * (1 - 0.4 * craft);
        exercise(this.practice, i * CRAFT_COUNT, Craft.FIRE);
        this.holding[i] = fired(this.holding[i]);
        this.demonstrate(i, Skill.SMELTING);
        if (this.holding[i] === Item.COPPER) this.smelted++;
        else if (this.holding[i] === Item.BRONZE) this.alloyed++;
        else this.potted++;
    }

    private mines(i: number): boolean {
        return (this.knows[i] & Skill.MINING) !== 0 && this.habit(i, 'mining') > 0.3;
    }

    /**
     * Digs for coal and ore around home, with a stone or with copper. Returns the patch it wants to go to,
     * -2 while it is digging, or -1.
     */
    private digOre(i: number, home: number): number {
        const { structures: s, random, terrain, coal, ore } = this, tool = this.holding[i];
        if (EDGE[tool] < DIGS) return -1;
        const habit = this.habit(i, 'mining'), here = this.patchOf[this.cell[i]];
        if ((this.knows[i] & Skill.MINING) === 0 || habit <= 0) return -1;
        // with copper in hand it digs for the others too
        const wantsCoal = this.knows[i] & Skill.FIRE && s.fuel[home] <= MAX_FUEL - COAL_FUEL, wantsOre = s.fuel[home] >= SMELT_FUEL || s.shelf[home * 16 + Item.ORE] < SHELF;
        const yields = (p: number) => (wantsCoal && coal[p] >= 1) || (wantsOre && ore[p] >= 1);
        if (!yields(here)) {
            let goal = this.mine[i];
            if (goal >= 0 && yields(goal) && random.next() > 0.01) return goal;
            goal = -1;
            for (let attempt = 0; attempt < 3 && goal < 0; attempt++) {
                terrain.heightAt(s.x[home] + random.signed() * MINE_RANGE * 0.7, s.y[home] + random.signed() * MINE_RANGE * 0.7, s.z[home] + random.signed() * MINE_RANGE * 0.7);
                const p = this.patchOf[terrain.cell];
                if (yields(p)) goal = p;
            }
            return this.mine[i] = random.next() < habit ? goal : -1;
        }
        this.demonstrate(i, Skill.MINING);
        exercise(this.practice, i * CRAFT_COUNT, Craft.DIG, WORK);
        if (random.next() >= MINE_CHANCE * habit * this.skill(i) * EDGE[tool] / 0.7 * (1 + 0.5 * LENGTH[tool]) * (1 + 2 * this.practice[i * CRAFT_COUNT + Craft.DIG])) return -2;
        exercise(this.practice, i * CRAFT_COUNT, Craft.DIG);
        const kind = wantsOre && ore[here] >= 1 ? Item.ORE : Item.COAL;
        (kind === Item.ORE ? ore : coal)[here]--;
        this.mined++;
        this.energy[i] = Math.max(0, this.energy[i] - MINE_COST);
        this.earth += terrain.dig(this.x[i], this.y[i], this.z[i], Math.max(0.04, this.height[i] - PIT), PIT);
        // a good tool is not left behind for a lump
        if (isJoined(tool) || isMetal(tool)) this.drop(kind, i, LUMP_LIFE);
        else {
            this.drop(tool, i, lifeOf(tool));
            this.holding[i] = kind;
        }
        return -1;
    }

    /**
     * Shapes the land to its own taste. Who walks levels the ground around home and fills up the shallows there,
     * and swimmers dig the shore away.
     */
    private shapeLand(i: number, hx: number, hy: number, hz: number): void {
        const { random, terrain, structures: s, traits: t } = this, effort = this.habit(i, 'earthworks');
        if (effort <= 0 || random.next() >= DIG_CHANCE * effort) return;
        const ahead = 0.05 + 0.2 * random.next();
        const x = this.x[i] + hx * ahead + random.signed() * 0.12, y = this.y[i] + hy * ahead + random.signed() * 0.12, z = this.z[i] + hz * ahead + random.signed() * 0.12;
        const h = terrain.heightAt(x, y, z);
        let target: number;
        if (t.swim[i] > SAFE_LAND) {
            if (this.height[i] >= 0 || h < -0.25 || h > 0.2) return;
            target = -0.3;
        } else {
            const home = this.houseOf(i);
            if (home < 0 || h < -0.4 || (s.x[home] - x) ** 2 + (s.y[home] - y) ** 2 + (s.z[home] - z) ** 2 > 1.1) return;
            target = Math.max(0.06, s.height[home]);
        }
        const moved = terrain.dig(x, y, z, target, DIG_STEP * (1 + this.gets(i, Use.CRACK)));
        this.earth += moved;
        this.energy[i] = Math.max(0, this.energy[i] - moved * DIG_COST);
    }

    /** How strongly it keeps a habit that no gene knows of. */
    private habit(i: number, meme: MemeName): number {
        return bend(0, this.memes[i * MEME_COUNT + M[meme]], reason(this.traits.wits[i]));
    }

    /** How keen it is to build, which also takes some foresight. */
    private builds(i: number): number {
        return this.habit(i, 'building') * foresight(this.traits.wits[i]);
    }

    /** Learns something new, and takes a liking to it. */
    private learn(i: number, skill: number): void {
        this.knows[i] |= skill;
        const meme = skill === Skill.FIRE ? M.fire : skill === Skill.MINING ? M.mining : skill === Skill.MILLS || skill === Skill.STEAM ? M.industry : -1, o = i * MEME_COUNT + meme;
        if (meme >= 0 && this.memes[o] < 0) this.memes[o] = 0.4 + 0.6 * this.random.next();
    }

    private discover(i: number, skill: number): void {
        this.learn(i, skill);
        this.demonstrate(i, skill);
        this.discoveries++;
    }

    /** One of these skills at random, or 0 when there are none. */
    private oneOf(skills: number): number {
        let picked = 0, count = 0;
        for (let k = 0; k < SKILLS; k++) if (skills >> k & 1 && this.random.next() * ++count < 1) picked = 1 << k;
        return picked;
    }

    /** Lets others see how it is done. */
    private demonstrate(i: number, skill: number): void {
        this.shows[i] = skill;
        this.usedAt[i] = this.tick;
        // ashes, slag and worn tools stay in the house, for as long as it stands
        const home = this.homeOf(i);
        if (home >= 0) this.structures.traces[home] |= skill;
    }

    /** How heavy a thing it can swing with ease. */
    private might(i: number): number {
        return 0.3 + 0.6 * this.traits.mass[i];
    }

    /** What the thing it holds can do for this, whether it knows or not. */
    private suits(i: number, use: number): number {
        const kind = this.holding[i];
        return kind === 0 ? 0 : use === Use.CRACK ? EDGE[kind] : use === Use.REACH ? LENGTH[kind] : blow(kind, this.might(i));
    }

    /** What it gets out of the thing it holds. */
    private gets(i: number, use: number): number {
        return this.holding[i] > 0 && (this.knows[i] & use) !== 0 ? this.suits(i, use) * this.skill(i) : 0;
    }

    /** A chance to use what it holds. `share` is how much this moment counts, from 0 to 1. Returns whether it helps. */
    private use(i: number, use: number, share: number): boolean {
        if (this.suits(i, use) < NO_USE) return false;
        const { random } = this;
        if ((this.knows[i] & use) === 0) {
            if (random.next() >= DISCOVERY * this.traits.wits[i] * share * (use === Use.HIT ? EASY : 1)) return false;
            this.discover(i, use);
        }
        this.demonstrate(i, use);
        if (random.next() < WEAR * share / TOUGH[this.holding[i]]) this.breaks(i);
        return true;
    }

    /** What it holds falls apart. Whoever has an eye for it sees that some of the pieces are better than the whole. */
    private breaks(i: number): void {
        if (struck(this.holding[i]) > 0 && (this.knows[i] & Skill.SHAPING) === 0 && this.random.next() < SHAPING_FOUND * this.traits.wits[i]) this.discover(i, Skill.SHAPING);
        this.holding[i] = remains(this.holding[i]);
    }

    /** How much of a tool's effect it gets out of it. */
    private skill(i: number): number {
        return 0.4 + 0.6 * this.traits.grasp[i];
    }

    /** Armor that is left of j's against i. */
    private armorAgainst(i: number, j: number): number {
        return this.traits.armor[j] * Math.max(0, 1 - this.gets(i, Use.CRACK));
    }

    /** True while the critter's target still exists. */
    /** Whether it can follow somebody into the water, or out of it. */
    private canReach(i: number, j: number): boolean {
        return this.inWater[j] ? this.traits.swim[i] >= SAFE_SWIM : this.traits.swim[i] <= SAFE_LAND;
    }

    private hasTarget(i: number): boolean {
        const t = this.target[i];
        return t >= 0 && this.uid[t] === this.targetUid[i];
    }

    private setTarget(i: number, id: number): void {
        this.target[i] = id;
        this.targetUid[i] = id >= 0 ? this.uid[id] : 0;
        this.milks[i] = 0;
    }

    /** Fighting strength right now: how hard it hits times how much it can take. Cached in `strength`. */
    private menace(i: number): number {
        const t = this.traits;
        const armed = 1 + this.gets(i, Use.HIT);
        return t.damage[i] * armed * this.growth[i] * this.hp[i] / (1.05 - t.armor[i]);
    }

    /** Looks around and decides where to go and what for. */
    private think(i: number): void {
        const { x, y, z, genes, traits: t, grid, uid, capacity: n, terrain, random, meat, growth } = this;
        const gi = i * GENE_COUNT;
        const px = x[i], py = y[i], pz = z[i];
        const vision = t.vision[i], visionSq = vision * vision;
        const size = t.radius[i] * growth[i];
        const hunger = 1 - Math.min(1, this.energy[i] / t.maxEnergy[i]);
        const aggression = this.temper(i, G.aggression, 'fierceness');
        const fear = this.temper(i, G.fear, 'caution');
        const social = this.temper(i, G.social, 'togetherness');
        const { memes, energy } = this, mind = reason(t.wits[i]), sign = memes[i * MEME_COUNT + M.sign];
        // one of those around, picked at random, may teach it something. The hungriest friend may get something to eat
        let teacher = -1, teachers = 0, friend = -1, need = 0.35;
        const generous = hunger < 0.4 ? this.habit(i, 'sharing') : 0;
        const red = genes[gi + G.red], green = genes[gi + G.green], blue = genes[gi + G.blue];
        const healthy = this.sick[i] === 0;
        const myMenace = this.strength[i] = this.menace(i), myMeat = t.meatGain[i], mySwim = t.swim[i];

        let fleeX = 0, fleeY = 0, fleeZ = 0, danger = 0;
        let kinX = 0, kinY = 0, kinZ = 0, kin = 0;
        let pushX = 0, pushY = 0, pushZ = 0;
        let shade = 0;
        let crowd = 0, exposure = 0;
        let best = -1, bestScore = 0;
        // who fights for its people is not after meat
        let foe = false, allies = 0, party = -1;
        // a herder lives off the living: it takes milk, stays near and drives hunters away
        const herding = this.habit(i, 'herding');
        let milk = false, herdX = 0, herdY = 0, herdZ = 0, herd = 0;
        const nest = this.homeOf(i), atHome = nest >= 0 && (this.structures.x[nest] - px) ** 2 + (this.structures.y[nest] - py) ** 2 + (this.structures.z[nest] - pz) ** 2 < 1;
        const numbers = 1 + ALLIES * Math.min(8, this.allies[i]);
        let mate = -1, mateSq = 0.4 * 0.4;
        let budget = MAX_NEIGHBOURS;
        // only who has hands has any use for it
        const pupil = t.grasp[i] > 0 && this.knows[i] !== ALL_SKILLS ? IMITATION * t.wits[i] * (growth[i] < 1 ? YOUTH : 1) : 0;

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
                    if (j === i || uid[j] === 0 || (j < n && t.rooted[j] === 1)) continue;
                    const dx = x[j] - px, dy = y[j] - py, dz = z[j] - pz;
                    const dSq = dx * dx + dy * dy + dz * dz;
                    if (dSq > visionSq) continue;
                    if (budget-- === 0) break scan;
                    const d = Math.sqrt(dSq) + 1e-4;

                    if (j >= n) {
                        const score = myMeat * (0.3 + hunger) * Math.min(1.5, meat[j - n] / 25) / (d + 0.3);
                        if (score > bestScore && myMeat > 0.08 && hunger > 0.05) { bestScore = score; best = j; foe = milk = false; }
                        continue;
                    }

                    if (mind > 0 && d < 0.7 && memes[j * MEME_COUNT + M.sign] >= 0 && random.next() * ++teachers < 1) teacher = j;

                    if (pupil > 0 && this.tick - this.usedAt[j] < SHOWING && this.shows[j] > 0) {
                        if ((this.knows[i] & this.shows[j]) === 0 && random.next() < pupil) { this.learn(i, this.shows[j]); this.lessons++; }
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
                    const friendly = samePeople(sign, memes[j * MEME_COUNT + M.sign]);
                    if (friendly) {
                        allies++;
                        if (this.raid[j] >= 0) party = j;
                        // friends in a fight with an enemy get help
                        const enemy = this.target[j];
                        if (this.activity[j] === Activity.FIGHT && enemy >= 0 && enemy < n && this.hasTarget(j) && t.rooted[enemy] === 0 && hunger < 0.8
                            && (this.feuds.between(sign, memes[enemy * MEME_COUNT + M.sign]) >= WAR || this.activity[enemy] === Activity.RAID) && this.canReach(i, enemy)) {
                            const score = mind * (0.3 + aggression) * social / (d + 0.4);
                            if (score > bestScore) { bestScore = score; best = enemy; foe = true; milk = false; }
                        }
                    }
                    // robbers are nobody's guests, even without an old grudge, and the fierce want nobody around their home who is neither family nor friend
                    const stranger = !friendly && mind > 0 && sign >= 0 && memes[j * MEME_COUNT + M.sign] >= 0;
                    const hate = !stranger ? 0 : Math.max(this.feuds.between(sign, memes[j * MEME_COUNT + M.sign]),
                        this.activity[j] === Activity.RAID ? 0.6 : atHome && !related && d < BORDER ? 0.7 * aggression : 0);
                    const hostile = hate >= WAR;
                    if (hostile) {
                        const ours = myMenace * numbers, theirs = this.strength[j] * (1 + ALLIES * Math.min(8, this.allies[j])), chance = ours / (ours + theirs + 1e-3);
                        if (hunger < 0.8 && this.canReach(i, j)) {
                            const score = 1.5 * hate * mind * (0.2 + aggression) * chance * chance / (d + 0.3);
                            if (score > 0.08 && score > bestScore) { bestScore = score; best = j; foe = true; milk = false; }
                        }
                        if (chance < 0.4) {
                            const w = hate * (0.4 - chance) * (1 - d / vision * 0.5);
                            fleeX -= dx / d * w; fleeY -= dy / d * w; fleeZ -= dz / d * w;
                            danger += w;
                        }
                    }
                    if (generous > 0 && (related || friendly) && d < contact + 0.2 && energy[j] / t.maxEnergy[j] < need) {
                        need = energy[j] / t.maxEnergy[j];
                        friend = j;
                    }
                    if (healthy && d < CONTAGION_RANGE) {
                        crowd++;
                        if (this.sick[j] > 0) exposure += related ? 1 : STRANGER_CONTAGION;
                    }
                    if (related && !hostile) {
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
                            if (prey >= 0 && prey < n && this.milks[j] === 0 && myMeat > 0.2 && this.hasTarget(j) && hunger > 0.2) {
                                const score = myMeat * social * 0.8 / (d + 0.4);
                                if (score > bestScore) { bestScore = score; best = prey; foe = milk = false; }
                            }
                        }
                        continue;
                    }

                    const odds = myMenace / (myMenace + this.strength[j] + 1e-3);
                    const hunted = this.target[j] === i && this.targetUid[j] === uid[i];
                    if (hunted || (t.meatGain[j] > 0.25 && this.activity[j] === Activity.HUNT && odds < 0.55)) {
                        // only the shy run from who wants no more than milk
                        const w = (hunted ? this.milks[j] ? fear : 2 : 0.7) * (1 - odds) * (1 - d / vision * 0.5);
                        fleeX -= dx / d * w; fleeY -= dy / d * w; fleeZ -= dz / d * w;
                        danger += w;
                    }

                    // do not chase what cannot be followed
                    if (!this.canReach(i, j)) continue;
                    if (herding > 0 && !friendly) {
                        const prey = this.target[j];
                        if (this.activity[j] === Activity.HUNT && prey >= 0 && prey < n && prey !== i && this.hasTarget(j) && t.meatGain[prey] < 0.3) {
                            const score = herding * odds * odds * (0.3 + aggression) / (d + 0.4);
                            if (score > bestScore) { bestScore = score; best = j; foe = true; milk = false; }
                        } else if (t.meatGain[j] < 0.3 && growth[j] > 0.6) {
                            herd++;
                            herdX += dx; herdY += dy; herdZ += dz;
                            const full = energy[j] / t.maxEnergy[j] - MILK_LEFT;
                            const score = full <= 0 || hunger < 0.15 ? 0 : 2.5 * herding * hunger * full * (1 - fear * this.strength[j] / (myMenace + this.strength[j] + 1e-3)) / (d + 0.3);
                            if (score > bestScore) { bestScore = score; best = j; milk = true; foe = false; }
                        }
                    }
                    let drive = myMeat * hunger * 1.3 * (0.4 + aggression);
                    // and it only slaughters where there are many
                    if (herding > 0) drive *= 1 - 0.9 * herding / (1 + 0.1 * this.kin[j]);
                    // the aggressive also clear rivals off their patch, for no direct gain
                    if (aggression > 0.6 && d < 0.4) drive += (aggression - 0.6) * 0.5;
                    // a common sign keeps the peace, more or less
                    if (friendly) drive *= 1 - 0.8 * mind;
                    if (drive > 0.05) {
                        // herds are harder to attack
                        const score = drive * odds * odds * (0.4 + growth[j] * t.mass[j]) / ((d + 0.3) * (1 + 0.12 * this.kin[j]));
                        if (score > bestScore) { bestScore = score; best = j; foe = milk = false; }
                    }
                }
            }
        }

        if (mind > 0) {
            if (inventMeme(random, memes, i, teacher, mind)) this.ideas++;
            if (teacher >= 0 && copyMeme(random, memes, teacher, i, mind, energy[teacher] / t.maxEnergy[teacher] > 1 - hunger, this.houseOf(i) >= 0)) this.copied++;
            if (teacher >= 0 && t.grasp[i] > 0 && random.next() < TELLING * mind * (growth[i] < 1 ? YOUTH : 1)) apprentice(this.practice, teacher * CRAFT_COUNT, i * CRAFT_COUNT);
            if (teacher >= 0 && pupil > 0 && random.next() < TELLING * mind * (growth[i] < 1 ? YOUTH : 1)) {
                const skill = this.oneOf(this.knows[teacher] & ~this.knows[i]);
                if (skill > 0) { this.learn(i, skill); this.lessons++; }
            }
            if (friend >= 0) {
                const gift = Math.min(0.12 * generous * energy[i], t.maxEnergy[friend] - energy[friend]);
                energy[i] -= gift;
                energy[friend] += gift;
                this.gifts++;
            }
        }

        this.kin[i] = kin;
        this.allies[i] = Math.min(255, allies);
        this.shade[i] = shade;
        this.mate[i] = mate;
        const patch = this.patchOf[this.cell[i]], filth = this.filth[patch] += FILTH * t.mass[i] * growth[i] ** 2 / this.patchArea;
        if (healthy) {
            const risk = (exposure * CONTAGION * (1 + filth) + filth * filth * PLAGUE * this.settings.disease + crowd * crowd * OUTBREAK * this.settings.disease) * (1 - 0.9 * t.resistance[i]);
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
        const targeted = this.hasTarget(i) && this.target[i] < n, grazing = targeted && t.rooted[this.target[i]] === 1;
        const fighting = this.alarm[i] > 0 && targeted && !grazing && this.milks[i] === 0;
        if (scared && !fighting) {
            this.setTarget(i, -1);
            this.alarm[i] = Math.max(this.alarm[i], 10);
            wx = fleeX * 3; wy = fleeY * 3; wz = fleeZ * 3;
            throttle = 1;
            activity = Activity.FLEE;
        } else if (fighting || best >= 0) {
            if (!fighting) {
                this.setTarget(i, best);
                if (milk) this.milks[i] = 1;
            }
            const j = this.target[i];
            const dx = x[j] - px, dy = y[j] - py, dz = z[j] - pz;
            const d = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-4;
            wx = dx / d * 2; wy = dy / d * 2; wz = dz / d * 2;
            const reached = d < size + (j < n ? t.radius[j] * growth[j] : 0) + 0.03;
            activity = j >= n ? Activity.FEED : this.milks[i] ? Activity.TEND : fighting || foe || myMeat < 0.15 ? Activity.FIGHT : Activity.HUNT;
            throttle = reached ? 0 : j >= n ? 0.7 : 1;
        } else {
            // plants do not run away, so there is no need to look for another one before this one is gone
            const eats = t.plantGain[i] > 0.05 && hunger > (grazing ? 0.02 : 0.12);
            const food = !eats ? -1 : grazing && this.foliage(this.target[i]) > Math.max(0.08, this.spares(i)) ? this.target[i] : this.forage(i);
            this.setTarget(i, food);
            if (food >= 0) {
                const dx = x[food] - px, dy = y[food] - py, dz = z[food] - pz;
                const d = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-4;
                const close = d < size + t.radius[food] * growth[food] * 0.6 + 0.03;
                activity = Activity.GRAZE;
                throttle = close ? 0 : 0.45 + 0.4 * hunger;
                if (!close) { wx = dx / d * 1.6; wy = dy / d * 1.6; wz = dz / d * 1.6; }
            }
        }

        // Feel out the ground ahead, to the left and to the right.
        const reach = 0.2 + 0.3 * vision;
        const here = this.height[i];
        const affinity = genes[gi + G.waterAffinity] * 2 - 1;
        const maxSlope = t.maxSlope[i] / this.settings.gravity;
        for (let side = -1; side <= 1; side++) {
            const f = side === 0 ? 1 : 0.6, l = side * 0.8;
            const dx = hx * f + sx * l, dy = hy * f + sy * l, dz = hz * f + sz * l;
            const h = terrain.heightAt(px + dx * reach, py + dy * reach, pz + dz * reach);
            let value = -1.5 * Math.min(2, this.filth[this.patchOf[terrain.cell]]);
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
            if (t.photoGain[i] > 0.2) {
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

        this.shelter[i] = this.guard[i] = 0;
        if (this.holding[i] === Item.STICK && this.disasters.heat[this.cell[i]] > 0.02 && (this.knows[i] & Skill.FIRE) === 0 && random.next() < LAVA_SHOWS * t.wits[i]) this.discover(i, Skill.FIRE);
        if (activity !== Activity.FLEE && activity !== Activity.FIGHT && activity !== Activity.HUNT) {
            const calm = activity === Activity.WANDER || activity === Activity.REST;
            const robs = calm || activity === Activity.GRAZE ? this.plunder(i, hunger, party) : -1;
            const sells = robs < 0 && (calm || activity === Activity.GRAZE) ? this.barter(i, hunger) : -1;
            const home = robs >= 0 || sells >= 0 ? -1 : this.homeLife(i, hunger, this.light(px, pz, r) === 0);
            if (robs >= 0 || sells >= 0) {
                const goal = robs >= 0 ? robs : sells, { structures: s } = this, dx = s.x[goal] - px, dy = s.y[goal] - py, dz = s.z[goal] - pz, d = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-4;
                wx += dx / d * 4; wy += dy / d * 4; wz += dz / d * 4;
                throttle = robs >= 0 ? 0.9 : 0.7;
                activity = robs >= 0 ? Activity.RAID : Activity.TRADE;
            } else if (home >= 0 && (calm || hunger < 0.4 || (this.structures.store[home] > 4 && hunger > 0.5) || (hunger < 0.8 && this.light(px, pz, r) === 0))) {
                const { structures: s } = this, dx = s.x[home] - px, dy = s.y[home] - py, dz = s.z[home] - pz;
                const d = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-4;
                wx += dx / d * 3; wy += dy / d * 3; wz += dz / d * 3;
                throttle = Math.max(throttle, 0.5);
                if (activity !== Activity.FEED) activity = Activity.WANDER;
            } else if (this.shelter[i] > 0 && hunger < 0.8 && this.light(px, pz, r) === 0) {
                // nothing to do but sleep
                activity = Activity.REST;
                throttle = 0;
            }
            else if (robs < 0 && home < 0 && (calm || activity === Activity.GRAZE) && hunger < DIG_HUNGER && this.houseOf(i) >= 0) {
                const goal = this.digOre(i, this.houseOf(i));
                if (goal >= 0) {
                    const o = this.patchCell[goal] * 3, d = terrain.cellDirections;
                    const dx = d[o] * r - px, dy = d[o + 1] * r - py, dz = d[o + 2] * r - pz, distance = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-4;
                    wx += dx / distance * 3; wy += dy / distance * 3; wz += dz / distance * 3;
                    throttle = Math.max(throttle, 0.5);
                } else if (goal === -2) throttle = 0;
            }
            if (hunger < 0.65) {
                this.shapeLand(i, hx, hy, hz);
                // what is swept away ends up on the fields
                const swept = filth * SWEEPS * Math.max(this.habit(i, 'cleanliness'), this.habit(i, 'planting'));
                this.filth[patch] -= swept;
                this.soil[patch] = Math.min(2, this.soil[patch] + swept * MANURE);
            }
        }

        if (this.wears[i] > 0 && random.next() < WORN_OUT) this.wears[i] = 0;
        const soft = this.holding[i];
        if (worked(soft) > 0 && hunger < DIG_HUNGER && activity !== Activity.FLEE && activity !== Activity.FIGHT && activity !== Activity.HUNT) {
            const craft = this.practice[i * CRAFT_COUNT + Craft.HANDS];
            exercise(this.practice, i * CRAFT_COUNT, Craft.HANDS, WORK);
            if ((this.knows[i] & Skill.WEAVING) === 0) {
                if (random.next() < WEAVING_FOUND * t.wits[i]) this.discover(i, Skill.WEAVING);
            } else if (random.next() < WEAVES * (0.5 + 0.5 * t.grasp[i]) * (1 + 2 * craft)) {
                this.holding[i] = worked(soft);
                this.woven++;
                exercise(this.practice, i * CRAFT_COUNT, Craft.HANDS, 2);
                this.demonstrate(i, Skill.WEAVING);
            }
        } else if ((soft === Item.CLOAK || soft === Item.BASKET) && this.gain(i, soft) > 0) {
            this.holding[i] = this.wears[i];
            this.wears[i] = soft;
        }
        if ((this.knows[i] & Skill.SHAPING) !== 0 && struck(this.holding[i]) > 0 && hunger < DIG_HUNGER && random.next() < 0.02) {
            // it is lighter and does not last as long, so it depends on what it is for
            const better = struck(this.holding[i]), head = headOf(this.holding[i]);
            if (EDGE[better] * (0.5 * t.plantGain[i] + 0.7 * myMeat) > 0.3 && head === Item.STONE && !(this.habit(i, 'building') > 0 && !isJoined(this.holding[i]))) {
                this.holding[i] = better;
                this.flaked++;
                exercise(this.practice, i * CRAFT_COUNT, Craft.HANDS);
                this.demonstrate(i, Skill.SHAPING);
            }
        }

        // empty hands look for something to pick up, unless there is something more urgent
        if (t.grasp[i] > 0 && (activity === Activity.WANDER || activity === Activity.REST || activity === Activity.GRAZE || activity === Activity.FEED)) {
            const { items } = this;
            if (this.holding[i] > 0) {
                // what turns out to be no use is dropped again
                if (!this.keeps(i) && random.next() < 0.004) {
                    this.drop(this.holding[i], i, lifeOf(this.holding[i]));
                    this.holding[i] = 0;
                }
            }
            // full hands look for something better, or for a part that would make a better tool
            const held = this.holding[i];
            {
                let item = this.wanted[i];
                if (item < 0 && random.next() < (held === 0 ? 0.25 : 0.1)) item = items.best(px, py, pz, ITEM_SIGHT * vision, this.judge(i));
                if (item >= 0 && items.kind[item] === 0) item = -1;
                this.wanted[i] = item;
                if (item >= 0) {
                    const dx = items.x[item] - px, dy = items.y[item] - py, dz = items.z[item] - pz, d = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-4;
                    if (d < size + 0.06) {
                        // it may have changed its mind on the way
                        const kind = items.kind[item], still = held === 0 || this.judge(i)[kind] > 0, joins = held > 0 && this.joins[kind] === 1;
                        if (joins && (this.knows[i] & Skill.JOINING) === 0 && random.next() < JOIN_FOUND * t.wits[i]) this.discover(i, Skill.JOINING);
                        if (still && (!joins || this.knows[i] & Skill.JOINING)) {
                            items.remove(item);
                            if (joins) { this.joined++; this.demonstrate(i, Skill.JOINING); }
                            else if (held > 0) this.drop(held, i, lifeOf(held));
                            this.holding[i] = joins ? join(held, kind) : kind;
                        }
                        this.wanted[i] = -1;
                    } else if (d > vision || random.next() < 0.01) {
                        this.wanted[i] = -1;
                    } else if (activity !== Activity.FEED && (activity !== Activity.GRAZE || hunger < 0.4)) {
                        wx += dx / d * 2.5; wy += dy / d * 2.5; wz += dz / d * 2.5;
                        throttle = Math.max(throttle, 0.4);
                    }
                }
            }
        }

        if (herd > 0 && (activity === Activity.WANDER || activity === Activity.REST || activity === Activity.GRAZE)) {
            const w = herding * 0.8 / (herd * vision);
            wx += herdX * w; wy += herdY * w; wz += herdZ * w;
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

    /** Whether what it holds is of any use to it. */
    private keeps(i: number): boolean {
        const kind = this.holding[i], home = this.houseOf(i), { fuel } = this.structures;
        if (isMetal(kind)) return true;
        if (worked(kind) > 0) return this.judge(i)[worked(kind)] > 0 || (this.knows[i] & Skill.WEAVING) !== 0;
        if (kind === Item.CLOAK || kind === Item.BASKET) return this.gain(i, kind) > 0 || (home >= 0 && this.structures.shelf[home * 16 + kind] < SHELF);
        if (kind === Item.COAL) return home >= 0 && fuel[home] <= MAX_FUEL - COAL_FUEL;
        if (kind === Item.STONE && this.mines(i)) return true;
        if (kind === Item.POT) return home >= 0 && this.structures.pots[home] < MAX_POTS && this.habit(i, 'storing') > 0;
        if (fired(kind) > 0) return home >= 0 && fuel[home] >= SMELT_FUEL;
        if ([Use.CRACK, Use.REACH, Use.HIT].some((use) => (this.knows[i] & use) !== 0 && this.suits(i, use) >= NO_USE)) return true;
        return (home >= 0 && this.habit(i, 'building') > 0);
    }

    /** The most rewarding plant in sight, or -1. */
    private forage(i: number): number {
        const spared = this.spares(i);
        const { x, y, z, traits: t, plantGrid: grid, uid } = this;
        // mostly a glance at what is near, now and then a good look around
        const px = x[i], py = y[i], pz = z[i], limit = this.random.next() < 0.5 ? 0.5 : t.vision[i];
        const taste = 1 - 0.8 * t.resistance[i];
        let best = -1, bestScore = 0, budget = MAX_PLANTS;
        const sight = Math.min(limit, t.vision[i]), sightSq = sight * sight;
        const x0 = grid.coordinate(px - sight), x1 = grid.coordinate(px + sight);
        const y0 = grid.coordinate(py - sight), y1 = grid.coordinate(py + sight);
        const z0 = grid.coordinate(pz - sight), z1 = grid.coordinate(pz + sight);
        const flipY = this.random.next() < 0.5, flipZ = this.random.next() < 0.5;
        for (let zz = z0; zz <= z1; zz++) {
            const cz = flipZ ? z1 + z0 - zz : zz;
            for (let yy = y0; yy <= y1; yy++) {
                const row = (cz * grid.dim + (flipY ? y1 + y0 - yy : yy)) * grid.dim, end = grid.start[row + x1 + 1];
                for (let s = grid.start[row + x0]; s < end; s++) {
                    const j = grid.items[s];
                    if (uid[j] === 0 || t.rooted[j] === 0) continue;
                    const dx = x[j] - px, dy = y[j] - py, dz = z[j] - pz, dSq = dx * dx + dy * dy + dz * dz;
                    if (dSq > sightSq) continue;
                    // do not chase what cannot be followed
                    if (this.inWater[j] ? t.swim[i] < SAFE_SWIM : t.swim[i] > SAFE_LAND) continue;
                    const leaves = this.foliage(j) * Math.min(1, this.hp[j] / 12) * this.withinReach(i, j) * (1 - this.armorAgainst(i, j));
                    const fruit = this.ripe[j] > 1 ? 1.5 : 0;
                    if ((leaves < 0.03 || (spared > 0 && (this.foliage(j) < spared || this.growth[j] < SPROUT))) && fruit === 0) continue;
                    const score = (leaves + fruit) * (1 - t.poison[j] * Math.min(1, taste + 0.5 * t.wits[i])) / (Math.sqrt(dSq) + 0.15);
                    if (score > bestScore) { bestScore = score; best = j; }
                    if (--budget === 0) return best;
                }
            }
        }
        return best;
    }

    /** Energy in somebody: all that went into the body, and what it has in reserve. */
    energyIn(i: number): number {
        const t = this.traits;
        return this.energy[i] + (t.rooted[i] === 1 ? this.hp[i] * this.richness(i) + this.ripe[i] : t.mass[i] * this.growth[i] ** 2 * MEAT_PER_MASS);
    }

    /** What a plant puts into each seed that is carried away. */
    private seedPrice(j: number): number {
        return SEED_SIZE ** 2 * GROWTH_COST * this.traits.mass[j] + SEED_RESERVE * this.traits.maxEnergy[j];
    }

    /** Energy in each bit of a plant: what it cost to grow, no more and no less. */
    private richness(j: number): number {
        return GROWTH_COST * this.traits.mass[j] / this.traits.maxHp[j];
    }

    /** How much of a plant can still be eaten, 0 to 1. */
    private foliage(j: number): number {
        const t = this.traits, growth = this.growth[j], full = t.maxHp[j] * growth * growth;
        const stump = growth < SPROUT ? 0 : STUMP;
        return Math.max(0, Math.min(1, (this.hp[j] / full - stump) / (1 - stump)));
    }

    /** Share of a plant's leaves that an animal can get at. Climbers get to the top of trees. */
    private withinReach(i: number, j: number): number {
        const t = this.traits, tall = t.tall[j] * this.growth[j];
        const reach = (2.6 + t.upright[i]) * t.radius[i] * this.growth[i] + 0.35 * (t.maxSlope[i] - 0.3) + 0.08 * t.grasp[i]
            + this.gets(i, Use.REACH);
        return reach >= tall ? 1 : Math.max(0.04, (reach / tall) ** 2);
    }

    private light(px: number, pz: number, r: number): number {
        const light = (px * this.sunX + pz * this.sunZ) / r;
        return light > 0 ? light : 0;
    }

    /** Share of sunlight that gets through the ash of all disasters. */
    private sky(i: number): number {
        let light = 1 - SMOG_DIMS * this.smog;
        for (const { ash, direction } of this.disasters.active) {
            if (ash < 0.02) continue;
            const near = (this.x[i] * direction[0] + this.y[i] * direction[1] + this.z[i] * direction[2]) / this.terrain.radius;
            if (near > 0.2) light = Math.min(light, 1 - SMOG_DIMS * this.smog - (0.85 - 0.3 * this.smog) * ash * Math.min(1, (near - 0.2) * 2.5));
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
        this.rested[i] = Math.max(this.shelter[i], this.rested[i] * TIRES);
        const rested = this.rested[i];
        if (t.photoGain[i] > 0.02) this.leaves[this.sunOf[this.patchOf[this.cell[i]]]] += PHOTO_INCOME * t.photoGain[i] * appetite * UNDERGROWTH;
        const cloak = this.wears[i] === Item.CLOAK && this.inWater[i] === 0 ? 1 - CLOAK_WARMS * (0.4 + 0.6 * this.terrain.cold[this.cell[i]]) : 1;
        let e = energy[i] - UPKEEP * cloak * t.upkeep[i] * body / (1 + FRESH * rested) * (this.activity[i] === Activity.REST ? 0.5 / (1 + this.shelter[i]) : 1);

        // income
        if (e < maxEnergy) {
            if (t.photoGain[i] > 0.02) {
                const r = this.terrain.radius;
                // the first roots already pay off for those who rest in the sun
                const settled = this.activity[i] === Activity.REST ? 1 + 1.2 * t.roots[i] : 1;
                const sun = PHOTO_INCOME * settled * t.photoGain[i] * appetite * this.light(this.x[i], this.z[i], r) * this.sky(i) * Math.min(1, this.sunShare[this.sunOf[this.patchOf[this.cell[i]]]] * UNDERGROWTH) / (1 + SHADE * this.shade[i]);
                this.eaten[i * 3] += sun;
                e += sun;
            }
        }

        if (this.cooldown[i] > 0) this.cooldown[i] -= pace;
        if (this.target[i] >= 0) e = this.engage(i, e, appetite);
        e -= this.move(i, body);
        if (this.carried[i] > 0 && --this.carried[i] === 0) {
            // the keener a planter is, the longer it holds on to a seed until it is home
            if (this.home[i] >= 0 && !this.inField(i) && this.random.next() < 1 - (1 - this.habit(i, 'planting')) ** 4) this.carried[i] = 20;
            else e -= this.sow(i, e);
        }

        if (this.sick[i] !== 0) {
            if (this.sick[i] < 0) this.sick[i]++;
            else {
                hp[i] -= SICK_DAMAGE * (1 - 0.8 * t.resistance[i]);
                if (hp[i] <= 0) { energy[i] = e; return Cause.DISEASE; }
                if (--this.sick[i] === 0) this.sick[i] = -RECOVERED_TICKS;
            }
        }
        const squalor = this.filth[this.patchOf[this.cell[i]]] - 1;
        // whoever was bitten to death here did not die of the dirt
        if (squalor > 0 && hp[i] > 0) {
            hp[i] -= (1 - CLEAN * Math.min(1, this.shelter[i])) * SQUALOR * Math.min(1, this.settings.disease) * squalor * (1 - 0.7 * t.resistance[i]);
            if (hp[i] <= 0) { energy[i] = e; return Cause.DISEASE; }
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
            if (hp[i] < full && e > maxEnergy * 0.2 && this.sick[i] <= 0) { hp[i] = Math.min(full, hp[i] + 0.05 * pace * (1 + 2 * rested) / (1 + this.filth[this.patchOf[this.cell[i]]])); e -= 0.03 * pace; }
            if (growth[i] < 1) {
                if (e > maxEnergy * 0.15) {
                    const grown = Math.min(1 - growth[i], 0.0015 * pace * (1 + NURSERY * rested));
                    e -= grown * (2 * growth[i] + grown) * t.mass[i] * MEAT_PER_MASS;
                    growth[i] += grown;
                    hp[i] += grown * t.maxHp[i];
                }
            } else if (this.broodCooldown[i] > 0) {
                this.broodCooldown[i] -= pace / (1 + BARREN * this.filth[this.patchOf[this.cell[i]]] ** 3);
            } else if (e > maxEnergy * 0.75) {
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
            this.litterAt(this.cell[i], bite * DROPPINGS);
            this.eaten[i * 3 + 2] += bite * t.meatGain[i];
            return e + bite * t.meatGain[i];
        }

        if (t.rooted[j] === 1) return e < t.maxEnergy[i] ? e + this.graze(i, j, appetite) : e;

        if (this.milks[i] === 1) {
            // hands help, and there is only as much as the animal can spare
            const taken = Math.max(0, Math.min(MILK * appetite * (0.4 + 0.6 * t.grasp[i]), this.energy[j] - MILK_LEFT * t.maxEnergy[j], t.maxEnergy[i] - e));
            this.energy[j] -= taken;
            this.milked += taken;
            this.eaten[i * 3 + 2] += taken * MILK_YIELD;
            return e + taken * MILK_YIELD;
        }
        if (this.cooldown[i] > 0 || this.hp[j] <= 0) return e;
        this.cooldown[i] = ATTACK_COOLDOWN;
        this.show(i, Effect.ATTACK);
        this.show(j, Effect.HURT);
        const social = this.temper(j, G.social, 'togetherness');
        // kin around the victim get in the way
        if (t.armor[j] > 0.2) this.use(i, Use.CRACK, 1);
        const force = (1 + this.gets(i, Use.HIT)) * (1 + 0.3 * this.practice[i * CRAFT_COUNT + Craft.FIGHT]);
        exercise(this.practice, i * CRAFT_COUNT, Craft.FIGHT, 0.5);
        this.use(i, Use.HIT, 1);
        const damage = t.damage[i] * force * this.growth[i] * (1 - this.armorAgainst(i, j)) * (1 - 0.6 * this.guard[j]) * (this.wears[j] === Item.CLOAK ? 1 - CLOAK_STOPS : 1) / (1 + 0.1 * social * Math.min(8, this.kin[j]));
        this.hp[j] -= damage;
        this.alarm[j] = ALARM_TICKS;
        const mine = this.memes[i * MEME_COUNT + M.sign], theirs = this.memes[j * MEME_COUNT + M.sign];
        if (mine >= 0 && theirs >= 0 && !samePeople(mine, theirs)) {
            // to be eaten is bad luck, to be killed is a reason
            const fight = this.activity[i] === Activity.FIGHT, dead = this.hp[j] <= 0;
            this.feuds.stir(theirs, mine, (dead ? DEATH : BLOW) * (fight ? 1 : PREY));
            if (dead && fight) this.fallen++;
        }
        // hit back if brave or strong enough, otherwise run
        const courage = this.temper(j, G.aggression, 'fierceness') + 0.5 - this.temper(j, G.fear, 'caution');
        if (this.menace(j) * courage > this.menace(i) * 0.5) this.setTarget(j, i);
        else this.setTarget(j, -1);
        return e - 0.35 * t.mass[i];
    }

    /** Share of its leaves that a plant is left with, by those who hold back. Hunger breaks any custom. */
    private spares(i: number): number {
        return this.energy[i] < 0.3 * this.traits.maxEnergy[i] ? 0 : 0.6 * this.habit(i, 'restraint');
    }

    /** Takes a bite of a plant, or of its fruit. Returns the energy it gives. */
    private graze(i: number, j: number, appetite: number): number {
        const t = this.traits, { hp, ripe } = this;
        if (ripe[j] > 0) {
            // fruit are easy to eat, even for those who live off meat, and there are seeds in them
            const bite = Math.min(ripe[j], FEED_RATE * appetite * (1 + 0.5 * t.grasp[i])), gain = bite * Math.max(t.plantGain[i], 0.4 * t.meatGain[i]);
            ripe[j] -= bite;
            // a planter gives up a seed for that of a plant that bears more
            const planting = this.habit(i, 'planting'), worth = t.fruit[j] * (1 - t.poison[j]), price = this.seedPrice(j);
            if (this.energy[j] <= price) { /* nothing to put into a seed */ } else if (this.carried[i] === 0 ? this.random.next() < 0.08 + 0.25 * planting : worth > this.seedWorth[i] && this.random.next() < 0.25 * planting) {
                this.seedWorth[i] = worth;
                this.energy[j] -= price;
                this.carried[i] = 100 + this.random.next() * SEED_LIFE;
                this.seedGeneration[i] = this.generation[j] + 1;
                this.seeds.set(this.genes.subarray(j * GENE_COUNT, (j + 1) * GENE_COUNT), i * GENE_COUNT);
            }
            this.eaten[i * 3 + 1] += gain;
            return gain;
        }
        // what is too high or too hard makes it try things
        if (this.holding[i] > 0) {
            if (t.armor[j] > 0.2) this.use(i, Use.CRACK, 0.1);
            if (t.tall[j] * this.growth[j] > 2.6 * t.radius[i] * this.growth[i]) this.use(i, Use.REACH, 0.1);
            // an edge takes more wood off a tree than paws do
            const edge = this.gets(i, Use.CRACK);
            if (edge > 0 && t.tall[j] * this.growth[j] > 0.25 && this.random.next() < BREAKS_OFF * 2 * edge * this.habit(i, 'building')) this.drop(Item.STICK, i, STICK_LIFE);
        } else if (t.tall[j] * this.growth[j] > 0.25 && t.grasp[i] > 0 && this.random.next() < BREAKS_OFF * this.habit(i, 'building')) {
            this.holding[i] = Item.STICK;
        }
        const armor = this.armorAgainst(i, j);
        const left = this.foliage(j), full = t.maxHp[j] * this.growth[j] ** 2;
        // there is as much to eat in it as it took to grow, so a small plant is a small meal
        const rich = this.richness(j);
        const bite = Math.min((this.growth[j] < SPROUT ? hp[j] : left * full) * rich,
            GRAZE_RATE * appetite * this.withinReach(i, j) * (1 - armor) * left / (left + 0.12));
        hp[j] -= bite / rich;
        // thorns prick and poison hurts, unless the body has learned to deal with it
        const harm = t.poison[j] * (1 - 0.8 * t.resistance[i]);
        this.hp[i] -= bite * (0.6 * harm + 0.1 * armor);
        this.litterAt(this.cell[i], bite * DROPPINGS);
        const gain = bite * t.plantGain[i] * (1 - 0.6 * harm);
        this.eaten[i * 3 + 1] += gain;
        return gain;
    }

    /** One stride of a plant's life. Returns the cause of death, or -1. */
    private grow(i: number): number {
        const t = this.traits, { energy, hp, growth, terrain } = this, dt = PLANT_INTERVAL;
        if (hp[i] <= 0) return Cause.KILLED;
        if ((this.age[i] += dt) > t.lifespan[i]) return Cause.AGE;
        if (this.effect[i] !== Effect.NONE) this.effect[i] = Effect.NONE;

        const cell = this.cell[i], patch = this.patchOf[cell], h = this.height[i], maxEnergy = t.maxEnergy[i];
        if (this.disasters.heat[cell] > BURNING && (hp[i] -= 2 * dt) <= 0) return Cause.BURNED;
        // fins for leaves only work in the sea, and the other way round
        const misfit = h < -0.1 ? SAFE_SWIM - t.swim[i] : h > 0 ? t.swim[i] - SAFE_LAND : 0;
        if (misfit > 0 && (hp[i] -= (0.1 + misfit) * dt) <= 0) return h < 0 ? Cause.DROWNED : Cause.DRIED;

        const body = growth[i] * growth[i];
        const sun = this.light(this.x[i], this.z[i], terrain.radius);
        // work is what costs: leaves in the light, and threads that have found something
        const rot = this.litter[patch] / (this.litter[patch] + 0.05);
        const work = Math.max(sun > 0 ? Math.min(1, t.photoGain[i] * 10) : 0, t.meatGain[i] > 0.05 ? rot : 0);
        // leaves that are gone catch no light and need no water either
        const leafy = 0.25 + 0.75 * this.foliage(i);
        let e = energy[i] - PLANT_UPKEEP * t.upkeep[i] * body * leafy * (DORMANT + (1 - DORMANT) * work) * dt;
        if ((this.uid[i] + this.tick) % (PLANT_INTERVAL * SHADE_INTERVAL) === 0) this.lookAround(i);

        // cold and drought stop growth, unless the body is made for them
        const warmth = 1 - terrain.cold[cell] * (1 - 0.95 * t.hardy[i]);
        const leaf = LEAF_INCOME * t.photoGain[i] * (t.radius[i] / 0.085) ** 2 * body * dt;
        // the higher the leaves, the more of the light is theirs
        const reach = UNDERGROWTH + t.tall[i] * growth[i], field = this.sunOf[patch];
        this.leaves[field] += leaf * reach;
        if (sun > 0 && e < maxEnergy) {
            const water = h < 0 ? Math.exp(Math.min(0, h + t.tall[i] * growth[i]) / 0.6) : Math.min(1, this.moistureAt(cell) + 0.1 + 0.9 * t.drought[i]);
            const soil = this.soil[patch], food = soil / (soil + 0.4 - 0.25 * t.roots[i]);
            const income = leaf * Math.min(1, this.sunShare[field] * reach) * sun * this.sky(i) * water * warmth * food * leafy
                / (1 + CROWDING * this.shade[i]);
            this.soil[patch] = Math.max(0, soil - income / this.patchEnergy);
            this.eaten[i * 3] += income;
            e += income;
        }
        if (t.meatGain[i] > 0.05 && e < maxEnergy) {
            e = this.trap(i, e);
            // threads in the ground also find what has already rotted
            const litter = this.litter[patch], damp = h < 0 ? 0.5 : 0.1 + 0.9 * this.moistureAt(cell);
            const rotten = Math.min(litter * 0.2 * this.patchEnergy,
                ROT_INCOME * t.appetite[i] * body * rot * damp * warmth / (1 + CROWDING * this.shade[i]) * dt);
            this.litter[patch] -= rotten / this.patchEnergy;
            // whatever the threads cannot use is soil now
            this.soil[patch] = Math.min(2, this.soil[patch] + rotten * (1 - ROT_YIELD * t.meatGain[i]) / this.patchEnergy);
            const gain = rotten * ROT_YIELD * t.meatGain[i];
            this.eaten[i * 3 + 2] += gain;
            e += gain;
        }
        this.activity[i] = sun > 0 || t.photoGain[i] < 0.1 ? Activity.GROW : Activity.DORMANT;

        if (e <= 0) {
            energy[i] = 0;
            return (hp[i] -= 0.12 * dt) <= 0 ? Cause.HUNGER : -1;
        }
        const pace = t.pace[i], full = t.maxHp[i] * body;
        if (hp[i] < full && e > maxEnergy * NIGHT_RESERVE) {
            const rich = this.richness(i);
            const healed = Math.min(full - hp[i], REGROWTH * full * pace * dt, (e - maxEnergy * NIGHT_RESERVE) * 0.4 / rich);
            hp[i] += healed;
            e -= healed * rich;
        }
        if (growth[i] < 1) {
            const grown = Math.min(1 - growth[i], 0.0022 * pace * dt / (1 + t.mass[i] * 0.35), Math.max(0, e - maxEnergy * 0.08) * 0.5 / (GROWTH_COST * t.mass[i] * growth[i] * 2));
            growth[i] += grown;
            hp[i] = Math.min(t.maxHp[i] * growth[i] ** 2, hp[i] + grown * 2 * growth[i] * t.maxHp[i]);
            e -= grown * 2 * growth[i] * GROWTH_COST * t.mass[i];
        } else {
            if (t.tall[i] < 0.32 && t.photoGain[i] > 0.2 && this.random.next() < FIBRE_FALLS * this.items.room(Item.FIBRE)) this.drop(Item.FIBRE, i, STICK_LIFE, 0.05 + t.radius[i]);
            if (t.tall[i] > 0.32 && this.random.next() < STICK_FALLS * this.items.room(Item.STICK)) this.drop(Item.STICK, i, STICK_LIFE, 0.05 + t.radius[i]);
            if (this.ripe[i] < t.fruit[i] && e > maxEnergy * 0.45) {
                const ripened = Math.min(t.fruit[i] - this.ripe[i], t.fruit[i] * RIPENING * pace * dt);
                this.ripe[i] += ripened;
                e -= ripened;
            }
            if (this.broodCooldown[i] > 0) this.broodCooldown[i] -= pace * dt;
            else if (e > maxEnergy * 0.7) e = this.breed(i, e);
        }
        energy[i] = e < maxEnergy ? e : maxEnergy;
        return -1;
    }

    /** How much light the neighbours of a plant take away, and whose pollen reaches it. */
    private lookAround(i: number): void {
        const { x, y, z, genes, traits: t, plantGrid: grid, growth, uid } = this;
        const px = x[i], py = y[i], pz = z[i], gi = i * GENE_COUNT;
        const size = t.radius[i] * growth[i], tall = (t.tall[i] * growth[i]) ** 2, sight = size + 0.25;
        const x0 = grid.coordinate(px - sight), x1 = grid.coordinate(px + sight);
        let shade = 0, mate = -1, mateSq = sight * sight;
        for (let cz = grid.coordinate(pz - sight); cz <= grid.coordinate(pz + sight); cz++) {
            for (let cy = grid.coordinate(py - sight); cy <= grid.coordinate(py + sight); cy++) {
                const row = (cz * grid.dim + cy) * grid.dim, end = grid.start[row + x1 + 1];
                for (let s = grid.start[row + x0]; s < end; s++) {
                    const j = grid.items[s];
                    if (j === i || uid[j] === 0 || t.rooted[j] === 0) continue;
                    const dx = x[j] - px, dy = y[j] - py, dz = z[j] - pz, dSq = dx * dx + dy * dy + dz * dz;
                    const other = t.radius[j] * growth[j], touch = size + other;
                    if (dSq < touch * touch) {
                        const above = (t.tall[j] * growth[j]) ** 2;
                        shade += (1 - Math.sqrt(dSq) / touch) * (0.3 + t.photoGain[j]) * 3 * above / (above + tall) * other * other / (other * other + size * size);
                    }
                    if (dSq < mateSq && growth[j] === 1) {
                        const gj = j * GENE_COUNT;
                        const dr = genes[gj + G.red] - genes[gi + G.red], dg = genes[gj + G.green] - genes[gi + G.green], db = genes[gj + G.blue] - genes[gi + G.blue];
                        if (dr * dr + dg * dg + db * db < KIN_DISTANCE_SQ) { mateSq = dSq; mate = j; }
                    }
                }
            }
        }
        this.shade[i] = shade;
        this.mate[i] = mate;
    }

    /** Whether a house stands where this would grow. */
    private builtOver(x: number, y: number, z: number, width: number): boolean {
        const scale = (this.terrain.radius + Math.max(0, this.terrain.heightAt(x, y, z))) / Math.sqrt(x * x + y * y + z * z);
        return this.structures.covers(x * scale, y * scale, z * scale, width);
    }

    /** Whether there is a gap between the plants here that a seed can grow in. */
    private roomAt(x: number, y: number, z: number, elbow: number): boolean {
        const { plantGrid: grid, uid, traits: t, growth } = this;
        const scale = (this.terrain.radius + Math.max(0, this.terrain.heightAt(x, y, z))) / Math.sqrt(x * x + y * y + z * z), near = elbow + 0.2;
        x *= scale; y *= scale; z *= scale;
        const x0 = grid.coordinate(x - near), x1 = grid.coordinate(x + near);
        for (let cz = grid.coordinate(z - near); cz <= grid.coordinate(z + near); cz++) {
            for (let cy = grid.coordinate(y - near); cy <= grid.coordinate(y + near); cy++) {
                const row = (cz * grid.dim + cy) * grid.dim, end = grid.start[row + x1 + 1];
                for (let s = grid.start[row + x0]; s < end; s++) {
                    const j = grid.items[s];
                    if (uid[j] === 0 || t.rooted[j] === 0) continue;
                    const dx = this.x[j] - x, dy = this.y[j] - y, dz = this.z[j] - z, gap = elbow * (1 + 5 * t.radius[j] * growth[j]);
                    if (dx * dx + dy * dy + dz * dz < gap * gap) return false;
                }
            }
        }
        return true;
    }

    /** Mushrooms feed on the dead around them, and traps snap at whoever comes too close. */
    private trap(i: number, e: number): number {
        const { x, y, z, traits: t, grid, growth, uid, capacity: n } = this;
        const px = x[i], py = y[i], pz = z[i], size = t.radius[i] * growth[i];
        const threads = size + 0.1 + 0.4 * t.roots[i];
        const x0 = grid.coordinate(px - threads), x1 = grid.coordinate(px + threads);
        let left = FEED_RATE * 0.35 * t.appetite[i] * growth[i] * PLANT_INTERVAL;
        for (let cz = grid.coordinate(pz - threads); cz <= grid.coordinate(pz + threads); cz++) {
            for (let cy = grid.coordinate(py - threads); cy <= grid.coordinate(py + threads); cy++) {
                const row = (cz * grid.dim + cy) * grid.dim, end = grid.start[row + x1 + 1];
                for (let s = grid.start[row + x0]; s < end; s++) {
                    const j = grid.items[s];
                    if (uid[j] === 0 || (j < n && t.rooted[j] === 1)) continue;
                    const dx = x[j] - px, dy = y[j] - py, dz = z[j] - pz, dSq = dx * dx + dy * dy + dz * dz;
                    if (j >= n) {
                        if (left <= 0 || dSq > threads * threads) continue;
                        const bite = Math.min(this.meat[j - n], left);
                        this.meat[j - n] -= bite;
                        left -= bite;
                        this.eaten[i * 3 + 2] += bite * t.meatGain[i];
                        e += bite * t.meatGain[i];
                    } else if (t.damage[i] > 0) {
                        const reach = size + t.radius[j] * growth[j] + 0.03;
                        if (dSq > reach * reach) continue;
                        this.hp[j] -= t.damage[i] * growth[i] * (1 - t.armor[j]);
                        this.alarm[j] = ALARM_TICKS;
                        this.show(j, Effect.HURT);
                    }
                }
            }
        }
        return e;
    }

    /** Whether it stands next to its home, but not in it. */
    private inField(i: number): boolean {
        const { structures: s } = this, home = this.homeOf(i);
        if (home < 0) return false;
        const d = Math.sqrt((s.x[home] - this.x[i]) ** 2 + (s.y[home] - this.y[i]) ** 2 + (s.z[home] - this.z[i]) ** 2);
        return d < FIELD && d > s.qualities(home).inside;
    }

    /** An animal gets rid of a seed it has eaten, with something to grow on. Planters add some
     * of their own energy, which is what this returns. */
    private sow(i: number, e: number): number {
        if (this.population >= this.capacity) return 0;
        const child = this.freeCritters[this.capacity - 1 - this.population];
        inherit(this.random, this.seeds, i * GENE_COUNT, -1, child * GENE_COUNT, this.genes);
        if (this.genes[child * GENE_COUNT + G.roots] <= ROOTED || this.plants >= this.settings.maxPlants) return 0;
        // on the floor of a house it gets trodden down
        if (this.structures.covers(this.x[i], this.y[i], this.z[i], SEEDLING)) return 0;
        this.spawn(child, this.x[i], this.y[i], this.z[i], SEED_SIZE, SEED_RESERVE);
        this.generation[child] = this.seedGeneration[i];
        this.litterAt(this.cell[i], 6);
        this.plantBirths++;
        const care = this.habit(i, 'planting');
        if (care <= 0) return 0;
        const extra = Math.max(0, Math.min(0.15 * care * e, this.traits.maxEnergy[child] - this.energy[child]));
        this.energy[child] += extra;
        this.planted++;
        if (this.inField(i)) this.fields++;
        return extra;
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
        const given = 0.6 + DEVOTED * this.rested[i], lost = (paired ? 0.1 : 0.3) * (1 - HEIRLOOM * this.rested[i]);
        const share = given * e * (1 - lost) / litter;
        const plant = t.rooted[i] === 1;
        // tall plants let their seeds fly further
        const spread = plant ? 0.2 + 0.25 * random.next() + 0.9 * t.tall[i] : 0.12;
        // mushrooms are at home under trees
        const elbow = t.meatGain[i] > t.photoGain[i] ? MUSHROOM_ROOM : ELBOW_ROOM;
        for (let c = 0; c < litter && this.population < n; c++) {
            const child = this.freeCritters[n - 1 - this.population], g = child * GENE_COUNT;
            inherit(random, this.genes, i * GENE_COUNT, paired ? partner * GENE_COUNT : -1, g);
            const rooted = this.genes[g + G.roots] > ROOTED;
            if (rooted ? this.plants >= this.settings.maxPlants : this.animals >= this.settings.maxPopulation) continue;
            const x = this.x[i] + random.signed() * spread, y = this.y[i] + random.signed() * spread, z = this.z[i] + random.signed() * spread;
            // a seed in the wrong element is lost, and so is one that lands on somebody else
            if (plant && (this.terrain.heightAt(x, y, z) < 0 !== this.height[i] < 0 || !this.roomAt(x, y, z, elbow))) continue;
            if (rooted && this.builtOver(x, y, z, this.stem(i))) continue;
            this.spawn(child, x, y, z, t.birthSize[i], 0);
            // its body comes out of what its parent gave it, so it is smaller when that was little
            const price = (rooted ? GROWTH_COST : MEAT_PER_MASS) * this.traits.mass[child];
            const size = this.growth[child] = Math.min(t.birthSize[i], Math.sqrt(0.7 * share / price));
            this.hp[child] = this.traits.maxHp[child] * (rooted ? size * size : size);
            this.energy[child] = Math.min(share - price * size * size, this.traits.maxEnergy[child]);
            this.generation[child] = this.generation[i] + 1;
            if (!plant && !rooted) this.settleIn(child, this.homeOf(i));
            if (rooted) this.plantBirths++;
            else this.births++;
            if (rooted && !plant) this.tookRoot++;
            else if (!rooted && plant) this.pulledUp++;
        }
        this.broodCooldown[i] = 200;
        if (!plant) this.show(i, Effect.BIRTH);
        return e * (1 - given);
    }

    private die(k: number, cause: number): void {
        const n = this.capacity, i = this.alive[k];
        if (this.traits.rooted[i] === 1) {
            // plants leave no body, they turn into soil
            this.plants--;
            this.plantDeaths++;
            if (cause === Cause.KILLED) this.plantsEaten++;
            this.litterAt(this.cell[i], this.energy[i] * 0.5 + Math.max(0, this.hp[i]) * this.richness(i) + this.ripe[i]);
        } else {
            this.deaths[cause]++;
            this.leaveBody(i);
            if (this.holding[i] > 0) this.drop(this.holding[i], i, lifeOf(this.holding[i]));
            if (this.wears[i] > 0) this.drop(this.wears[i], i, lifeOf(this.wears[i]));
            this.unload(i);
        }
        this.uid[i] = 0;
        this.alive[k] = this.alive[--this.population];
        this.freeCritters[n - 1 - this.population] = i;
    }

    private leaveBody(i: number): void {
        const n = this.capacity;
        if (this.corpses < n) {
            const id = this.freeCorpses[n - 1 - this.corpses], c = id - n;
            this.dead[this.corpses++] = id;
            this.uid[id] = this.nextUid++;
            this.x[id] = this.x[i]; this.y[id] = this.y[i]; this.z[id] = this.z[i];
            this.cell[id] = this.cell[i];
            this.meat[c] = this.energyIn(i);
            this.corpseMeat[c] = this.meat[c];
            this.corpseRadius[c] = this.traits.radius[i] * this.growth[i];
            for (let m = 0; m < 3; m++) this.corpseColor[c * 3 + m] = this.genes[i * GENE_COUNT + FIRST_MARKER + m];
            writeBody(this, i, this.corpseBody, c * BODY_SHAPE);
        }
    }
}
