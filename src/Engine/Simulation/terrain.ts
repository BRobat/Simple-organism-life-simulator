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
 * Procedural heightmap on a cube-sphere. Any direction maps to a grid cell with a little arithmetic,
 * so height lookups are constant time however large the planet is.
 */
export class Terrain implements TerrainData {
    radius: number;
    resolution: number;
    heights: Float32Array;
    capacity: Float32Array;
    maxHeight = 0;

    // result of the last locate()
    private vertex = 0;
    private fu = 0;
    private fv = 0;
    /** Index of the cell found by the last heightAt(). */
    cell = 0;

    constructor(settings: TerrainSettings) {
        const n = resolutionFor(settings.radius);
        this.radius = settings.radius;
        this.resolution = n;
        this.heights = new Float32Array(6 * (n + 1) * (n + 1));
        this.capacity = new Float32Array(6 * n * n);
        this.generate(settings);
    }

    private generate(settings: TerrainSettings): void {
        const n = this.resolution, heights = this.heights;
        const noise = new Noise(settings.seed);
        const climate = new Noise(settings.seed + 101);
        // Slope is relief * frequency / radius: growing both with sqrt(radius) gives large planets
        // more continents while keeping their slopes just as hard to climb.
        const scale = Math.sqrt(settings.radius / 12);
        const relief = 0.75 * scale * settings.mountains;
        const d = [0, 0, 0];

        for (let face = 0, i = 0; face < 6; face++) {
            for (let b = 0; b <= n; b++) {
                for (let a = 0; a <= n; a++, i++) {
                    faceDirection(face, 2 * a / n - 1, 2 * b / n - 1, d);
                    const x = d[0] * scale, y = d[1] * scale, z = d[2] * scale;
                    // bend the coordinates first, which turns round blobs into coastlines
                    const wx = x + 0.25 * noise.fbm(x * 1.7 + 31, y * 1.7, z * 1.7, 3);
                    const wy = y + 0.25 * noise.fbm(x * 1.7, y * 1.7 + 47, z * 1.7, 3);
                    const wz = z + 0.25 * noise.fbm(x * 1.7, y * 1.7, z * 1.7 + 73, 3);
                    const continent = noise.fbm(wx * 1.4, wy * 1.4, wz * 1.4, 5);
                    const ranges = smoothstep(-0.05, 0.45, continent + 0.35 * noise.at(wx * 2 + 90, wy * 2, wz * 2));
                    heights[i] = relief * (continent * 1.1 + 1.35 * ranges * noise.ridged(wx * 1.9, wy * 1.9, wz * 1.9, 4));
                }
            }
        }

        // Put sea level at the requested quantile, so the water setting means what it says on every seed.
        const sorted = heights.slice().sort();
        const water = Math.min(1, Math.max(0, settings.water));
        const sea = water === 0 ? sorted[0] - 0.05 : sorted[Math.min(sorted.length - 1, Math.floor(water * sorted.length))];
        for (let i = 0; i < heights.length; i++) {
            heights[i] -= sea;
            // the sea bed keeps getting deeper more slowly than the land gets higher
            if (heights[i] < 0) heights[i] *= 0.8;
            if (heights[i] > this.maxHeight) this.maxHeight = heights[i];
        }

        for (let face = 0, i = 0; face < 6; face++) {
            for (let b = 0; b < n; b++) {
                for (let a = 0; a < n; a++, i++) {
                    faceDirection(face, (2 * a + 1) / n - 1, (2 * b + 1) / n - 1, d);
                    const h = this.heightAt(d[0], d[1], d[2]);
                    const wet = climate.fbm(d[0] * scale * 1.8, d[1] * scale * 1.8, d[2] * scale * 1.8, 3);
                    if (h < 0) {
                        // algae: needs light, so only shallows are rich
                        this.capacity[i] = Math.min(1, Math.exp(h / 0.45) * (0.95 + 0.5 * wet));
                    } else {
                        const cold = smoothstep(0.75, 1, Math.abs(d[1])) + smoothstep(0.5, 0.95, h / scale);
                        this.capacity[i] = smoothstep(-0.6, 0.1, wet) * (1 - Math.min(1, cold));
                    }
                }
            }
        }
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
