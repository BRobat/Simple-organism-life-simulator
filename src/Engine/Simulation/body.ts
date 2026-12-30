import { G, GENE_COUNT } from './genes.ts';
import type { Simulation } from './simulation.ts';

/** Floats that describe how a critter's body looks. */
export const BODY_SHAPE = 11;

const share = (value: number, from: number, to: number) => Math.max(0, Math.min(1, (value - from) / (to - from)));

/** Writes what critter `i` looks like. Everything is about 0 to 1, taken from what its body can really do. */
export function writeBody(s: Simulation, i: number, out: Float32Array, o: number): void {
    const { traits } = s;
    out[o] = traits.swim[i];
    out[o + 1] = traits.armor[i];
    out[o + 2] = s.genes[i * GENE_COUNT + G.diet];
    out[o + 3] = traits.photoGain[i];
    out[o + 4] = share(traits.walkSpeed[i], 0, 0.035);
    out[o + 5] = share(traits.maxSlope[i], 0.3, 1.5);
    out[o + 6] = share(traits.damage[i], 0, 18);
    out[o + 7] = share(traits.vision[i], 0.4, 1.1);
    out[o + 8] = s.growth[i];
    out[o + 9] = share(s.energy[i], 0, traits.maxEnergy[i]);
    // a number of its own, for the pattern of its skin
    out[o + 10] = s.uid[i] * 0.618034 % 1;
}
