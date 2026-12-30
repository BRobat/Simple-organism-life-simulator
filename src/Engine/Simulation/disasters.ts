import type { Random } from './random.ts';
import type { Terrain, Vec3 } from './terrain.ts';

/** Ticks during which a cone grows and lava flows. */
const ERUPTION = 450;
/** The ground rises in steps, this many ticks apart. */
const GROWTH_STEP = 15;
/** Ticks from the moment a meteorite shows up in the sky to the impact. */
const FALL = 75;
/** How long an impact keeps throwing up dust. */
const DUST = 150;
const ASH_FADE = 0.9988;
/** Ticks until even the ash is gone. */
const AFTERMATH = 4000;
/** More at once than this and the oldest are forgotten. */
const MAX_ACTIVE = 16;
/** Above this, ground burns whoever stands on it. */
export const BURNING = 0.25;
/** The shock wave reaches this many crater radii. */
export const BLAST = 1.9;

/** The visible part of a disaster: a direction from the planet's centre, and strengths from 0 to 1. */
export interface DisasterState {
    id: number;
    kind: 'volcano' | 'meteorite';
    direction: Vec3;
    /** Radius of the cone or crater. */
    size: number;
    smoke: number;
    ash: number;
    /** How far a meteorite has come: 1 when it hits. */
    fall: number;
}

/** A place where the ground has just moved. */
export interface Shock {
    direction: Vec3;
    reach: number;
    impact: boolean;
}

interface Disaster {
    id: number;
    kind: DisasterState['kind'];
    direction: Vec3;
    size: number;
    /** Ticks since the eruption began or the meteorite hit. Negative while it falls. */
    age: number;
    ash: number;
    cells: { index: number; flow: number }[];
    vertices: { index: number; rise: number }[];
}

/**
 * Volcanoes, which erupt at random or on demand, and meteorites. Both reshape the heightmap, burn, and throw up
 * ash that takes light away from a large part of the planet. Volcanoes leave rich soil.
 */
export class Disasters {
    /** Lava and glowing rock per terrain cell, 0 to 1. Cools down in Simulation.regrow(). */
    readonly heat: Float32Array;
    readonly active: Disaster[] = [];
    eruptions = 0;
    impacts = 0;

    private readonly terrain: Terrain;
    private readonly random: Random;
    private readonly frequency: number;
    private wait: number;
    private nextId = 1;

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

    /** The thickest ash there is anywhere. */
    get ash(): number {
        let most = 0;
        for (const { ash } of this.active) if (ash > most) most = ash;
        return most;
    }

    get state(): DisasterState[] {
        return this.active.filter((d) => d.ash > 0.01 || d.age < ERUPTION).map(({ id, kind, direction, size, age, ash }) => ({
            id, kind, direction, size, ash,
            fall: Math.min(1, 1 + age / FALL),
            smoke: age < 0 ? 0 : kind === 'volcano' ? (age < ERUPTION ? Math.min(1, age / 60) : 0) : Math.max(0, 1 - age / DUST),
        }));
    }

    /** Returns the places where the ground has moved, so that everyone there can be put back on it. */
    step(vegetation: Float32Array): Shock[] {
        const shocks: Shock[] = [];
        if (--this.wait <= 0 && !this.active.some((d) => d.kind === 'volcano' && d.age < ERUPTION)) {
            this.wait = this.pause();
            this.erupt();
        }
        for (let i = this.active.length - 1; i >= 0; i--) {
            const disaster = this.active[i], age = ++disaster.age;
            const erupting = disaster.kind === 'volcano' && age <= ERUPTION;
            if (erupting) {
                disaster.ash = Math.min(1, disaster.ash + 1 / 200);
                if (age % GROWTH_STEP === 0) {
                    this.move(disaster, GROWTH_STEP / ERUPTION);
                    this.burn(disaster, age / ERUPTION, vegetation);
                    shocks.push({ direction: disaster.direction, reach: disaster.size, impact: false });
                }
            } else if (age === 0) {
                this.impacts++;
                disaster.ash = Math.min(1, 0.45 + 0.35 * disaster.size);
                this.move(disaster, 1);
                this.burn(disaster, 1, vegetation);
                shocks.push({ direction: disaster.direction, reach: disaster.size * BLAST, impact: true });
            } else if (age > 0) {
                disaster.ash *= ASH_FADE;
                if (age > ERUPTION + AFTERMATH) this.active.splice(i, 1);
            }
        }
        return shocks;
    }

    private move({ vertices, direction, size }: Disaster, share: number): void {
        const { terrain } = this;
        for (const { index, rise } of vertices) terrain.setHeight(index, terrain.heights[index] + rise * share);
        terrain.changed(direction, size * BLAST);
    }

    private burn({ cells }: Disaster, progress: number, vegetation: Float32Array): void {
        for (const { index, flow } of cells) {
            if (flow > progress) continue;
            this.heat[index] = 1;
            vegetation[index] = 0;
        }
    }

    private add(kind: Disaster['kind'], direction: Vec3, size: number, age: number): Disaster {
        const disaster: Disaster = { id: this.nextId++, kind, direction, size, age, ash: 0, cells: [], vertices: [] };
        this.active.push(disaster);
        if (this.active.length > MAX_ACTIVE) this.active.shift();
        return disaster;
    }

    private anywhere(): Vec3 {
        const y = this.random.signed(), angle = this.random.next() * Math.PI * 2, ring = Math.sqrt(1 - y * y);
        return [ring * Math.cos(angle), y, ring * Math.sin(angle)];
    }

    /** Starts a volcano, somewhere at random unless told where (a direction of length 1) and how wide. */
    erupt(at?: Vec3, width?: number): void {
        const { terrain, random } = this, scale = terrain.scale;
        const direction = at ?? this.anywhere();
        const size = width ?? (1.1 + 0.9 * random.next()) * scale;
        const volcano = this.add('volcano', direction, size, 0);
        this.eruptions++;

        const tall = width === undefined ? scale : Math.min(2, size / (1.55 * scale)) * scale;
        const top = Math.max(0, terrain.heightAt(...direction)) + 0.45 * tall;
        const peak = Math.min(top, width === undefined ? 1.3 * scale : terrain.ceiling);
        terrain.verticesNear(direction, size, (index, distance) => {
            const r = distance / size, from = terrain.heights[index];
            if (from >= peak) return;
            // a cone that runs out into the land around it, with a crater
            const rise = (peak - from) * (1 - r) ** 1.4 - (r < 0.15 ? (0.15 - r) * 1.6 * tall : 0);
            if (rise > 0) volcano.vertices.push({ index, rise });
        });

        const phase = random.next() * 7, d = terrain.cellDirections;
        terrain.cellsNear(direction, size, (index, distance) => {
            const r = distance / size, o = index * 3;
            // lava runs down in tongues
            const around = Math.sin(d[o] * 60 / scale + phase) * Math.cos(d[o + 2] * 60 / scale) * Math.sin(d[o + 1] * 50 / scale + phase);
            const flow = r * 1.25 + around * 0.35;
            if (flow < 1) volcano.cells.push({ index, flow });
            terrain.enrich(index, 1 - 0.5 * r);
        });
    }

    /** Sends a meteorite towards a place. `size` is the radius of the crater it will leave. */
    strike(at: Vec3 = this.anywhere(), size = 0.8 * this.terrain.scale): void {
        const { terrain } = this;
        const meteorite = this.add('meteorite', at, size, -FALL);
        const depth = 0.42 * size, rim = 0.13 * size;
        terrain.verticesNear(at, size * BLAST, (index, distance) => {
            const r = distance / size;
            // a bowl, and the rock thrown out of it piled up around the edge
            const rise = (r < 1 ? -depth * (1 - r * r) : 0) + rim * Math.exp(-(((r - 1.08) / 0.24) ** 2));
            if (Math.abs(rise) > 1e-3) meteorite.vertices.push({ index, rise });
        });
        terrain.cellsNear(at, size * 1.35, (index) => meteorite.cells.push({ index, flow: 0 }));
    }
}
