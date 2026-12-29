import * as THREE from 'three'
import type { VolcanoState } from '../Simulation/volcano.ts'

const PUFFS = 70

/** The column of smoke and ash above an erupting volcano. */
export default class Plume {
    private mesh: THREE.InstancedMesh
    private radius: number
    private size: number
    /** Follows the eruption with a delay, so that the smoke builds up and thins out. */
    private strength = 0
    private direction = new THREE.Vector3(0, 1, 0)
    private puffs = Array.from({ length: PUFFS }, () => ({
        angle: Math.random() * Math.PI * 2, spread: Math.sqrt(Math.random()), size: 0.6 + Math.random() * 0.8,
    }))

    constructor(scene: THREE.Scene, radius: number) {
        this.radius = radius
        this.size = Math.sqrt(radius / 12)
        this.mesh = new THREE.InstancedMesh(
            new THREE.IcosahedronGeometry(1, 1),
            new THREE.MeshLambertMaterial({ color: 0x6b6460, flatShading: true, transparent: true, opacity: 0.85 }),
            PUFFS,
        )
        this.mesh.frustumCulled = false
        this.mesh.visible = false
        scene.add(this.mesh)
    }

    /** `time` and `delta` in seconds. */
    update(time: number, delta: number, volcano?: VolcanoState): void {
        if (volcano?.erupting) this.direction.fromArray(volcano.direction)
        this.strength += ((volcano?.erupting ?? 0) - this.strength) * (1 - Math.exp(-delta * 0.8))
        this.mesh.visible = this.strength > 0.02
        if (!this.mesh.visible) return

        const side = new THREE.Vector3(0.3, 1, 0.2).cross(this.direction).normalize()
        const other = new THREE.Vector3().crossVectors(this.direction, side)
        const matrix = new THREE.Matrix4(), position = new THREE.Vector3()
        this.puffs.forEach(({ angle, spread, size }, i) => {
            const rise = (time * 0.12 + i / PUFFS) % 1
            // a narrow column that opens into a cloud
            const width = spread * (0.12 + 1.5 * rise ** 3) * this.size
            position.copy(this.direction).multiplyScalar(this.radius + (0.45 + 2.6 * Math.sqrt(rise)) * this.size)
                .addScaledVector(side, Math.cos(angle + time * 0.1) * width)
                .addScaledVector(other, Math.sin(angle + time * 0.1) * width)
            const scale = size * (0.12 + 0.42 * rise) * Math.min(1, rise * 8, (1 - rise) * 4) * this.strength * this.size
            matrix.makeScale(scale, scale, scale).setPosition(position)
            this.mesh.setMatrixAt(i, matrix)
        })
        this.mesh.instanceMatrix.needsUpdate = true
    }

    dispose(): void {
        this.mesh.removeFromParent()
        this.mesh.geometry.dispose()
        ;(this.mesh.material as THREE.Material).dispose()
        this.mesh.dispose()
    }
}
