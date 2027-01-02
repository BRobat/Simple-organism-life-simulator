import type { SimulationSettings } from './simulation.ts';
import type { DisasterState } from './disasters.ts';
import type { Release } from './genes.ts';
import type { CritterInfo, Stats } from './snapshot.ts';
import type { Brush, TerrainData, Vec3 } from './terrain.ts';

export type ToWorker =
    | { type: 'start'; settings: SimulationSettings; speed: number }
    | { type: 'speed'; speed: number }
    /** A brush dab, see Terrain.sculpt(). Places are directions of length 1. */
    | { type: 'sculpt'; brush: Brush; at: Vec3; size: number; amount: number; target: number }
    | { type: 'disaster'; kind: DisasterState['kind']; at: Vec3; size: number }
    | { type: 'release'; kind: Release; at: Vec3; size: number; count: number; design?: Float32Array; memes?: Float32Array }
    | { type: 'pick'; origin: Vec3; direction: Vec3 }
    /** While on, a relative is selected when the selected critter dies. */
    | { type: 'follow'; on: boolean }
    /** Hands a drawn buffer back for reuse. */
    | { type: 'recycle'; buffer: ArrayBuffer; plants?: boolean };

export type FromWorker =
    | { type: 'terrain'; terrain: TerrainData; bodies: number; plants: number }
    /** State of the ground per terrain cell. */
    | { type: 'ground'; soil: Uint8Array; moisture: Uint8Array; heat: Uint8Array; veins: Uint8Array; filth: Uint8Array }
    /** Everything that lies on the ground, see items.ts. */
    | { type: 'items'; items: Float32Array; room: number }
    /** Every hut, see structures.ts. */
    | { type: 'structures'; structures: Float32Array; room: number }
    | { type: 'plants'; buffer: ArrayBuffer; count: number }
    /** The ground has moved. */
    | { type: 'heights'; heights: Float32Array }
    | {
        type: 'snapshot';
        buffer: ArrayBuffer;
        count: number;
        sunAngle: number;
        stats: Stats;
        disasters: DisasterState[];
        /** Ticks per second actually reached. */
        rate: number;
        selected?: CritterInfo;
    };
