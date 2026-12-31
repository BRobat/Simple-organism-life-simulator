import * as THREE from 'three'
import { STRIDE, StateBit } from '../Simulation/snapshot.ts'
import { FAR, NEAR, createCritterGeometry } from './critter-geometry.ts'
import { beyondHorizon } from './horizon.ts'
import vertexShader from '../shaders/critter/vertex.glsl'
import fragmentShader from '../shaders/critter/fragment.glsl'
import shadowShader from '../shaders/critter/shadow.glsl'

const ATTRIBUTES = ['aPrevious', 'aCurrent', 'aHeading', 'aColor', 'aTraits', 'aBody', 'aLook']

/** The detailed model is used where a critter's radius covers more than this share of its distance. */
const DETAIL_SIZE = 1 / 200
/** Most detailed critters at once, so that zooming into a crowd stays fast. */
const MAX_DETAILED = 1500

interface Level {
    geometry: THREE.InstancedBufferGeometry
    data: THREE.InstancedInterleavedBuffer
    capacity: number
    mesh: THREE.Mesh
}

/** Draws every critter and corpse with two instanced draw calls: a detailed model near by, a simple one far away. */
export default class Critters {
    material: THREE.ShaderMaterial
    /** Draws them as the sun sees them, for the shadows. */
    private shadowMaterial: THREE.ShaderMaterial
    /** Latest snapshot. Kept, because what is near changes with the camera even when the simulation is paused. */
    private records: Float32Array
    private count = 0
    private near: Level
    private far: Level
    private stale = true
    private sortedFrom = new THREE.Vector3()
    private radius: number
    /** DETAIL_SIZE, or more while there are too many close by. */
    private detail = DETAIL_SIZE

    /** Where the record of the selected critter starts, or -1. */
    private selected = -1
    private snapshotAt = 0
    private interval = 33

    constructor(scene: THREE.Scene, capacity: number, gravity: number, radius: number) {
        this.radius = radius
        this.records = new Float32Array(capacity * 2 * STRIDE)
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
        this.shadowMaterial = new THREE.ShaderMaterial({
            vertexShader, fragmentShader: shadowShader, side: THREE.DoubleSide,
            defines: { SHADOW_PASS: '' },
            uniforms: { uBlend, uTime, uHop, uEye },
        })
        this.near = this.createLevel(scene, createCritterGeometry(NEAR), Math.min(MAX_DETAILED, capacity * 2))
        this.far = this.createLevel(scene, createCritterGeometry(FAR), capacity * 2)
    }

    private createLevel(scene: THREE.Scene, geometry: THREE.InstancedBufferGeometry, capacity: number): Level {
        const data = new THREE.InstancedInterleavedBuffer(new Float32Array(capacity * STRIDE), STRIDE)
        data.setUsage(THREE.StreamDrawUsage)
        ATTRIBUTES.forEach((name, i) => geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(data, 4, i * 4)))
        geometry.instanceCount = 0
        const mesh = new THREE.Mesh(geometry, this.material)
        mesh.frustumCulled = false // the geometry's own bounds say nothing about the instances
        mesh.castShadow = mesh.receiveShadow = true
        mesh.customDepthMaterial = this.shadowMaterial
        scene.add(mesh)
        return { geometry, data, capacity, mesh }
    }

    setSnapshot(records: Float32Array, count: number): void {
        const now = performance.now()
        // smoothed, because messages do not arrive perfectly on time
        if (this.snapshotAt > 0) this.interval += (Math.min(200, now - this.snapshotAt) - this.interval) * 0.1
        this.snapshotAt = now

        this.records.set(records.subarray(0, count * STRIDE))
        this.count = count
        this.selected = -1
        for (let o = 0; o < count * STRIDE; o += STRIDE) {
            if (records[o + 15] & StateBit.SELECTED) { this.selected = o; break }
        }
        this.stale = true
    }

    private blend(now: number): number {
        return Math.min(1, (now - this.snapshotAt) / this.interval)
    }

    /** Where the selected critter is drawn right now. */
    selectedAt(): THREE.Vector3 | undefined {
        const { records, selected: o } = this
        if (o < 0) return undefined
        return new THREE.Vector3().fromArray(records, o).lerp(new THREE.Vector3().fromArray(records, o + 4), this.blend(performance.now()))
    }

    /** Sorts everyone into near, far and out of sight. */
    private sort(camera: THREE.Vector3): void {
        this.detail = Math.max(DETAIL_SIZE, this.detail * 0.98)
        // too many for the detailed model: keep it for the closest, instead of for whoever comes first
        while (!this.fill(camera)) this.detail *= 1.1
        this.sortedFrom.copy(camera)
        this.stale = false
    }

    /** Returns false, with nothing uploaded, when too many are near. */
    private fill(camera: THREE.Vector3): boolean {
        const { records, near, far, radius } = this, limit = this.detail * this.detail, height = camera.length()
        const nearData = near.data.array as Float32Array, farData = far.data.array as Float32Array
        let nearCount = 0, farCount = 0
        for (let k = 0, o = 0; k < this.count; k++, o += STRIDE) {
            const x = records[o + 4], y = records[o + 5], z = records[o + 6]
            const dx = camera.x - x, dy = camera.y - y, dz = camera.z - z
            const distanceSq = dx * dx + dy * dy + dz * dz
            if (beyondHorizon(radius, height, Math.sqrt(x * x + y * y + z * z), Math.sqrt(distanceSq))) continue

            const size = records[o + 7]
            const close = size * size > distanceSq * limit
            if (close && nearCount === near.capacity) return false
            const out = close ? nearData : farData
            let to = (close ? nearCount++ : farCount++) * STRIDE
            for (let i = o; i < o + STRIDE; i++) out[to++] = records[i]
        }
        for (const [level, count] of [[near, nearCount], [far, farCount]] as const) {
            level.geometry.instanceCount = count
            level.mesh.visible = count > 0
            level.data.clearUpdateRanges()
            level.data.addUpdateRange(0, count * STRIDE)
            level.data.needsUpdate = true
        }
        return true
    }

    update(sunDirection: THREE.Vector3, camera: THREE.Vector3): void {
        const now = performance.now()
        this.material.uniforms.uBlend.value = this.blend(now)
        this.material.uniforms.uTime.value = now / 1000 % 1000
        this.material.uniforms.uSunDirection.value.copy(sunDirection)
        this.material.uniforms.uEye.value.copy(camera)
        if (this.stale || this.sortedFrom.distanceToSquared(camera) > 0.04) this.sort(camera)
    }

    dispose(): void {
        for (const { mesh, geometry } of [this.near, this.far]) {
            mesh.removeFromParent()
            geometry.dispose()
        }
        this.material.dispose()
        this.shadowMaterial.dispose()
    }
}
