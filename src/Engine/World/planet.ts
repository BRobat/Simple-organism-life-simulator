import * as THREE from 'three'
import { Heightmap, faceDirection } from '../Simulation/terrain.ts'
import type { TerrainData } from '../Simulation/terrain.ts'
import { groundNormal } from './ground-normal.ts'
import type { DisasterState } from '../Simulation/disasters.ts'

import atmosphereVertexShader from '../shaders/atmosphere/vertex.glsl'
import atmosphereFragmentShader from '../shaders/atmosphere/fragment.glsl'

const SAND = new THREE.Color('#c9b27a')
const SOIL = new THREE.Color('#8a6a45')
const ROCK = new THREE.Color('#6d6a68')
const SNOW = new THREE.Color('#f2f6fa')
const ABYSS = new THREE.Color('#0c1c30')

/** Ash clouds drawn at once. */
const CLOUDS = 4

const clamp = THREE.MathUtils.clamp
const smoothstep = THREE.MathUtils.smoothstep

/** Terrain, sea and atmosphere, built from the simulation's heightmap. */
export default class Planet {
    group = new THREE.Group()
    readonly map: Heightmap
    private geometry: THREE.BufferGeometry
    private resolution: number
    private ash = { value: Array.from({ length: CLOUDS }, () => new THREE.Vector4(0, 1, 0, 0)) }
    private atmosphereMaterial: THREE.ShaderMaterial

    constructor(scene: THREE.Scene, terrain: TerrainData) {
        this.map = new Heightmap(terrain)
        this.resolution = terrain.resolution
        this.geometry = this.createGeometry(terrain)
        const ground = new THREE.Mesh(this.geometry, this.createGroundMaterial())
        ground.castShadow = ground.receiveShadow = true
        this.group.add(ground)

        const tint = new THREE.Color(Math.random() / 12, Math.random() / 4 + 0.1, Math.random() / 4 + 0.25)
        const sea = new THREE.Mesh(
            new THREE.IcosahedronGeometry(terrain.radius, 40),
            new THREE.MeshStandardMaterial({
                color: tint.clone().multiplyScalar(1.6), transparent: true, opacity: 0.62, roughness: 0.3, metalness: 0.1,
            }),
        )
        sea.receiveShadow = true
        this.group.add(sea)

        this.atmosphereMaterial = new THREE.ShaderMaterial({
            vertexShader: atmosphereVertexShader,
            fragmentShader: atmosphereFragmentShader,
            side: THREE.BackSide,
            transparent: true,
            depthWrite: false,
            uniforms: {
                uSmog: new THREE.Uniform(0),
                uSunDirection: new THREE.Uniform(new THREE.Vector3(1, 0, 0)),
                uAtmosphereTwilightColor: new THREE.Uniform(new THREE.Color(tint.r, tint.g + 0.4, tint.b + 0.4)),
                uAtmosphereDayColor: new THREE.Uniform(new THREE.Color(tint.r, tint.g, tint.b + 0.3)),
            },
        })
        this.group.add(new THREE.Mesh(new THREE.IcosahedronGeometry(terrain.radius * 1.16, 24), this.atmosphereMaterial))

        scene.add(this.group)
    }

    private createGeometry(terrain: TerrainData): THREE.BufferGeometry {
        const n = terrain.resolution, side = n + 1, count = 6 * side * side
        const index = new Uint32Array(6 * n * n * 6)
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3))
        geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(count * 3), 3))
        geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3), 3))
        geometry.setAttribute('aSoil', new THREE.BufferAttribute(new Uint8Array(count), 1, true))
        geometry.setAttribute('aMoisture', new THREE.BufferAttribute(new Uint8Array(count), 1, true))
        geometry.setAttribute('aHeat', new THREE.BufferAttribute(new Uint8Array(count), 1, true))

        geometry.setAttribute('aFilth', new THREE.BufferAttribute(new Uint8Array(count), 1, true))
        geometry.setAttribute('aVeins', new THREE.BufferAttribute(new Uint8Array(count * 2), 2, true))

        let v = 0, k = 0
        for (let face = 0; face < 6; face++) {
            for (let b = 0; b <= n; b++) {
                for (let a = 0; a <= n; a++, v++) {
                    this.shapeVertex(geometry, face, a, b, v)
                    if (a < n && b < n) {
                        // same diagonal as Terrain.heightAt; odd faces are mirrored, so they wind the other way
                        const p = v, q = v + 1, s = v + side, t = v + side + 1
                        index.set(face & 1 ? [p, s, q, q, s, t] : [p, q, s, q, t, s], k)
                        k += 6
                    }
                }
            }
        }

        for (v = 0; v < count; v++) this.shadeVertex(geometry, v)

        geometry.setIndex(new THREE.BufferAttribute(index, 1))
        return geometry
    }

    /** Position and ground color of one vertex, from the heights around it. */
    private shapeVertex(geometry: THREE.BufferGeometry, face: number, a: number, b: number, v: number): void {
        const { heights, radius, resolution: n } = this.map, side = n + 1
        const direction = [0, 0, 0], color = new THREE.Color()
        faceDirection(face, 2 * a / n - 1, 2 * b / n - 1, direction)
        const h = heights[v], r = radius + h
        ;(geometry.getAttribute('position') as THREE.BufferAttribute).setXYZ(v, direction[0] * r, direction[1] * r, direction[2] * r)

        const dh = heights[a < n ? v + 1 : v - 1] - h
        const dv = heights[b < n ? v + side : v - side] - h
        const slope = Math.sqrt(dh * dh + dv * dv) / (radius * Math.PI / 2 / n)
        const relief = Math.sqrt(radius / 12)
        if (h < 0) {
            color.copy(SAND).lerp(ABYSS, clamp(-h / relief / 0.8, 0, 1))
        } else {
            color.copy(SAND).lerp(SOIL, smoothstep(h / relief, 0.01, 0.06)).lerp(ROCK, smoothstep(slope, 0.5, 1))
            const cold = smoothstep(Math.abs(direction[1]), 0.8, 1) + smoothstep(h / relief, 0.75, 1.1)
            color.lerp(SNOW, clamp(cold, 0, 1) * (1 - 0.6 * smoothstep(slope, 0.9, 1.6)))
        }
        ;(geometry.getAttribute('color') as THREE.BufferAttribute).setXYZ(v, color.r, color.g, color.b)
    }

    /** Which way the ground faces around one vertex, so that light changes smoothly from one triangle to the next. */
    private shadeVertex(geometry: THREE.BufferGeometry, v: number): void {
        const normal = groundNormal(this.map, v)
        ;(geometry.getAttribute('normal') as THREE.BufferAttribute).setXYZ(v, normal[0], normal[1], normal[2])
    }

    /** Applies a changed heightmap. Only touches what has moved. */
    setHeights(heights: Float32Array): void {
        const n = this.resolution, old = this.map.heights
        this.map.heights = heights
        let atEdge = false
        const side = n + 1, moved: number[] = []
        for (let v = 0; v < heights.length; v++) {
            if (heights[v] === old[v]) continue
            const inFace = v % (side * side), a = inFace % side, b = Math.floor(inFace / side)
            this.shapeVertex(this.geometry, Math.floor(v / (side * side)), a, b, v)
            moved.push(v)
            if (Math.min(a, b) < 2 || Math.max(a, b) > n - 2) atEdge = true
        }
        if (moved.length === 0) return
        // the neighbours lean another way too, and at an edge some of those belong to another face of the cube
        const leaning = new Set<number>()
        for (const v of moved) {
            for (const near of [v, v - 1, v + 1, v - side, v + side]) if (near >= 0 && near < heights.length) leaning.add(near)
        }
        if (atEdge) {
            for (let v = 0; v < heights.length; v++) {
                const inFace = v % (side * side), a = inFace % side, b = Math.floor(inFace / side)
                if (a === 0 || b === 0 || a === n || b === n) leaning.add(v)
            }
        }
        for (const v of leaning) this.shadeVertex(this.geometry, v)
        const normals = this.geometry.getAttribute('normal') as THREE.BufferAttribute
        if (atEdge) normals.addUpdateRange(0, heights.length * 3)
        else for (const [from, to] of stretches(moved, side)) normals.addUpdateRange(from * 3, (Math.min(heights.length, to + 1) - from) * 3)
        normals.needsUpdate = true
        for (const name of ['position', 'color']) {
            const attribute = this.geometry.getAttribute(name) as THREE.BufferAttribute
            for (const [from, to] of stretches(moved, 0)) attribute.addUpdateRange(from * 3, (to - from + 1) * 3)
            attribute.needsUpdate = true
        }
    }

    /** Direction, of length 1, to where a ray meets the ground or the sea. */
    hit(ray: THREE.Ray): THREE.Vector3 | undefined {
        const { map } = this, point = new THREE.Vector3()
        const above = (t: number) => {
            ray.at(t, point)
            return point.length() - map.radius - Math.max(0, map.heightAt(point.x, point.y, point.z))
        }
        // walk along the ray, and close in once it has gone under
        const middle = -ray.origin.dot(ray.direction)
        const step = map.radius / 150
        for (let t = Math.max(0, middle - map.radius * 1.5); t < middle + map.radius * 0.5; t += step) {
            if (above(t) > 0) continue
            let high = t - step, low = t
            for (let i = 0; i < 8; i++) {
                const half = (high + low) / 2
                if (above(half) > 0) high = half
                else low = half
            }
            return point.normalize()
        }
        return undefined
    }

    private createGroundMaterial(): THREE.Material {
        const material = new THREE.MeshLambertMaterial({
            vertexColors: true,
            shadowSide: THREE.DoubleSide, // with only the far sides, light leaks through at the edges
        })
        // the state of the soil is mixed over the ground color, so an update only uploads a few bytes per vertex
        material.onBeforeCompile = (shader) => {
            shader.uniforms.uAsh = this.ash
            shader.uniforms.uSea = { value: this.map.radius }
            shader.vertexShader = shader.vertexShader
                .replace('void main() {', `attribute float aSoil;\nattribute float aMoisture;\nattribute float aHeat;\nattribute vec2 aVeins;\nattribute float aFilth;\nvarying float vHeat;\nuniform float uSea;\nuniform vec4 uAsh[${CLOUDS}];\nvoid main() {`)
                .replace('#include <color_vertex>', `#include <color_vertex>
                    // land without rain is a desert, and rich soil is dark. Snow and bare rock stay as they are
                    float above = smoothstep(0.02, 0.07, length(position) - uSea);
                    float earth = above * (1.0 - smoothstep(0.25, 0.6, vColor.b));
                    vColor.rgb = mix(vColor.rgb, vec3(0.62, 0.42, 0.2), earth * 0.75 * (1.0 - smoothstep(0.15, 0.6, aMoisture)));
                    vColor.rgb *= mix(1.0, mix(1.15, 0.5, smoothstep(0.1, 0.95, aSoil)), earth * smoothstep(0.1, 0.6, aMoisture));
                    // filth is a greasy brown on land, and makes the shallows murky
                    float dirt = 0.5 + 0.5 * sin(position.x * 17.0 - position.z * 13.0) * sin(position.y * 19.0 + position.z * 11.0);
                    vColor.rgb = mix(vColor.rgb, vec3(0.2, 0.17, 0.04), smoothstep(0.15, 0.9, aFilth) * mix(0.45, 0.85, dirt) * mix(0.35, 1.0, above));
                    // coal and green copper ore show through in patches
                    float speck = 0.5 + 0.5 * sin(position.x * 23.0 + position.y * 31.0) * sin(position.z * 27.0 - position.y * 19.0);
                    vColor.rgb = mix(vColor.rgb, vec3(0.03, 0.03, 0.035), above * smoothstep(0.1, 0.8, aVeins.x) * mix(0.5, 0.95, speck));
                    vColor.rgb = mix(vColor.rgb, vec3(0.03, 0.15, 0.08), above * smoothstep(0.1, 0.8, aVeins.y) * mix(0.45, 0.9, 1.0 - speck));
                    // fresh lava leaves black rock, and ash hangs over the land around
                    vHeat = aHeat;
                    vColor.rgb = mix(vColor.rgb, vec3(0.025, 0.02, 0.02), smoothstep(0.02, 0.3, aHeat));
                    float ash = 0.0;
                    for (int i = 0; i < ${CLOUDS}; i++) ash = max(ash, uAsh[i].w * smoothstep(0.2, 0.9, dot(normalize(position), uAsh[i].xyz)));
                    vColor.rgb *= 1.0 - 0.4 * ash;`)
            shader.fragmentShader = shader.fragmentShader
                .replace('void main() {', 'varying float vHeat;\nvoid main() {')
                .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
                    totalEmissiveRadiance += mix(vec3(0.4, 0.012, 0.0), vec3(0.85, 0.13, 0.01), vHeat) * smoothstep(0.25, 0.9, vHeat);`)
        }
        return material
    }

    /** What the ground is like, per cell: how rich, how damp, how hot, what lies below, and how dirty. */
    setGround(soil: Uint8Array, moisture: Uint8Array, heat: Uint8Array, veins: Uint8Array, filth: Uint8Array): void {
        this.spread(filth, 'aFilth')
        this.spread(veins.map((both) => (both >> 4) * 17), 'aVeins', 0)
        this.spread(veins.map((both) => (both & 15) * 17), 'aVeins', 1)
        this.spread(soil, 'aSoil')
        this.spread(moisture, 'aMoisture')
        this.spread(heat, 'aHeat')
    }

    /** Spreads values per cell to the vertices around. */
    private spread(cells: Uint8Array, name: string, part = 0): void {
        const attribute = this.geometry.getAttribute(name) as THREE.BufferAttribute
        const n = this.resolution, out = attribute.array, size = attribute.itemSize
        let v = 0
        for (let face = 0; face < 6; face++) {
            const base = face * n * n
            for (let b = 0; b <= n; b++) {
                const up = base + Math.min(b, n - 1) * n, down = base + Math.max(b - 1, 0) * n
                for (let a = 0; a <= n; a++, v++) {
                    const right = Math.min(a, n - 1), left = Math.max(a - 1, 0)
                    out[v * size + part] = (cells[up + right] + cells[up + left] + cells[down + right] + cells[down + left]) >> 2
                }
            }
        }
        attribute.needsUpdate = true
    }

    update(sunDirection: THREE.Vector3, disasters: DisasterState[], smog: number): void {
        this.atmosphereMaterial.uniforms['uSmog'].value = smog
        const thickest = [...disasters].sort((a, b) => b.ash - a.ash)
        this.ash.value.forEach((cloud, i) => {
            const disaster = thickest[i]
            if (disaster) cloud.set(...disaster.direction, disaster.ash)
            else cloud.w = 0
        })
        this.atmosphereMaterial.uniforms['uSunDirection'].value.copy(sunDirection)
    }

    dispose(): void {
        this.group.removeFromParent()
        this.group.children.forEach((child) => {
            const mesh = child as THREE.Mesh
            mesh.geometry.dispose()
            ;(mesh.material as THREE.Material).dispose()
        })
    }
}

/** Splits sorted vertex numbers into the few stretches that have to go to the graphics card, each `margin` wider at both ends. */
function stretches(vertices: number[], margin: number): [number, number][] {
    const out: [number, number][] = []
    for (const v of vertices) {
        const last = out[out.length - 1]
        if (last && v - margin - last[1] < 4000) last[1] = v + margin
        else out.push([Math.max(0, v - margin), v + margin])
    }
    return out
}
