import { Grid } from './grid.ts';

/** Things that lie around and can be picked up. 0 is nothing. */
export const Item = { STONE: 1, STICK: 2, BONE: 3, COAL: 4, ORE: 5, COPPER: 6, CLAY: 7, FLAKE: 8, POT: 9, FIBRE: 10, HIDE: 11, BASKET: 12, CLOAK: 13, BRONZE: 14 } as const;
export const ITEMS = ['stone', 'stick', 'bone', 'coal', 'ore', 'copper', 'clay', 'flake', 'pot', 'fibre', 'hide', 'basket', 'cloak', 'bronze'] as const;
/** What a critter can know, one bit each. The first three are ways to use a thing, see Use. */
export const Skill = { FIRE: 8, MINING: 16, SMELTING: 32, MILLS: 64, STEAM: 128, JOINING: 256, SHAPING: 512, WEAVING: 1024 } as const;
/** What a thing can be used for, which are the first three skills. */
export const Use = { CRACK: 1, REACH: 2, HIT: 4 } as const;
export const SKILLS = 11;
export const ALL_SKILLS = (1 << SKILLS) - 1;

/** Floats per item for the renderer: place, and kind plus a number of its own from 0 to 1. */
export const ITEM_STRIDE = 4;

const GRID_CELL = 0.6;

/** Everything that lies on the ground. No kind can take more than its share of the room, so none crowds out the others. */
export class Items {
    readonly capacity: number;
    count = 0;
    /** How many there are of each kind, by Item. What is joined counts as its head. */
    readonly counts = new Int32Array(ITEMS.length + 1);
    readonly ids: Int32Array;
    readonly x: Float32Array;
    readonly y: Float32Array;
    readonly z: Float32Array;
    readonly kind: Uint8Array;
    /** Ticks until it has rotted away. */
    readonly left: Float32Array;
    private readonly free: Int32Array;
    private readonly grid: Grid;

    constructor(capacity: number, extent: number) {
        this.capacity = capacity;
        this.ids = new Int32Array(capacity);
        this.x = new Float32Array(capacity);
        this.y = new Float32Array(capacity);
        this.z = new Float32Array(capacity);
        this.left = new Float32Array(capacity);
        this.kind = new Uint8Array(capacity);
        this.free = Int32Array.from({ length: capacity }, (_, i) => capacity - 1 - i);
        this.grid = new Grid(extent, GRID_CELL, capacity);
    }

    /** Share of the room for one kind that is still free, 0 to 1. */
    room(kind: number): number {
        return Math.max(0, 1 - this.counts[kind & 15] / Math.max(1, Math.floor(this.capacity / ITEMS.length)));
    }

    add(kind: number, x: number, y: number, z: number, life: number): boolean {
        if (this.room(kind) <= 0) return false;
        const id = this.free[this.capacity - 1 - this.count];
        this.ids[this.count++] = id;
        this.counts[kind & 15]++;
        this.kind[id] = kind;
        this.x[id] = x; this.y[id] = y; this.z[id] = z;
        this.left[id] = life;
        return true;
    }

    /** Removes the item at position k of `ids`. */
    removeAt(k: number): void {
        const id = this.ids[k];
        this.counts[this.kind[id] & 15]--;
        this.kind[id] = 0;
        this.ids[k] = this.ids[--this.count];
        this.free[this.capacity - 1 - this.count] = id;
    }

    remove(id: number): void {
        this.removeAt(this.ids.subarray(0, this.count).indexOf(id));
    }

    /** Files everything by place, for best(). */
    index(): void {
        this.grid.build(this.ids, this.count, this.x, this.y, this.z);
    }

    /** The item within reach that is worth most for its distance, given what each kind is worth, or -1. */
    best(x: number, y: number, z: number, reach: number, worth: ArrayLike<number>): number {
        const { grid } = this;
        let found = -1, most = 0;
        const x0 = grid.coordinate(x - reach), x1 = grid.coordinate(x + reach);
        for (let cz = grid.coordinate(z - reach); cz <= grid.coordinate(z + reach); cz++) {
            for (let cy = grid.coordinate(y - reach); cy <= grid.coordinate(y + reach); cy++) {
                const row = (cz * grid.dim + cy) * grid.dim, end = grid.start[row + x1 + 1];
                for (let s = grid.start[row + x0]; s < end; s++) {
                    const id = grid.items[s], value = worth[this.kind[id]];
                    if (this.kind[id] === 0 || value <= 0) continue;
                    const d = Math.hypot(this.x[id] - x, this.y[id] - y, this.z[id] - z);
                    if (d > reach) continue;
                    if (value / (d + 0.2) > most) { most = value / (d + 0.2); found = id; }
                }
            }
        }
        return found;
    }
}
