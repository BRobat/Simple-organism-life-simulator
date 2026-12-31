import { ITEMS, Item } from './items.ts';

/**
 * What things are made of. Nothing here says what a thing is for: what it does follows from these numbers,
 * and from those of whatever it is joined with.
 */
interface Material {
    /** How well it cuts and cracks, 0 to 1. */
    hard: number;
    heavy: number;
    long: number;
    /** How long it lasts compared to a stone. */
    tough: number;
    burns: boolean;
    /** What becomes of it, by Item, when something hard strikes it, and in a hot fire. */
    struck?: number;
    fired?: number;
    /** And in clever hands, if it is soft. */
    worked?: number;
}

// by Item, from 1
const MATERIALS: (Material | null)[] = [
    null,
    { hard: 0.7, heavy: 0.7, long: 0, tough: 1, burns: false, struck: Item.FLAKE },     // stone
    { hard: 0.05, heavy: 0.2, long: 0.7, tough: 1, burns: true },   // stick
    { hard: 0.15, heavy: 0.5, long: 0.5, tough: 1, burns: true },   // bone
    { hard: 0.1, heavy: 0.3, long: 0, tough: 0.2, burns: true },    // coal
    { hard: 0.5, heavy: 0.9, long: 0, tough: 0.6, burns: false, fired: Item.COPPER },   // ore
    { hard: 0.9, heavy: 0.9, long: 0.2, tough: 8, burns: false },   // copper
    { hard: 0, heavy: 0.6, long: 0, tough: 0.3, burns: false, fired: Item.POT },      // clay
    { hard: 0.95, heavy: 0.3, long: 0.1, tough: 0.4, burns: false },                  // flake
    { hard: 0.3, heavy: 0.5, long: 0, tough: 0.1, burns: false },                     // pot
    { hard: 0, heavy: 0.1, long: 0.2, tough: 0.3, burns: true, worked: Item.BASKET }, // fibre
    { hard: 0, heavy: 0.3, long: 0.1, tough: 0.6, burns: true, worked: Item.CLOAK },  // hide
    { hard: 0, heavy: 0.2, long: 0.1, tough: 0.5, burns: true },                      // basket
    { hard: 0, heavy: 0.3, long: 0.1, tough: 0.6, burns: true },                      // cloak
    { hard: 1.05, heavy: 0.9, long: 0.2, tough: 16, burns: false },                   // bronze
];

/** Two things joined are a number of their own: the harder one, the head, in the lower four bits, and the other one above. */
export const KINDS = 256;
export const headOf = (kind: number) => kind & 15;
export const haftOf = (kind: number) => kind >> 4;
export const isJoined = (kind: number) => kind > 15;
export const join = (a: number, b: number) => MATERIALS[a]!.hard >= MATERIALS[b]!.hard ? a | b << 4 : b | a << 4;

const table = (of: (parts: Material[]) => number) => Float32Array.from({ length: KINDS }, (_, kind) => {
    const parts = [headOf(kind), haftOf(kind)].filter((part) => part > 0).map((part) => MATERIALS[part]);
    return headOf(kind) > 0 && parts.every((part) => part) ? of(parts as Material[]) : 0;
});
const sum = (parts: Material[], key: 'heavy' | 'long') => parts.reduce((total, part) => total + part[key], 0);

export const LENGTH = table((parts) => sum(parts, 'long'));
export const WEIGHT = table((parts) => sum(parts, 'heavy'));
/** An edge on a long handle comes down harder. */
export const EDGE = table((parts) => parts[0].hard * (parts.length > 1 ? 1 + 0.4 * parts[1].long : 1));
/** The weakest part decides. */
export const TOUGH = table((parts) => Math.min(...parts.map((part) => part.tough)));
export const BURNS = table((parts) => parts.some((part) => part.burns) ? 1 : 0);

/** How much harder a blow with it is than with bare paws. What is too heavy for its owner is hard to swing. */
export const blow = (kind: number, strength: number) =>
    1.74 * WEIGHT[kind] * (0.4 + 1.5 * LENGTH[kind]) * Math.min(1, strength / (WEIGHT[kind] + 1e-6));

/** What is left when it breaks: the part that lasts longer, or nothing. */
export function remains(kind: number): number {
    if (!isJoined(kind)) return 0;
    const head = headOf(kind), haft = haftOf(kind);
    return MATERIALS[head]!.tough > MATERIALS[haft]!.tough ? head : MATERIALS[head]!.tough < MATERIALS[haft]!.tough ? haft : 0;
}

export const RAW = ITEMS.length;
/** Every kind there can be. */
export const ALL_KINDS = Array.from({ length: KINDS }, (_, kind) => kind).filter((kind) => WEIGHT[kind] > 0);

/** What fire makes of it, or 0. */
export const fired = (kind: number) => isJoined(kind) ? kind === ALLOY ? Item.BRONZE : 0 : MATERIALS[kind]?.fired ?? 0;
/** Metals that melt together are harder than each of them. */
const ALLOY = join(Item.COPPER, Item.ORE);
/** What hands make of it, or 0. */
export const worked = (kind: number) => isJoined(kind) ? 0 : MATERIALS[kind]?.worked ?? 0;
/** Too good to be left behind. */
export const isMetal = (kind: number) => kind === Item.COPPER || kind === Item.BRONZE;
/** What a blow makes of it, or 0. A handle stays on. */
export function struck(kind: number): number {
    const head = MATERIALS[headOf(kind)]?.struck ?? 0;
    return head > 0 && isJoined(kind) ? join(head, haftOf(kind)) : head;
}
