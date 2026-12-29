import * as THREE from 'three'
import Engine from '../engine.ts'

export default class LightSource {
    sun = new THREE.DirectionalLight(0xfff4e0, 2.2)
    /** Faint light from the viewer, so that the night side is dark but not black. */
    headlight = new THREE.DirectionalLight(0x88bbff, 0.35)

    constructor() {
        new Engine().scene.add(this.sun, this.headlight, new THREE.AmbientLight(0x99aacc, 0.35))
    }

    update(sunDirection: THREE.Vector3, cameraPosition: THREE.Vector3) {
        this.sun.position.copy(sunDirection)
        this.headlight.position.copy(cameraPosition)
    }
}
