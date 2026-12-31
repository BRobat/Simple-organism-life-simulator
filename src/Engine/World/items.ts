import * as THREE from 'three'
import { ITEM_STRIDE } from '../Simulation/items.ts'
import { axe, bone, stick, stone } from './critter-geometry.ts'

/** Everything that lies on the ground, one instanced draw call each. */
export default class GroundItems {
    private meshes: THREE.InstancedMesh[]

    constructor(scene: THREE.Scene, room: number) {
        const kinds = [
            { geometry: stone(), color: '#8d8b88', size: 0.1 },
            { geometry: lying(stick()), color: '#6b4527', size: 0.2 },
            { geometry: lying(bone()), color: '#e6dcc2', size: 0.13 },
            { geometry: stone(), color: '#1d1d21', size: 0.13 },
            { geometry: stone(), color: '#4fa58c', size: 0.13 },
            { geometry: lying(axe()), color: '#d07a45', size: 0.2 },
        ]
        this.meshes = kinds.map(({ geometry, color, size }) => {
            geometry.scale(size, size, size)
            const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshLambertMaterial({ color, flatShading: true }), room)
            mesh.count = 0
            mesh.frustumCulled = false
            mesh.castShadow = mesh.receiveShadow = true
            scene.add(mesh)
            return mesh
        })
    }

    set(items: Float32Array): void {
        const counts = this.meshes.map(() => 0)
        const matrix = new THREE.Matrix4(), place = new THREE.Vector3(), up = new THREE.Vector3()
        const turn = new THREE.Quaternion(), spin = new THREE.Quaternion(), size = new THREE.Vector3(), y = new THREE.Vector3(0, 1, 0)
        for (let o = 0; o < items.length; o += ITEM_STRIDE) {
            const kind = Math.floor(items[o + 3]), own = items[o + 3] - kind
            place.fromArray(items, o)
            up.copy(place).normalize()
            turn.setFromUnitVectors(y, up).multiply(spin.setFromAxisAngle(y, own * Math.PI * 2))
            matrix.compose(place, turn, size.setScalar(0.75 + 0.5 * (own * 7 % 1)))
            this.meshes[kind - 1].setMatrixAt(counts[kind - 1]++, matrix)
        }
        this.meshes.forEach((mesh, k) => {
            mesh.count = counts[k]
            mesh.instanceMatrix.clearUpdateRanges()
            mesh.instanceMatrix.addUpdateRange(0, counts[k] * 16)
            mesh.instanceMatrix.needsUpdate = true
        })
    }

    dispose(): void {
        for (const mesh of this.meshes) {
            mesh.removeFromParent()
            mesh.geometry.dispose()
            ;(mesh.material as THREE.Material).dispose()
            mesh.dispose()
        }
    }
}

/** Models stand upright, as they are held. On the ground they lie flat. */
function lying(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
    return geometry.rotateZ(Math.PI / 2).translate(0.5, 0.05, 0)
}
