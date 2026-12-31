import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { MAX_STONE, MAX_WOOD, STRUCTURE_STRIDE } from '../Simulation/structures.ts'
import { stick, stone } from './critter-geometry.ts'

const POLES = MAX_WOOD
const RING = 0.27

/** The huts critters build: poles leaning together with leaves over them, a ring of stones, a flag and the food in store. */
export default class Huts {
    private poles: THREE.InstancedMesh
    private roofs: THREE.InstancedMesh
    private stones: THREE.InstancedMesh
    private flags: THREE.InstancedMesh
    private food: THREE.InstancedMesh

    constructor(scene: THREE.Scene, room: number) {
        const mesh = (geometry: THREE.BufferGeometry, color: string, count: number) => {
            const material = new THREE.MeshLambertMaterial({ color, flatShading: true, side: THREE.DoubleSide })
            const out = new THREE.InstancedMesh(geometry, material, count)
            out.count = 0
            out.frustumCulled = false
            out.castShadow = out.receiveShadow = true
            scene.add(out)
            return out
        }
        this.poles = mesh(stick(4).scale(0.36, 0.36, 0.36), '#6b4527', room * POLES)
        // open at one side, which is the door
        this.roofs = mesh(new THREE.ConeGeometry(0.21, 0.27, 9, 1, true, 0.5, Math.PI * 2 - 1).translate(0, 0.135, 0), '#a58a4d', room)
        this.stones = mesh(stone().scale(0.13, 0.13, 0.13), '#8d8b88', room * MAX_STONE)
        this.flags = mesh(flag(), '#ffffff', room)
        this.food = mesh(new THREE.IcosahedronGeometry(0.07, 1), '#b8443a', room)
    }

    set(structures: Float32Array): void {
        const up = new THREE.Vector3(), y = new THREE.Vector3(0, 1, 0), base = new THREE.Matrix4(), part = new THREE.Matrix4()
        const place = new THREE.Vector3(), turn = new THREE.Quaternion(), spin = new THREE.Quaternion(), size = new THREE.Vector3(1, 1, 1)
        const color = new THREE.Color(), offset = new THREE.Vector3(), euler = new THREE.Euler()
        let poles = 0, stones = 0, huts = 0, food = 0
        const put = (mesh: THREE.InstancedMesh, k: number, at: THREE.Vector3, rotation: THREE.Euler, scale: number) =>
            mesh.setMatrixAt(k, part.compose(at, turn.setFromEuler(rotation), size.setScalar(scale)).premultiply(base))

        for (let o = 0; o < structures.length; o += STRUCTURE_STRIDE, huts++) {
            const wood = structures[o + 3], rocks = Math.min(MAX_STONE, Math.round(structures[o + 4])), full = structures[o + 5], own = structures[o + 7]
            place.fromArray(structures, o)
            up.copy(place).normalize()
            turn.setFromUnitVectors(y, up).multiply(spin.setFromAxisAngle(y, own * Math.PI * 2))
            base.compose(place, turn, size.setScalar(1))

            for (let k = 0; k < Math.min(POLES, Math.ceil(wood)); k++) {
                // every other one first, so that a half-built hut already stands
                const angle = (k * 2 % POLES + (k * 2 >= POLES ? 1 : 0)) / POLES * Math.PI * 2 + 0.5
                put(this.poles, poles++, offset.set(Math.sin(angle) * 0.2, -0.02, Math.cos(angle) * 0.2), euler.set(-0.62, angle, 0, 'YXZ'), 1)
            }
            // the roof goes on when there is something to put it on
            const roof = Math.max(0, Math.min(1, (wood - 2) / 2))
            put(this.roofs, huts, offset.set(0, 0, 0), euler.set(0, 0, 0), Math.max(0.001, roof))
            for (let k = 0; k < rocks; k++) {
                const angle = (k + 0.5) / MAX_STONE * Math.PI * 2
                put(this.stones, stones++, offset.set(Math.sin(angle) * RING, -0.01, Math.cos(angle) * RING), euler.set(0, k * 2.4, 0), 0.85 + 0.3 * (k * 0.618 % 1))
            }
            put(this.flags, huts, offset.set(-0.05, 0, 0), euler.set(0, 0, 0), 1)
            this.flags.setColorAt(huts, color.setHSL(structures[o + 6], 0.85, 0.5))
            if (full > 0.03) put(this.food, food++, offset.set(0.12, 0.03, 0.24), euler.set(0, 0, 0), 0.5 + full)
        }
        for (const [mesh, count] of [[this.poles, poles], [this.roofs, huts], [this.stones, stones], [this.flags, huts], [this.food, food]] as const) {
            mesh.count = count
            for (const attribute of [mesh.instanceMatrix, mesh.instanceColor]) {
                if (!attribute) continue
                attribute.clearUpdateRanges()
                attribute.addUpdateRange(0, count * attribute.itemSize)
                attribute.needsUpdate = true
            }
        }
    }

    dispose(): void {
        for (const mesh of [this.poles, this.roofs, this.stones, this.flags, this.food]) {
            mesh.removeFromParent()
            mesh.geometry.dispose()
            ;(mesh.material as THREE.Material).dispose()
            mesh.dispose()
        }
    }
}

/** A pennant on a thin pole that sticks out of the top. */
function flag(): THREE.BufferGeometry {
    const pole = new THREE.CylinderGeometry(0.008, 0.008, 0.48, 4).translate(0, 0.24, 0).toNonIndexed()
    const cloth = new THREE.BufferGeometry()
    cloth.setAttribute('position', new THREE.Float32BufferAttribute([0, 0.48, 0, 0, 0.36, 0, 0.17, 0.42, 0], 3))
    cloth.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0], 2))
    cloth.computeVertexNormals()
    return mergeGeometries([pole, cloth])
}
