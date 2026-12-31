/** What somebody can get good at. Nobody is told to: it comes with doing it, and fades with doing something else. */
export const CRAFTS = ['digging', 'firing', 'handwork', 'trading', 'fighting'] as const;
export const CRAFT_COUNT = CRAFTS.length;
export const Craft = { DIG: 0, FIRE: 1, HANDS: 2, TRADE: 3, FIGHT: 4 } as const;
/** From here on somebody counts as a specialist, which is only for the statistics. */
export const EXPERT = 0.5;

const GAIN = 0.2;
const FADES = 0.2;
/** How close to the master an apprentice gets by watching, and how much of the way at a time. */
const TAUGHT = 0.7;
const STEP = 0.5;

/** Learns the craft a master is best at. */
export function apprentice(practice: Float32Array, master: number, pupil: number): boolean {
    let best = 0;
    for (let c = 1; c < CRAFT_COUNT; c++) if (practice[master + c] > practice[master + best]) best = c;
    const lack = practice[master + best] * TAUGHT - practice[pupil + best];
    if (lack <= 0.05) return false;
    practice[pupil + best] += lack * STEP;
    return true;
}

/** One more time at a craft. `o` is where the practice of a critter starts. */
export function exercise(practice: Float32Array, o: number, craft: number, share = 1): void {
    const gain = GAIN * share;
    for (let c = 0; c < CRAFT_COUNT; c++) practice[o + c] = c === craft ? practice[o + c] + gain * (1 - practice[o + c]) : practice[o + c] * (1 - gain * FADES);
}
