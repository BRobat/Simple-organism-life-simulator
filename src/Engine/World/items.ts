import * as THREE from 'three'
import { ITEM_STRIDE } from '../Simulation/items.ts'
import { haftOf, headOf } from '../Simulation/materials.ts'
import { axe, basket, bone, pot, stick, stone } from './critter-geometry.ts'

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
            { geometry: stone(), color: '#a98763', size: 0.12 },
            { geometry: stone().scale(1, 0.4, 0.7), color: '#5d646e', size: 0.09 },
            { geometry: pot(), color: '#b5623a', size: 0.14 },
            { geometry: lying(stick(3)).scale(1, 0.5, 2.5), color: '#9aa04e', size: 0.13 },
            { geometry: stone().scale(1.3, 0.2, 1), color: '#7a5236', size: 0.16 },
            { geometry: basket(), color: '#b8924e', size: 0.16 },
            { geometry: stone().scale(1.1, 0.3, 0.9), color: '#6a3f26', size: 0.17 },
            { geometry: lying(axe()), color: '#c9a040', size: 0.2 },
        ]
        this.meshes = kinds.map(({ geometry, color, size }) => {
            geometry.scale(size, size, size)
            const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshLambertMaterial({ color, flatShading: true, side: THREE.DoubleSide }), room * 2)
            mesh.count = 0
            mesh.frustumCulled = false
            mesh.castShadow = mesh.receiveShadow = true
            scene.add(mesh)
            return mesh
        })
    }

    set(items: Float32Array): void {
        const counts = this.meshes.map(() => 0)
        const matrix = new THREE.Matrix4(), offset = new THREE.Matrix4(), place = new THREE.Vector3(), up = new THREE.Vector3()
        const turn = new THREE.Quaternion(), spin = new THREE.Quaternion(), size = new THREE.Vector3(), y = new THREE.Vector3(0, 1, 0)
        for (let o = 0; o < items.length; o += ITEM_STRIDE) {
            const kind = Math.floor(items[o + 3]), own = items[o + 3] - kind
            place.fromArray(items, o)
            up.copy(place).normalize()
            turn.setFromUnitVectors(y, up).multiply(spin.setFromAxisAngle(y, own * Math.PI * 2))
            matrix.compose(place, turn, size.setScalar(0.75 + 0.5 * (own * 7 % 1)))
            const head = headOf(kind) - 1, haft = haftOf(kind) - 1
            if (haft >= 0) {
                this.meshes[haft].setMatrixAt(counts[haft]++, matrix)
                // the head lies at the far end of the other one
                matrix.multiply(offset.makeTranslation(-0.1, 0.01, 0))
            }
            this.meshes[head].setMatrixAt(counts[head]++, matrix)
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
