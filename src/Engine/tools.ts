import * as THREE from 'three'
import type Engine from './engine.ts'
import type { Release } from './Simulation/genes.ts'
import type { Brush } from './Simulation/terrain.ts'
import { BLAST } from './Simulation/disasters.ts'
import Cursor from './World/cursor.ts'

export type Tool = 'look' | 'spawn' | 'volcano' | 'meteorite' | Brush

/** Time between two dabs of a brush. */
const DAB_MS = 33

/** Turns the pointer into clicks on critters, releases, disasters and brush strokes. */
export default class Tools {
    tool: Tool = 'look'
    /** Radius in world units. */
    size = 1.5
    /** 0 to 1. */
    strength = 0.5
    /** Who the spawn tool releases, and how many at once. */
    release: Release = 'mixed'
    count = 20

    private engine: Engine
    private cursor: Cursor
    private pointer = new THREE.Vector2()
    private pressed = new THREE.Vector2()
    private inside = false
    private down = false
    private sinceDab = 0
    /** Height the level brush pulls towards: that of the ground where the stroke began. */
    private target = 0

    constructor(engine: Engine) {
        this.engine = engine
        this.cursor = new Cursor(engine.scene)
        const { canvas } = engine
        canvas.addEventListener('pointerdown', (event) => {
            this.pressed.set(event.clientX, event.clientY)
            this.track(event)
            // a second finger is there to move the camera
            this.down = event.isPrimary && event.button === 0
            this.sinceDab = DAB_MS
            const place = this.down && this.isBrush ? this.place() : undefined
            if (place) this.target = engine.world.planet!.map.heightAt(place.x, place.y, place.z)
        })
        canvas.addEventListener('pointermove', (event) => { if (event.isPrimary) this.track(event) })
        for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, () => { this.down = false })
        canvas.addEventListener('pointerleave', () => { this.inside = false })
        canvas.addEventListener('click', (event) => {
            // a press that moves is the camera being dragged, not a click
            if (Math.hypot(event.clientX - this.pressed.x, event.clientY - this.pressed.y) < 5) this.click(event)
        })
    }

    get isBrush(): boolean {
        return this.tool !== 'look' && this.tool !== 'spawn' && this.tool !== 'volcano' && this.tool !== 'meteorite'
    }

    use(tool: Tool): void {
        this.tool = tool
        this.down = false
        // brushes need the left button or one finger, so the camera moves to the right button or two fingers
        const { controls } = this.engine.camera
        controls.mouseButtons.LEFT = this.isBrush ? null : THREE.MOUSE.ROTATE
        controls.mouseButtons.RIGHT = THREE.MOUSE.ROTATE
        controls.touches.ONE = this.isBrush ? null : THREE.TOUCH.ROTATE
        controls.touches.TWO = THREE.TOUCH.DOLLY_ROTATE
    }

    private track(event: PointerEvent | MouseEvent): void {
        const { width, height } = this.engine.sizes
        this.pointer.set(event.clientX / width * 2 - 1, -event.clientY / height * 2 + 1)
        this.inside = true
    }

    private ray(): THREE.Ray {
        const raycaster = new THREE.Raycaster()
        raycaster.setFromCamera(this.pointer, this.engine.camera.instance)
        return raycaster.ray
    }

    /** Direction from the planet's centre to the ground under the pointer. */
    private place(): THREE.Vector3 | undefined {
        return this.engine.world.planet?.hit(this.ray())
    }

    private click(event: MouseEvent): void {
        this.track(event)
        if (this.tool === 'look') return this.engine.world.select(this.ray())
        const place = this.isBrush ? undefined : this.place()
        if (!place) return
        if (this.tool === 'spawn') this.engine.world.release(this.release, place, this.size, this.count)
        else if (this.tool === 'volcano' || this.tool === 'meteorite') this.engine.world.disaster(this.tool, place, this.size)
    }

    /** Called once per rendered frame, with the time since the last one in milliseconds. */
    update(delta: number): void {
        const { world } = this.engine
        const place = this.tool !== 'look' && this.inside ? this.place() : undefined
        if (!place || !world.planet) return this.cursor.hide()

        const danger = this.tool === 'volcano' || this.tool === 'meteorite'
        const reach = this.tool === 'meteorite' ? this.size * BLAST : this.size
        this.cursor.show(world.planet.map, place, reach, danger ? '#ff7a45' : '#2ee6e6')

        this.sinceDab += delta
        if (!this.down || !this.isBrush || this.sinceDab < DAB_MS) return
        const seconds = Math.min(0.1, this.sinceDab / 1000)
        this.sinceDab = 0
        const amount = this.tool === 'raise' || this.tool === 'lower'
            ? seconds * (0.1 + 1.4 * this.strength ** 2)
            : 1 - Math.exp(-seconds * (0.5 + 9 * this.strength))
        world.sculpt(this.tool as Brush, place, this.size, amount, this.target)
    }
}
