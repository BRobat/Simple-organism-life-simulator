import * as THREE from 'three'
import { STRIDE, StateBit } from '../Simulation/snapshot.ts'
import { FAR, NEAR, createCritterGeometry } from './critter-geometry.ts'
import Crowd from './crowd.ts'
import vertexShader from '../shaders/critter/vertex.glsl'
import fragmentShader from '../shaders/critter/fragment.glsl'
import shadowShader from '../shaders/critter/shadow.glsl'

const ATTRIBUTES = ['aPrevious', 'aCurrent', 'aHeading', 'aColor', 'aTraits', 'aBody', 'aLook', 'aHands', 'aGait']

/** Most detailed critters at once, so that zooming into a crowd stays fast. */
const MAX_DETAILED = 1000

/** Snapshots that may wait for their turn. */
const MAX_WAITING = 3

interface Snapshot { records: Float32Array, count: number, tick: number, done: () => void }

/** Draws all animals and their corpses, and moves them smoothly from one snapshot to the next. */
export default class Critters {
    material: THREE.ShaderMaterial
    private crowd: Crowd

    /** Where the record of the selected critter starts, or -1. */
    private selected = -1
    /** Snapshots do not arrive perfectly on time, and some cover more ticks than others. So they wait here, and are played by a steady clock. */
    private waiting: Snapshot[] = []
    private arrived = 0
    /** Ticks of the latest to arrive, and of the two that are drawn right now. */
    private latest = -1
    private from = 0
    private to = 0
    /** The tick that is drawn right now, and when that was. */
    private shown = 0
    private shownAt = 0
    /** Usual ticks and milliseconds from one snapshot to the next. */
    private ticks = 1
    private interval = 33

    constructor(scene: THREE.Scene, capacity: number, gravity: number, radius: number) {
        this.material = new THREE.ShaderMaterial({
            vertexShader, fragmentShader,
            side: THREE.DoubleSide, // fins and leaves are flat
            lights: true, // for the shadows on them
            uniforms: {
                ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights),
                uEye: { value: new THREE.Vector3() },
                uBlend: { value: 1 },
                uTime: { value: 0 },
                uHop: { value: 1 / gravity },
                uSunDirection: { value: new THREE.Vector3(1, 0, 0) },
            },
        })
        const { uBlend, uTime, uHop, uEye } = this.material.uniforms
        const shadowMaterial = new THREE.ShaderMaterial({
            vertexShader, fragmentShader: shadowShader, side: THREE.DoubleSide,
            defines: { SHADOW_PASS: '' },
            uniforms: { uBlend, uTime, uHop, uEye },
        })
        this.crowd = new Crowd(scene, {
            attributes: ATTRIBUTES, place: 4, 
            // there can be more bodies than animals, and little is left of most: the detailed model is for the living
            size: (records, o) => records[o + 7] * (records[o + 15] & StateBit.CORPSE ? 0.3 : 1),
            near: createCritterGeometry(NEAR), far: createCritterGeometry(FAR),
            capacity, maxDetailed: MAX_DETAILED, material: this.material, shadowMaterial, radius,
        })
    }

    /** For when there is only one picture to show. */
    setSnapshot(records: Float32Array, count: number): void {
        this.addSnapshot(records, count, 0, () => {})
    }

    /** `done` is called once the records are no longer needed. */
    addSnapshot(records: Float32Array, count: number, tick: number, done: () => void): void {
        const now = performance.now(), ticks = tick - this.latest, first = this.latest < 0
        this.waiting.push({ records, count, tick, done })
        this.latest = tick
        if (first || ticks <= 0) {
            // nothing moved, but something else may have changed
            while (this.waiting.length > 0) this.next()
            this.shown = tick
        } else {
            this.ticks += (ticks - this.ticks) * 0.1
            this.interval += (Math.min(200, now - this.arrived) - this.interval) * 0.1
            // nobody looks at a page in the background
            while (this.waiting.length > MAX_WAITING) this.next()
        }
        this.arrived = now
    }

    private next(): void {
        const { records, count, tick, done } = this.waiting.shift()!
        this.from = this.to
        this.to = tick
        this.shown = Math.max(this.shown, this.from)
        this.crowd.setRecords(records, count)
        this.selected = -1
        for (let o = 0; o < count * STRIDE; o += STRIDE) {
            if (records[o + 15] & StateBit.SELECTED) { this.selected = o; break }
        }
        done()
    }

    /** Lets the clock run until now, and returns how far it is from the previous snapshot to the current one. */
    private play(now: number): number {
        const passed = Math.min(200, now - this.shownAt)
        this.shownAt = now
        // a little behind the latest one, so that the next is there when it is needed. Too far behind it runs faster
        const behind = (this.latest - this.shown) / this.ticks
        const pace = 1 + Math.max(-0.3, Math.min(0.5, 0.2 * (behind - 1.4)))
        this.shown = Math.min(this.latest, this.shown + this.ticks * passed / this.interval * pace)
        while (this.waiting.length > 0 && this.shown >= this.to) this.next()
        return this.to > this.from ? Math.max(0, Math.min(1, (this.shown - this.from) / (this.to - this.from))) : 1
    }

    /** Where the selected critter is drawn right now. */
    selectedAt(): THREE.Vector3 | undefined {
        const blend = this.play(performance.now()), { selected: o } = this, { records } = this.crowd
        if (o < 0) return undefined
        return new THREE.Vector3().fromArray(records, o).lerp(new THREE.Vector3().fromArray(records, o + 4), blend)
    }

    update(sunDirection: THREE.Vector3, camera: THREE.Vector3): void {
        const now = performance.now()
        this.material.uniforms.uBlend.value = this.play(now)
        this.material.uniforms.uTime.value = now / 1000 % 1000
        this.material.uniforms.uSunDirection.value.copy(sunDirection)
        this.material.uniforms.uEye.value.copy(camera)
        this.crowd.update(camera)
    }

    dispose(): void {
        this.crowd.dispose()
    }
}
