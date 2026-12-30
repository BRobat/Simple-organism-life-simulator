import * as THREE from 'three'

const FLASH_SECONDS = 1.4

/** A burning rock on its way down, and the flash and shock wave when it hits. */
export default class Meteorite {
    private group = new THREE.Group()
    private rock: THREE.Mesh
    private tail: THREE.Mesh
    private flash: THREE.Mesh
    private direction: THREE.Vector3
    private from: THREE.Vector3
    private size: number
    private sinceHit = 0

    constructor(scene: THREE.Scene, direction: THREE.Vector3, size: number, radius: number) {
        this.direction = direction
        this.size = size
        const side = new THREE.Vector3(0.3, 1, 0.2).cross(direction).normalize()
        this.from = direction.clone().multiplyScalar(radius * 1.6).addScaledVector(side, radius * 0.9)

        const glow = (color: number, opacity: number) => new THREE.MeshBasicMaterial({
            color, opacity, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        })
        this.rock = new THREE.Mesh(new THREE.IcosahedronGeometry(size * 0.22, 1), new THREE.MeshBasicMaterial({ color: 0xffc070 }))
        // the wide end sits on the rock, the tip trails behind
        const cone = new THREE.ConeGeometry(size * 0.24, size * 3.2, 10, 1, true).translate(0, size * 1.6, 0)
        this.tail = new THREE.Mesh(cone, glow(0xff6a18, 0.75))
        this.flash = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 4), glow(0xffa04a, 0.8))
        this.group.add(this.rock, this.tail, this.flash)
        this.rock.visible = this.tail.visible = this.flash.visible = false
        scene.add(this.group)
    }

    /** `ground` is the distance from the planet's centre to where it lands. Returns false when all is over. */
    update(delta: number, ground: number, fall: number): boolean {
        const target = this.direction.clone().multiplyScalar(ground)
        const falling = fall < 1
        this.rock.visible = this.tail.visible = falling
        if (falling) {
            this.rock.position.lerpVectors(this.from, target, fall)
            this.tail.position.copy(this.rock.position)
            this.tail.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), this.from.clone().sub(target).normalize())
            return true
        }
        this.sinceHit += delta
        const t = this.sinceHit / FLASH_SECONDS
        this.flash.visible = t < 1
        this.flash.position.copy(target)
        this.flash.scale.setScalar(this.size * (0.4 + 1.6 * Math.sqrt(Math.min(1, t))))
        ;(this.flash.material as THREE.MeshBasicMaterial).opacity = 0.8 * (1 - Math.min(1, t)) ** 2
        return t < 1
    }

    dispose(): void {
        this.group.removeFromParent()
        for (const mesh of [this.rock, this.tail, this.flash]) {
            mesh.geometry.dispose()
            ;(mesh.material as THREE.Material).dispose()
        }
    }
}
