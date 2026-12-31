import { faceDirection } from '../Simulation/terrain.ts'
import type { Heightmap } from '../Simulation/terrain.ts'

/**
 * Direction the ground faces at one vertex of the heightmap, from the slope to the vertices around it.
 * Vertices on the edges of the cube's faces exist more than once. Those look their surroundings up by direction,
 * so that all copies agree and no seam shows.
 */
export function groundNormal(map: Heightmap, v: number): [number, number, number] {
    const { heights, radius, resolution: n } = map, side = n + 1
    const face = Math.floor(v / (side * side)), inFace = v % (side * side), a = inFace % side, b = Math.floor(inFace / side)
    const d = [0, 0, 0]
    faceDirection(face, 2 * a / n - 1, 2 * b / n - 1, d)
    const [x, y, z] = d

    let ux: number, uy: number, uz: number, wx: number, wy: number, wz: number
    if (a > 0 && b > 0 && a < n && b < n) {
        const point = (da: number, db: number) => {
            const out = [0, 0, 0], r = radius + heights[v + da + db * side]
            faceDirection(face, 2 * (a + da) / n - 1, 2 * (b + db) / n - 1, out)
            return [out[0] * r, out[1] * r, out[2] * r]
        }
        const e = point(1, 0), w = point(-1, 0), s = point(0, 1), t = point(0, -1)
        ux = e[0] - w[0]; uy = e[1] - w[1]; uz = e[2] - w[2]
        wx = s[0] - t[0]; wy = s[1] - t[1]; wz = s[2] - t[2]
    } else {
        // any two directions along the ground will do, as long as every copy of the vertex picks the same
        const step = Math.PI / 2 / n, flat = Math.abs(y) > 0.8
        let tx = flat ? 0 : z, ty = flat ? -z : 0, tz = flat ? y : -x
        const length = Math.hypot(tx, ty, tz)
        tx /= length; ty /= length; tz /= length
        const qx = y * tz - z * ty, qy = z * tx - x * tz, qz = x * ty - y * tx
        const across = (px: number, py: number, pz: number) => {
            const ax = x + px * step, ay = y + py * step, az = z + pz * step, bx = x - px * step, by = y - py * step, bz = z - pz * step
            const inverse = 1 / Math.hypot(ax, ay, az)
            const p = (radius + map.heightAt(ax, ay, az)) * inverse, q = (radius + map.heightAt(bx, by, bz)) * inverse
            return [ax * p - bx * q, ay * p - by * q, az * p - bz * q]
        }
        ;[ux, uy, uz] = across(tx, ty, tz)
        ;[wx, wy, wz] = across(qx, qy, qz)
    }
    let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx
    const length = Math.hypot(nx, ny, nz) * (nx * x + ny * y + nz * z < 0 ? -1 : 1)
    nx /= length; ny /= length; nz /= length
    return [nx, ny, nz]
}
