import * as THREE from 'three'
import type { Heightmap } from '../Simulation/terrain.ts'

const POINTS = 72

/** A circle draped over the ground, showing where a tool will work. */
export default class Cursor {
    private line: THREE.LineLoop<THREE.BufferGeometry, THREE.LineBasicMaterial>

    constructor(scene: THREE.Scene) {
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(POINTS * 3), 3))
        this.line = new THREE.LineLoop(geometry, new THREE.LineBasicMaterial({ transparent: true, depthTest: false, toneMapped: false }))
        this.line.frustumCulled = false
        this.line.renderOrder = 10
        this.line.visible = false
        scene.add(this.line)
    }

    show(map: Heightmap, at: THREE.Vector3, size: number, color: string): void {
        const side = new THREE.Vector3(0.3, 1, 0.2).cross(at).normalize(), other = new THREE.Vector3().crossVectors(at, side)
        const position = this.line.geometry.getAttribute('position'), angle = size / map.radius, p = new THREE.Vector3()
        for (let i = 0; i < POINTS; i++) {
            const turn = i / POINTS * Math.PI * 2
            p.copy(at).multiplyScalar(Math.cos(angle))
                .addScaledVector(side, Math.cos(turn) * Math.sin(angle)).addScaledVector(other, Math.sin(turn) * Math.sin(angle))
            p.multiplyScalar(map.radius + Math.max(0, map.heightAt(p.x, p.y, p.z)) + 0.02)
            position.setXYZ(i, p.x, p.y, p.z)
        }
        position.needsUpdate = true
        this.line.material.color.set(color)
        this.line.visible = true
    }

    hide(): void {
        this.line.visible = false
    }
}
