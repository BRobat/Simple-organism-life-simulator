import * as THREE from 'three'
import { PLANT_STRIDE, PlantBit, writeBody, writePlant } from '../Simulation/body.ts'
import type { Bodies } from '../Simulation/body.ts'
import { G, SAFE_LAND, express } from '../Simulation/genes.ts'
import type { TraitName, Traits } from '../Simulation/genes.ts'
import { STRIDE, StateBit, plantKind } from '../Simulation/snapshot.ts'
import type { PlantKind } from '../Simulation/snapshot.ts'
import Critters from './critters.ts'
import Plants from './plants.ts'

/** It stands on top of a little planet of its own, since the shaders need to know which way is up. */
const GROUND = 10
/** What the preview has in place of a uid, for the details that differ from one to the next. */
const UID = 5

/** Shows one full-grown critter, made from any genes, in a canvas of its own. Drag to turn it. */
export default class Preview {
    traits!: Traits
    /** What kind of plant it is, if it is one. */
    plant?: PlantKind
    private renderer: THREE.WebGLRenderer
    private scene = new THREE.Scene()
    private camera = new THREE.PerspectiveCamera(30, 1, 0.01, 50)
    private critters: Critters
    private plants: Plants
    private floor: THREE.Mesh
    private sun = new THREE.Vector3(0.6, 0.75, 0.5).normalize()
    private angle = 0.7
    private dragging = false
    private distance = 1
    private middle = 0

    constructor(canvas: HTMLCanvasElement) {
        this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true })
        this.renderer.toneMapping = THREE.CineonToneMapping
        this.renderer.toneMappingExposure = 1.75
        this.critters = new Critters(this.scene, 1, 1, GROUND)
        this.plants = new Plants(this.scene, 1, GROUND)
        this.floor = new THREE.Mesh(new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#2a1d12' }))
        this.floor.position.y = GROUND
        this.scene.add(this.floor)

        canvas.addEventListener('pointerdown', (event) => { this.dragging = true; canvas.setPointerCapture(event.pointerId) })
        canvas.addEventListener('pointermove', (event) => { if (this.dragging) this.angle -= event.movementX * 0.012 })
        for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, () => { this.dragging = false })
    }

    /** `sign` is the colour painted on it, or -1. */
    show(genes: Float32Array, sign = -1): void {
        const traits = this.traits = express(genes)
        const inWater = traits.swim > SAFE_LAND ? 1 : 0, one = (value: number) => new Float32Array([value])
        const body: Bodies = {
            genes, traits: Object.fromEntries(Object.entries(traits).map(([name, value]) => [name, one(value)])) as Record<TraitName, Float32Array>,
            x: one(0), y: one(GROUND), z: one(0), growth: one(1), hp: one(traits.maxHp), energy: one(traits.maxEnergy * 0.7),
            ripe: one(traits.fruit), uid: new Int32Array([UID]), activity: new Uint8Array([1]), inWater: new Uint8Array([inWater]),
        }
        this.plant = traits.rooted ? plantKind(body, 0) : undefined

        let size: number
        if (traits.rooted) {
            const record = new Float32Array(PLANT_STRIDE)
            writePlant(body, 0, 0, record, 0)
            this.plants.setSnapshot(record, 1)
            this.critters.setSnapshot(new Float32Array(STRIDE), 0)
            size = Math.max(traits.tall + traits.radius * 1.4, traits.radius * 2.8)
            // seaweed hangs down from the surface
            this.middle = record[7] & PlantBit.WATER ? 0 : size * 0.45
            this.distance = 2.4 * size ** 0.7 * 1.4 ** 0.3
        } else {
            const record = new Float32Array(STRIDE)
            record.set([0, GROUND, 0, 0, 0, GROUND, 0, traits.radius, 0, 0, 1, 0])
            record.set(genes.subarray(genes.length - 3), 12)
            record[15] = inWater ? StateBit.WATER : 0
            writeBody(body, 0, record, 16)
            record[27] = 1
            record[28] = sign < 0 ? 0 : 1 + sign
            this.critters.setSnapshot(record, 1)
            this.plants.setSnapshot(new Float32Array(PLANT_STRIDE), 0)
            // fins and a tail make it longer
            size = traits.radius * (3 + 2 * traits.swim)
            // some sit up
            // and some have long legs or a long neck, as in the shader
            const extra = inWater ? 0 : 1.6 * genes[G.height] ** 1.4 + 1.7 * genes[G.fruit] ** 1.6 * (1 - 0.8 * traits.swim)
            this.middle = inWater ? 0 : traits.radius * (0.9 + 0.4 * traits.upright + 0.5 * extra)
            this.distance = 2.6 * size ** 0.6 * 0.375 ** 0.4 * (1 + 0.2 * extra)
        }
        this.floor.visible = !inWater
        this.floor.scale.setScalar(size * 0.75)
    }

    /** To be called once per frame while it can be seen, with the time since the last one in milliseconds. */
    update(delta: number): void {
        const { clientWidth: width, clientHeight: height } = this.renderer.domElement, { camera } = this
        const ratio = Math.min(2, window.devicePixelRatio)
        if (this.renderer.domElement.width !== Math.floor(width * ratio) || this.renderer.domElement.height !== Math.floor(height * ratio)) {
            this.renderer.setPixelRatio(ratio)
            this.renderer.setSize(width, height, false)
            camera.aspect = width / height
            camera.updateProjectionMatrix()
        }
        if (!this.dragging) this.angle += Math.min(100, delta) * 0.0004
        // narrow canvases need more distance
        const distance = this.distance / Math.min(1, camera.aspect)
        camera.position.set(Math.sin(this.angle) * 0.95, 0.32, Math.cos(this.angle) * 0.95).multiplyScalar(distance)
        camera.position.y += GROUND + this.middle
        camera.lookAt(0, GROUND + this.middle, 0)
        this.critters.update(this.sun, camera.position)
        this.plants.update(this.sun, camera.position)
        this.renderer.render(this.scene, camera)
    }
}
