import { G, GENE_COUNT } from './genes.ts';
import { Activity } from './simulation.ts';
import type { Simulation } from './simulation.ts';

/** What is needed to draw somebody. The simulation has it, and so has the builder's preview. */
export type Bodies = Pick<Simulation, 'genes' | 'traits' | 'x' | 'y' | 'z' | 'growth' | 'hp' | 'energy' | 'ripe' | 'uid' | 'activity' | 'inWater'>;

/** Floats that describe how a critter's body looks. */
export const BODY_SHAPE = 15;

const share = (value: number, from: number, to: number) => Math.max(0, Math.min(1, (value - from) / (to - from)));

/** Writes what critter `i` looks like. Everything is about 0 to 1, taken from what its body can really do. */
export function writeBody(s: Bodies, i: number, out: Float32Array, o: number): void {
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
    // how round it is: full reserves show more on those who are built to have large ones
    out[o + 9] = Math.min(1, share(s.energy[i], 0, traits.maxEnergy[i]) * (0.6 + 0.8 * s.genes[i * GENE_COUNT + G.fat]));
    // a number of its own, for the pattern of its skin
    out[o + 10] = s.uid[i] * 0.618034 % 1;
    // 11 is for the snapshot: what it is doing
    // so is 12: the colour of its sign
    out[o + 12] = 0;
    out[o + 13] = share(traits.wits[i], 0.15, 0.6);
    out[o + 14] = traits.upright[i];
}

/** Floats per plant: place and radius, color and state, and what it looks like. */
export const PLANT_STRIDE = 20;

/** Bits of a plant's state float. */
export const PlantBit = { SELECTED: 1, DORMANT: 2, WATER: 4 } as const;

export function writePlant(s: Bodies, i: number, selected: number, out: Float32Array, o: number): void {
    const { traits, genes } = s, g = i * GENE_COUNT;
    out[o] = s.x[i]; out[o + 1] = s.y[i]; out[o + 2] = s.z[i];
    out[o + 3] = traits.radius[i] * s.growth[i];
    out[o + 4] = genes[g + G.red]; out[o + 5] = genes[g + G.green]; out[o + 6] = genes[g + G.blue];
    out[o + 7] = (s.uid[i] === selected ? PlantBit.SELECTED : 0) + (s.activity[i] === Activity.DORMANT ? PlantBit.DORMANT : 0)
        + (s.inWater[i] ? PlantBit.WATER : 0);
    out[o + 8] = traits.tall[i] * s.growth[i];
    // the height it is made for, whatever its age
    out[o + 9] = share(traits.tall[i], 0.1, 0.55);
    out[o + 10] = traits.armor[i] / 0.85;
    out[o + 11] = share(traits.photoGain[i], 0.02, 0.45);
    out[o + 12] = share(traits.meatGain[i], 0.1, 0.6);
    out[o + 13] = share(traits.damage[i], 6, 18);
    out[o + 14] = traits.fruit[i] > 0 ? s.ripe[i] / traits.fruit[i] : 0;
    out[o + 15] = traits.poison[i];
    out[o + 16] = s.uid[i] * 0.618034 % 1;
    out[o + 17] = s.growth[i];
    // leaves left on it
    out[o + 18] = share(s.hp[i], 0, traits.maxHp[i] * s.growth[i] ** 2);
    out[o + 19] = traits.hardy[i];
}
