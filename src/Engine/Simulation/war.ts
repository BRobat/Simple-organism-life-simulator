import { samePeople } from './culture.ts';

/** Peoples that are told apart by the colour of their sign. */
export const PEOPLES = 12;
/** From this much on two peoples attack each other on sight. */
export const WAR = 0.3;
/** Share of a grudge that is left after 64 ticks: half of it is forgotten in two and a half minutes. */
const FADES = 0.99;
/** Size of a people that takes a loss half as hard as somebody alone would. */
const FEW = 60;

const peopleOf = (sign: number) => Math.floor(sign * PEOPLES) % PEOPLES;

/** What the peoples hold against each other, 0 to 1. Everybody remembers who has hurt or robbed one of their own. */
export class Feuds {
    readonly values = new Float32Array(PEOPLES * PEOPLES);

    /** Animals in each people. */
    readonly heads = new Int32Array(PEOPLES);

    /** How much those with one sign hate those with another. */
    between(sign: number, other: number): number {
        return sign < 0 || other < 0 || samePeople(sign, other) ? 0 : this.values[peopleOf(sign) * PEOPLES + peopleOf(other)];
    }

    /** One of the first has suffered from one of the others. The more they are, the less one of them matters. */
    stir(victim: number, culprit: number, amount: number): void {
        if (victim < 0 || culprit < 0 || samePeople(victim, culprit)) return;
        const k = peopleOf(victim) * PEOPLES + peopleOf(culprit);
        this.values[k] = Math.min(1, this.values[k] + amount * FEW / (FEW + this.heads[peopleOf(victim)]));
    }

    /** One of the first has had something good from one of the others. */
    soothe(one: number, other: number, amount: number): void {
        if (one < 0 || other < 0 || samePeople(one, other)) return;
        const k = peopleOf(one) * PEOPLES + peopleOf(other);
        this.values[k] = Math.max(0, this.values[k] - amount);
    }

    /** Time passes, and the peoples are counted. */
    fade(signs?: Iterable<number>): void {
        if (signs) {
            this.heads.fill(0);
            for (const sign of signs) if (sign >= 0) this.heads[peopleOf(sign)]++;
        }
        for (let k = 0; k < this.values.length; k++) this.values[k] *= FADES;
    }

    /** Pairs of peoples at war, the worst first. Those who have died out do not count. */
    wars(heads: ArrayLike<number>): [number, number][] {
        const { values: v } = this, found: [number, number][] = [];
        const worst = (a: number, b: number) => Math.max(v[a * PEOPLES + b], v[b * PEOPLES + a]);
        for (let a = 0; a < PEOPLES; a++) for (let b = a + 1; b < PEOPLES; b++) if (heads[a] > 0 && heads[b] > 0 && worst(a, b) >= WAR) found.push([a, b]);
        return found.sort((p, q) => worst(...q) - worst(...p));
    }
}
