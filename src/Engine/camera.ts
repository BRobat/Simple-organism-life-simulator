import * as THREE from 'three'
import Engine from './engine.ts'
import Rig from './rig.ts'

type Drag = 'move' | 'turn'

/** Pixels that make a full turn. */
const TURN_PIXELS = 1100
const KEYS: Record<string, [right: number, forward: number, turn: number]> = {
    ArrowLeft: [-1, 0, 0], ArrowRight: [1, 0, 0], ArrowUp: [0, 1, 0], ArrowDown: [0, -1, 0],
    KeyA: [-1, 0, 0], KeyD: [1, 0, 0], KeyW: [0, 1, 0], KeyS: [0, -1, 0],
    KeyQ: [0, 0, 1], KeyE: [0, 0, -1],
}

/** The camera, and the mouse, touch and keys that move it. */
export default class Camera {
    engine: Engine
    instance: THREE.PerspectiveCamera
    rig: Rig
    /** Slowly circles the planet, or the critter it follows. */
    orbiting = false
    /** Brushes need the left button, or one finger. */
    painting = false

    private pointers = new Map<number, { x: number, y: number, drag?: Drag }>()
    private keys = new Set<string>()
    private listeners = new AbortController()

    constructor() {
        this.engine = new Engine()
        const { sizes, scene } = this.engine
        this.instance = new THREE.PerspectiveCamera(35, sizes.width / sizes.height, 0.1, 1000)
        scene.add(this.instance)
        this.rig = new Rig(this.instance)
        this.listen()
    }

    /** Moves back far enough to see a planet of this radius. */
    frame(radius: number): void {
        this.rig.frame(radius)
    }

    private listen(): void {
        const { canvas } = this.engine, options = { signal: this.listeners.signal }
        canvas.addEventListener('contextmenu', (event) => event.preventDefault(), options)
        canvas.addEventListener('pointerdown', (event) => {
            canvas.setPointerCapture(event.pointerId)
            this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY, drag: this.dragOf(event) })
        }, options)
        canvas.addEventListener('pointermove', (event) => this.drag(event), options)
        for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
            canvas.addEventListener(type, (event) => { this.pointers.delete(event.pointerId) }, options)
        }
        canvas.addEventListener('wheel', (event) => {
            event.preventDefault()
            // some mice count in lines, and pinching a trackpad comes as small steps with the ctrl key
            const pixels = event.deltaY * (event.deltaMode === 1 ? 33 : 1) * (event.ctrlKey ? 6 : 1)
            this.rig.zoom(Math.exp(THREE.MathUtils.clamp(pixels, -300, 300) * 0.0012))
        }, { ...options, passive: false })

        window.addEventListener('keydown', (event) => {
            // sliders and text fields use the same keys
            if (event.target instanceof HTMLInputElement || event.ctrlKey || event.metaKey || event.altKey) return
            if (KEYS[event.code]) this.keys.add(event.code)
        }, options)
        window.addEventListener('keyup', (event) => { this.keys.delete(event.code) }, options)
        window.addEventListener('blur', () => this.keys.clear(), options)
    }

    private dragOf(event: PointerEvent): Drag | undefined {
        if (event.button === 1) return 'move'
        if (event.button === 2 || event.shiftKey || event.ctrlKey || event.metaKey) return 'turn'
        return this.painting ? undefined : 'move'
    }

    private drag(event: PointerEvent): void {
        const pointer = this.pointers.get(event.pointerId)
        if (!pointer) return
        const dx = event.clientX - pointer.x, dy = event.clientY - pointer.y
        if (this.pointers.size > 1) {
            const other = [...this.pointers].find(([id]) => id !== event.pointerId)![1]
            this.pinch(pointer, other, dx, dy)
        } else if (pointer.drag === 'move' && !this.engine.world.following) {
            this.slide(dx, dy)
        } else if (pointer.drag) {
            // whoever is followed stays in the middle, so every drag goes around it
            this.turn(dx, dy)
        }
        pointer.x = event.clientX
        pointer.y = event.clientY
    }

    /** One of two fingers has moved: spreading zooms, twisting turns, and both together tilt or, with a brush, move. */
    private pinch(from: { x: number, y: number }, other: { x: number, y: number }, dx: number, dy: number): void {
        const ax = from.x - other.x, ay = from.y - other.y, bx = ax + dx, by = ay + dy
        const before = Math.max(20, Math.hypot(ax, ay)), after = Math.max(20, Math.hypot(bx, by))
        this.rig.zoom(before / after)
        const twist = Math.atan2(ax * by - ay * bx, ax * bx + ay * by)
        // each finger brings half of what they do together
        if (this.painting && !this.engine.world.following) {
            this.rig.turn(twist, 0)
            this.slide(dx / 2, dy / 2)
        } else {
            this.rig.turn(twist, -dy / 2 * Math.PI * 2 / TURN_PIXELS)
        }
    }

    /** The ground goes with the pointer. */
    private slide(dx: number, dy: number): void {
        const { rig } = this, units = rig.unitsPerPixel(this.engine.sizes.height)
        // seen from the side, a pixel up the screen is further away
        rig.move(-dx * units, dy * units / Math.max(0.4, Math.cos(rig.tilt)))
    }

    private turn(dx: number, dy: number): void {
        const angle = Math.PI * 2 / TURN_PIXELS
        this.rig.turn(-dx * angle, -dy * angle)
    }

    resize(): void {
        this.instance.aspect = this.engine.sizes.width / this.engine.sizes.height
        this.instance.updateProjectionMatrix()
    }

    /** Called once per rendered frame, with the time since the last one in milliseconds. */
    update(delta: number): void {
        const { rig } = this, { world, sizes } = this.engine
        const seconds = Math.min(0.5, delta / 1000)
        let right = 0, forward = 0, turn = 0
        for (const key of this.keys) {
            right += KEYS[key][0]
            forward += KEYS[key][1]
            turn += KEYS[key][2]
        }
        if (right || forward) {
            world.follow(false)
            const pace = rig.unitsPerPixel(sizes.height) * sizes.height * 0.6 * seconds
            rig.move(right * pace, forward * pace)
        }
        rig.turn(turn * 1.6 * seconds, 0)
        if (this.orbiting) {
            if (world.following) rig.turn(0.12 * seconds, 0)
            else rig.circle(-0.06 * seconds)
        }
        rig.update(seconds, (x, y, z) => world.planet?.map.heightAt(x, y, z) ?? 0, world.followed())
    }

    dispose(): void {
        this.listeners.abort()
    }
}
