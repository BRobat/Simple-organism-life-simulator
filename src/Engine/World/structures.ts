import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { DENS, HOUSES, Machine, MAX_POTS, MAX_STONE, MAX_WOOD, STRUCTURE_STRIDE } from '../Simulation/structures.ts'
import type { House } from '../Simulation/structures.ts'
import { pot, stick, stone } from './critter-geometry.ts'

const POLES = MAX_WOOD
/** Clouds of smoke above each engine. */
const PUFFS = 6
/** Radius of the ring of stones. */
const RING: Record<House, number> = { tent: 0.27, fort: 0.36, longhouse: 0.42, granary: 0.27, earthHouse: 0.32, nest: 0.2, burrow: 0.2 }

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
    nest: [],
    burrow: [],
}

/** The huts critters build: poles leaning together with leaves over them, a ring of stones, the food in store, a hearth and machines. */
export default class Huts {
    private poles: THREE.InstancedMesh
    /** Walls and roofs, by kind of house. */
    private covers: THREE.InstancedMesh[]
    private stones: THREE.InstancedMesh
    private food: THREE.InstancedMesh
    private pots: THREE.InstancedMesh
    private logs: THREE.InstancedMesh
    private flames: THREE.InstancedMesh
    private glow: THREE.InstancedMesh
    /** Mills with their sails, and engines with their wheels and smoke. */
    private towers: THREE.InstancedMesh
    private sails: THREE.InstancedMesh
    private engines: THREE.InstancedMesh
    private wheels: THREE.InstancedMesh
    private smoke: THREE.InstancedMesh
    private time = { value: 0 }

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
        this.food = mesh(new THREE.IcosahedronGeometry(0.045, 1), '#b8443a', room)
        this.pots = mesh(pot().scale(0.12, 0.12, 0.12), '#b5623a', room * MAX_POTS)
        this.logs = mesh(hearth(), '#ffffff', room, true)
        this.flames = mesh(flame(), '#ffffff', room)
        this.glow = mesh(new THREE.CircleGeometry(0.55, 16).rotateX(-Math.PI / 2).translate(0, 0.03, 0), '#ffffff', room)
        this.flames.material = this.burning(false)
        this.glow.material = this.burning(true)
        this.towers = mesh(tower(), '#ffffff', room, true)
        this.sails = mesh(sails(), '#ffffff', room, true)
        this.engines = mesh(engine(), '#ffffff', room, true)
        this.wheels = mesh(wheel(), '#ffffff', room, true)
        this.smoke = mesh(new THREE.IcosahedronGeometry(1, 1), '#4a4643', room * PUFFS)
        this.turning(this.sails, 1.3)
        this.turning(this.wheels, 5)
        this.rising(this.smoke)
        this.smoke.castShadow = false
        this.flames.castShadow = this.glow.castShadow = false
    }

    /** Turns around the z axis, so that no matrix has to be sent for it. Those that stand still are scaled to a negative x. */
    private turning(mesh: THREE.InstancedMesh, pace: number): void {
        ;(mesh.material as THREE.Material).onBeforeCompile = (shader) => {
            shader.uniforms.uTime = this.time
            shader.vertexShader = shader.vertexShader.replace('void main() {', 'uniform float uTime;\nvoid main() {')
                .replace('#include <begin_vertex>', `#include <begin_vertex>
                    float running = step(0.0, determinant(mat3(instanceMatrix)));
                    float angle = instanceMatrix[3].x * 9.0 + running * uTime * ${pace.toFixed(1)};
                    transformed.xy = mat2(cos(angle), sin(angle), -sin(angle), cos(angle)) * transformed.xy;`)
        }
    }

    /** Puffs climb from the chimney, grow and thin out. Each one is somewhere else on its way. */
    private rising(mesh: THREE.InstancedMesh): void {
        const material = mesh.material as THREE.MeshLambertMaterial
        material.transparent = true
        material.opacity = 0.75
        material.depthWrite = false
        material.onBeforeCompile = (shader) => {
            shader.uniforms.uTime = this.time
            shader.vertexShader = shader.vertexShader.replace('void main() {', 'uniform float uTime;\nvoid main() {')
                .replace('#include <begin_vertex>', `
                    float way = fract(uTime * 0.16 + float(gl_InstanceID % ${PUFFS}) / ${PUFFS.toFixed(1)});
                    vec3 transformed = position * (0.03 + 0.11 * way) * smoothstep(0.0, 0.1, way) * smoothstep(1.0, 0.6, way);
                    transformed += vec3(0.25 * way * way + 0.03 * sin(uTime + way * 9.0), 0.75 * way, 0.0);`)
        }
    }

    /** Fire gives its own light, and flickers. The glow is what it throws on the ground around. */
    private burning(glow: boolean): THREE.Material {
        return new THREE.ShaderMaterial({
            uniforms: { uTime: this.time },
            transparent: glow, depthWrite: !glow, blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending,
            polygonOffset: glow, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
            vertexShader: `
                uniform float uTime;
                varying vec3 vLocal;
                varying float vFlicker;
                void main() {
                    vLocal = position;
                    float own = dot(instanceMatrix[3].xyz, vec3(13.0, 7.0, 9.0));
                    vFlicker = 0.85 + 0.15 * sin(uTime * 11.0 + own) * sin(uTime * 7.3 + own * 2.0);
                    vec3 p = position;
                    ${glow ? '' : 'p.y *= vFlicker + 0.25 * sin(uTime * 9.0 + own + p.x * 40.0);\n p.x += p.y * 0.25 * sin(uTime * 6.0 + own);'}
                    gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(p, 1.0);
                }`,
            fragmentShader: `
                varying vec3 vLocal;
                varying float vFlicker;
                void main() {
                    ${glow
                        ? 'float near = max(0.0, 1.0 - length(vLocal.xz) / 0.55);\n gl_FragColor = vec4(vec3(1.0, 0.42, 0.1) * near * near * 0.7 * vFlicker, 1.0);'
                        : 'gl_FragColor = vec4(mix(vec3(1.0, 0.8, 0.25), vec3(0.95, 0.25, 0.04), smoothstep(0.02, 0.15, vLocal.y)), 1.0);'}
                }`,
        })
    }

    /** Called once per frame, with the time in seconds. */
    update(time: number): void {
        this.time.value = time
    }

    set(structures: Float32Array): void {
        const up = new THREE.Vector3(), y = new THREE.Vector3(0, 1, 0), base = new THREE.Matrix4(), part = new THREE.Matrix4()
        const place = new THREE.Vector3(), turn = new THREE.Quaternion(), spin = new THREE.Quaternion(), size = new THREE.Vector3(1, 1, 1)
        const offset = new THREE.Vector3(), euler = new THREE.Euler()
        let poles = 0, stones = 0, pots = 0, food = 0, hearths = 0, fires = 0, mills = 0, engines = 0, puffs = 0
        const covers = HOUSES.map(() => 0)
        const put = (mesh: THREE.InstancedMesh, k: number, at: THREE.Vector3, rotation: THREE.Euler, scale: number) =>
            mesh.setMatrixAt(k, part.compose(at, turn.setFromEuler(rotation), size.setScalar(scale)).premultiply(base))

        for (let o = 0; o < structures.length; o += STRUCTURE_STRIDE) {
            const wood = structures[o + 3], rocks = Math.min(MAX_STONE, Math.round(structures[o + 4])), full = structures[o + 5], own = structures[o + 6]
            const kind = structures[o + 7], house = HOUSES[kind], ring = RING[house]
            place.fromArray(structures, o)
            up.copy(place).normalize()
            turn.setFromUnitVectors(y, up).multiply(spin.setFromAxisAngle(y, own * Math.PI * 2))
            base.compose(place, turn, size.setScalar(1))

            for (let k = 0; k < Math.min(FRAMES[house].length, Math.ceil(wood)); k++) {
                const [px, py, pz, lean, angle, length] = FRAMES[house][k]
                put(this.poles, poles++, offset.set(px, py, pz), euler.set(lean, angle, 0, 'YXZ'), length)
            }
            // the roof goes on when there is something to put it on
            const roof = kind >= DENS ? 1 : Math.max(0, Math.min(1, (wood - 2) / 2))
            if (roof > 0) put(this.covers[kind], covers[kind]++, offset.set(0, 0, 0), euler.set(0, 0, 0), roof)
            for (let k = 0; k < rocks; k++) {
                const angle = (k + 0.5) / MAX_STONE * Math.PI * 2
                put(this.stones, stones++, offset.set(Math.sin(angle) * (house === 'longhouse' ? 0.3 : ring), -0.01, Math.cos(angle) * ring), euler.set(0, k * 2.4, 0), 0.85 + 0.3 * (k * 0.618 % 1))
            }
            const fuel = structures[o + 8]
            if (fuel > 0.02) {
                offset.set(-0.1, 0, ring + 0.17)
                put(this.logs, hearths++, offset, euler.set(0, 0, 0), 0.8 + 0.4 * (fuel % 1))
                if (fuel >= 1) {
                    put(this.flames, fires, offset, euler, 0.8 + 0.5 * (fuel % 1))
                    put(this.glow, fires++, offset, euler, 1)
                }
            }
            const machine = Math.floor(structures[o + 9]), runs = structures[o + 9] > machine
            if (machine !== Machine.NONE) {
                const still = euler.set(0, 0, 0), side = -ring - 0.16
                // a mirrored one does not turn, see turning()
                const spin = (mesh: THREE.InstancedMesh, k: number, x: number, y: number, z: number) => {
                    offset.set(x, y, z)
                    mesh.setMatrixAt(k, part.compose(offset, turn.setFromEuler(still), size.set(runs ? 1 : -1, 1, 1)).premultiply(base))
                }
                if (machine === Machine.MILL) {
                    put(this.towers, mills, offset.set(0, 0, side), still, 1)
                    spin(this.sails, mills++, 0, 0.62, side + 0.13)
                } else {
                    put(this.engines, engines, offset.set(0, 0, side), still, 1)
                    spin(this.wheels, engines++, -0.02, 0.13, side + 0.12)
                    if (runs) for (let k = 0; k < PUFFS; k++) put(this.smoke, puffs++, offset.set(0.12, 0.5, side), still, 1)
                }
            }
            for (let k = 0; k < structures[o + 10]; k++) put(this.pots, pots++, offset.set(0.2 + 0.07 * (k % 2), 0, ring - 0.04 - 0.07 * (k >> 1)), euler.set(0, k, 0), 0.85 + 0.1 * (k % 3))
            if (full > 0.03) put(this.food, food++, offset.set(0.13, 0.03, ring), euler.set(0, 0, 0), 0.5 + full)
        }
        for (const [mesh, count] of [[this.poles, poles], ...this.covers.map((mesh, k) => [mesh, covers[k]] as const), [this.stones, stones], [this.food, food], [this.pots, pots], [this.logs, hearths], [this.flames, fires], [this.glow, fires],
            [this.towers, mills], [this.sails, mills], [this.engines, engines], [this.wheels, engines], [this.smoke, puffs]] as const) {
            mesh.count = count
            mesh.instanceMatrix.clearUpdateRanges()
            mesh.instanceMatrix.addUpdateRange(0, count * 16)
            mesh.instanceMatrix.needsUpdate = true
        }
    }

    dispose(): void {
        for (const mesh of [this.poles, ...this.covers, this.stones, this.food, this.pots, this.logs, this.flames, this.glow, this.towers, this.sails, this.engines, this.wheels, this.smoke]) {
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
    if (house === 'nest') {
        // a ring of twigs laid any way, around something soft
        const parts = [paint(new THREE.CircleGeometry(0.13, 10).rotateX(-Math.PI / 2).translate(0, 0.02, 0), '#b59a5a')];
        for (let k = 0; k < 22; k++) {
            const angle = k / 22 * Math.PI * 2, high = 0.02 + 0.022 * (k % 3)
            parts.push(paint(new THREE.CylinderGeometry(0.009, 0.012, 0.17, 4).rotateZ(Math.PI / 2 + 0.25 * Math.sin(k * 2.4)).translate(0, high, 0.145 + 0.012 * (k % 2)).rotateY(angle), k % 4 ? '#7a5733' : '#9c7a48'))
        }
        return mergeGeometries(parts)
    }
    if (house === 'burrow') return mergeGeometries([
        // the earth that came out of it, and the way in
        paint(new THREE.SphereGeometry(0.2, 9, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.5, 0.9), '#6e4f31'),
        paint(new THREE.SphereGeometry(0.1, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.3, 0.3, 0.9).translate(0.07, 0, 0.2), '#80603d'),
        paint(new THREE.CircleGeometry(0.075, 10).scale(1, 0.85, 1).rotateX(-0.55).translate(0, 0.062, 0.158), '#120c07'),
    ])
    return mergeGeometries([
        paint(new THREE.SphereGeometry(0.27, 12, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.75, 1), '#5f7a3a'),
        paint(new THREE.CylinderGeometry(0.09, 0.09, 0.12, 8, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2).scale(1, 1.5, 1).translate(0, 0, 0.21), '#6b4c2e'),
        paint(new THREE.CircleGeometry(0.07, 8, 0, Math.PI).scale(1, 1.5, 1).translate(0, 0, 0.275), dark),
    ])
}

/** A mill without its sails, which look along z. */
function tower(): THREE.BufferGeometry {
    return mergeGeometries([
        paint(new THREE.CylinderGeometry(0.075, 0.12, 0.56, 8).translate(0, 0.28, 0), '#cfc4ad'),
        paint(new THREE.ConeGeometry(0.1, 0.14, 8).translate(0, 0.63, 0), '#8a4b2f'),
        paint(new THREE.CylinderGeometry(0.012, 0.012, 0.14, 5).rotateX(Math.PI / 2).translate(0, 0.62, 0.07), '#4a3220'),
        paint(new THREE.CircleGeometry(0.035, 6).scale(1, 1.6, 1).translate(0, 0.05, 0.122), '#1d140c'),
    ])
}

function sails(): THREE.BufferGeometry {
    return mergeGeometries([0, 1, 2, 3].flatMap((k) => [
        paint(new THREE.BoxGeometry(0.012, 0.32, 0.01).translate(0, 0.16, 0).rotateZ(k * Math.PI / 2), '#4a3220'),
        paint(new THREE.PlaneGeometry(0.075, 0.23).translate(0.042, 0.19, 0).rotateZ(k * Math.PI / 2), '#efe6cf'),
    ]))
}

/** Engine house of bricks, with a copper boiler and a chimney. */
function engine(): THREE.BufferGeometry {
    return mergeGeometries([
        paint(new THREE.BoxGeometry(0.34, 0.2, 0.2).translate(0, 0.1, 0), '#7c3f30'),
        paint(new THREE.CylinderGeometry(0.1, 0.1, 0.33, 10, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).translate(0, 0.2, 0), '#b86a3c'),
        paint(new THREE.CylinderGeometry(0.03, 0.045, 0.32, 7).translate(0.12, 0.34, 0), '#5a2f26'),
        paint(new THREE.CylinderGeometry(0.038, 0.038, 0.03, 7).translate(0.12, 0.5, 0), '#2e2421'),
    ])
}

function wheel(): THREE.BufferGeometry {
    return mergeGeometries([
        paint(new THREE.TorusGeometry(0.09, 0.012, 5, 14), '#33302f'),
        ...[0, 1, 2].map((k) => paint(new THREE.BoxGeometry(0.18, 0.012, 0.012).rotateZ(k * Math.PI / 3), '#33302f')),
    ])
}

/** Stones in a ring, and wood in the middle. */
function hearth(): THREE.BufferGeometry {
    const parts: THREE.BufferGeometry[] = []
    for (let k = 0; k < 6; k++) {
        const angle = k / 6 * Math.PI * 2
        parts.push(paint(new THREE.IcosahedronGeometry(0.022, 0).translate(Math.sin(angle) * 0.075, 0.01, Math.cos(angle) * 0.075), '#77757a'))
    }
    for (let k = 0; k < 3; k++) parts.push(paint(new THREE.CylinderGeometry(0.01, 0.013, 0.12, 4).rotateX(1.2).translate(0, 0.025, 0).rotateY(k * 2.1), '#3a2516'))
    return mergeGeometries(parts)
}

function flame(): THREE.BufferGeometry {
    return mergeGeometries([[0, 0, 0.17], [0.03, 0.015, 0.11], [-0.03, 0.01, 0.12], [0, -0.032, 0.09]].map(([x, z, tall]) =>
        new THREE.ConeGeometry(tall * 0.22, tall, 5).translate(x, tall / 2 + 0.01, z)))
}

/** Gives all of a part one colour, so that parts of different colours fit into one mesh. */
function paint(geometry: THREE.BufferGeometry, color: string): THREE.BufferGeometry {
    const out = geometry.index ? geometry.toNonIndexed() : geometry, { r, g, b } = new THREE.Color(color)
    const colors = new Float32Array(out.getAttribute('position').count * 3)
    for (let k = 0; k < colors.length; k += 3) colors.set([r, g, b], k)
    return out.setAttribute('color', new THREE.BufferAttribute(colors, 3))
}
