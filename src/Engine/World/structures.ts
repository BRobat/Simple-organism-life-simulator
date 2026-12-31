import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { HOUSES, MAX_STONE, MAX_WOOD, STRUCTURE_STRIDE } from '../Simulation/structures.ts'
import type { House } from '../Simulation/structures.ts'
import { stick, stone } from './critter-geometry.ts'

const POLES = MAX_WOOD
/** Radius of the ring of stones. */
const RING: Record<House, number> = { tent: 0.27, fort: 0.36, longhouse: 0.42, granary: 0.27, earthHouse: 0.32 }

/** Place, lean, turn and length of the poles, in the order they are put up. */
type Pole = [x: number, y: number, z: number, lean: number, turn: number, length: number]
const around = (radius: number, lean: number, length: number): Pole[] => [0, 2, 4, 1, 3, 5].map((k) => {
    const angle = k / POLES * Math.PI * 2 + 0.5
    return [Math.sin(angle) * radius, -0.02, Math.cos(angle) * radius, lean, angle, length]
})
const FRAMES: Record<House, Pole[]> = {
    tent: around(0.2, -0.62, 1),
    fort: around(0.27, 0, 1.05),
    // three pairs that cross at the top
    longhouse: [-0.26, 0, 0.26].flatMap((z): Pole[] => [[-0.19, -0.02, z, -0.6, -Math.PI / 2, 0.95], [0.19, -0.02, z, -0.6, Math.PI / 2, 0.95]]),
    // four stilts and a ladder
    granary: [[-0.12, 0, -0.12, 0, 0, 0.5], [0.12, 0, 0.12, 0, 1, 0.5], [0.12, 0, -0.12, 0, 2, 0.5], [-0.12, 0, 0.12, 0, 3, 0.5], [-0.03, 0, 0.27, -0.6, 0, 0.6], [0.03, 0, 0.27, -0.6, 0, 0.6]],
    // the frame of the door, and a few that hold up the earth
    earthHouse: [[-0.07, 0, 0.23, 0, 0, 0.45], [0.07, 0, 0.23, 0, 0, 0.45], ...around(0.18, -0.7, 0.72).slice(0, 4)],
}
/** Where the flag sticks out, and where the food lies. */
const FLAG: Record<House, [number, number, number]> = {
    tent: [-0.05, 0, 0], fort: [0, 0.06, 0], longhouse: [0, 0, 0.3], granary: [0, 0.12, 0], earthHouse: [0, -0.06, 0],
}

/** The huts critters build: poles leaning together with leaves over them, a ring of stones, a flag and the food in store. */
export default class Huts {
    private poles: THREE.InstancedMesh
    /** Walls and roofs, by kind of house. */
    private covers: THREE.InstancedMesh[]
    private stones: THREE.InstancedMesh
    private flags: THREE.InstancedMesh
    private food: THREE.InstancedMesh

    constructor(scene: THREE.Scene, room: number) {
        const mesh = (geometry: THREE.BufferGeometry, color: string, count: number, vertexColors = false) => {
            const material = new THREE.MeshLambertMaterial({ color, vertexColors, flatShading: true, side: THREE.DoubleSide })
            const out = new THREE.InstancedMesh(geometry, material, count)
            out.count = 0
            out.frustumCulled = false
            out.castShadow = out.receiveShadow = true
            scene.add(out)
            return out
        }
        this.poles = mesh(stick(4).scale(0.36, 0.36, 0.36), '#6b4527', room * POLES)
        this.covers = HOUSES.map((house) => mesh(cover(house), '#ffffff', room, true))
        this.stones = mesh(stone().scale(0.13, 0.13, 0.13), '#8d8b88', room * MAX_STONE)
        this.flags = mesh(flag(), '#ffffff', room)
        this.food = mesh(new THREE.IcosahedronGeometry(0.045, 1), '#b8443a', room)
    }

    set(structures: Float32Array): void {
        const up = new THREE.Vector3(), y = new THREE.Vector3(0, 1, 0), base = new THREE.Matrix4(), part = new THREE.Matrix4()
        const place = new THREE.Vector3(), turn = new THREE.Quaternion(), spin = new THREE.Quaternion(), size = new THREE.Vector3(1, 1, 1)
        const color = new THREE.Color(), offset = new THREE.Vector3(), euler = new THREE.Euler()
        let poles = 0, stones = 0, huts = 0, food = 0
        const covers = HOUSES.map(() => 0)
        const put = (mesh: THREE.InstancedMesh, k: number, at: THREE.Vector3, rotation: THREE.Euler, scale: number) =>
            mesh.setMatrixAt(k, part.compose(at, turn.setFromEuler(rotation), size.setScalar(scale)).premultiply(base))

        for (let o = 0; o < structures.length; o += STRUCTURE_STRIDE, huts++) {
            const wood = structures[o + 3], rocks = Math.min(MAX_STONE, Math.round(structures[o + 4])), full = structures[o + 5], own = structures[o + 7]
            const kind = structures[o + 8], house = HOUSES[kind], ring = RING[house]
            place.fromArray(structures, o)
            up.copy(place).normalize()
            turn.setFromUnitVectors(y, up).multiply(spin.setFromAxisAngle(y, own * Math.PI * 2))
            base.compose(place, turn, size.setScalar(1))

            for (let k = 0; k < Math.min(POLES, Math.ceil(wood)); k++) {
                const [px, py, pz, lean, angle, length] = FRAMES[house][k]
                put(this.poles, poles++, offset.set(px, py, pz), euler.set(lean, angle, 0, 'YXZ'), length)
            }
            // the roof goes on when there is something to put it on
            const roof = Math.max(0, Math.min(1, (wood - 2) / 2))
            if (roof > 0) put(this.covers[kind], covers[kind]++, offset.set(0, 0, 0), euler.set(0, 0, 0), roof)
            for (let k = 0; k < rocks; k++) {
                const angle = (k + 0.5) / MAX_STONE * Math.PI * 2
                put(this.stones, stones++, offset.set(Math.sin(angle) * (house === 'longhouse' ? 0.3 : ring), -0.01, Math.cos(angle) * ring), euler.set(0, k * 2.4, 0), 0.85 + 0.3 * (k * 0.618 % 1))
            }
            put(this.flags, huts, offset.set(...FLAG[house]), euler.set(0, 0, 0), 1)
            this.flags.setColorAt(huts, color.setHSL(structures[o + 6], 0.85, 0.5))
            if (full > 0.03) put(this.food, food++, offset.set(0.13, 0.03, ring), euler.set(0, 0, 0), 0.5 + full)
        }
        for (const [mesh, count] of [[this.poles, poles], ...this.covers.map((mesh, k) => [mesh, covers[k]] as const), [this.stones, stones], [this.flags, huts], [this.food, food]] as const) {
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
        for (const mesh of [this.poles, ...this.covers, this.stones, this.flags, this.food]) {
            mesh.removeFromParent()
            mesh.geometry.dispose()
            ;(mesh.material as THREE.Material).dispose()
            mesh.dispose()
        }
    }
}

/** Walls and roof of a finished house. The door is on the side of z. */
function cover(house: House): THREE.BufferGeometry {
    const straw = '#a58a4d', bark = '#7a5733', dark = '#1d140c'
    if (house === 'tent') return paint(new THREE.ConeGeometry(0.21, 0.27, 9, 1, true, 0.5, Math.PI * 2 - 1).translate(0, 0.135, 0), straw)
    if (house === 'fort') {
        const parts = [
            paint(new THREE.CylinderGeometry(0.13, 0.13, 0.2, 8).translate(0, 0.1, 0), bark),
            paint(new THREE.ConeGeometry(0.17, 0.14, 8).translate(0, 0.27, 0), straw),
        ]
        // pointed stakes all around, but for the gate
        for (let k = 1; k < 20; k++) {
            const angle = k / 20 * Math.PI * 2, x = Math.sin(angle) * 0.28, z = Math.cos(angle) * 0.28, tall = 0.17 + 0.03 * (k % 2)
            parts.push(paint(new THREE.CylinderGeometry(0.035, 0.04, tall, 5).translate(x, tall / 2, z), bark))
            parts.push(paint(new THREE.ConeGeometry(0.035, 0.06, 5).translate(x, tall + 0.03, z), '#c9a56b'))
        }
        return mergeGeometries(parts)
    }
    if (house === 'longhouse') {
        const roof = new THREE.CylinderGeometry(0.2, 0.2, 0.66, 10, 1, true, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2).scale(1, 1.25, 1)
        return mergeGeometries([
            paint(roof, straw),
            paint(new THREE.CircleGeometry(0.195, 10, 0, Math.PI).scale(1, 1.25, 1).translate(0, 0, -0.31), bark),
            paint(new THREE.CircleGeometry(0.195, 10, 0, Math.PI).scale(1, 1.25, 1).translate(0, 0, 0.29), bark),
            paint(new THREE.CircleGeometry(0.08, 8, 0, Math.PI).scale(1, 1.6, 1).translate(0, 0, 0.295), dark),
        ])
    }
    if (house === 'granary') return mergeGeometries([
        paint(new THREE.CylinderGeometry(0.19, 0.19, 0.02, 8).translate(0, 0.16, 0), bark),
        paint(new THREE.CylinderGeometry(0.17, 0.14, 0.16, 8).translate(0, 0.25, 0), '#c2a468'),
        paint(new THREE.ConeGeometry(0.23, 0.16, 8).translate(0, 0.41, 0), straw),
        paint(new THREE.PlaneGeometry(0.07, 0.09).translate(0, 0.25, 0.165), dark),
    ])
    return mergeGeometries([
        paint(new THREE.SphereGeometry(0.27, 12, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.75, 1), '#5f7a3a'),
        paint(new THREE.CylinderGeometry(0.09, 0.09, 0.12, 8, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2).scale(1, 1.5, 1).translate(0, 0, 0.21), '#6b4c2e'),
        paint(new THREE.CircleGeometry(0.07, 8, 0, Math.PI).scale(1, 1.5, 1).translate(0, 0, 0.275), dark),
    ])
}

/** Gives all of a part one colour, so that parts of different colours fit into one mesh. */
function paint(geometry: THREE.BufferGeometry, color: string): THREE.BufferGeometry {
    const out = geometry.index ? geometry.toNonIndexed() : geometry, { r, g, b } = new THREE.Color(color)
    const colors = new Float32Array(out.getAttribute('position').count * 3)
    for (let k = 0; k < colors.length; k += 3) colors.set([r, g, b], k)
    return out.setAttribute('color', new THREE.BufferAttribute(colors, 3))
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
