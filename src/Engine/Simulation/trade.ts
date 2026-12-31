import { Item, Skill } from './items.ts';
import { MAX_FUEL, MAX_POTS, MAX_STONE, MAX_WOOD } from './structures.ts';
import type { Structures } from './structures.ts';

/** What a house can have too much or too little of: food, which is 0, and things, by Item. */
export const FOOD = 0;
export const GOODS = [FOOD, Item.STONE, Item.STICK, Item.COAL, Item.POT, Item.ORE, Item.COPPER, Item.FLAKE, Item.BASKET, Item.CLOAK, Item.BRONZE];
/** Things of one kind that fit on the shelf of a house. */
export const SHELF = 3;
/** Energy in a portion of food, and fuel in one of coal. */
const PORTION = 10;
const LUMP = 30;
/** What a portion is worth to a house that has some. */
const VALUE: Record<number, number> = {
    [FOOD]: 1, [Item.STONE]: 0.4, [Item.STICK]: 0.6, [Item.COAL]: 1.5, [Item.POT]: 1, [Item.ORE]: 0.8,
    [Item.COPPER]: 2, [Item.FLAKE]: 0.6, [Item.BASKET]: 1, [Item.CLOAK]: 1.5, [Item.BRONZE]: 3,
};
/** A good has to be worth this much more on the other side to be carried there. */
const MARGIN = 1.3;

/** Portions of a good in a house. */
export function stock(s: Structures, id: number, good: number): number {
    switch (good) {
        case FOOD: return s.store[id] / PORTION;
        case Item.STONE: return s.stone[id];
        // a house does not sell the poles it stands on
        case Item.STICK: return Math.max(0, s.wood[id] - 3);
        case Item.COAL: return s.fuel[id] / LUMP;
        case Item.POT: return s.pots[id];
        default: return s.shelf[id * 16 + good];
    }
}

function most(s: Structures, id: number, good: number): number {
    switch (good) {
        case FOOD: return s.room(id) / PORTION;
        case Item.STONE: return MAX_STONE;
        case Item.STICK: return MAX_WOOD - 3;
        case Item.COAL: return MAX_FUEL / LUMP;
        case Item.POT: return MAX_POTS;
        default: return SHELF;
    }
}

/** Portions that still fit in. */
export const space = (s: Structures, id: number, good: number) => Math.max(0, Math.floor(most(s, id, good) - stock(s, id, good) + 1e-6));

/** Adds portions of a good to a house, or takes them. */
export function put(s: Structures, id: number, good: number, count: number): void {
    switch (good) {
        case FOOD: s.store[id] = Math.max(0, s.store[id] + count * PORTION); break;
        case Item.STONE: s.stone[id] = Math.max(0, s.stone[id] + count); break;
        case Item.STICK: s.wood[id] += count; break;
        case Item.COAL: s.fuel[id] = Math.max(0, s.fuel[id] + count * LUMP); break;
        case Item.POT: s.pots[id] += count; break;
        default: s.shelf[id * 16 + good] += count;
    }
}

/** What a portion is worth to a house. The more it has, the less, and what nobody there can use is worth little. */
export function price(s: Structures, id: number, good: number): number {
    const needs = good === Item.COAL ? Skill.FIRE : good === Item.ORE ? Skill.SMELTING : 0;
    return VALUE[good] * (needs === 0 || s.traces[id] & needs ? 1 : 0.1) / (0.25 + stock(s, id, good) / most(s, id, good));
}

/** What is most worth carrying from one house to another, how much of it, or 0 portions, and what that gains. */
export function offer(s: Structures, from: number, to: number, load: number, limit = Infinity): { good: number, count: number, gain: number } {
    let good = FOOD, count = 0, best = 0;
    for (const g of GOODS) {
        const here = price(s, from, g), there = price(s, to, g);
        if (there < here * MARGIN) continue;
        // `limit` is what the owner wants for it at most
        const n = Math.floor(Math.min(load, stock(s, from, g), space(s, to, g), limit / here));
        if (n > 0 && n * (there - here) > best) { best = n * (there - here); good = g; count = n; }
    }
    return { good, count, gain: best };
}
