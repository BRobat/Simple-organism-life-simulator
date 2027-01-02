import * as THREE from 'three'
import { beyondHorizon } from './horizon.ts'

/** The detailed model is used where something covers more than this share of its distance. */
const DETAIL_SIZE = 1 / 200

interface Level {
    geometry: THREE.InstancedBufferGeometry
    data: THREE.InstancedInterleavedBuffer
    capacity: number
    mesh: THREE.Mesh
}

export interface CrowdOptions {
    /** One attribute of four floats each. Together they are one record. */
    attributes: string[]
    /** Where in a record the position starts, and where the size is. */
    place: number
    size: (records: Float32Array, o: number) => number
    near: THREE.InstancedBufferGeometry
    far: THREE.InstancedBufferGeometry
    capacity: number
    /** Most detailed ones at once, so that zooming into a crowd stays fast. */
    maxDetailed: number
    material: THREE.Material
    /** Draws them as the sun sees them, for the shadows. */
    shadowMaterial: THREE.Material
    /** Radius of the planet, which hides whoever is behind it. */
    radius: number
}

/** Draws thousands of similar things with two instanced draw calls: a detailed model near by, a simple one far away. */
export default class Crowd {
    readonly stride: number
    /** Latest snapshot. Kept, because what is near changes with the camera even when the simulation is paused. */
    readonly records: Float32Array
    count = 0
    private options: CrowdOptions
    private near: Level
    private far: Level
    private stale = true
    private sortedFrom = new THREE.Vector3()
    /** DETAIL_SIZE, or more while there are too many close by. */
    private detail = DETAIL_SIZE

    constructor(scene: THREE.Scene, options: CrowdOptions) {
        this.options = options
        this.stride = options.attributes.length * 4
        this.records = new Float32Array(options.capacity * this.stride)
        this.near = this.createLevel(scene, options.near, Math.min(options.maxDetailed, options.capacity))
        this.far = this.createLevel(scene, options.far, options.capacity)
    }

    private createLevel(scene: THREE.Scene, geometry: THREE.InstancedBufferGeometry, capacity: number): Level {
        const { attributes, material, shadowMaterial } = this.options
        const data = new THREE.InstancedInterleavedBuffer(new Float32Array(capacity * this.stride), this.stride)
        data.setUsage(THREE.StreamDrawUsage)
        attributes.forEach((name, i) => geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(data, 4, i * 4)))
        geometry.instanceCount = 0
        const mesh = new THREE.Mesh(geometry, material)
        mesh.frustumCulled = false // the geometry's own bounds say nothing about the instances
        mesh.castShadow = mesh.receiveShadow = true
        mesh.customDepthMaterial = shadowMaterial
        scene.add(mesh)
        return { geometry, data, capacity, mesh }
    }

    setRecords(records: Float32Array, count: number): void {
        this.records.set(records.subarray(0, count * this.stride))
        this.count = count
        this.stale = true
    }

    /** Sorts everyone into near, far and out of sight. */
    private sort(camera: THREE.Vector3): void {
        // only with room to spare, or those at the edge would change back and forth
        if (this.near.geometry.instanceCount < this.near.capacity * 0.7) this.detail = Math.max(DETAIL_SIZE, this.detail * 0.98)
        // too many for the detailed model: keep it for the closest, instead of for whoever comes first
        while (!this.fill(camera)) this.detail *= 1.1
        this.sortedFrom.copy(camera)
        this.stale = false
    }

    /** Returns false, with nothing uploaded, when too many are near. */
    private fill(camera: THREE.Vector3): boolean {
        const { records, near, far, stride } = this, limit = this.detail * this.detail, height = camera.length()
        const { place, size: sizeOf, radius } = this.options
        const nearData = near.data.array as Float32Array, farData = far.data.array as Float32Array
        let nearCount = 0, farCount = 0
        for (let k = 0, o = 0; k < this.count; k++, o += stride) {
            const x = records[o + place], y = records[o + place + 1], z = records[o + place + 2]
            const dx = camera.x - x, dy = camera.y - y, dz = camera.z - z
            const distanceSq = dx * dx + dy * dy + dz * dz
            const size = sizeOf(records, o)
            if (beyondHorizon(radius, height, Math.sqrt(x * x + y * y + z * z) + Math.max(0, size - 0.1), Math.sqrt(distanceSq))) continue

            const close = size * size > distanceSq * limit
            if (close && nearCount === near.capacity) return false
            const out = close ? nearData : farData
            let to = (close ? nearCount++ : farCount++) * stride
            for (let i = o; i < o + stride; i++) out[to++] = records[i]
        }
        for (const [level, count] of [[near, nearCount], [far, farCount]] as const) {
            level.geometry.instanceCount = count
            level.mesh.visible = count > 0
            level.data.clearUpdateRanges()
            level.data.addUpdateRange(0, count * stride)
            level.data.needsUpdate = true
        }
        return true
    }

    update(camera: THREE.Vector3): void {
        if (this.stale || this.sortedFrom.distanceToSquared(camera) > 0.04) this.sort(camera)
    }

    dispose(): void {
        for (const { mesh, geometry } of [this.near, this.far]) {
            mesh.removeFromParent()
            geometry.dispose()
        }
        this.options.material.dispose()
        this.options.shadowMaterial.dispose()
    }
}
