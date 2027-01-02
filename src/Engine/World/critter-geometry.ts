import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { band, corner, inOrder, open, ring, round, triangles } from './skin.ts'
import type { Corner, Skin, Vec } from './skin.ts'

/**
 * Bones of the body. The vertex shader poses each one according to the critter's traits, and mixes them where they meet.
 * LEG is the first of four (left hind, right hind, left front, right front), EAR and HORN are pairs.
 * Everything from BASKET on is a thing of its own, and not part of the skin.
 */
export const Bone = {
    BODY: 0, HEAD: 1, LEG: 2, TAIL: 6, EAR: 7, HORN: 9, FLUKE: 11, FIN: 12, LEAF: 13, SPIKE: 14,
    BASKET: 20, STONE: 21, STICK: 22, BONE: 23, BLADE: 26,
} as const

/** How finely everything is built. */
interface Detail {
    /** Corners around the body: an even number. */
    around: number
    /** How many times the coarse shape is rounded off. */
    rounds: number
    leaves: number
    spikes: number
}

export const NEAR: Detail = { around: 6, rounds: 1, leaves: 5, spikes: 6 }
export const FAR: Detail = { around: 4, rounds: 0, leaves: 3, spikes: 0 }

/**
 * The body as one closed skin: a tube from the tail to the nose, with the legs, ears, horns and fins pulled out of it.
 * Those a critter does not have shrink into the skin. All of them look along +z with +y up.
 */
export function createSkin(detail: Detail): Skin {
    const skin: Skin = { corners: [], faces: [] }
    const { around } = detail, fine = detail.rounds > 0, step = Math.PI * 2 / around
    // rounding pulls corners in, the more the fewer there are
    const puff = fine ? 1.18 : 1.08, square = fine ? 1.55 : 1.3
    const angles = Array.from({ length: around }, (_, i) => -Math.PI / 2 + i * step)
    /** Around a point in the plane of symmetry. `tilt` turns the top of the ring backwards. */
    const hoop = (bone: number, z: number, radius: number, tilt = 0, y = 0, width = 1) => ring(skin, bone, angles.map((a): Vec => {
        const r = radius * puff
        return [Math.cos(a) * r * width, y + Math.sin(a) * r * Math.cos(tilt), z - Math.sin(a) * r * Math.sin(tilt)]
    }))

    const { BODY, HEAD, LEG, TAIL, EAR, HORN, FLUKE } = Bone
    // two tips and a notch between them
    const fork = angles.map((a): Vec => [Math.cos(a) * 0.03, Math.sin(a) * 0.95, -0.35 - 0.7 * Math.sin(a) ** 2])
    const fluke = [ring(skin, FLUKE, fork), ...fine ? [hoop(FLUKE, -0.3, 0.32, 0, 0, 0.1)] : []]
    const tail = fine ? [hoop(TAIL, -0.9, 0.34), hoop(TAIL, -0.25, 0.95)] : [hoop(TAIL, -0.9, 0.3)]
    const body = [hoop(BODY, -0.86, 0.6), hoop(BODY, -0.22, 1), hoop(BODY, 0.24, 1), hoop(BODY, 0.63, 0.86, 0.3)]
    const head = [hoop(HEAD, -0.34, 0.84, 0.65, -0.26), hoop(HEAD, 0.08, 1, 0.1), hoop(HEAD, 0.88, 0.5)]
    const tube = [...fluke, ...tail, ...body, ...head], bands = tube.slice(1).map((to, i) => band(skin, tube[i], to))
    skin.faces.push([...tube[0]].reverse(), tube[tube.length - 1])

    const side = (x: number) => Math.abs(x) < 1e-6 ? 0 : Math.sign(x)
    /** Pulls something out of a face, through one loop of four corners after the other. */
    const pull = (face: number[], bone: number, loops: ((x: number, z: number) => Vec)[]) => {
        let from = open(skin, face)
        // which corner of the face is where, seen along what grows out of it
        const places = from.map((c) => [...skin.corners[c].values()][0].at)
        const middle = [0, 2].map((k) => places.reduce((sum, at) => sum + at[k], 0) / places.length)
        for (const loop of loops) {
            const to = ring(skin, bone, places.map((at) => loop(side(at[0] - middle[0]), side(at[2] - middle[1]))))
            band(skin, from, to)
            from = to
        }
        skin.faces.push(from)
    }
    /** The faces to the left and to the right that look down or up. */
    const low = [around - 1, 0], high = [around / 2, around / 2 - 1]
    const first = fluke.length + tail.length, hips = bands[first], shoulders = bands[first + body.length - 2], skull = bands[first + body.length]
    const ofLeg = (y: number, r: number) => (x: number, z: number): Vec => [x * r * square * 0.71, y, z * r * square * 0.71]
    for (const [pair, faces] of [hips.slice(), shoulders.slice()].entries()) {
        low.forEach((k, side) => pull(faces[k], LEG + pair * 2 + side, fine ? [ofLeg(-0.45, pair ? 1.1 : 1.25), ofLeg(-1.04, 1.4)] : [ofLeg(-1, 1)]))
    }
    const ears = skull.slice()
    high.forEach((k, side) => pull(ears[k], EAR + side, fine ? [ofLeg(0.04, 0.85), ofLeg(0.5, 0.95), ofLeg(1.04, 0.14)] : [ofLeg(1, 0.1)]))
    if (fine) {
        const brow = bands[first + body.length + 1].slice()
        high.forEach((k, side) => pull(brow[k], HORN + side, [ofLeg(0.05, 0.9), ofLeg(0.94, 0.14)]))
    }

    let out = skin
    for (let i = 0; i < detail.rounds; i++) out = round(out)
    raiseFin(out)
    for (let i = 0; i < detail.leaves; i++) sprout(out, Bone.LEAF, i, ...onBack(i, detail.leaves, 0.85), fine)
    for (let i = 0; i < detail.spikes; i++) sprout(out, Bone.SPIKE, i, ...onBack(i, detail.spikes, 1), fine)
    return out
}

/** The back fin is the ridge of the back itself, pulled up. */
function raiseFin(skin: Skin): void {
    for (const shares of skin.corners) {
        const at = shares.get(Bone.BODY)?.at
        if (!at || shares.size > 1 || Math.abs(at[0]) > 0.01 || at[1] < 0.5) continue
        // steep behind, and leaning back
        const height = Math.max(0, at[2] > 0 ? 1 - at[2] * 1.9 : 1 + at[2] * 3.4)
        if (height > 0) shares.set(Bone.FIN, { weight: 1, at: [0, height, -0.55 * height] })
    }
}

/** Lets a leaf or spike grow out of the face that is closest to a place on the back. */
function sprout(skin: Skin, bone: number, i: number, base: number[], turn: THREE.Quaternion, fine: boolean): void {
    const only = (c: number) => { const shares = skin.corners[c]; return shares.size === 1 ? shares.get(Bone.BODY) : undefined }
    let best: number[] | undefined, nearest = Infinity
    const middle = new THREE.Vector3(), at = new THREE.Vector3()
    for (const face of skin.faces) {
        if (face.length !== 4 || !face.every(only)) continue
        at.set(0, 0, 0)
        for (const c of face) at.add(new THREE.Vector3(...only(c)!.at))
        at.multiplyScalar(0.25)
        const distance = at.distanceTo(new THREE.Vector3(...base))
        if (distance < nearest) { nearest = distance; best = face; middle.copy(at) }
    }
    if (!best) return
    const root = open(skin, best), back = turn.clone().invert(), number = bone + i / 16
    const places = root.map((c) => new THREE.Vector3(...only(c)!.at))
    /** On the skin, plus something that only depends on the leaf. */
    const on = (x: number, y: number, z: number) => {
        const out = corner(Bone.BODY, middle.toArray())
        out.set(number, { weight: 1, at: new THREE.Vector3(x, y, z).applyQuaternion(turn).toArray() })
        return skin.corners.push(out) - 1
    }
    // a little inside of the face
    const foot = !fine ? root : ring(skin, Bone.BODY, places.map((place) => {
        const out = place.clone().sub(middle), far = out.length()
        return middle.clone().addScaledVector(out, Math.min(0.8, (bone === Bone.LEAF ? 0.1 : 0.32) / far)).toArray()
    }))
    if (fine) band(skin, root, foot)
    let from = foot
    if (fine && bone === Bone.LEAF) {
        const wide = places.map((place) => {
            const { x, z } = place.clone().sub(middle).applyQuaternion(back), angle = Math.atan2(z, x)
            return on(0.34 * Math.cos(angle), 0.5, 0.1 + 0.05 * Math.sin(angle))
        })
        band(skin, from, wide)
        from = wide
    }
    const tip = bone === Bone.LEAF ? on(0, 1, 0.3) : on(0, 1, 0)
    from.forEach((c, k) => skin.faces.push([c, from[(k + 1) % from.length], tip]))
}

/** Roughly how the shader poses an average critter. Only for the normals, and to know where the patterns go. */
const REST = { body: [0.68, 0.66, 0.95], head: [0.5225, 0.484, 0.55], neck: [0, 0.42, 0.94] } as const

function rest(bone: number, at: Vec, grown: number): THREE.Vector3 {
    const p = new THREE.Vector3(...at), { BODY, HEAD, LEG, TAIL, EAR, HORN, FLUKE, FIN } = Bone
    const scale = (x: number, y: number, z: number) => p.multiply(new THREE.Vector3(x, y, z))
    const turn = (x: number, z: number) => p.applyAxisAngle(new THREE.Vector3(1, 0, 0), x).applyAxisAngle(new THREE.Vector3(0, 0, 1), z)
    if (bone >= Bone.LEAF) return p.multiplyScalar(grown).multiply(bone < Bone.SPIKE ? new THREE.Vector3(0.6, 0.6, 0.6) : new THREE.Vector3(0.42, 0.42, 0.42))
    if (bone === BODY) return scale(...REST.body)
    if (bone === HEAD) return scale(...REST.head).add(new THREE.Vector3(...REST.neck))
    if (bone < TAIL) {
        const side = (bone - LEG) % 2 * 2 - 1, front = bone - LEG < 2 ? -1 : 1
        scale(0.15, 0.72, 0.15)
        turn(0, side * 0.12)
        return p.add(new THREE.Vector3(side * 0.42, -0.23, front * 0.475))
    }
    if (bone === TAIL || bone === FLUKE) {
        const t = bone === TAIL ? -at[2] : 1
        if (bone === TAIL) scale(0.17, 0.17, 0.82)
        else scale(grown * 0.85, grown * 0.85, grown * 0.85).add(new THREE.Vector3(0, 0, -0.82))
        return p.add(new THREE.Vector3(0, 0.6 * t * t - 0.07, -0.836))
    }
    if (bone === FIN) return p.multiplyScalar(0.75 * grown)
    const ear = bone < HORN, side = (bone - (ear ? EAR : HORN)) * 2 - 1
    if (ear) scale(0.17 * grown, 0.62 * grown, 0.08 * grown)
    else { p.z = p.z * 0.11 + p.y * p.y * 0.7; p.x *= 0.11; p.y *= 0.65; p.multiplyScalar(grown) }
    turn(ear ? -0.25 : 0.55, -side * (ear ? 0.45 : 0.45))
    return p.add(rest(HEAD, ear ? [0.5 * side, 0.72, -0.25] : [0.42 * side, 0.78, 0.15], 1))
}

/** What may be missing. The skin around it is smooth then. */
const isGrowth = (bone: number) => bone >= Bone.EAR && bone < Bone.BASKET

/** The skin for the GPU, together with the things it can hold or wear. */
export function createCritterGeometry(detail: Detail): THREE.InstancedBufferGeometry {
    const skin = createSkin(detail), { corners } = skin, index = triangles(skin.faces)
    const place = (from: Corner, grown: number) => {
        const sum = new THREE.Vector3()
        for (const [bone, { weight, at }] of from) sum.addScaledVector(rest(bone, at.map((v) => v / weight) as Vec, grown), weight)
        return sum
    }
    const full = corners.map((from) => place(from, 1)), bare = corners.map((from) => place(from, 0.001))
    const normals = smooth(full, index), plain = smooth(bare, index)

    const data = { position: [] as number[], normal: [] as number[], aBare: [] as number[], aFirst: [] as number[], aSecond: [] as number[], aTissue: [] as number[] }
    // which growth a corner belongs to, or stands next to
    const growth = corners.map((from) => [...from.keys()].find(isGrowth) ?? 0)
    for (const face of skin.faces) {
        const beside = face.map((c) => growth[c]).find((bone) => bone > 0)
        if (beside) for (const c of face) if (growth[c] === 0) growth[c] = -beside
    }
    corners.forEach((from, c) => {
        const shares = [...from].sort((a, b) => b[1].weight - a[1].weight).slice(0, 2)
        const added = shares.some(([bone]) => bone >= Bone.FIN), total = added ? 1 : shares.reduce((sum, [, { weight }]) => sum + weight, 0)
        data.position.push(...full[c].toArray())
        // leaves are thin, and lit as if they were flat
        const leaf = shares.find(([bone]) => bone >= Bone.LEAF && bone < Bone.SPIKE)
        const normal = leaf ? new THREE.Vector3(...leaf[1].at).cross(new THREE.Vector3(1, 0, 0)).normalize() : normals[c]
        data.normal.push(...normal.toArray())
        // graphics cards promise no more than 16 attributes, so how much each bone counts shares a number with the growth
        const counts = [0, 1].map((i) => shares[i] ? Math.round(shares[i][1].weight / total * 255) : 0)
        data.aBare.push(...plain[c].toArray(), Math.abs(growth[c]) + 32 * (counts[0] + 256 * counts[1]))
        for (const [i, name] of (['aFirst', 'aSecond'] as const).entries()) {
            const share = shares[i]
            data[name].push(...share ? share[1].at.map((v) => v / share[1].weight) : [0, 0, 0], share ? share[0] : 0)
        }
    })

    for (const from of corners) {
        const amount = (...bones: number[]) => bones.reduce((sum, bone) => sum + (from.get(bone)?.weight ?? 0), 0), { LEG, EAR, HORN, FLUKE } = Bone
        const sprouted = (kind: number) => [...from.keys()].some((bone) => Math.floor(bone) === kind) ? 1 : 0
        // a spike is bare from the foot up
        data.aTissue.push(amount(Bone.HEAD), amount(LEG, LEG + 1, LEG + 2, LEG + 3, EAR, EAR + 1, FLUKE), amount(HORN, HORN + 1) + 9 * sprouted(Bone.SPIKE), sprouted(Bone.LEAF))
    }

    const add = (source: THREE.BufferGeometry, bone: number) => {
        // faces share their corners, so the GPU poses each one only once
        for (const name of ['uv', 'uv1']) source.deleteAttribute(name)
        const geometry = mergeVertices(source), position = geometry.getAttribute('position'), normal = geometry.getAttribute('normal')
        const start = data.position.length / 3
        for (let v = 0; v < position.count; v++) {
            const at = [position.getX(v), position.getY(v), position.getZ(v)], up = [normal.getX(v), normal.getY(v), normal.getZ(v)]
            data.position.push(...at)
            data.normal.push(...up)
            data.aBare.push(...up, 32 * 255)
            data.aFirst.push(...at, bone)
            data.aSecond.push(0, 0, 0, 0)
            data.aTissue.push(0, 0, 0, 0)
        }
        for (const v of geometry.index!.array) index.push(start + v)
        geometry.dispose()
        source.dispose()
    }
    // whatever it holds in its right front paw: from far away little more than a shape in the right colour
    const near = detail.rounds > 0, rod = () => new THREE.CylinderGeometry(0.03, 0.05, 1, 3, 1, true).translate(0, 0.5, 0)
    add(near ? stone() : new THREE.OctahedronGeometry(0.3).translate(0, 0.2, 0), Bone.STONE)
    add(near ? stick(4) : rod(), Bone.STICK)
    add(near ? bone() : rod(), Bone.BONE)
    // copper is a blade on a stick, and lumps of coal and ore look like stones of another colour
    add(near ? blade() : new THREE.CircleGeometry(0.2, 3).translate(0.1, 0.85, 0), Bone.BLADE)
    add(near ? basket(6) : new THREE.ConeGeometry(0.38, 0.5, 4, 1, true).rotateX(Math.PI).translate(0, 0.25, 0), Bone.BASKET)

    const geometry = new THREE.InstancedBufferGeometry()
    geometry.setIndex(inOrder(index))
    for (const [name, values] of Object.entries(data)) {
        geometry.setAttribute(name, new THREE.Float32BufferAttribute(values, values.length / (data.position.length / 3)))
    }
    return geometry
}

/** Normals of a closed surface. Corners in the same place get the same one. */
function smooth(places: THREE.Vector3[], index: number[]): THREE.Vector3[] {
    const key = (p: THREE.Vector3) => p.toArray().map((v) => Math.round(v * 200)).join()
    const sums = new Map<string, THREE.Vector3>(), a = new THREE.Vector3(), b = new THREE.Vector3()
    for (let i = 0; i < index.length; i += 3) {
        const [p, q, r] = [places[index[i]], places[index[i + 1]], places[index[i + 2]]]
        const normal = a.subVectors(q, p).cross(b.subVectors(r, p)).clone()
        for (const corner of [p, q, r]) {
            const sum = sums.get(key(corner))
            if (sum) sum.add(normal)
            else sums.set(key(corner), normal.clone())
        }
    }
    return places.map((p) => sums.get(key(p))!.clone().normalize())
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
export function basket(sides = 8): THREE.BufferGeometry {
    return new THREE.LatheGeometry([[0, 0.02], [0.26, 0], [0.38, 0.5], [0.33, 0.5], [0.24, 0.08], [0, 0.08]].map(([x, y]) => new THREE.Vector2(x, y)), sides)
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
    const parts: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(0.055, 0.055, 0.7, 4, 1, true).translate(0, 0.45, 0)]
    for (const y of [0.1, 0.82]) for (const x of [-0.065, 0.065]) {
        const knob = new THREE.OctahedronGeometry(0.11)
        // round, although it has few faces
        knob.setAttribute('normal', knob.getAttribute('position').clone().applyMatrix4(new THREE.Matrix4().makeScale(9, 9, 9)))
        parts.push(knob.translate(x, y, 0))
    }
    return merge(parts)
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
    return mergeGeometries(parts.map((part) => part.index ? part.toNonIndexed() : part))
}

/** Spreads things evenly over the back: where they grow on the unit ball, and which way they lean. */
function onBack(i: number, count: number, spread: number): [number[], THREE.Quaternion] {
    const angle = i * 2.39996, reach = Math.sqrt((i + 0.4) / count) * spread
    const base = new THREE.Vector3(Math.sin(angle) * reach * 0.85, 0, Math.cos(angle) * reach * 0.8 - 0.12)
    base.y = Math.sqrt(Math.max(0, 1 - base.x ** 2 - base.z ** 2)) * 0.96
    const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), base.clone().normalize())
    return [base.toArray(), turn]
}
