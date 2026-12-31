import * as THREE from 'three'

import Debug from './Utils/debug.ts'
import Sizes from './Utils/sizes.ts'
import Time from './Utils/time.ts'
import Camera from './camera.ts'
import Renderer from './renderer.ts'
import Tools from './tools.ts'
import World from './World/world.ts'
import type { SimulationSettings } from './Simulation/simulation.ts'

import './index.d.ts'

let instance: Engine;

export default class Engine {
    canvas!: HTMLCanvasElement;
    scene!: THREE.Scene;
    camera!: Camera;
    renderer!: Renderer;
    world!: World;
    tools!: Tools;
    debug!: Debug;
    sizes!: Sizes;
    time!: Time;

    constructor(canvas?: HTMLCanvasElement) {
        // Singleton
        if (instance) return instance
        instance = this;

        // Global access
        (window as any).engine = this

        // Setup
        this.canvas = canvas ?? document.createElement('canvas')
        this.debug = new Debug()
        this.sizes = new Sizes()
        this.time = new Time()
        this.scene = new THREE.Scene()
        this.camera = new Camera()
        this.renderer = new Renderer()
        this.world = new World()
        this.tools = new Tools(this)

        this.sizes.on('resize', () => {
            this.camera.resize()
            this.renderer.resize()
        })

        this.time.on('tick', () => {
            this.camera.update(this.time.delta)
            this.world.update(this.time.delta)
            this.tools.update(this.time.delta)
            this.renderer.update()
        })
    }

    resetSimulation(settings: SimulationSettings) {
        this.world.start(settings)
    }

    destroy() {
        this.sizes.off('resize')
        this.time.off('tick')
        this.world.destroy()
        this.camera.dispose()
        this.renderer.instance.dispose()
        this.debug.ui?.destroy()
    }
}
