import type { Simulation } from './simulation.ts';

/** What the ground looks like, one byte per terrain cell. */
export interface Ground {
    soil: Uint8Array;
    moisture: Uint8Array;
    heat: Uint8Array;
    /** Both in one byte: coal in steps of 16, and ore below. */
    veins: Uint8Array;
    filth: Uint8Array;
}

/** There are hundreds of thousands of cells, so these are plain loops, and what is the same all over a patch is worked out once. */
export function groundOf(s: Simulation): Ground {
    const { patchOf, water } = s, cells = patchOf.length, patches = s.soil.length;
    const rich = new Uint8Array(patches), below = new Uint8Array(patches), dirt = new Uint8Array(patches);
    for (let p = 0; p < patches; p++) {
        // full at rich volcanic soil
        rich[p] = Math.min(255, s.soil[p] * 160);
        below[p] = Math.min(15, s.coal[p]) << 4 | Math.min(15, s.ore[p]);
        dirt[p] = Math.min(255, s.filth[p] * 100);
    }
    const soil = new Uint8Array(cells), moisture = new Uint8Array(cells), heat = new Uint8Array(cells), veins = new Uint8Array(cells), filth = new Uint8Array(cells);
    const hot = s.disasters.heat, rain = s.terrain.moisture;
    for (let c = 0; c < cells; c++) {
        const p = patchOf[c], wet = rain[c] + water[p];
        soil[c] = rich[p];
        veins[c] = below[p];
        filth[c] = dirt[p];
        heat[c] = hot[c] * 255;
        moisture[c] = (wet < 1 ? wet : 1) * 255;
    }
    return { soil, moisture, heat, veins, filth };
}
