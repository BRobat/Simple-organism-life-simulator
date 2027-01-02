import * as THREE from 'three'
import { band, inOrder, open, triangles } from './skin.ts'

/** What grows out of the stem. The vertex shader decides from the traits which of them a plant has, and how big they are. */
export const PlantPart = { STEM: 0, BLADE: 1, ARM: 2, THORN: 3, FRUIT: 4 } as const

interface Detail {
    /** Corners around the stem. An even number, as every other one is the tip of a petal or tooth. Also how many leaves there are. */
    around: number
    /** Rings of the stem below the leaves, and of the crown above them. */
    stem: number
    crown: number
    /** Pieces along a leaf. */
    joints: number
    arms: number
    thorns: number
    fruit: number
}

export const NEAR: Detail = { around: 10, stem: 4, crown: 7, joints: 3, arms: 2, thorns: 8, fruit: 5 }
export const FAR: Detail = { around: 6, stem: 2, crown: 4, joints: 1, arms: 0, thorns: 0, fruit: 2 }

/** Steps of the crown that the shader has outlines for, see vertex.glsl. */
const STEPS = 6

interface Corner {
    part: number
    /** Where on the stem it is or hangs: the angle, 0 to 1 along the stem, and then 0 to STEPS up the crown or -1. */
    tube: [number, number, number]
    /** Its place on the part, and for the stem itself whether it is a tip. */
    at: [number, number, number]
    /** Which one of its kind, 0 to 1. */
    number: number
}

export interface PlantSkin { corners: Corner[], faces: number[][] }

/**
 * Every plant is one closed skin: a tube from the root to the top, whose outline makes it a trunk with a crown, a cactus or
 * a mushroom. Leaves, arms, thorns and fruit are pulled out of it, and shrink back into it where a plant has none.
 */
export function createPlantSkin(detail: Detail): PlantSkin {
    const skin: PlantSkin = { corners: [], faces: [] }, { corners } = skin, { around } = detail, turn = Math.PI * 2 / around
    const add = (part: number, tube: Corner['tube'], at: Corner['at'], number = 0) => corners.push({ part, tube, at, number }) - 1
    // upwards, and against the clock when seen from above
    const ring = (along: number, step: number) => Array.from({ length: around }, (_, i) => add(0, [-i * turn, along, step], [i % 2, 0, 0]))

    const stem = Array.from({ length: detail.stem }, (_, i) => ring(i / (detail.stem - 1) * 0.94, -1))
    const crown = Array.from({ length: detail.crown - 1 }, (_, i) => ring(1, i * STEPS / (detail.crown - 1)))
    const tube = [...stem, ...crown], bands = tube.slice(1).map((to, i) => band(skin, tube[i], to))
    skin.faces.push([...tube[0]].reverse())
    const top = add(0, [0, 1, STEPS], [0, 0, 0]), last = tube[tube.length - 1]
    last.forEach((c, i) => skin.faces.push([c, last[(i + 1) % around], top]))

    /** The middle of a face, on the stem. */
    const middle = (face: number[]): Corner['tube'] => {
        const at = face.map((c) => corners[c].tube), low = at[0], high = at[2]
        return [low[0] - turn / 2, (low[1] + high[1]) / 2, high[2] < 0 ? -1 : low[2] < 0 ? 0 : (low[2] + high[2]) / 2]
    }
    /** Pulls a part out of a face through loops of four corners: below, to the right, above and to the left, as seen from outside. */
    const pull = (face: number[], part: number, number: number, loops: Corner['at'][][], tip?: Corner['at']) => {
        const tube = middle(face)
        let from = open(skin, face)
        for (const loop of loops) {
            const to = loop.map((at) => add(part, tube, at, number))
            band(skin, from, to)
            from = to
        }
        if (!tip) { skin.faces.push(from); return }
        const end = add(part, tube, tip, number)
        from.forEach((c, i) => skin.faces.push([c, from[(i + 1) % from.length], end]))
    }
    /** Four corners as seen from outside, in the order of those of a face: below left, below right, above right, above left. */
    const square = (r: number, y: number): Corner['at'][] => [[-r, y, -r], [r, y, -r], [r, y, r], [-r, y, r]]

    const diamond = (r: number, y: number): Corner['at'][] => [[0, y, -r], [r, y, 0], [0, y, r], [-r, y, 0]]

    // leaves grow between the stem and the crown: flat, and widest in the middle
    bands[detail.stem - 1].slice().forEach((face, i) => {
        const wide = Array.from({ length: detail.joints }, (_, k) => k / detail.joints).map((t): Corner['at'][] => {
            const width = detail.joints === 1 ? 0.28 : 0.25 * Math.sin(Math.PI * (0.12 + t * 0.88)) ** 0.7
            return [[-width, t, -0.02], [width, t, -0.02], [width * 0.3, t, 0.04], [-width * 0.3, t, 0.04]]
        })
        pull(face, PlantPart.BLADE, i * 0.618 % 1, wide, [0, 1, 0])
    })
    const taken = new Set<number[]>()
    /** A face that nothing grows from yet, close to a height and an angle. */
    const free = (rows: number[][][], at: number, angle: number) => {
        const row = rows[Math.min(rows.length - 1, Math.floor(at * rows.length))], first = Math.floor(angle * around)
        for (let i = 0; i < around; i++) {
            const face = row[(first + i) % around]
            if (!taken.has(face)) { taken.add(face); return face }
        }
        return undefined
    }
    for (let i = 0; i < detail.arms; i++) {
        const face = free([bands[Math.floor((detail.stem - 1) / 2)]], 0, i / 2 + 0.05)
        if (face) pull(face, PlantPart.ARM, i / detail.arms, [0.25, 0.55, 0.9].map((t) => square(1, t)), [0, 1, 0])
    }
    const stemRows = bands.slice(0, detail.stem - 1).map((row) => row.slice()), crownRows = bands.slice(detail.stem).map((row) => row.slice())
    const upright = [...stemRows, ...crownRows.slice(1, 3)]
    for (let i = 0; i < detail.thorns; i++) {
        const face = free(upright, (i + 0.5) / detail.thorns, i * 0.382 % 1)
        if (face) pull(face, PlantPart.THORN, i / detail.thorns, [square(0.5, 0)], [0, 1, 0])
    }
    for (let i = 0; i < detail.fruit; i++) {
        const face = free(crownRows.length > 2 ? crownRows.slice(1, -1) : crownRows, 1 - (i + 0.5) / detail.fruit, i * 0.618 % 1)
        if (face) pull(face, PlantPart.FRUIT, i / detail.fruit, detail.crown > 4 ? [square(0.3, 0.05), square(0.6, 0.55), diamond(0.85, 1.15)] : [diamond(0.9, 0.9)], [0, 1.75, 0])
    }
    return skin
}

export function createPlantGeometry(detail: Detail): THREE.InstancedBufferGeometry {
    const { corners, faces } = createPlantSkin(detail), geometry = new THREE.InstancedBufferGeometry()
    geometry.setIndex(inOrder(triangles(faces)))
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(corners.flatMap(({ at }) => at), 3))
    geometry.setAttribute('aTube', new THREE.Float32BufferAttribute(corners.flatMap(({ tube }) => tube), 3))
    geometry.setAttribute('aPart', new THREE.Float32BufferAttribute(corners.flatMap(({ part, number }) => [part, number]), 2))
    return geometry
}
