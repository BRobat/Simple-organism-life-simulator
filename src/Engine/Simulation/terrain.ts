import { Noise } from './noise.ts';

export interface TerrainSettings {
    seed: number;
    radius: number;
    /** Share of the surface below sea level, 0 to 1. */
    water: number;
    /** Relief multiplier. 0 is a flat world. */
    mountains: number;
}

/** The arrays that describe a planet. Plain data, so it can be posted from the worker to the renderer. */
export interface TerrainData {
    radius: number;
    resolution: number;
    /** Height of every grid vertex relative to sea level: 6 faces of (resolution + 1)^2. */
    heights: Float32Array;
    /** Vegetation each cell can carry, 0 to 1: 6 faces of resolution^2. */
    capacity: Float32Array;
}

const smoothstep = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
};

/** Grid resolution of one cube face for a planet of this radius. */
export const resolutionFor = (radius: number) => Math.min(224, Math.max(64, Math.round(radius * 1.35) * 8));

/**
 * Direction of a point on a cube-sphere face. a and b run from -1 to 1 across the face.
 * The tangent spreads the cells evenly, so that corners are not much denser than face centres.
 */
export function faceDirection(face: number, a: number, b: number, out: Float64Array | number[]): void {
    const k = face >> 1;
    const u = Math.tan(a * Math.PI / 4), v = Math.tan(b * Math.PI / 4);
    const inverse = 1 / Math.sqrt(1 + u * u + v * v);
    out[k] = (face & 1 ? -1 : 1) * inverse;
    out[(k + 1) % 3] = u * inverse;
    out[(k + 2) % 3] = v * inverse;
}

/**
 * A heightmap on a cube-sphere. Any direction maps to a grid cell with a little arithmetic,
 * so height lookups are constant time however large the planet is.
 */
export class Heightmap implements TerrainData {
    readonly radius: number;
    readonly resolution: number;
    heights: Float32Array;
    readonly capacity: Float32Array;

    // result of the last locate()
    private vertex = 0;
    private fu = 0;
    private fv = 0;
    /** Index of the cell found by the last heightAt(). */
    cell = 0;

    constructor({ radius, resolution, heights, capacity }: TerrainData) {
        this.radius = radius;
        this.resolution = resolution;
        this.heights = heights;
        this.capacity = capacity;
    }

    /**
     * Height relative to sea level in a direction (any length). Interpolates over the same two
     * triangles per cell as the rendered mesh, so feet touch the ground. Also sets `cell`.
     */
    heightAt(x: number, y: number, z: number): number {
        const n = this.resolution;
        const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
        let face: number, p: number, q: number;
        if (ax >= ay && ax >= az) { face = x < 0 ? 1 : 0; p = y / ax; q = z / ax; }
        else if (ay >= az) { face = y < 0 ? 3 : 2; p = z / ay; q = x / ay; }
        else { face = z < 0 ? 5 : 4; p = x / az; q = y / az; }
        const u = (Math.atan(p) * (4 / Math.PI) + 1) * 0.5 * n;
        const v = (Math.atan(q) * (4 / Math.PI) + 1) * 0.5 * n;
        const i = u >= n ? n - 1 : u | 0;
        const j = v >= n ? n - 1 : v | 0;
        this.cell = (face * n + j) * n + i;
        this.vertex = (face * (n + 1) + j) * (n + 1) + i;
        this.fu = u - i;
        this.fv = v - j;
        return this.interpolate();
    }

    private interpolate(): number {
        const h = this.heights, a = this.vertex, b = a + this.resolution + 1, fu = this.fu, fv = this.fv;
        if (fu + fv < 1) return h[a] + (h[a + 1] - h[a]) * fu + (h[b] - h[a]) * fv;
        return h[b + 1] + (h[b] - h[b + 1]) * (1 - fu) + (h[a + 1] - h[b + 1]) * (1 - fv);
    }
}

export type Vec3 = [number, number, number];

export const BRUSHES = ['raise', 'lower', 'smooth', 'level'] as const;
export type Brush = typeof BRUSHES[number];

/** The planet the simulation runs on: generated from a seed, and reshaped by disasters and by hand. */
export class Terrain extends Heightmap {
    /** Relief grows with this, so that slopes stay the same whatever the size of the planet. */
    readonly scale: number;
    /** Nothing can be raised above the ceiling or dug below the floor. */
    readonly ceiling: number;
    readonly floor: number;
    /** Counts changes of the heights, so that others know when to refresh. */
    version = 0;
    maxHeight = 0;

    /** Directions of all vertices and cell centres, three numbers each. */
    readonly vertexDirections: Float32Array;
    readonly cellDirections: Float32Array;
    /** Rainfall, and soil made rich by volcanoes, per cell. */
    private readonly wet: Float32Array;
    private readonly rich: Float32Array;

    constructor(settings: TerrainSettings) {
        const n = resolutionFor(settings.radius), cells = 6 * n * n;
        super({
            radius: settings.radius, resolution: n,
            heights: new Float32Array(6 * (n + 1) * (n + 1)), capacity: new Float32Array(cells),
        });
        this.scale = Math.sqrt(settings.radius / 12);
        this.vertexDirections = directions(n + 1, (k) => 2 * k / n - 1);
        this.cellDirections = directions(n, (k) => (2 * k + 1) / n - 1);
        this.wet = new Float32Array(cells);
        this.rich = new Float32Array(cells);
        this.generate(settings);
        this.ceiling = Math.max(this.maxHeight, 1.8 * this.scale);
        this.floor = -1.3 * this.scale;
    }

    private generate(settings: TerrainSettings): void {
        const n = this.resolution, heights = this.heights;
        const noise = new Noise(settings.seed);
        const climate = new Noise(settings.seed + 101);
        // Slope is relief * frequency / radius: growing both with sqrt(radius) gives large planets
        // more continents while keeping their slopes just as hard to climb.
        const scale = this.scale;
        const relief = scale * settings.mountains;
        const d = [0, 0, 0];

        // First the outline of the continents: broad shapes, with detail only where it makes a coastline.
        for (let face = 0, i = 0; face < 6; face++) {
            for (let b = 0; b <= n; b++) {
                for (let a = 0; a <= n; a++, i++) {
                    faceDirection(face, 2 * a / n - 1, 2 * b / n - 1, d);
                    const x = d[0] * scale, y = d[1] * scale, z = d[2] * scale;
                    // bend the coordinates first, which turns round blobs into gulfs and peninsulas
                    const wx = x + 0.22 * noise.fbm(x * 1.5 + 31, y * 1.5, z * 1.5, 3);
                    const wy = y + 0.22 * noise.fbm(x * 1.5, y * 1.5 + 47, z * 1.5, 3);
                    const wz = z + 0.22 * noise.fbm(x * 1.5, y * 1.5, z * 1.5 + 73, 3);
                    heights[i] = noise.at(wx * 0.85, wy * 0.85, wz * 0.85) + 0.22 * noise.fbm(wx * 2.4 + 60, wy * 2.4, wz * 2.4, 4);
                }
            }
        }

        // Put sea level at the requested quantile, so the water setting means what it says on every seed.
        const sorted = heights.slice().sort();
        const water = Math.min(1, Math.max(0, settings.water));
        const sea = water === 0 ? sorted[0] - 0.01 : water === 1 ? sorted[sorted.length - 1] + 0.35
            : sorted[Math.floor(water * sorted.length)];

        // Then the relief. Most land is plains and low hills; mountains stand in ranges away from the coast.
        for (let face = 0, i = 0; face < 6; face++) {
            for (let b = 0; b <= n; b++) {
                for (let a = 0; a <= n; a++, i++) {
                    faceDirection(face, 2 * a / n - 1, 2 * b / n - 1, d);
                    const x = d[0] * scale, y = d[1] * scale, z = d[2] * scale;
                    const inland = heights[i] - sea;
                    if (inland < 0) {
                        // a wide shelf of shallows, then the drop to the deep sea
                        heights[i] = -scale * (0.9 * -inland * 0.6 + 0.75 * smoothstep(0.12, 0.6, -inland));
                        continue;
                    }
                    const plains = 0.1 * smoothstep(0, 0.12, inland) + 0.1 * inland;
                    const hills = 0.1 * (1 + noise.fbm(x * 3 + 20, y * 3, z * 3, 3)) * smoothstep(0.02, 0.2, inland);
                    const range = smoothstep(0.12, 0.5, noise.fbm(x * 1.6 + 90, y * 1.6, z * 1.6, 3)) * smoothstep(0.02, 0.22, inland);
                    const peaks = 1.35 * range * (0.25 + noise.ridged(x * 2.2, y * 2.2, z * 2.2, 4));
                    heights[i] = inland * 0.05 + relief * (plains + hills + peaks);
                    if (heights[i] > this.maxHeight) this.maxHeight = heights[i];
                }
            }
        }

        const c = this.cellDirections;
        for (let i = 0; i < this.wet.length; i++) {
            const k = scale * 1.8;
            this.wet[i] = climate.fbm(c[i * 3] * k, c[i * 3 + 1] * k, c[i * 3 + 2] * k, 3);
            this.updateCapacity(i);
        }
    }

    /** How much can grow in a cell, from its height, latitude and rainfall. */
    private updateCapacity(i: number): void {
        const d = this.cellDirections, o = i * 3, wet = this.wet[i];
        const h = this.heightAt(d[o], d[o + 1], d[o + 2]);
        let capacity: number;
        if (h < 0) {
            // algae: needs light, so only shallows are rich
            capacity = Math.min(1, Math.exp(h / 0.45) * (0.95 + 0.5 * wet));
        } else {
            const cold = smoothstep(0.75, 1, Math.abs(d[o + 1])) + smoothstep(0.5, 0.95, h / this.scale);
            capacity = smoothstep(-0.6, 0.1, wet) * (1 - Math.min(1, cold));
        }
        this.capacity[i] = Math.max(capacity, this.rich[i]);
    }

    /** Volcanic soil: from now on at least this much can grow here. */
    enrich(cell: number, capacity: number): void {
        this.rich[cell] = Math.max(this.rich[cell], capacity);
        this.capacity[cell] = Math.max(this.capacity[cell], capacity);
    }

    verticesNear(at: Vec3, reach: number, visit: (index: number, distance: number) => void): void {
        this.near(this.vertexDirections, at, reach, visit);
    }

    cellsNear(at: Vec3, reach: number, visit: (index: number, distance: number) => void): void {
        this.near(this.cellDirections, at, reach, visit);
    }

    /** Visits everything closer than `reach` along the surface to a direction of length 1. */
    private near(d: Float32Array, [x, y, z]: Vec3, reach: number, visit: (index: number, distance: number) => void): void {
        const cos = Math.cos(Math.min(Math.PI, reach / this.radius));
        for (let o = 0; o < d.length; o += 3) {
            const dot = d[o] * x + d[o + 1] * y + d[o + 2] * z;
            if (dot > cos) visit(o / 3, Math.acos(Math.min(1, dot)) * this.radius);
        }
    }

    setHeight(vertex: number, height: number): void {
        this.heights[vertex] = Math.min(this.ceiling, Math.max(this.floor, height));
    }

    /** To be called after heights have changed around a place: other things will grow there now. */
    changed(at: Vec3, reach: number): void {
        this.cellsNear(at, reach + 0.2, (i) => this.updateCapacity(i));
        this.version++;
    }

    /**
     * One dab of a brush. `amount` is a height for raise and lower, and a share from 0 to 1 for the others.
     * `level` pulls the ground towards the height `target`.
     */
    sculpt(brush: Brush, at: Vec3, size: number, amount: number, target = 0): void {
        const { heights, vertexDirections: d } = this;
        const step = Math.max(this.radius * Math.PI / this.resolution, size * 0.2) / this.radius;
        const dabs: number[] = [];
        this.verticesNear(at, size, (index, distance) => {
            const r = distance / size, weight = (1 - r * r) ** 2 * amount, h = heights[index];
            let to = h;
            if (brush === 'raise') to += weight;
            else if (brush === 'lower') to -= weight;
            else if (brush === 'level') to += (target - h) * weight;
            else to += (this.average(d[index * 3], d[index * 3 + 1], d[index * 3 + 2], step) - h) * weight;
            dabs.push(index, to);
        });
        // written only now, since smoothing reads the neighbours
        for (let k = 0; k < dabs.length; k += 2) this.setHeight(dabs[k], dabs[k + 1]);
        this.changed(at, size);
    }

    /**
     * Mean height around a direction. Samples by direction and not by grid index,
     * so vertices that two cube faces share get the same result and no cracks open.
     */
    private average(x: number, y: number, z: number, step: number): number {
        let sum = 0;
        for (const s of [-step, step]) {
            sum += this.heightAt(x + s, y, z) + this.heightAt(x, y + s, z) + this.heightAt(x, y, z + s);
        }
        return sum / 6;
    }
}

/** Unit vectors for a grid of `side` by `side` points on each cube face. */
function directions(side: number, at: (k: number) => number): Float32Array {
    const out = new Float32Array(6 * side * side * 3), d = [0, 0, 0];
    for (let face = 0, o = 0; face < 6; face++) {
        for (let b = 0; b < side; b++) {
            for (let a = 0; a < side; a++, o += 3) {
                faceDirection(face, at(a), at(b), d);
                out.set(d, o);
            }
        }
    }
    return out;
}
