import * as THREE from 'three'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

/** Parts of a plant. The vertex shader decides from its traits which ones it has, and how big they are. */
export const PlantPart = { STEM: 0, CROWN: 1, TIER: 2, BLADE: 3, CAP: 4, ARM: 5, THORN: 6, FRUIT: 7, JAW: 8, PETAL: 9 } as const

interface Detail {
    /** Sides and rings of the stem and of everything else that is round. */
    sides: number
    rings: number
    blobs: number
    blob: number
    tiers: number
    blades: number
    /** Pieces along a blade. */
    joints: number
    thorns: number
    fruit: number
    petals: number
}

export const NEAR: Detail = { sides: 8, rings: 5, blobs: 5, blob: 2, tiers: 4, blades: 9, joints: 4, thorns: 14, fruit: 5, petals: 6 }
export const FAR: Detail = { sides: 4, rings: 1, blobs: 2, blob: 0, tiers: 2, blades: 5, joints: 1, thorns: 0, fruit: 2, petals: 0 }

/** Turn between two leaves that grow one after the other, which keeps them out of each other's light. */
const GOLDEN = 2.39996

/**
 * One geometry with every part any plant can have, each at unit size around its own origin, with +y up.
 * `aSpot` says which one of its kind a part is: its number from 0 to 1, and its angle around the stem.
 */
export function createPlantGeometry(detail: Detail): THREE.InstancedBufferGeometry {
    const { sides, rings } = detail
    const positions: number[] = [], normals: number[] = [], parts: number[] = [], spots: number[] = []
    const add = (source: THREE.BufferGeometry, part: number, i = 0, count = 1, angle = i * GOLDEN) => {
        const geometry = source.index ? source.toNonIndexed() : source
        const position = geometry.getAttribute('position'), normal = geometry.getAttribute('normal')
        for (let v = 0; v < position.count; v++) {
            positions.push(position.getX(v), position.getY(v), position.getZ(v))
            normals.push(normal.getX(v), normal.getY(v), normal.getZ(v))
            parts.push(part)
            spots.push((i + 0.5) / count, angle)
        }
        geometry.dispose()
        source.dispose()
    }
    const ball = (subdivision: number) => {
        const geometry = new THREE.IcosahedronGeometry(1, subdivision)
        geometry.setAttribute('normal', geometry.getAttribute('position').clone())
        return geometry
    }
    const lathe = (outline: number[][]) => new THREE.LatheGeometry(outline.map(([r, y]) => new THREE.Vector2(r, y)), sides)
    const column = Array.from({ length: rings + 1 }, (_, i) => [1, i / rings])

    add(lathe([...column, [rings > 1 ? 0.7 : 0, rings > 1 ? 1.02 : 1], [0, rings > 1 ? 1.05 : 1.01]]), PlantPart.STEM)
    for (let i = 0; i < detail.blobs; i++) add(ball(detail.blob), PlantPart.CROWN, i, detail.blobs)
    for (let i = 0; i < detail.tiers; i++) {
        add(lathe(rings > 1 ? [[0, 0.12], [1, 0], [0.55, 0.42], [0, 1]] : [[1, 0], [0, 1]]), PlantPart.TIER, i, detail.tiers)
    }
    for (let i = 0; i < detail.blades; i++) add(blade(detail.joints), PlantPart.BLADE, i, detail.blades)
    // a dome, and its hollow underside
    add(lathe(rings > 1 ? [[0.12, 0.1], [0.85, -0.02], [1, 0.03], [0.93, 0.3], [0.66, 0.6], [0.3, 0.77], [0, 0.82]] : [[0.1, 0.1], [1, 0], [0.6, 0.6], [0, 0.8]]), PlantPart.CAP)
    // the shader bends the arms up
    for (let i = 0; i < 2; i++) add(lathe([...column, [0, 1.05]]), PlantPart.ARM, i, 2, i * Math.PI)
    for (let i = 0; i < detail.thorns; i++) add(new THREE.ConeGeometry(1, 1, 3, 1, true).translate(0, 0.45, 0), PlantPart.THORN, i, detail.thorns)
    for (let i = 0; i < detail.fruit; i++) add(ball(Math.max(0, detail.blob - 1)), PlantPart.FRUIT, i, detail.fruit)
    for (let i = 0; i < 2; i++) add(jaw(rings > 1 ? 7 : 3), PlantPart.JAW, i, 2, i * Math.PI)
    for (let i = 0; i < detail.petals; i++) add(blade(1), PlantPart.PETAL, i, detail.petals, i / detail.petals * Math.PI * 2)

    const loose = new THREE.BufferGeometry()
    loose.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    loose.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
    loose.setAttribute('aPart', new THREE.Float32BufferAttribute(parts, 1))
    loose.setAttribute('aSpot', new THREE.Float32BufferAttribute(spots, 2))
    const merged = mergeVertices(loose), geometry = new THREE.InstancedBufferGeometry()
    geometry.setIndex(merged.index)
    for (const name in merged.attributes) geometry.setAttribute(name, merged.attributes[name])
    return geometry
}

/** A leaf from the origin to y = 1, folded a little along the middle, half a unit wide. */
function blade(joints: number): THREE.BufferGeometry {
    const vertices: number[] = []
    const row = (t: number) => {
        const width = 0.25 * Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.88)) ** 0.7 * (t >= 1 ? 0 : 1)
        return [[-width, t, 0.3 * width], [0, t, 0], [width, t, 0.3 * width]]
    }
    // with a single piece the widest place is in the middle, as a diamond
    const steps = joints === 1 ? [0, 0.45, 1] : Array.from({ length: joints + 1 }, (_, i) => i / joints)
    for (let i = 1; i < steps.length; i++) {
        const [a, b, c] = row(steps[i - 1]), [d, e, f] = row(steps[i])
        for (const corner of [a, b, d, b, e, d, b, c, e, c, f, e]) vertices.push(...corner)
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
    geometry.computeVertexNormals()
    return geometry
}

/** Half of a snapping trap: a round lobe from the hinge at the origin, with teeth along its rim. */
function jaw(teeth: number): THREE.BufferGeometry {
    const vertices: number[] = [], bowl = (r: number) => 0.28 * (1 - r * r)
    const at = (angle: number, r: number) => [Math.cos(angle) * r * 0.75, Math.sin(angle) * r, -bowl(r)]
    for (let i = 0; i < teeth; i++) {
        const a = Math.PI * i / teeth, b = Math.PI * (i + 1) / teeth, half = (a + b) / 2
        vertices.push(...at(a, 0), ...at(a, 0.6), ...at(b, 0.6))
        vertices.push(...at(a, 0.6), ...at(a, 1), ...at(b, 1), ...at(a, 0.6), ...at(b, 1), ...at(b, 0.6))
        const tip = at(half, 1.3)
        vertices.push(...at(a + 0.12, 1), tip[0], tip[1], tip[2] + 0.22, ...at(b - 0.12, 1))
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
    geometry.computeVertexNormals()
    return geometry
}
