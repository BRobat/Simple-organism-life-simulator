import * as THREE from 'three'

/** Steepest angle between the view and straight down. */
const MAX_TILT = 1.4
const MIN_DISTANCE = 0.5
/** How quickly the view catches up with where it should be, per second. */
const EASE = 12
/** Room between the camera and the ground. */
const CLEARANCE = 0.12

const smoothstep = THREE.MathUtils.smoothstep
const clamp = THREE.MathUtils.clamp

/**
 * Holds the camera on an arm fixed to a point on the ground. Moving slides that point over the planet;
 * turning, tilting and zooming swing the arm around it. It can also be tied to something that walks.
 */
export default class Rig {
    /** Direction, of length 1, from the planet's centre to the point on the ground. */
    readonly focus = new THREE.Vector3(1, 0, 0)
    /** Direction along the ground that points up on the screen. Length 1, at right angles to `focus`. */
    readonly heading = new THREE.Vector3(0, 1, 0)
    distance = 1
    tilt = 0

    private goal = new THREE.Vector3(1, 0, 0)
    private goalDistance = 1
    private goalTilt = 0
    private pendingTurn = 0
    /** Distance of the point from the planet's centre. */
    private altitude = 1
    /** Seconds since it started following whoever it follows now. */
    private chase = 0

    private radius = 1
    private camera: THREE.PerspectiveCamera

    constructor(camera: THREE.PerspectiveCamera) {
        this.camera = camera
    }

    /** Shows a whole planet of this radius. */
    frame(radius: number): void {
        this.radius = this.altitude = radius
        this.focus.set(1, 0.25, 0).normalize()
        this.goal.copy(this.focus)
        this.heading.set(-0.25, 1, 0).normalize()
        this.distance = this.goalDistance = radius * 2.3
        // only shows closer to the ground
        this.goalTilt = 0.85
        this.tilt = this.steepest(this.distance)
        this.pendingTurn = 0
    }

    /** From far away the planet stays in the middle. The closer, the more the view can lean towards the horizon. */
    private steepest(distance: number): number {
        return MAX_TILT * (1 - smoothstep(distance, this.radius * 0.7, this.radius * 2.2))
    }

    /** World units on the ground, at the point looked at, per pixel on a screen this high. */
    unitsPerPixel(height: number): number {
        return 2 * this.distance * Math.tan(this.camera.fov * Math.PI / 360) / height
    }

    /** Slides over the ground, in world units along the screen. */
    move(right: number, forward: number): void {
        const length = Math.hypot(right, forward)
        if (length === 0) return
        const side = new THREE.Vector3().crossVectors(this.heading, this.focus)
        // a turn around this axis moves the focus in the wanted direction
        const axis = side.multiplyScalar(right).addScaledVector(this.heading, forward).normalize()
        axis.crossVectors(this.focus, axis).normalize()
        this.goal.applyAxisAngle(axis, Math.min(0.6, length / this.radius)).normalize()
    }

    /** Turns around the point, and leans towards the horizon, in radians. */
    turn(angle: number, tilt: number): void {
        this.pendingTurn += angle
        // turning far away must not forget the tilt that closer views have
        if (tilt === 0) return
        this.goalTilt = clamp(Math.min(this.goalTilt, this.steepest(this.goalDistance)) + tilt, 0, MAX_TILT)
    }

    zoom(factor: number): void {
        this.goalDistance = clamp(this.goalDistance * factor, MIN_DISTANCE, this.radius * 7)
    }

    /** Travels around the planet's axis. */
    circle(angle: number): void {
        const axis = new THREE.Vector3(0, 1, 0)
        for (const vector of [this.focus, this.goal, this.heading]) vector.applyAxisAngle(axis, angle)
    }

    /** Starts gliding towards someone new, coming closer when `near` is given. */
    approach(near?: number): void {
        this.chase = 0
        if (near === undefined || this.goalDistance <= near) return
        this.goalDistance = near
        this.goalTilt = Math.max(this.goalTilt, 0.85)
    }

    /** `target` is where the one it follows stands. `heightAt` takes any direction. */
    update(seconds: number, heightAt: (x: number, y: number, z: number) => number, target?: THREE.Vector3): void {
        const { focus, heading, camera } = this
        const ease = 1 - Math.exp(-seconds * EASE)

        let follow = ease
        if (target) {
            // glides over at first and then holds on tighter and tighter, so that nobody can run out of the view
            this.chase += seconds
            follow = 1 - Math.exp(-seconds * (3 + 40 * this.chase * this.chase))
            this.goal.copy(target).normalize()
        }
        const step = new THREE.Quaternion().slerp(new THREE.Quaternion().setFromUnitVectors(focus, this.goal), follow)
        focus.applyQuaternion(step).normalize()
        const turn = this.pendingTurn * ease
        this.pendingTurn -= turn
        heading.applyQuaternion(step).applyAxisAngle(focus, turn)
        heading.addScaledVector(focus, -heading.dot(focus)).normalize()

        const ground = (v: THREE.Vector3) => this.radius + Math.max(0, heightAt(v.x, v.y, v.z))
        this.altitude += ((target ? target.length() : ground(focus)) - this.altitude) * follow
        this.distance += (this.goalDistance - this.distance) * ease

        // lean back where a hill is in the way
        const position = new THREE.Vector3(), point = new THREE.Vector3()
        const reach = (tilt: number, share: number, out: THREE.Vector3) => out.copy(focus)
            .multiplyScalar(this.altitude + Math.cos(tilt) * this.distance * share)
            .addScaledVector(heading, -Math.sin(tilt) * this.distance * share)
        const isClear = (tilt: number) => {
            for (let share = 0.25; share <= 1; share += 0.125) {
                reach(tilt, share, point)
                if (point.length() < ground(point) + (share === 1 ? CLEARANCE : 0.03)) return false
            }
            return true
        }
        let tilt = Math.min(this.goalTilt, this.steepest(this.distance))
        while (tilt > 0.05 && !isClear(tilt)) tilt -= 0.04
        this.tilt += (Math.max(0, tilt) - this.tilt) * ease

        reach(this.tilt, 1, position)
        position.setLength(Math.max(position.length(), ground(position) + CLEARANCE))
        camera.position.copy(position)
        camera.up.copy(heading).multiplyScalar(Math.cos(this.tilt)).addScaledVector(focus, Math.sin(this.tilt))
        camera.lookAt(point.copy(focus).multiplyScalar(this.altitude))

        const near = clamp(this.distance * 0.04, 0.02, 0.1)
        if (near !== camera.near) {
            camera.near = near
            camera.updateProjectionMatrix()
        }
        camera.updateMatrixWorld()
    }
}
