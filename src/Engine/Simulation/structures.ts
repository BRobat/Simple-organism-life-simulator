import { Grid } from './grid.ts';
import { M, samePeople } from './culture.ts';

/** Sticks and stones that a finished hut is made of. */
export const MAX_WOOD = 6;
export const MAX_STONE = 8;
/** Floats per hut for the renderer: place, wood, stone, share of the store that is full, own number 0 to 1, kind, share of fuel plus 1 while it burns, machine plus 0.5 while it runs, pots. */
export const STRUCTURE_STRIDE = 11;
/** What can stand next to a house. A mill pumps water, and an engine burns coal to dig and smelt. */
export const Machine = { NONE: 0, MILL: 1, ENGINE: 2 } as const;
/** Energy a hearth can keep, as sticks and coal. */
export const MAX_FUEL = 90;

/** Pots that fit into a house. */
export const MAX_POTS = 4;

/** Ticks a fire lasts when nobody looks after it. */
const EMBERS = 90;
/** And a machine. */
const UNTENDED = 900;

/**
 * What a people builds depends on what it believes in, and every kind of house is good at something else.
 * The last ones are dens, which take neither a people nor a plan: nests made with hands, and holes dug with claws.
 */
export const HOUSES = ['tent', 'fort', 'longhouse', 'granary', 'earthHouse', 'nest', 'burrow'] as const;
/** The first kind that is a den. */
export const DENS = 5;
export type House = typeof HOUSES[number];

interface Qualities {
    /** How well it shelters those inside, and how far around it that is. */
    comfort: number;
    inside: number;
    /** Radius of the ground it stands on. Nothing grows there. */
    size: number;
    /** Protection it gives without a single stone, 0 to 1. */
    walls: number;
    /** Size of the store, and how fast what is in there rots. */
    room: number;
    rot: number;
    /** How long it lasts. */
    lasts: number;
    burns: boolean;
}
const PLAIN: Qualities = { comfort: 0.85, inside: 0.35, size: 0.27, walls: 0, room: 1, rot: 1, lasts: 1, burns: true };
export const QUALITIES: Record<House, Qualities> = {
    tent: PLAIN,
    fort: { ...PLAIN, size: 0.36, walls: 0.6, room: 0.5 },
    longhouse: { ...PLAIN, comfort: 1.3, inside: 0.55, size: 0.42 },
    granary: { ...PLAIN, comfort: 0.6, room: 3, rot: 0.25 },
    earthHouse: { ...PLAIN, size: 0.32, lasts: 2.5, burns: false },
    nest: { ...PLAIN, comfort: 0.3, inside: 0.25, size: 0.2, room: 0.01 },
    burrow: { ...PLAIN, comfort: 0.35, inside: 0.25, size: 0.2, room: 0.01, walls: 0.5, burns: false },
};

/** The house that suits somebody with these memes, which start at `o`. Those who hold nothing dear live in tents. */
export function houseFor(memes: ArrayLike<number>, o: number): number {
    const either = (a: number, b: number) => Math.max(memes[o + a], memes[o + b]) - 0.17;
    const scores = [
        0.4, either(M.fierceness, M.caution), either(M.togetherness, M.sharing), either(M.storing, M.planting), memes[o + M.earthworks],
    ];
    return scores.indexOf(Math.max(...scores));
}

const GRID_CELL = 1;
/** Radius of the widest house. */
const WIDEST = Math.max(...HOUSES.map((house) => QUALITIES[house].size));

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
    /** How well it is built, 0 to 1: the foresight of those who did it, on average. */
    readonly work: Float32Array;
    /** Energy in the store. */
    readonly store: Float32Array;
    readonly sign: Float32Array;
    /** Energy in the wood and coal at the hearth, and the tick at which somebody last kept the fire going. */
    readonly fuel: Float32Array;
    readonly litAt: Int32Array;
    /** Skills, one bit each, that somebody who lived here has used. Others can work them out from what is left. */
    readonly traces: Uint16Array;
    readonly pots: Uint8Array;
    /** Spare things, 16 numbers per house, by Item. */
    readonly shelf: Uint8Array;
    /** See Machine. */
    readonly machine: Uint8Array;
    /** Index into HOUSES. */
    readonly kind: Uint8Array;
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
        this.wood = f(); this.stone = f(); this.store = f(); this.sign = f(); this.fuel = f();
        this.litAt = new Int32Array(capacity);
        this.traces = new Uint16Array(capacity);
        this.work = new Float32Array(capacity);
        this.pots = new Uint8Array(capacity);
        this.shelf = new Uint8Array(capacity * 16);
        this.machine = new Uint8Array(capacity);
        this.usedAt = new Int32Array(capacity);
        this.kind = new Uint8Array(capacity);
        this.free = Int32Array.from({ length: capacity }, (_, i) => capacity - 1 - i);
        this.grid = new Grid(extent, GRID_CELL, capacity);
    }

    /** Puts up a hut with its first stick. Returns its id, or -1 when there is no room for more. */
    found(x: number, y: number, z: number, height: number, sign: number, kind: number, tick: number): number {
        if (this.count >= this.capacity) return -1;
        const id = this.free[this.capacity - 1 - this.count];
        this.ids[this.count++] = id;
        this.uid[id] = this.nextUid++;
        this.x[id] = x; this.y[id] = y; this.z[id] = z;
        this.height[id] = height;
        this.wood[id] = 1;
        this.work[id] = 0;
        this.stone[id] = this.store[id] = this.fuel[id] = 0;
        this.litAt[id] = -EMBERS;
        this.traces[id] = this.pots[id] = 0;
        this.shelf.fill(0, id * 16, id * 16 + 16);
        this.machine[id] = Machine.NONE;
        this.sign[id] = sign;
        this.kind[id] = kind;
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

    qualities(id: number): Qualities {
        return QUALITIES[HOUSES[this.kind[id]]];
    }

    /** Energy the store can hold. */
    room(id: number): number {
        return (40 + 25 * this.wood[id] + 40 * this.pots[id]) * this.qualities(id).room;
    }

    /** Whether there is a fire. It goes out a while after the last one has left. */
    burning(id: number, tick: number): boolean {
        return this.fuel[id] > 0 && tick - this.litAt[id] < EMBERS;
    }

    /** Whether its machine works right now. Nothing runs for long without somebody who looks after it, and an engine needs fuel. */
    runs(id: number, tick: number): boolean {
        return this.machine[id] !== Machine.NONE && tick - this.usedAt[id] < UNTENDED && (this.machine[id] === Machine.MILL || this.fuel[id] > 0);
    }

    /** Whether there is a machine of this kind closer than this. */
    hasNear(machine: number, x: number, y: number, z: number, reach: number): boolean {
        for (let k = 0; k < this.count; k++) {
            const id = this.ids[k];
            if (this.machine[id] === machine && (this.x[id] - x) ** 2 + (this.y[id] - y) ** 2 + (this.z[id] - z) ** 2 < reach * reach) return true;
        }
        return false;
    }

    /** How far it is finished, 0 to 1. */
    finished(id: number): number {
        if (this.isDen(id)) return 1;
        return Math.min(1, this.wood[id] / (MAX_WOOD - 2));
    }

    isDen(id: number): boolean {
        return this.kind[id] >= DENS;
    }

    /** How many of them are dens. */
    dens(): number {
        let n = 0;
        for (let k = 0; k < this.count; k++) if (this.isDen(this.ids[k])) n++;
        return n;
    }

    /** How well it shelters, about 0 to 1. */
    comfort(id: number): number {
        return this.finished(id) * this.qualities(id).comfort * (0.5 + 1.5 * this.work[id]);
    }

    /** How much longer it stands than one built without much thought. */
    sturdy(id: number): number {
        return this.qualities(id).lasts * (0.7 + 1.3 * this.work[id]);
    }

    /** One more stick or stone, put there by somebody with this much foresight. */
    add(id: number, stone: boolean, foresight: number): void {
        (stone ? this.stone : this.wood)[id]++;
        this.work[id] += (foresight - this.work[id]) / Math.max(1, this.wood[id] + this.stone[id]);
    }

    /** How well it protects from enemies, 0 to 1. */
    guard(id: number): number {
        return Math.min(1, this.stone[id] / MAX_STONE + this.finished(id) * this.qualities(id).walls);
    }

    /** What a robber sees in it: food, and wood and coal at the hearth. */
    worth(id: number): number {
        return this.store[id] + this.fuel[id] / 2;
    }

    /** The hut of another people with most in store within reach, near ones first, or -1. */
    richest(x: number, y: number, z: number, reach: number, sign: number, least: number): number {
        let found = -1, best = 0;
        for (let k = 0; k < this.count; k++) {
            const id = this.ids[k];
            const worth = this.worth(id);
            if (worth < least || samePeople(sign, this.sign[id])) continue;
            const d = Math.sqrt((this.x[id] - x) ** 2 + (this.y[id] - y) ** 2 + (this.z[id] - z) ** 2);
            if (d < reach && worth / (d + 0.5) > best) { best = worth / (d + 0.5); found = id; }
        }
        return found;
    }

    /** The nearest hut within reach: of anybody, or only of the people with this sign or left empty before a tick. -1 if there is none. */
    /** Every house within reach that is no den, into `out`. Returns how many. */
    around(x: number, y: number, z: number, reach: number, out: Int32Array): number {
        const { grid } = this;
        let n = 0;
        const x0 = grid.coordinate(x - reach), x1 = grid.coordinate(x + reach);
        for (let cz = grid.coordinate(z - reach); cz <= grid.coordinate(z + reach); cz++) {
            for (let cy = grid.coordinate(y - reach); cy <= grid.coordinate(y + reach); cy++) {
                const row = (cz * grid.dim + cy) * grid.dim, end = grid.start[row + x1 + 1];
                for (let s = grid.start[row + x0]; s < end && n < out.length; s++) {
                    const id = grid.items[s];
                    if (this.uid[id] !== 0 && !this.isDen(id) && (this.x[id] - x) ** 2 + (this.y[id] - y) ** 2 + (this.z[id] - z) ** 2 < reach * reach) out[n++] = id;
                }
            }
        }
        return n;
    }

    /** Whether something this wide on the ground would be in the way of a house. */
    covers(x: number, y: number, z: number, width: number): boolean {
        const { grid } = this, reach = WIDEST + width;
        const x0 = grid.coordinate(x - reach), x1 = grid.coordinate(x + reach);
        for (let cz = grid.coordinate(z - reach); cz <= grid.coordinate(z + reach); cz++) {
            for (let cy = grid.coordinate(y - reach); cy <= grid.coordinate(y + reach); cy++) {
                const row = (cz * grid.dim + cy) * grid.dim, end = grid.start[row + x1 + 1];
                for (let s = grid.start[row + x0]; s < end; s++) {
                    const id = grid.items[s];
                    if (this.uid[id] !== 0 && (this.x[id] - x) ** 2 + (this.y[id] - y) ** 2 + (this.z[id] - z) ** 2 < (this.qualities(id).size + width) ** 2) return true;
                }
            }
        }
        return false;
    }

    nearest(x: number, y: number, z: number, reach: number, sign?: number, before = 0, dens?: boolean): number {
        const { grid } = this;
        let found = -1, least = reach * reach;
        const x0 = grid.coordinate(x - reach), x1 = grid.coordinate(x + reach);
        for (let cz = grid.coordinate(z - reach); cz <= grid.coordinate(z + reach); cz++) {
            for (let cy = grid.coordinate(y - reach); cy <= grid.coordinate(y + reach); cy++) {
                const row = (cz * grid.dim + cy) * grid.dim, end = grid.start[row + x1 + 1];
                for (let s = grid.start[row + x0]; s < end; s++) {
                    const id = grid.items[s];
                    if (this.uid[id] === 0 || (dens !== undefined && this.isDen(id) !== dens) || (sign !== undefined && this.usedAt[id] >= before && !samePeople(sign, this.sign[id]))) continue;
                    const d = (this.x[id] - x) ** 2 + (this.y[id] - y) ** 2 + (this.z[id] - z) ** 2;
                    if (d < least) { least = d; found = id; }
                }
            }
        }
        return found;
    }
}
