import { Grid } from './grid.ts';
import { samePeople } from './culture.ts';

/** Sticks and stones that a finished hut is made of. */
export const MAX_WOOD = 6;
export const MAX_STONE = 8;
/** Floats per hut for the renderer: place, wood, stone, share of the store that is full, sign, own number 0 to 1. */
export const STRUCTURE_STRIDE = 8;

const GRID_CELL = 1;

/** Huts that critters have built. Each belongs to the people whose sign it carries. */
export class Structures {
    readonly capacity: number;
    count = 0;
    readonly ids: Int32Array;
    /** 0 where there is none. A place in the arrays is used again, a uid is not. */
    readonly uid: Int32Array;
    readonly x: Float32Array;
    readonly y: Float32Array;
    readonly z: Float32Array;
    readonly height: Float32Array;
    readonly wood: Float32Array;
    readonly stone: Float32Array;
    /** Energy in the store. */
    readonly store: Float32Array;
    readonly sign: Float32Array;
    /** Tick at which somebody was last inside. */
    readonly usedAt: Int32Array;
    private readonly free: Int32Array;
    private readonly grid: Grid;
    private nextUid = 1;

    constructor(capacity: number, extent: number) {
        const f = () => new Float32Array(capacity);
        this.capacity = capacity;
        this.ids = new Int32Array(capacity);
        this.uid = new Int32Array(capacity);
        this.x = f(); this.y = f(); this.z = f(); this.height = f();
        this.wood = f(); this.stone = f(); this.store = f(); this.sign = f();
        this.usedAt = new Int32Array(capacity);
        this.free = Int32Array.from({ length: capacity }, (_, i) => capacity - 1 - i);
        this.grid = new Grid(extent, GRID_CELL, capacity);
    }

    /** Puts up a hut with its first stick. Returns its id, or -1 when there is no room for more. */
    found(x: number, y: number, z: number, height: number, sign: number, tick: number): number {
        if (this.count >= this.capacity) return -1;
        const id = this.free[this.capacity - 1 - this.count];
        this.ids[this.count++] = id;
        this.uid[id] = this.nextUid++;
        this.x[id] = x; this.y[id] = y; this.z[id] = z;
        this.height[id] = height;
        this.wood[id] = 1;
        this.stone[id] = this.store[id] = 0;
        this.sign[id] = sign;
        this.usedAt[id] = tick;
        // there are few, and the next one looking for a place has to know
        this.index();
        return id;
    }

    /** Removes the hut at position k of `ids`. */
    removeAt(k: number): void {
        const id = this.ids[k];
        this.uid[id] = 0;
        this.ids[k] = this.ids[--this.count];
        this.free[this.capacity - 1 - this.count] = id;
    }

    index(): void {
        this.grid.build(this.ids, this.count, this.x, this.y, this.z);
    }

    /** Energy the store can hold. */
    room(id: number): number {
        return 40 + 25 * this.wood[id];
    }

    /** How well it shelters, 0 to 1. */
    comfort(id: number): number {
        return Math.min(1, this.wood[id] / (MAX_WOOD - 2));
    }

    /** The nearest hut within reach: of anybody, or only of the people with this sign or left empty before a tick. -1 if there is none. */
    nearest(x: number, y: number, z: number, reach: number, sign?: number, before = 0): number {
        const { grid } = this;
        let found = -1, least = reach * reach;
        const x0 = grid.coordinate(x - reach), x1 = grid.coordinate(x + reach);
        for (let cz = grid.coordinate(z - reach); cz <= grid.coordinate(z + reach); cz++) {
            for (let cy = grid.coordinate(y - reach); cy <= grid.coordinate(y + reach); cy++) {
                const row = (cz * grid.dim + cy) * grid.dim, end = grid.start[row + x1 + 1];
                for (let s = grid.start[row + x0]; s < end; s++) {
                    const id = grid.items[s];
                    if (this.uid[id] === 0 || (sign !== undefined && this.usedAt[id] >= before && !samePeople(sign, this.sign[id]))) continue;
                    const d = (this.x[id] - x) ** 2 + (this.y[id] - y) ** 2 + (this.z[id] - z) ** 2;
                    if (d < least) { least = d; found = id; }
                }
            }
        }
        return found;
    }
}
