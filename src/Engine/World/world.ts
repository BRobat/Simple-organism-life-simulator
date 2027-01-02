import * as THREE from 'three'
import Engine from '../engine.ts'
import Planet from './planet.ts'
import Critters from './critters.ts'
import Plants from './plants.ts'
import GroundItems from './items.ts'
import Huts from './structures.ts'
import DisasterEffects from './disasters.ts'
import LightSource from './light.ts'
import Sun from './sun.ts'
import type { FromWorker, ToWorker } from '../Simulation/protocol.ts'
import { DEFAULT_SETTINGS, TICKS_PER_SECOND } from '../Simulation/simulation.ts'
import type { SimulationSettings } from '../Simulation/simulation.ts'
import type { CritterInfo, Stats } from '../Simulation/snapshot.ts'
import type { DisasterState } from '../Simulation/disasters.ts'
import type { Release } from '../Simulation/genes.ts'
import type { Brush } from '../Simulation/terrain.ts'

/** The camera comes at least this close to follow someone. */
const CLOSE = 2.2

/** Frames per second while time runs fast, and when the computer still cannot keep up. What is not drawn leaves more for the simulation. */
const FAST_FRAMES = 30
const BUSY_FRAMES = 20

/** The visible world. All the life happens in the worker; this only shows its latest snapshot. */
export default class World {
    engine: Engine
    scene: THREE.Scene
    light: LightSource
    sun: Sun
    planet?: Planet
    critters?: Critters
    plants?: Plants
    items?: GroundItems
    huts?: Huts
    effects?: DisasterEffects
    disasters: DisasterState[] = []

    settings: SimulationSettings = DEFAULT_SETTINGS
    speed = 1
    stats?: Stats
    /** Ticks per second the worker manages. */
    rate = 0
    /** Whether that has been less than it should be, at the speed it is set to. */
    behind = false
    private speedSince = 0
    selected?: CritterInfo
    /** Whether the camera goes where the selected critter goes. */
    following = false
    /** Called when the critter that was followed has died and another one of its species takes its place. */
    onSuccession?: (next: CritterInfo) => void
    /** Called when the critter that was followed was the last of its species. */
    onExtinction?: () => void
    /** Whether a click on somebody is on its way to the worker. */
    private picked = false

    private worker?: Worker
    private sunDirection = new THREE.Vector3(1, 0, 0)

    constructor() {
        this.engine = new Engine()
        this.scene = this.engine.scene
        this.light = new LightSource()
        this.sun = new Sun()
        this.start({ ...DEFAULT_SETTINGS, seed: Math.floor(Math.random() * 1e6) })
    }

    /** Drops the running simulation, if any, and starts a new one. */
    start(settings: SimulationSettings): void {
        this.destroy()
        this.settings = settings
        this.stats = this.selected = undefined
        this.following = this.behind = false
        this.speedSince = performance.now()
        this.engine.camera.frame(settings.radius)

        this.worker = new Worker(new URL('../Simulation/worker.ts', import.meta.url), { type: 'module' })
        this.worker.onmessage = (event: MessageEvent<FromWorker>) => this.receive(event.data)
        this.worker.onerror = (event) => console.error('Simulation stopped:', event.message)
        this.send({ type: 'start', settings, speed: this.speed })
    }

    private send(message: ToWorker, transfer: Transferable[] = []): void {
        this.worker?.postMessage(message, transfer)
    }

    private receive(message: FromWorker): void {
        if (message.type === 'terrain') {
            this.planet = new Planet(this.scene, message.terrain)
            this.critters = new Critters(this.scene, message.bodies, this.settings.gravity, message.terrain.radius)
            this.plants = new Plants(this.scene, message.plants, message.terrain.radius)
            this.effects = new DisasterEffects(this.scene, this.planet.map)
        } else if (message.type === 'ground') {
            this.planet?.setGround(message.soil, message.moisture, message.heat, message.veins, message.filth)
        } else if (message.type === 'items') {
            this.items ??= new GroundItems(this.scene, message.room)
            this.items.set(message.items)
        } else if (message.type === 'structures') {
            this.huts ??= new Huts(this.scene, message.room)
            this.huts.set(message.structures)
        } else if (message.type === 'plants') {
            this.plants?.setSnapshot(new Float32Array(message.buffer), message.count)
            this.send({ type: 'recycle', buffer: message.buffer, plants: true }, [message.buffer])
        } else if (message.type === 'heights') {
            this.planet?.setHeights(message.heights)
        } else {
            const { buffer } = message, recycle = () => this.send({ type: 'recycle', buffer }, [buffer])
            if (this.critters) this.critters.addSnapshot(new Float32Array(buffer), message.count, message.stats.tick, recycle)
            else recycle()
            this.stats = message.stats
            this.disasters = message.disasters
            this.rate = message.rate
            this.pace()
            const last = this.selected?.uid
            this.selected = message.selected
            if (this.following && this.selected?.uid !== last) this.succeed()
            this.sunDirection.set(Math.cos(message.sunAngle), 0, Math.sin(message.sunAngle))
        }
    }

    setSpeed(speed: number): void {
        this.speed = speed
        this.behind = false
        this.speedSince = performance.now()
        this.pace()
        this.send({ type: 'speed', speed })
    }

    /** Draws less often while time runs fast. Once it has fallen behind that stays so until the speed changes, or it would go back and forth. */
    private pace(): void {
        // the rate is measured over a second
        if (performance.now() - this.speedSince > 2500 && this.rate < 0.9 * this.speed * TICKS_PER_SECOND) this.behind = true
        this.engine.time.limit = this.speed <= 1 ? Infinity : this.behind ? BUSY_FRAMES : FAST_FRAMES
    }

    select(ray: THREE.Ray): void {
        this.picked = true
        this.send({ type: 'pick', origin: ray.origin.toArray(), direction: ray.direction.toArray() })
    }

    /** `at` is a direction of length 1. */
    disaster(kind: DisasterState['kind'], at: THREE.Vector3, size: number): void {
        this.send({ type: 'disaster', kind, at: at.toArray(), size })
    }

    /** Copies are made of the selected critter, and a design needs its genes. */
    release(kind: Release, at: THREE.Vector3, size: number, count: number, design?: Float32Array, memes?: Float32Array): void {
        this.send({ type: 'release', kind, at: at.toArray(), size, count, design, memes })
    }

    sculpt(brush: Brush, at: THREE.Vector3, size: number, amount: number, target: number): void {
        this.send({ type: 'sculpt', brush, at: at.toArray(), size, amount, target })
    }

    /** Someone else is followed now: a relative of the one that died, one that was clicked, or nobody. */
    private succeed(): void {
        const clicked = this.picked
        this.picked = false
        if (!this.selected) {
            this.follow(false)
            if (!clicked) this.onExtinction?.()
            return
        }
        this.engine.camera.rig.approach()
        if (!clicked) this.onSuccession?.(this.selected)
    }

    /** Keeps the selected critter in the middle, and one of its relatives after it has died. */
    follow(on: boolean): void {
        if (on === this.following || (on && !this.selected)) return
        this.following = on
        this.picked = false
        this.send({ type: 'follow', on })
        if (on) this.engine.camera.rig.approach(CLOSE)
    }

    /** Where the critter that is followed stands right now. */
    followed(): THREE.Vector3 | undefined {
        return this.following ? this.critters?.selectedAt() ?? this.plants?.selectedAt() : undefined
    }

    /** Called once per rendered frame, with the time since the last one in milliseconds. */
    update(delta: number): void {
        const camera = this.engine.camera.instance
        this.light.update(this.sunDirection, camera, this.settings.radius, this.stats?.smog ?? 0)
        this.sun.update(this.sunDirection)
        this.planet?.update(this.sunDirection, this.disasters, this.stats?.smog ?? 0)
        this.effects?.update(performance.now() / 1000, Math.min(0.1, delta / 1000), this.disasters)
        this.huts?.update(performance.now() / 1000)
        this.critters?.update(this.sunDirection, camera.position)
        this.plants?.update(this.sunDirection, camera.position)
    }

    destroy(): void {
        this.worker?.terminate()
        this.planet?.dispose()
        this.critters?.dispose()
        this.plants?.dispose()
        this.items?.dispose()
        this.huts?.dispose()
        this.effects?.dispose()
        this.planet = this.critters = this.plants = this.items = this.huts = this.effects = this.worker = undefined
        this.disasters = []
    }
}
