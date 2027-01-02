/**
 * Closed meshes that are modelled as a coarse cage and then rounded off.
 *
 * Every corner hangs on one or more bones, with its place in the space of each. Rounding mixes those of its neighbours,
 * so the surface runs on from one part into the next, and bends there when the bones move.
 */

export type Vec = [number, number, number]

/** How much of a bone is in a corner, and where, times that weight. */
interface Share {
    weight: number
    at: Vec
}

export type Corner = Map<number, Share>

/** Corners are shared, and every edge belongs to exactly two faces: one piece without holes. */
export interface Skin {
    corners: Corner[]
    /** Any number of corners each, counter-clockwise from outside. */
    faces: number[][]
}

export function corner(bone: number, at: Vec): Corner {
    return new Map([[bone, { weight: 1, at }]])
}

function mix(corners: Corner[], weights: number[]): Corner {
    const out: Corner = new Map()
    corners.forEach((from, i) => {
        for (const [bone, { weight, at }] of from) {
            const w = weights[i], to = out.get(bone)
            if (!to) out.set(bone, { weight: weight * w, at: [at[0] * w, at[1] * w, at[2] * w] })
            else {
                to.weight += weight * w
                for (let k = 0; k < 3; k++) to.at[k] += at[k] * w
            }
        }
    })
    return out
}

const average = (corners: Corner[]) => mix(corners, corners.map(() => 1 / corners.length))
const edgeKey = (a: number, b: number) => a < b ? a * 65536 + b : b * 65536 + a

/** One step of Catmull and Clark: four times the faces, and rounder. */
export function round({ corners, faces }: Skin): Skin {
    const out: Corner[] = corners.slice(), rounded: number[][] = []
    const centres = faces.map((face) => average(face.map((c) => corners[c])))
    const centreOf = centres.map((centre) => out.push(centre) - 1)

    const edges = new Map<number, { ends: [number, number], faces: number[], middle: number }>()
    const facesAt: number[][] = corners.map(() => []), edgesAt: number[][] = corners.map(() => [])
    faces.forEach((face, f) => face.forEach((a, i) => {
        const b = face[(i + 1) % face.length], key = edgeKey(a, b), edge = edges.get(key)
        facesAt[a].push(f)
        if (edge) { edge.faces.push(f); return }
        edges.set(key, { ends: [a, b], faces: [f], middle: -1 })
        edgesAt[a].push(key)
        edgesAt[b].push(key)
    }))
    for (const edge of edges.values()) {
        edge.middle = out.push(average([...edge.ends.map((c) => corners[c]), ...edge.faces.map((f) => centres[f])])) - 1
    }
    corners.forEach((from, c) => {
        const n = facesAt[c].length
        if (n === 0) return
        const around = average(facesAt[c].map((f) => centres[f]))
        const along = average(edgesAt[c].map((key) => average(edges.get(key)!.ends.map((end) => corners[end]))))
        out[c] = mix([around, along, from], [1 / n, 2 / n, (n - 3) / n])
    })
    faces.forEach((face, f) => face.forEach((c, i) => {
        const before = face[(i + face.length - 1) % face.length], after = face[(i + 1) % face.length]
        rounded.push([c, edges.get(edgeKey(c, after))!.middle, centreOf[f], edges.get(edgeKey(before, c))!.middle])
    }))
    return { corners: out, faces: rounded }
}

/** Joins two loops of equally many corners with a band of faces, which are returned. */
export function band(skin: Pick<Skin, 'faces'>, from: number[], to: number[]): number[][] {
    const faces = from.map((a, i) => {
        const next = (i + 1) % from.length
        return [a, from[next], to[next], to[i]]
    })
    skin.faces.push(...faces)
    return faces
}

export function ring(skin: Skin, bone: number, places: Vec[]): number[] {
    return places.map((at) => skin.corners.push(corner(bone, at)) - 1)
}

/** Takes a face out, for something to grow from the hole. */
export function open(skin: Pick<Skin, 'faces'>, face: number[]): number[] {
    skin.faces.splice(skin.faces.indexOf(face), 1)
    return face
}

export function triangles(faces: number[][]): number[] {
    return faces.flatMap((face) => face.slice(2).flatMap((c, i) => [face[0], face[i + 1], c]))
}

/** Sorts triangles so that those which share corners follow each other, and the GPU can reuse what it just worked out. */
export function inOrder(index: number[], remembered = 14): number[] {
    const count = index.length / 3, out: number[] = [], recent: number[] = []
    const left = new Set(Array.from({ length: count }, (_, t) => t)), around = new Map<number, Set<number>>()
    index.forEach((c, i) => {
        if (!around.has(c)) around.set(c, new Set())
        around.get(c)!.add(Math.floor(i / 3))
    })
    while (left.size > 0) {
        let best = -1, most = -Infinity
        for (const near of recent) for (const t of around.get(near)!) {
            const corners = [0, 1, 2].map((k) => index[t * 3 + k])
            // as many known corners as possible, and rather those that are almost done with
            const score = corners.reduce((sum, c) => sum + (recent.includes(c) ? 10 : 0) - around.get(c)!.size, 0)
            if (score > most) { most = score; best = t }
        }
        if (best < 0) best = left.values().next().value!
        left.delete(best)
        for (let k = 0; k < 3; k++) {
            const c = index[best * 3 + k]
            out.push(c)
            around.get(c)!.delete(best)
            if (!recent.includes(c) && recent.push(c) > remembered) recent.shift()
        }
    }
    return out
}
