import * as THREE from 'three'
import Engine from './engine.ts'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import Sizes from './Utils/sizes.ts'

export default class Camera {
    engine: Engine
    scene: THREE.Scene
    sizes: Sizes;
    canvas: HTMLCanvasElement;
    instance: THREE.PerspectiveCamera;
    controls: OrbitControls

    constructor() {
        this.engine = new Engine();
        this.sizes = this.engine.sizes ? this.engine.sizes : new Sizes()
        this.scene = this.engine.scene;
        this.canvas = this.engine.canvas ? this.engine.canvas : new HTMLCanvasElement();

        this.instance = this.setInstance()
        this.controls = this.setControls()
    }

    setInstance(): THREE.PerspectiveCamera {
        const instance = new THREE.PerspectiveCamera(35, this.sizes.width / this.sizes.height, 0.1, 1000)
        instance.position.set(0, 0, 0)
        this.scene.add(instance)
        return instance
    }

    setControls(): OrbitControls {
        const controls = new OrbitControls(this.instance, this.canvas)
        controls.enableDamping = true
        controls.enablePan = false;
        return controls;
    }

    /** Moves back far enough to see a planet of this radius. */
    frame(radius: number) {
        this.controls.minDistance = radius * 1.25
        this.controls.maxDistance = radius * 8
        this.instance.position.set(radius * 3.2, radius * 0.8, 0)
    }

    resize() {
        this.instance.aspect = this.sizes.width / this.sizes.height
        this.instance.updateProjectionMatrix()
    }

    update() {
        this.controls.update()
    }
}