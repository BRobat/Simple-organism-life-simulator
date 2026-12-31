import * as THREE from 'three'
import Engine from '../engine.ts'
import { groundInView } from './ground-in-view.ts'

/** Pixels along each side of the shadow map. Fewer make softer shadows. */
const MAP_SIZE = 768
/** The shadow map never covers less ground than this to each side, which keeps shadows soft from close by. */
const MIN_HALF = 5
/** The sun's shadow camera sits this many planet radii away from what it looks at. */
const REACH = 2.5
export default class LightSource {
    sun = new THREE.DirectionalLight(0xfff4e0, 2.2)
    /** Faint light from the viewer, so that the night side is dark but not black. */
    headlight = new THREE.DirectionalLight(0x88bbff, 0.35)

    constructor() {
        this.sun.shadow.mapSize.set(MAP_SIZE, MAP_SIZE)
        new Engine().scene.add(this.sun, this.sun.target, this.headlight, new THREE.AmbientLight(0x99aacc, 0.35))
    }

    update(sunDirection: THREE.Vector3, camera: THREE.PerspectiveCamera, radius: number, smog: number) {
        // smoke takes some of the light, and most of the blue
        this.sun.intensity = 2.2 * (1 - 0.35 * smog)
        this.sun.color.setRGB(1, 0.905 - 0.15 * smog, 0.745 - 0.35 * smog)
        this.headlight.position.copy(camera.position)
        this.aim(sunDirection, groundInView(camera, radius), radius)
    }

    /** Spends the whole shadow map on what is in view, so shadows are finer near the ground than from orbit. */
    private aim(sunDirection: THREE.Vector3, view: THREE.Sphere, radius: number): void {
        const { sun } = this, { camera, shadow } = { camera: sun.shadow.camera, shadow: sun.shadow }
        // hills stick out, and sizes go in steps, or the edges would crawl while zooming
        const wanted = Math.min(radius * 1.15, Math.max(MIN_HALF, view.radius * 1.1 + 0.3))
        const half = 2 ** (Math.ceil(Math.log2(wanted) * 4) / 4), texel = 2 * half / MAP_SIZE

        // for the same reason it only moves by whole pixels
        const right = new THREE.Vector3(0, 1, 0).cross(sunDirection).normalize()
        const up = new THREE.Vector3().crossVectors(sunDirection, right)
        const snap = (axis: THREE.Vector3) => Math.round(view.center.dot(axis) / texel) * texel
        sun.target.position.copy(sunDirection).multiplyScalar(view.center.dot(sunDirection))
            .addScaledVector(right, snap(right)).addScaledVector(up, snap(up))
        sun.position.copy(sun.target.position).addScaledVector(sunDirection, radius * REACH)

        shadow.normalBias = texel * 1.2
        // steep slopes that the sun only grazes would shade themselves
        shadow.bias = -texel * 2 / (radius * REACH * 2)
        if (camera.right === half && camera.far === radius * REACH * 2) return
        camera.left = camera.bottom = -half
        camera.right = camera.top = half
        camera.near = 0.1
        camera.far = radius * REACH * 2
        camera.updateProjectionMatrix()
    }
}
