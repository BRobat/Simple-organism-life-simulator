import * as THREE from 'three'
import { STRIDE, StateBit } from '../Simulation/snapshot.ts'
import { FAR, NEAR, createCritterGeometry } from './critter-geometry.ts'
import Crowd from './crowd.ts'
import vertexShader from '../shaders/critter/vertex.glsl'
import fragmentShader from '../shaders/critter/fragment.glsl'
import shadowShader from '../shaders/critter/shadow.glsl'

const ATTRIBUTES = ['aPrevious', 'aCurrent', 'aHeading', 'aColor', 'aTraits', 'aBody', 'aLook', 'aHands']

/** Most detailed critters at once, so that zooming into a crowd stays fast. */
const MAX_DETAILED = 1500

/** Draws all animals and their corpses, and moves them smoothly from one snapshot to the next. */
export default class Critters {
    material: THREE.ShaderMaterial
    private crowd: Crowd

    /** Where the record of the selected critter starts, or -1. */
    private selected = -1
    private snapshotAt = 0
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
            attributes: ATTRIBUTES, place: 4, size: (records, o) => records[o + 7],
            near: createCritterGeometry(NEAR), far: createCritterGeometry(FAR),
            capacity, maxDetailed: MAX_DETAILED, material: this.material, shadowMaterial, radius,
        })
    }

    setSnapshot(records: Float32Array, count: number): void {
        const now = performance.now()
        // smoothed, because messages do not arrive perfectly on time
        if (this.snapshotAt > 0) this.interval += (Math.min(200, now - this.snapshotAt) - this.interval) * 0.1
        this.snapshotAt = now

        this.crowd.setRecords(records, count)
        this.selected = -1
        for (let o = 0; o < count * STRIDE; o += STRIDE) {
            if (records[o + 15] & StateBit.SELECTED) { this.selected = o; break }
        }
    }

    private blend(now: number): number {
        return Math.min(1, (now - this.snapshotAt) / this.interval)
    }

    /** Where the selected critter is drawn right now. */
    selectedAt(): THREE.Vector3 | undefined {
        const { selected: o } = this, { records } = this.crowd
        if (o < 0) return undefined
        return new THREE.Vector3().fromArray(records, o).lerp(new THREE.Vector3().fromArray(records, o + 4), this.blend(performance.now()))
    }

    update(sunDirection: THREE.Vector3, camera: THREE.Vector3): void {
        const now = performance.now()
        this.material.uniforms.uBlend.value = this.blend(now)
        this.material.uniforms.uTime.value = now / 1000 % 1000
        this.material.uniforms.uSunDirection.value.copy(sunDirection)
        this.material.uniforms.uEye.value.copy(camera)
        this.crowd.update(camera)
    }

    dispose(): void {
        this.crowd.dispose()
    }
}
