import * as THREE from 'three'

/** Spots on the screen, from -1 to 1, that are checked to find out which ground is in view. */
const SPOTS = [-1, -0.5, 0, 0.5, 1]

/** Middle and size of the ground a camera sees, on a planet without hills. */
export function groundInView(camera: THREE.PerspectiveCamera, radius: number): THREE.Sphere {
    const points: THREE.Vector3[] = [], ray = new THREE.Ray(), planet = new THREE.Sphere(new THREE.Vector3(), radius)
    for (const x of SPOTS) {
        for (const y of SPOTS) {
            ray.origin.setFromMatrixPosition(camera.matrixWorld)
            ray.direction.set(x, y, 0.5).unproject(camera).sub(ray.origin).normalize()
            const point = new THREE.Vector3()
            // whoever looks past the planet sees the ground up to its edge
            if (!ray.intersectSphere(planet, point)) ray.closestPointToPoint(planet.center, point).setLength(radius)
            points.push(point)
        }
    }
    return new THREE.Sphere().setFromPoints(points)
}
