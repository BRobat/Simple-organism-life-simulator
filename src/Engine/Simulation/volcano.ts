import type { Random } from './random.ts';
import { faceDirection } from './terrain.ts';
import type { Terrain } from './terrain.ts';

/** Ticks during which the cone grows and lava flows. */
const ERUPTION = 450;
/** Heat left after each tick once the lava stops. */
const COOLING = 0.9965;
const ASH_FADE = 0.9988;
/** Above this, ground burns whoever stands on it. */
export const BURNING = 0.25;

/** The visible part of the current eruption: a direction from the planet's centre, and strengths from 0 to 1. */
export interface VolcanoState {
    direction: [number, number, number];
    erupting: number;
    ash: number;
}

/**
 * Random eruptions, one at a time. A volcano raises a cone out of land or sea, covers it in lava,
 * and spreads ash that takes light away from a large part of the planet. The soil it leaves is rich.
 */
export class Volcanoes {
    /** Lava per terrain cell, 0 to 1. */
    readonly heat: Float32Array;
    /** Counts changes of the heightmap, so that others know when to refresh. */
    version = 0;
    eruptions = 0;
    ash = 0;
    readonly direction: [number, number, number] = [0, 1, 0];
    /** How far from the centre things happen, in world units. */
    reach = 0;

    private readonly terrain: Terrain;
    private readonly random: Random;
    private readonly frequency: number;
    private wait: number;
    private age = -1;
    private cells: { index: number; flow: number }[] = [];
    private vertices: { index: number; from: number; to: number }[] = [];

    constructor(terrain: Terrain, random: Random, frequency: number) {
        this.terrain = terrain;
        this.random = random;
        this.frequency = frequency;
        this.heat = new Float32Array(terrain.capacity.length);
        this.wait = this.pause();
    }

    private pause(): number {
        return this.frequency > 0 ? (3500 + 5000 * this.random.next()) / this.frequency : Infinity;
    }

    get erupting(): boolean {
        return this.age >= 0 && this.age < ERUPTION;
    }

    get state(): VolcanoState | undefined {
        if (this.ash < 0.01 && !this.erupting) return undefined;
        return { direction: [...this.direction], erupting: this.erupting ? Math.min(1, this.age / 60) : 0, ash: this.ash };
    }

    /** Returns true when the ground has moved and everyone near should be put back on it. */
    step(vegetation: Float32Array): boolean {
        if (!this.erupting && --this.wait <= 0) {
            this.wait = this.pause();
            this.erupt();
        }
        if (this.age < 0) return false;
        this.age++;

        if (!this.erupting) {
            this.ash *= ASH_FADE;
            for (const { index } of this.cells) this.heat[index] *= COOLING;
            // long cold: nothing left to do until the next one
            if (this.age > ERUPTION + 4000) this.age = -1;
            return false;
        }

        this.ash = Math.min(1, this.ash + 1 / 200);
        if (this.age % 15 !== 0) return false;
        const progress = this.age / ERUPTION;
        for (const { index, from, to } of this.vertices) this.terrain.heights[index] = from + (to - from) * progress;
        for (const { index, flow } of this.cells) {
            if (flow > progress) continue;
            this.heat[index] = 1;
            vegetation[index] = 0;
        }
        this.version++;
        return true;
    }

    erupt(): void {
        const { terrain, random } = this, n = terrain.resolution, d = [0, 0, 0];
        for (const { index } of this.cells) this.heat[index] = 0;
        this.cells = [];
        this.vertices = [];
        const y = random.signed(), angle = random.next() * Math.PI * 2, ring = Math.sqrt(1 - y * y);
        const center = this.direction;
        center[0] = ring * Math.cos(angle); center[1] = y; center[2] = ring * Math.sin(angle);

        const size = Math.sqrt(terrain.radius / 12);
        const base = (1.1 + 0.9 * random.next()) * size;
        const top = Math.max(0, terrain.heightAt(center[0], center[1], center[2])) + 0.45 * size;
        const peak = Math.min(top, 1.3 * size);
        this.reach = base;
        const phase = random.next() * 7;
        const distance = () => Math.acos(Math.min(1, d[0] * center[0] + d[1] * center[1] + d[2] * center[2])) * terrain.radius;

        for (let face = 0, v = 0; face < 6; face++) {
            for (let b = 0; b <= n; b++) {
                for (let a = 0; a <= n; a++, v++) {
                    faceDirection(face, 2 * a / n - 1, 2 * b / n - 1, d);
                    const r = distance() / base;
                    if (r >= 1) continue;
                    const from = terrain.heights[v];
                    if (from >= peak) continue;
                    // a cone that runs out into the land around it, with a crater
                    const to = from + (peak - from) * (1 - r) ** 1.4 - (r < 0.15 ? (0.15 - r) * 1.6 * size : 0);
                    if (to > from) this.vertices.push({ index: v, from, to });
                }
            }
        }
        for (let face = 0, c = 0; face < 6; face++) {
            for (let b = 0; b < n; b++) {
                for (let a = 0; a < n; a++, c++) {
                    faceDirection(face, (2 * a + 1) / n - 1, (2 * b + 1) / n - 1, d);
                    const r = distance() / base;
                    if (r >= 1) continue;
                    // lava runs down in tongues
                    const around = Math.sin(d[0] * 60 / size + phase) * Math.cos(d[2] * 60 / size) * Math.sin(d[1] * 50 / size + phase);
                    const flow = r * 1.25 + around * 0.35;
                    if (flow < 1) this.cells.push({ index: c, flow });
                    terrain.capacity[c] = Math.max(terrain.capacity[c], 1 - 0.5 * r);
                }
            }
        }
        this.age = 0;
        this.eruptions++;
    }
}
