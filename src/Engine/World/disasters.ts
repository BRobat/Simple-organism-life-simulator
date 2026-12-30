import * as THREE from 'three'
import type { DisasterState } from '../Simulation/disasters.ts'
import type { Heightmap } from '../Simulation/terrain.ts'
import Meteorite from './meteorite.ts'
import Plume from './plume.ts'

interface Effect {
    state: DisasterState
    plume: Plume
    meteorite?: Meteorite
}

/** Smoke, falling rocks and flashes for everything that is going on. */
export default class DisasterEffects {
    private scene: THREE.Scene
    private map: Heightmap
    private effects = new Map<number, Effect>()

    constructor(scene: THREE.Scene, map: Heightmap) {
        this.scene = scene
        this.map = map
    }

    update(time: number, delta: number, states: DisasterState[]): void {
        const { radius } = this.map, scale = Math.sqrt(radius / 12)
        for (const state of states) {
            const known = this.effects.get(state.id)
            if (known) {
                known.state = state
                continue
            }
            const direction = new THREE.Vector3(...state.direction)
            this.effects.set(state.id, {
                state,
                plume: new Plume(this.scene, direction, state.kind === 'volcano' ? Math.min(scale * 1.5, Math.max(scale * 0.5, state.size / 1.5)) : state.size),
                meteorite: state.kind === 'meteorite' ? new Meteorite(this.scene, direction, state.size, radius) : undefined,
            })
        }
        const current = new Set(states.map(({ id }) => id))
        for (const [id, { state, plume, meteorite }] of this.effects) {
            const ground = radius + Math.max(0, this.map.heightAt(...state.direction))
            plume.update(time, delta, ground, current.has(id) ? state.smoke : 0, state.kind === 'volcano' ? 0.8 : 3)
            const busy = meteorite?.update(delta, ground, state.fall)
            if (current.has(id) || busy || plume.strength > 0.02) continue
            plume.dispose()
            meteorite?.dispose()
            this.effects.delete(id)
        }
    }

    dispose(): void {
        for (const { plume, meteorite } of this.effects.values()) {
            plume.dispose()
            meteorite?.dispose()
        }
        this.effects.clear()
    }
}
