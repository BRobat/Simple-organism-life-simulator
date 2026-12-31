import { Random } from './random.ts';

const GRADIENTS = new Float64Array([
    1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1, 0,
    1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, -1,
    0, 1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1,
]);

/** Seeded 3D simplex noise. 3D so that it wraps a sphere without seams or pinched poles. */
export class Noise {
    private perm = new Uint8Array(512);

    constructor(seed: number) {
        const random = new Random(seed);
        const p = Array.from({ length: 256 }, (_, i) => i);
        for (let i = 255; i > 0; i--) {
            const j = Math.floor(random.next() * (i + 1));
            [p[i], p[j]] = [p[j], p[i]];
        }
        for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255];
    }

    /** Value in about [-1, 1]. */
    at(x: number, y: number, z: number): number {
        const perm = this.perm;
        const s = (x + y + z) / 3;
        const i = Math.floor(x + s), j = Math.floor(y + s), k = Math.floor(z + s);
        const t = (i + j + k) / 6;
        const x0 = x - i + t, y0 = y - j + t, z0 = z - k + t;

        let i1 = 0, j1 = 0, k1 = 0, i2 = 0, j2 = 0, k2 = 0;
        if (x0 >= y0) {
            if (y0 >= z0) { i1 = 1; i2 = 1; j2 = 1; }
            else if (x0 >= z0) { i1 = 1; i2 = 1; k2 = 1; }
            else { k1 = 1; i2 = 1; k2 = 1; }
        } else {
            if (y0 < z0) { k1 = 1; j2 = 1; k2 = 1; }
            else if (x0 < z0) { j1 = 1; j2 = 1; k2 = 1; }
            else { j1 = 1; i2 = 1; j2 = 1; }
        }

        const ii = i & 255, jj = j & 255, kk = k & 255;
        return 32 * (
            corner(perm[ii + perm[jj + perm[kk]]], x0, y0, z0) +
            corner(perm[ii + i1 + perm[jj + j1 + perm[kk + k1]]], x0 - i1 + 1 / 6, y0 - j1 + 1 / 6, z0 - k1 + 1 / 6) +
            corner(perm[ii + i2 + perm[jj + j2 + perm[kk + k2]]], x0 - i2 + 1 / 3, y0 - j2 + 1 / 3, z0 - k2 + 1 / 3) +
            corner(perm[ii + 1 + perm[jj + 1 + perm[kk + 1]]], x0 - 0.5, y0 - 0.5, z0 - 0.5)
        );
    }

    /** Fractal noise: rolling detail. */
    fbm(x: number, y: number, z: number, octaves: number): number {
        let sum = 0, amplitude = 1, total = 0;
        for (let o = 0; o < octaves; o++) {
            sum += amplitude * this.at(x, y, z);
            total += amplitude;
            amplitude *= 0.5;
            x = x * 2.03 + 17.1; y = y * 2.03 + 5.3; z = z * 2.03 + 9.7;
        }
        return sum / total;
    }

    /** Ridged fractal noise in [0, 1]: sharp crests, used for mountain ranges. */
    ridged(x: number, y: number, z: number, octaves: number): number {
        let sum = 0, amplitude = 1, total = 0, previous = 1;
        for (let o = 0; o < octaves; o++) {
            const r = 1 - Math.abs(this.at(x, y, z));
            const crest = r * r * previous;
            sum += amplitude * crest;
            total += amplitude;
            previous = crest;
            amplitude *= 0.38;
            x = x * 2.1 + 3.7; y = y * 2.1 + 11.9; z = z * 2.1 + 7.3;
        }
        return sum / total;
    }
}

function corner(hash: number, x: number, y: number, z: number): number {
    let t = 0.6 - x * x - y * y - z * z;
    if (t <= 0) return 0;
    t *= t;
    const g = (hash % 12) * 3;
    return t * t * (GRADIENTS[g] * x + GRADIENTS[g + 1] * y + GRADIENTS[g + 2] * z);
}
