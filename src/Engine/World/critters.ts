import * as THREE from 'three'
import { STRIDE } from '../Simulation/snapshot.ts'
import vertexShader from '../shaders/critter/vertex.glsl'
import fragmentShader from '../shaders/critter/fragment.glsl'

const ATTRIBUTES = ['aPrevious', 'aCurrent', 'aHeading', 'aColor', 'aTraits']

/** Draws every critter and corpse with a single instanced draw call. */
export default class Critters {
    mesh: THREE.Mesh
    geometry: THREE.InstancedBufferGeometry
    material: THREE.ShaderMaterial
    /** Instance data is copied into this buffer, so that snapshot buffers go straight back to the worker. */
    data: THREE.InstancedInterleavedBuffer

    private snapshotAt = 0
    private interval = 33

    constructor(scene: THREE.Scene, capacity: number, gravity: number) {
        this.geometry = this.createGeometry()
        this.data = new THREE.InstancedInterleavedBuffer(new Float32Array(capacity * 2 * STRIDE), STRIDE)
        this.data.setUsage(THREE.StreamDrawUsage)
        ATTRIBUTES.forEach((name, i) => {
            this.geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(this.data, 4, i * 4))
        })
        this.geometry.instanceCount = 0

        this.material = new THREE.ShaderMaterial({
            vertexShader, fragmentShader,
            side: THREE.DoubleSide, // fins are flat
            uniforms: {
                uBlend: { value: 1 },
                uTime: { value: 0 },
                uHop: { value: 1 / gravity },
                uSunDirection: { value: new THREE.Vector3(1, 0, 0) },
            },
        })
        this.mesh = new THREE.Mesh(this.geometry, this.material)
        this.mesh.frustumCulled = false // the geometry's own bounds say nothing about the instances
        scene.add(this.mesh)
    }

    setSnapshot(records: Float32Array, count: number): void {
        const now = performance.now()
        // smoothed, because messages do not arrive perfectly on time
        if (this.snapshotAt > 0) this.interval += (Math.min(200, now - this.snapshotAt) - this.interval) * 0.1
        this.snapshotAt = now

        const used = count * STRIDE
        ;(this.data.array as Float32Array).set(records.subarray(0, used))
        this.data.clearUpdateRanges()
        this.data.addUpdateRange(0, used)
        this.data.needsUpdate = true
        this.geometry.instanceCount = count
    }

    update(sunDirection: THREE.Vector3): void {
        const now = performance.now()
        this.material.uniforms.uBlend.value = Math.min(1, (now - this.snapshotAt) / this.interval)
        this.material.uniforms.uTime.value = now / 1000 % 1000
        this.material.uniforms.uSunDirection.value.copy(sunDirection)
    }

    dispose(): void {
        this.mesh.removeFromParent()
        this.geometry.dispose()
        this.material.dispose()
    }

    /** A low-poly ball looking along +z, with a tail and two side fins. */
    private createGeometry(): THREE.InstancedBufferGeometry {
        const body = new THREE.IcosahedronGeometry(1, 1)
        const corners = new THREE.IcosahedronGeometry(1, 0).getAttribute('position')
        const vertices = Array.from(body.getAttribute('position').array)
        const normals = Array.from(body.getAttribute('normal').array)
        const count = vertices.length / 3
        const spikes = Array.from({ length: count }, (_, v) => {
            // the face stays smooth
            if (vertices[v * 3 + 2] > 0.55) return 0
            for (let c = 0; c < corners.count; c++) {
                if (Math.hypot(vertices[v * 3] - corners.getX(c), vertices[v * 3 + 1] - corners.getY(c), vertices[v * 3 + 2] - corners.getZ(c)) < 0.01) return 1
            }
            return 0
        })
        const parts = new Array(count).fill(0)

        const fins = [
            [[0, 0, -0.85], [0, 0.75, -1.75], [0, -0.55, -1.75]],
            [[0.8, 0, 0.25], [1.6, -0.15, -0.45], [0.75, 0, -0.45]],
            [[-0.8, 0, 0.25], [-0.75, 0, -0.45], [-1.6, -0.15, -0.45]],
        ]
        fins.forEach((fin, f) => fin.forEach((vertex) => {
            vertices.push(...vertex)
            normals.push(...(f === 0 ? [1, 0, 0] : [0, 1, 0]))
            spikes.push(0)
            parts.push(1)
        }))
        body.dispose()

        const geometry = new THREE.InstancedBufferGeometry()
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
        geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
        geometry.setAttribute('aSpike', new THREE.Float32BufferAttribute(spikes, 1))
        geometry.setAttribute('aPart', new THREE.Float32BufferAttribute(parts, 1))
        return geometry
    }
}
