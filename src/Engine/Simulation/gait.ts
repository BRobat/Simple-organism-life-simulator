import { Activity } from './simulation.ts';
import type { Simulation } from './simulation.ts';

/** Ticks until the drawn speed and direction have mostly caught up with the real ones. */
const SETTLE = 5;
/** Most that a body turns, in radians per tick. */
export const TURN_RATE = 0.16;
/** Most that the steps advance from one snapshot to the next, so that they can still be told apart when time runs fast. */
const MAX_ADVANCE = 0.9;
/** Where walking turns into bounding, and the speed that shows as 1, in body radii per tick. */
const WALK = 0.12, RUN = 0.24, FASTEST = 0.64;
/** Bounds per tick of those who run. Faster ones jump further, not more often. */
const BOUNDS = 2.3 / 30;

const clamp = (value: number, from: number, to: number) => Math.max(from, Math.min(to, value));
const bits = (value: number) => Math.round(clamp(value, 0, 1) * 63);
const ease = (x: number) => x * x * (3 - 2 * x);

/** How far a step swings the legs, in radians. The shader knows the same rule. */
const swing = (speed: number) => 0.25 + 0.35 * Math.min(1, speed / 0.1);

/** Body radii covered by one full round of the legs. At a walk that is just what the feet on the ground cover, so they do not slide. */
export function roundLength(speed: number, leg: number): number {
    const run = ease(clamp((speed - WALK) / (RUN - WALK), 0, 1));
    return 5 * swing(speed) * leg * (1 - run) + speed / BOUNDS * run;
}

/** Moves values that are kept for every id, to where `from` tells the old id for each new one, or -1 for somebody new. */
export function refile(values: Float32Array, from: Int32Array): void {
    const old = values.slice(), size = values.length / from.length;
    for (let i = 0; i < from.length; i++) {
        if (from[i] >= 0) for (let m = 0; m < size; m++) values[i * size + m] = old[from[i] * size + m];
    }
}

/**
 * How every animal carries itself while it moves. The simulation turns and stops them from one tick to the next, as it only
 * cares where they are. Here that becomes the motion of a body with some weight. It is only for looks: nothing reads it back.
 */
export class Gait {
    /** The pose of a body that just lies in water, see `pack`. */
    static readonly AFLOAT = 63 * 64 * 64;
    /** Direction it faces, length 1. */
    readonly facing: Float32Array;
    /** Of the legs, 2 pi for one full round, and how much of it and of the turn was new in the latest step. */
    readonly phase: Float32Array;
    readonly advance: Float32Array;
    readonly turn: Float32Array;
    /** How steeply it goes up, in radians. */
    readonly climb: Float32Array;
    /** Asleep, eating, in water and speed, packed for the shader. */
    readonly pose: Float32Array;
    readonly posed: Float32Array;
    /** Smoothed: where it goes, in body radii per tick, and the three states. */
    private readonly velocity: Float32Array;
    private readonly states: Float32Array;
    /** Radians per tick it is turning with: a body does not swing back and forth at once. */
    private readonly spin: Float32Array;

    constructor(capacity: number) {
        this.facing = new Float32Array(capacity * 3);
        this.velocity = new Float32Array(capacity * 3);
        this.states = new Float32Array(capacity * 3);
        this.spin = new Float32Array(capacity);
        this.phase = new Float32Array(capacity);
        this.advance = new Float32Array(capacity);
        this.turn = new Float32Array(capacity);
        this.climb = new Float32Array(capacity);
        this.pose = new Float32Array(capacity);
        this.posed = new Float32Array(capacity);
    }

    /** See above. */
    refile(from: Int32Array): void {
        for (const values of [this.facing, this.velocity, this.states, this.spin, this.phase, this.advance, this.turn, this.climb, this.pose, this.posed]) refile(values, from);
    }

    /** Moves its three states towards what it is doing right now, all the way with a share of 1. */
    private settle(s: Simulation, i: number, share: number): void {
        const { states } = this, p = i * 3, activity = s.activity[i];
        states[p] += ((activity === Activity.REST ? 1 : 0) - states[p]) * share;
        states[p + 1] += ((activity === Activity.GRAZE || activity === Activity.FEED ? 1 : 0) - states[p + 1]) * share;
        states[p + 2] += (s.inWater[i] - states[p + 2]) * share;
    }

    /** For one that was not there before. */
    start(s: Simulation, i: number): void {
        const length = Math.hypot(s.hx[i], s.hy[i], s.hz[i]) || 1, p = i * 3;
        this.facing[p] = s.hx[i] / length; this.facing[p + 1] = s.hy[i] / length; this.facing[p + 2] = s.hz[i] / length;
        this.velocity.fill(0, p, p + 3);
        this.settle(s, i, 1);
        this.phase[i] = s.uid[i] % 7;
        this.advance[i] = this.turn[i] = this.climb[i] = this.spin[i] = 0;
        this.pose[i] = this.posed[i] = this.pack(i, 0);
    }

    /** Four numbers with 6 bits each, which a float holds exactly. */
    private pack(i: number, speed: number): number {
        const { states } = this, p = i * 3;
        return bits(states[p]) + 64 * (bits(states[p + 1]) + 64 * (bits(states[p + 2]) + 64 * bits(Math.sqrt(speed / FASTEST))));
    }

    /** It moved by this much in so many ticks. */
    step(s: Simulation, i: number, dx: number, dy: number, dz: number, ticks: number): void {
        const { velocity: v, facing: f, states } = this, p = i * 3;
        this.posed[i] = this.pose[i];
        this.advance[i] = this.turn[i] = 0;
        if (ticks < 1) return;
        const follow = 1 - Math.exp(-ticks / SETTLE), radius = s.traits.radius[i] * s.growth[i];
        this.settle(s, i, follow);

        // plain square roots: Math.hypot is many times slower, and this runs for everyone
        const px = s.x[i], py = s.y[i], pz = s.z[i], r = Math.sqrt(px * px + py * py + pz * pz), ux = px / r, uy = py / r, uz = pz / r;
        // whoever is carried off further than legs can go does not run
        const reach = 2 * radius * ticks, scale = dx * dx + dy * dy + dz * dz > reach * reach ? 0 : 1 / (radius * ticks);
        v[p] += (dx * scale - v[p]) * follow; v[p + 1] += (dy * scale - v[p + 1]) * follow; v[p + 2] += (dz * scale - v[p + 2]) * follow;
        const rise = v[p] * ux + v[p + 1] * uy + v[p + 2] * uz;
        const tx = v[p] - rise * ux, ty = v[p + 1] - rise * uy, tz = v[p + 2] - rise * uz, speed = Math.sqrt(tx * tx + ty * ty + tz * tz);
        const slope = speed > 0.02 ? clamp(rise / speed, -0.6, 0.6) * (1 - states[p + 2]) : 0;
        this.climb[i] += (slope - this.climb[i]) * follow;

        // it looks where it goes. Standing still, it turns to what it is after
        const hx = s.hx[i], hy = s.hy[i], hz = s.hz[i], still = 0.015 / (Math.sqrt(hx * hx + hy * hy + hz * hz) || 1);
        const ax = tx + hx * still, ay = ty + hy * still, az = tz + hz * still;
        const sx = uy * f[p + 2] - uz * f[p + 1], sy = uz * f[p] - ux * f[p + 2], sz = ux * f[p + 1] - uy * f[p];
        let angle = Math.atan2(ax * sx + ay * sy + az * sz, ax * f[p] + ay * f[p + 1] + az * f[p + 2]);
        // not worth a step
        if (speed < 0.01) angle = Math.abs(angle) < 0.5 || states[p] > 0.5 ? 0 : angle - Math.sign(angle) * 0.4;
        this.spin[i] += (clamp(angle * follow / ticks, -TURN_RATE, TURN_RATE) - this.spin[i]) * (1 - Math.exp(-ticks / 3));
        const turn = this.turn[i] = this.spin[i] * ticks;
        const c = Math.cos(turn), n = Math.sin(turn);
        let fx = f[p] * c + sx * n, fy = f[p + 1] * c + sy * n, fz = f[p + 2] * c + sz * n;
        const up = fx * ux + fy * uy + fz * uz;
        fx -= up * ux; fy -= up * uy; fz -= up * uz;
        const size = Math.sqrt(fx * fx + fy * fy + fz * fz) || 1;
        f[p] = fx / size; f[p + 1] = fy / size; f[p + 2] = fz / size;

        // turning on the spot takes steps too
        const pace = speed + 0.3 * Math.abs(turn) / ticks;
        const leg = 0.42 + 0.5 * clamp(s.traits.walkSpeed[i] / 0.035, 0, 1);
        this.advance[i] = Math.min(MAX_ADVANCE, pace * ticks / roundLength(pace, leg) * Math.PI * 2);
        this.phase[i] = (this.phase[i] + this.advance[i]) % (Math.PI * 2);
        this.pose[i] = this.pack(i, pace);
    }
}
