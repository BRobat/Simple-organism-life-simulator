import type { Random } from './random.ts';

/**
 * Memes: values from 0 to 1 like genes, but copied from whoever is around instead of inherited. Nobody is born with any,
 * and -1 stands for one it has not got. The first ones bend an instinct, the next ones are habits no gene knows of.
 * The sign is a paint of a certain colour, by which a people know each other.
 */
export const MEMES = ['fierceness', 'caution', 'togetherness', 'sharing', 'restraint', 'planting', 'building', 'storing', 'earthworks', 'fire', 'mining', 'industry', 'raiding', 'cleanliness', 'herding', 'trading', 'sign'] as const;
export type MemeName = typeof MEMES[number];
export const MEME_COUNT = MEMES.length;
export const M = Object.fromEntries(MEMES.map((name, m) => [name, m])) as Record<MemeName, number>;

const COPY = 0.25;             // chance per look around, for the cleverest
const INVENT = 0.0012;
const MISTAKE = 0.025;
const SAME_SIGN = 0.06;
const DISLOYAL = 0.1;          // chance that somebody with a home joins another people after all

/** How much a critter thinks for itself, 0 to 1. Below a certain brain there is no culture at all. */
export const reason = (wits: number) => Math.max(0, Math.min(1, (wits - 0.08) / 0.3));

/** How well it can think ahead, 0 to 1, which takes more brain than just copying others. A house is a plan of many steps. */
export const foresight = (wits: number) => Math.max(0, Math.min(1, (wits - 0.15) / 0.3));

/** An instinct, as far as culture lets it through. */
export const bend = (instinct: number, meme: number, mind: number) => meme < 0 ? instinct : instinct + (meme - instinct) * 0.85 * mind;

export function samePeople(a: number, b: number): boolean {
    if (a < 0 || b < 0) return false;
    const d = Math.abs(a - b);
    return Math.min(d, 1 - d) < SAME_SIGN;
}

/** Copies one meme from a neighbour, with small mistakes. Who has its own only gives it up for that of someone better off. */
export function copyMeme(random: Random, memes: Float32Array, from: number, to: number, mind: number, better: boolean, settled = false): boolean {
    if (random.next() >= COPY * mind) return false;
    // whoever joins a people takes its sign first
    const m = memes[to * MEME_COUNT + M.sign] < 0 ? M.sign : Math.floor(random.next() * MEME_COUNT), value = memes[from * MEME_COUNT + m], own = to * MEME_COUNT + m;
    if (value < 0 || (memes[own] >= 0 && !better)) return false;
    // a home keeps its people loyal
    if (settled && m === M.sign && memes[own] >= 0 && random.next() >= DISLOYAL) return false;
    const copy = value + random.normal() * MISTAKE;
    // signs are colours on a wheel, the others have ends
    memes[own] = m === M.sign ? (copy + 1) % 1 : Math.min(1, Math.abs(copy));
    return true;
}

/** Now and then somebody has an idea. Who has no sign yet takes that of a neighbour, or paints a new one when there is none. */
export function inventMeme(random: Random, memes: Float32Array, i: number, neighbour: number, mind: number): boolean {
    if (random.next() >= INVENT * mind) return false;
    const o = i * MEME_COUNT;
    memes[o + Math.floor(random.next() * M.sign)] = random.next();
    if (memes[o + M.sign] < 0) memes[o + M.sign] = neighbour >= 0 ? memes[neighbour * MEME_COUNT + M.sign] : random.next();
    return true;
}
