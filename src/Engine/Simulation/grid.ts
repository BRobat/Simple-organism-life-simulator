/**
 * Uniform 3D grid over the planet's bounding box, rebuilt with a counting sort.
 * Items of a cell, and of cells that follow each other along x, sit next to each other in `items`,
 * so a range query is a few linear scans without any allocation or hashing.
 */
export class Grid {
    readonly dim: number;
    readonly start: Int32Array;
    readonly items: Int32Array;
    private readonly inverse: number;
    private readonly extent: number;
    private readonly cellOf: Int32Array;

    constructor(extent: number, cellSize: number, capacity: number) {
        this.extent = extent;
        this.dim = Math.ceil(2 * extent / cellSize) + 1;
        this.inverse = 1 / cellSize;
        this.start = new Int32Array(this.dim ** 3 + 1);
        this.items = new Int32Array(capacity);
        this.cellOf = new Int32Array(capacity);
    }

    coordinate(value: number): number {
        const c = ((value + this.extent) * this.inverse) | 0;
        return c < 0 ? 0 : c >= this.dim ? this.dim - 1 : c;
    }

    /** Files the first `count` ids of `ids` by position. */
    build(ids: Int32Array, count: number, x: Float32Array, y: Float32Array, z: Float32Array): void {
        const { start, items, cellOf, dim } = this;
        start.fill(0);
        for (let i = 0; i < count; i++) {
            const id = ids[i];
            const c = (this.coordinate(z[id]) * dim + this.coordinate(y[id])) * dim + this.coordinate(x[id]);
            cellOf[i] = c;
            start[c]++;
        }
        for (let c = 0, sum = 0; c < start.length; c++) {
            sum += start[c];
            start[c] = sum;
        }
        // filling backwards leaves start[c] at the first item of cell c
        for (let i = count - 1; i >= 0; i--) items[--start[cellOf[i]]] = ids[i];
    }

    /** For when things get new ids. Those that `names` does not cover keep theirs. */
    rename(names: Int32Array): void {
        const { items, start } = this, count = start[start.length - 1];
        for (let k = 0; k < count; k++) if (items[k] < names.length) items[k] = names[items[k]];
    }
}
