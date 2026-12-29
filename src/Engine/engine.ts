import * as THREE from 'three'

import Debug from './Utils/debug.ts'
import Sizes from './Utils/sizes.ts'
import Time from './Utils/time.ts'
import Camera from './camera.ts'
import Renderer from './renderer.ts'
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

        this.sizes.on('resize', () => {
            this.camera.resize()
            this.renderer.resize()
        })

        this.time.on('tick', () => {
            this.camera.update()
            this.world.update(this.time.delta)
            this.renderer.update()
        })

        // A press that moves is the camera being dragged, not a click on a critter
        let pressX = 0, pressY = 0
        this.canvas.addEventListener('pointerdown', (event) => {
            pressX = event.clientX
            pressY = event.clientY
        })
        this.canvas.addEventListener('click', (event) => {
            if (Math.hypot(event.clientX - pressX, event.clientY - pressY) < 5) this.select(event)
        })
    }

    private select(event: MouseEvent) {
        const mouse = new THREE.Vector2(
            event.clientX / this.sizes.width * 2 - 1,
            -event.clientY / this.sizes.height * 2 + 1,
        )
        const raycaster = new THREE.Raycaster()
        raycaster.setFromCamera(mouse, this.camera.instance)
        this.world.select(raycaster.ray)
    }

    resetSimulation(settings: SimulationSettings) {
        this.world.start(settings)
    }

    destroy() {
        this.sizes.off('resize')
        this.time.off('tick')
        this.world.destroy()
        this.camera.controls.dispose()
        this.renderer.instance.dispose()
        this.debug.ui?.destroy()
    }
}
