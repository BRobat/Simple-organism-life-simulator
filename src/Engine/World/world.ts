import * as THREE from 'three'
import Engine from '../engine.ts'
import Planet from './planet.ts'
import Critters from './critters.ts'
import DisasterEffects from './disasters.ts'
import LightSource from './light.ts'
import Sun from './sun.ts'
import type { FromWorker, ToWorker } from '../Simulation/protocol.ts'
import { DEFAULT_SETTINGS } from '../Simulation/simulation.ts'
import type { SimulationSettings } from '../Simulation/simulation.ts'
import type { CritterInfo, Stats } from '../Simulation/snapshot.ts'
import type { DisasterState } from '../Simulation/disasters.ts'
import type { Release } from '../Simulation/genes.ts'
import type { Brush } from '../Simulation/terrain.ts'

/** The visible world. All the life happens in the worker; this only shows its latest snapshot. */
export default class World {
    engine: Engine
    scene: THREE.Scene
    light: LightSource
    sun: Sun
    planet?: Planet
    critters?: Critters
    effects?: DisasterEffects
    disasters: DisasterState[] = []

    settings: SimulationSettings = DEFAULT_SETTINGS
    speed = 1
    stats?: Stats
    /** Ticks per second the worker manages. */
    rate = 0
    selected?: CritterInfo

    private worker?: Worker
    private sunDirection = new THREE.Vector3(1, 0, 0)
    private orbiting = false
    private orbitDistance = 0
    private orbitAngle = 0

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
        this.orbitDistance = settings.radius * 3.2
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
            this.critters = new Critters(this.scene, message.capacity, this.settings.gravity, message.terrain.radius)
            this.effects = new DisasterEffects(this.scene, this.planet.map)
        } else if (message.type === 'vegetation') {
            this.planet?.setCover(message.vegetation, message.heat)
        } else if (message.type === 'heights') {
            this.planet?.setHeights(message.heights)
        } else {
            this.critters?.setSnapshot(new Float32Array(message.buffer), message.count)
            this.stats = message.stats
            this.disasters = message.disasters
            this.rate = message.rate
            this.selected = message.selected
            this.sunDirection.set(Math.cos(message.sunAngle), 0, Math.sin(message.sunAngle))
            this.send({ type: 'recycle', buffer: message.buffer }, [message.buffer])
        }
    }

    setSpeed(speed: number): void {
        this.speed = speed
        this.send({ type: 'speed', speed })
    }

    select(ray: THREE.Ray): void {
        this.send({ type: 'pick', origin: ray.origin.toArray(), direction: ray.direction.toArray() })
    }

    /** `at` is a direction of length 1. */
    disaster(kind: DisasterState['kind'], at: THREE.Vector3, size: number): void {
        this.send({ type: 'disaster', kind, at: at.toArray(), size })
    }

    /** Copies are made of the selected critter. */
    release(kind: Release, at: THREE.Vector3, size: number, count: number): void {
        this.send({ type: 'release', kind, at: at.toArray(), size, count })
    }

    sculpt(brush: Brush, at: THREE.Vector3, size: number, amount: number, target: number): void {
        this.send({ type: 'sculpt', brush, at: at.toArray(), size, amount, target })
    }

    toggleOrbit(): void {
        const camera = this.engine.camera
        this.orbiting = !this.orbiting
        this.orbitDistance = camera.instance.position.length()
        this.orbitAngle = Math.atan2(camera.instance.position.z, camera.instance.position.x)
        camera.controls.enabled = !this.orbiting
    }

    /** Called once per rendered frame, with the time since the last one in milliseconds. */
    update(delta: number): void {
        const camera = this.engine.camera.instance
        if (this.orbiting) {
            this.orbitAngle += delta * 0.00006
            const target = new THREE.Vector3(Math.cos(this.orbitAngle), 0.25, Math.sin(this.orbitAngle)).setLength(this.orbitDistance)
            camera.position.lerp(target, 1 - Math.exp(-delta * 0.002)).setLength(this.orbitDistance)
        }
        this.light.update(this.sunDirection, camera.position)
        this.sun.update(this.sunDirection)
        this.planet?.update(this.sunDirection, this.disasters)
        this.effects?.update(performance.now() / 1000, Math.min(0.1, delta / 1000), this.disasters)
        this.critters?.update(this.sunDirection, camera.position)
    }

    destroy(): void {
        this.worker?.terminate()
        this.planet?.dispose()
        this.critters?.dispose()
        this.effects?.dispose()
        this.planet = this.critters = this.effects = this.worker = undefined
        this.disasters = []
    }
}
