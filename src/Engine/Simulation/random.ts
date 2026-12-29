/** Small seeded generator (mulberry32), so the same seed and settings replay the same run. */
export class Random {
    private state: number;

    constructor(seed: number) {
        this.state = seed >>> 0;
    }

    next(): number {
        this.state = (this.state + 0x6d2b79f5) | 0;
        let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }

    /** Uniform in [-1, 1). */
    signed(): number {
        return this.next() * 2 - 1;
    }

    /** Roughly normal, standard deviation 1. */
    normal(): number {
        return (this.next() + this.next() + this.next() + this.next() - 2) * 1.732;
    }
}
