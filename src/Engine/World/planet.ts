import * as THREE from 'three'
import { faceDirection } from '../Simulation/terrain.ts'
import type { TerrainData } from '../Simulation/terrain.ts'
import type { VolcanoState } from '../Simulation/volcano.ts'

import atmosphereVertexShader from '../shaders/atmosphere/vertex.glsl'
import atmosphereFragmentShader from '../shaders/atmosphere/fragment.glsl'

const SAND = new THREE.Color('#c9b27a')
const SOIL = new THREE.Color('#8a6a45')
const ROCK = new THREE.Color('#6d6a68')
const SNOW = new THREE.Color('#f2f6fa')
const ABYSS = new THREE.Color('#0c1c30')

const clamp = THREE.MathUtils.clamp
const smoothstep = THREE.MathUtils.smoothstep

/** Terrain, sea and atmosphere, built from the simulation's heightmap. */
export default class Planet {
    group = new THREE.Group()
    private terrain: TerrainData
    private geometry: THREE.BufferGeometry
    private resolution: number
    private ash = { value: new THREE.Vector4(0, 1, 0, 0) }
    private atmosphereMaterial: THREE.ShaderMaterial

    constructor(scene: THREE.Scene, terrain: TerrainData) {
        this.terrain = terrain
        this.resolution = terrain.resolution
        this.geometry = this.createGeometry(terrain)
        this.group.add(new THREE.Mesh(this.geometry, this.createGroundMaterial()))

        const tint = new THREE.Color(Math.random() / 12, Math.random() / 4 + 0.1, Math.random() / 4 + 0.25)
        this.group.add(new THREE.Mesh(
            new THREE.IcosahedronGeometry(terrain.radius, 40),
            new THREE.MeshStandardMaterial({
                color: tint.clone().multiplyScalar(1.6), transparent: true, opacity: 0.62, roughness: 0.3, metalness: 0.1,
            }),
        ))

        this.atmosphereMaterial = new THREE.ShaderMaterial({
            vertexShader: atmosphereVertexShader,
            fragmentShader: atmosphereFragmentShader,
            side: THREE.BackSide,
            transparent: true,
            depthWrite: false,
            uniforms: {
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
        geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3), 3))
        geometry.setAttribute('aVegetation', new THREE.BufferAttribute(new Uint8Array(count), 1, true))
        geometry.setAttribute('aHeat', new THREE.BufferAttribute(new Uint8Array(count), 1, true))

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

        geometry.setIndex(new THREE.BufferAttribute(index, 1))
        return geometry
    }

    /** Position and ground color of one vertex, from the heights around it. */
    private shapeVertex(geometry: THREE.BufferGeometry, face: number, a: number, b: number, v: number): void {
        const { heights, radius, resolution: n } = this.terrain, side = n + 1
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

    /** Applies a changed heightmap. Only touches what has moved. */
    setHeights(heights: Float32Array): void {
        const n = this.resolution, old = this.terrain.heights
        this.terrain = { ...this.terrain, heights }
        for (let v = 0; v < heights.length; v++) {
            if (heights[v] === old[v]) continue
            const side = n + 1, inFace = v % (side * side)
            this.shapeVertex(this.geometry, Math.floor(v / (side * side)), inFace % side, Math.floor(inFace / side), v)
        }
        this.geometry.getAttribute('position').needsUpdate = true
        this.geometry.getAttribute('color').needsUpdate = true
    }

    private createGroundMaterial(): THREE.Material {
        const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })
        // plants are mixed over the ground color, so an update only uploads one byte per vertex
        material.onBeforeCompile = (shader) => {
            shader.uniforms.uAsh = this.ash
            shader.vertexShader = shader.vertexShader
                .replace('void main() {', 'attribute float aVegetation;\nattribute float aHeat;\nvarying float vHeat;\nuniform vec4 uAsh;\nvoid main() {')
                .replace('#include <color_vertex>', `#include <color_vertex>
                    vec3 plants = mix(vec3(0.16, 0.3, 0.05), vec3(0.03, 0.17, 0.03), aVegetation);
                    vColor.rgb = mix(vColor.rgb, plants, smoothstep(0.03, 0.55, aVegetation));
                    // fresh lava leaves black rock, and ash hangs over the land around
                    vHeat = aHeat;
                    vColor.rgb = mix(vColor.rgb, vec3(0.025, 0.02, 0.02), smoothstep(0.02, 0.3, aHeat));
                    vColor.rgb *= 1.0 - 0.4 * uAsh.w * smoothstep(0.2, 0.9, dot(normalize(position), uAsh.xyz));`)
            shader.fragmentShader = shader.fragmentShader
                .replace('void main() {', 'varying float vHeat;\nvoid main() {')
                .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
                    totalEmissiveRadiance += mix(vec3(0.4, 0.012, 0.0), vec3(0.85, 0.13, 0.01), vHeat) * smoothstep(0.25, 0.9, vHeat);`)
        }
        return material
    }

    /** What covers the ground, per cell: plants and lava. */
    setCover(vegetation: Uint8Array, heat: Uint8Array): void {
        this.spread(vegetation, 'aVegetation')
        this.spread(heat, 'aHeat')
    }

    /** Spreads values per cell to the vertices around. */
    private spread(cells: Uint8Array, name: string): void {
        const attribute = this.geometry.getAttribute(name) as THREE.BufferAttribute
        const n = this.resolution, out = attribute.array
        let v = 0
        for (let face = 0; face < 6; face++) {
            const base = face * n * n
            for (let b = 0; b <= n; b++) {
                const up = base + Math.min(b, n - 1) * n, down = base + Math.max(b - 1, 0) * n
                for (let a = 0; a <= n; a++, v++) {
                    const right = Math.min(a, n - 1), left = Math.max(a - 1, 0)
                    out[v] = (cells[up + right] + cells[up + left] + cells[down + right] + cells[down + left]) >> 2
                }
            }
        }
        attribute.needsUpdate = true
    }

    update(sunDirection: THREE.Vector3, volcano?: VolcanoState): void {
        if (volcano) this.ash.value.set(...volcano.direction, volcano.ash)
        else this.ash.value.w = 0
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
