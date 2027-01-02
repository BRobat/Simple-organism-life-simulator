import * as THREE from 'three'
import { PlantBit } from '../Simulation/body.ts'
import Crowd from './crowd.ts'
import { FAR, NEAR, createPlantGeometry } from './plant-geometry.ts'
import vertexShader from '../shaders/plant/vertex.glsl'
import fragmentShader from '../shaders/plant/fragment.glsl'
import shadowShader from '../shaders/critter/shadow.glsl'

const ATTRIBUTES = ['aPlace', 'aColor', 'aForm', 'aWays', 'aLook']
const MAX_DETAILED = 1200

/** Draws all plants. They grow slowly, so their snapshots come only a few times per second. */
export default class Plants {
    private material: THREE.ShaderMaterial
    private crowd: Crowd
    /** Where the record of the selected plant starts, or -1. */
    private selected = -1

    constructor(scene: THREE.Scene, capacity: number, radius: number) {
        this.material = new THREE.ShaderMaterial({
            vertexShader, fragmentShader,
            side: THREE.DoubleSide, // leaves are flat
            lights: true, // for the shadows on them
            uniforms: {
                ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights),
                uEye: { value: new THREE.Vector3() },
                uTime: { value: 0 },
                uSunDirection: { value: new THREE.Vector3(1, 0, 0) },
            },
        })
        const { uTime, uEye } = this.material.uniforms
        this.crowd = new Crowd(scene, {
            attributes: ATTRIBUTES, place: 0, size: (records, o) => Math.max(records[o + 3], records[o + 8] * 0.5),
            near: createPlantGeometry(NEAR), far: createPlantGeometry(FAR),
            capacity, maxDetailed: MAX_DETAILED, material: this.material, radius,
            shadowMaterial: new THREE.ShaderMaterial({
                vertexShader, fragmentShader: shadowShader, side: THREE.DoubleSide,
                defines: { SHADOW_PASS: '' },
                uniforms: { uTime, uEye },
            }),
        })
    }

    setSnapshot(records: Float32Array, count: number): void {
        this.crowd.setRecords(records, count)
        this.selected = -1
        for (let o = 0; o < count * this.crowd.stride; o += this.crowd.stride) {
            if (records[o + 7] & PlantBit.SELECTED) { this.selected = o; break }
        }
    }

    selectedAt(): THREE.Vector3 | undefined {
        return this.selected < 0 ? undefined : new THREE.Vector3().fromArray(this.crowd.records, this.selected)
    }

    update(sunDirection: THREE.Vector3, camera: THREE.Vector3): void {
        const { uTime, uSunDirection, uEye } = this.material.uniforms
        uTime.value = performance.now() / 1000 % 1000
        uSunDirection.value.copy(sunDirection)
        uEye.value.copy(camera)
        this.crowd.update(camera)
    }

    dispose(): void {
        this.crowd.dispose()
    }
}
