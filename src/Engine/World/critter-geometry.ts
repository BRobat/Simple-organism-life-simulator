import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

/** Parts of the body. The vertex shader poses each one according to the critter's traits. */
export const Part = { BODY: 0, HEAD: 1, EYE: 2, EAR: 3, HORN: 4, LEG: 5, TAIL: 6, FIN: 7, LEAF: 8, SPIKE: 9, BASKET: 10, STONE: 11, STICK: 12, BONE: 13, BLADE: 16 } as const

/** How finely each part is built. */
interface Detail {
    body: number
    head: number
    /** Subdivision of the eyes, or none at all. */
    eye: number | undefined
    /** Sides and rings of legs, tail, ears, horns and spikes. */
    sides: number
    rings: number
    leaves: number
    spikes: number
}

export const NEAR: Detail = { body: 3, head: 2, eye: 1, sides: 7, rings: 4, leaves: 5, spikes: 6 }
export const FAR: Detail = { body: 1, head: 0, eye: undefined, sides: 3, rings: 1, leaves: 3, spikes: 0 }

/**
 * One geometry with every part any critter can have. All of them look along +z with +y up.
 * Parts are modelled at unit size around their own joint; `aBase` says where on the body they grow.
 */
export function createCritterGeometry(detail: Detail): THREE.InstancedBufferGeometry {
    const positions: number[] = [], normals: number[] = [], parts: number[] = [], sides: number[] = [], bases: number[] = []
    const add = (source: THREE.BufferGeometry, part: number, side = 0, base = [0, 0, 0]) => {
        const geometry = source.index ? source.toNonIndexed() : source
        const position = geometry.getAttribute('position'), normal = geometry.getAttribute('normal')
        for (let v = 0; v < position.count; v++) {
            positions.push(position.getX(v), position.getY(v), position.getZ(v))
            normals.push(normal.getX(v), normal.getY(v), normal.getZ(v))
            parts.push(part)
            sides.push(side)
            bases.push(...base)
        }
        geometry.dispose()
        source.dispose()
    }

    const ball = (subdivision: number) => {
        const geometry = new THREE.IcosahedronGeometry(1, subdivision)
        // smooth, round shading whatever the number of faces
        geometry.setAttribute('normal', geometry.getAttribute('position').clone())
        return geometry
    }

    add(ball(detail.body), Part.BODY)
    add(ball(detail.head), Part.HEAD)

    for (const side of [-1, 1]) {
        if (detail.eye !== undefined) add(ball(detail.eye), Part.EYE, side)
        add(cone(detail), Part.EAR, side)
        if (detail.eye !== undefined) add(cone(detail), Part.HORN, side)
        for (const front of [-1, 1]) add(leg(detail), Part.LEG, side, [side, 0, front])
    }

    // whatever it holds in its right front paw
    const near = detail.eye !== undefined
    add(stone(), Part.STONE)
    add(stick(near ? 5 : 3), Part.STICK)
    add(near ? bone() : stick(3), Part.BONE)
    // copper is a blade on a stick, and lumps of coal and ore look like stones of another colour
    add(blade(), Part.BLADE)

    add(basket(), Part.BASKET)

    const tail = cone(detail)
    tail.rotateX(-Math.PI / 2) // points backwards
    add(tail, Part.TAIL)

    // tail fluke and back fin, in the plane of symmetry
    add(sheet([[0, 0, 0], [0, 0.9, -0.95], [0, 0.12, -0.55], [0, -0.7, -0.85]]), Part.FIN, 0, [0, 0, -1])
    add(sheet([[0, 0, 0.45], [0, 0.75, -0.35], [0, 0.3, -0.45], [0, 0, -0.45]]), Part.FIN, 0, [0, 1, 0])

    for (let i = 0; i < detail.leaves; i++) {
        const [base, turn] = onBack(i, detail.leaves, 0.85)
        const blade = sheet([[0, 0, 0], [-0.3, 0.5, 0.1], [0, 1, 0.3], [0.3, 0.5, 0.1]])
        blade.applyQuaternion(turn)
        add(blade, Part.LEAF, i, base)
    }
    for (let i = 0; i < detail.spikes; i++) {
        const [base, turn] = onBack(i, detail.spikes, 1)
        const spike = new THREE.ConeGeometry(1, 1, 4, 1, true)
        spike.translate(0, 0.45, 0)
        spike.applyQuaternion(turn)
        add(spike, Part.SPIKE, i, base)
    }

    const loose = new THREE.BufferGeometry()
    loose.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    loose.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
    loose.setAttribute('aPart', new THREE.Float32BufferAttribute(parts, 1))
    loose.setAttribute('aSide', new THREE.Float32BufferAttribute(sides, 1))
    loose.setAttribute('aBase', new THREE.Float32BufferAttribute(bases, 3))

    // faces share their corners, so the GPU poses each one only once
    const merged = mergeVertices(loose), geometry = new THREE.InstancedBufferGeometry()
    geometry.setIndex(merged.index)
    for (const name in merged.attributes) geometry.setAttribute(name, merged.attributes[name])
    return geometry
}

/** The things that can be held, about one unit long and standing on the origin. */
export function stone(): THREE.BufferGeometry {
    const geometry = new THREE.IcosahedronGeometry(0.3, 0), position = geometry.getAttribute('position')
    for (let v = 0; v < position.count; v++) {
        const x = position.getX(v), y = position.getY(v), z = position.getZ(v)
        // the same bump for every copy of a corner
        const bump = 1 + 0.22 * Math.sin(x * 23 + y * 41 + z * 17)
        position.setXYZ(v, x * bump * 1.15, y * bump * 0.8 + 0.2, z * bump)
    }
    geometry.computeVertexNormals()
    return geometry
}

/** Open at the top, and wider there. */
export function basket(): THREE.BufferGeometry {
    return new THREE.LatheGeometry([[0, 0.02], [0.26, 0], [0.38, 0.5], [0.33, 0.5], [0.24, 0.08], [0, 0.08]].map(([x, y]) => new THREE.Vector2(x, y)), 8)
}

/** A round pot with a neck. */
export function pot(): THREE.BufferGeometry {
    const profile = [[0, 0], [0.16, 0], [0.27, 0.16], [0.25, 0.32], [0.13, 0.42], [0.18, 0.5]]
    return new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 9)
}

export function stick(sides = 5): THREE.BufferGeometry {
    const trunk = new THREE.CylinderGeometry(0.03, 0.05, 1, sides, 1).translate(0, 0.5, 0)
    const twig = new THREE.CylinderGeometry(0.015, 0.025, 0.28, 3, 1).translate(0, 0.14, 0).rotateZ(-0.8).translate(0.02, 0.6, 0)
    return merge([trunk, twig])
}

/** The head of an axe, at the top of a stick. */
export function blade(): THREE.BufferGeometry {
    const geometry = new THREE.CylinderGeometry(0.2, 0.2, 0.05, 3, 1)
    return geometry.rotateX(Math.PI / 2).rotateZ(Math.PI / 2).scale(1, 1.1, 1).translate(0.1, 0.85, 0)
}

export function axe(): THREE.BufferGeometry {
    return merge([stick(4), blade()])
}

export function bone(): THREE.BufferGeometry {
    const parts: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(0.055, 0.055, 0.7, 6, 1).translate(0, 0.45, 0)]
    for (const y of [0.1, 0.82]) for (const x of [-0.065, 0.065]) parts.push(new THREE.IcosahedronGeometry(0.095, 1).translate(x, y, 0))
    return merge(parts)
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
    return mergeGeometries(parts.map((part) => part.index ? part.toNonIndexed() : part))
}

/** Rounded cone from the origin up to y = 1, one unit wide at the foot. */
function cone({ sides, rings }: Detail): THREE.BufferGeometry {
    const profile = Array.from({ length: rings + 1 }, (_, i) => {
        const t = i / rings
        return new THREE.Vector2(rings === 1 ? 1 - t : Math.sqrt(1 - t) * (1 - 0.25 * t), t)
    })
    return new THREE.LatheGeometry(profile, sides)
}

/** A plain rounded leg from the hip at the origin down to y = -1. */
function leg({ sides, rings }: Detail): THREE.BufferGeometry {
    const outline = rings === 1 ? [[-1, 0.9], [0, 1.2]] : [[-1, 0], [-1, 0.75], [-0.88, 0.95], [0.1, 1.2]]
    return new THREE.LatheGeometry(outline.map(([y, r]) => new THREE.Vector2(r, y)), sides)
}

/** A flat piece from four corners, seen from both sides. */
function sheet(corners: number[][]): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 1, 2, 0, 2, 3].flatMap((c) => corners[c]), 3))
    geometry.computeVertexNormals()
    return geometry
}

/** Spreads things evenly over the back: where they grow on the unit ball, and which way they lean. */
function onBack(i: number, count: number, spread: number): [number[], THREE.Quaternion] {
    const angle = i * 2.39996, reach = Math.sqrt((i + 0.4) / count) * spread
    const base = new THREE.Vector3(Math.sin(angle) * reach * 0.85, 0, Math.cos(angle) * reach * 0.8 - 0.12)
    base.y = Math.sqrt(Math.max(0, 1 - base.x ** 2 - base.z ** 2)) * 0.96
    const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), base.clone().normalize())
    return [base.toArray(), turn]
}
