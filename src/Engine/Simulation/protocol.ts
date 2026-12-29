import type { SimulationSettings } from './simulation.ts';
import type { CritterInfo, Stats, Vec3 } from './snapshot.ts';
import type { TerrainData } from './terrain.ts';
import type { VolcanoState } from './volcano.ts';

export type ToWorker =
    | { type: 'start'; settings: SimulationSettings; speed: number }
    | { type: 'speed'; speed: number }
    | { type: 'pick'; origin: Vec3; direction: Vec3 }
    /** Hands a drawn buffer back for reuse. */
    | { type: 'recycle'; buffer: ArrayBuffer };

export type FromWorker =
    | { type: 'terrain'; terrain: TerrainData; capacity: number }
    | { type: 'vegetation'; vegetation: Uint8Array; heat: Uint8Array }
    /** The ground has moved. */
    | { type: 'heights'; heights: Float32Array }
    | {
        type: 'snapshot';
        buffer: ArrayBuffer;
        count: number;
        sunAngle: number;
        stats: Stats;
        volcano?: VolcanoState;
        /** Ticks per second actually reached. */
        rate: number;
        selected?: CritterInfo;
    };
