import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FAR, NEAR, createCritterGeometry, createSkin } from '../src/Engine/World/critter-geometry.ts'
import { InstancedBufferGeometry, MeshBasicMaterial, Scene, Vector3 } from 'three'
import Crowd from '../src/Engine/World/crowd.ts'
import * as plants from '../src/Engine/World/plant-geometry.ts'

/** Every edge runs once in each direction, and one can get from any face to any other. */
function assertOnePiece({ corners, faces }: { corners: unknown[], faces: number[][] }): void {
    const edges = new Set<string>(), group = corners.map((_, c) => c)
    const find = (c: number): number => group[c] === c ? c : group[c] = find(group[c])
    for (const face of faces) {
        face.forEach((a, i) => {
            const b = face[(i + 1) % face.length], edge = `${a}>${b}`
            assert.ok(!edges.has(edge), `two faces on the same side of ${edge}`)
            edges.add(edge)
            group[find(a)] = find(b)
        })
    }
    for (const edge of edges) assert.ok(edges.has(edge.split('>').reverse().join('>')), `a hole at ${edge}`)
    assert.equal(new Set(faces.flat().map(find)).size, 1, 'loose parts')
}

test('a critter is one closed skin, near by and far away', () => {
    assertOnePiece(createSkin(NEAR))
    assertOnePiece(createSkin(FAR))
})

test('a critter hardly needs more than the two bones per corner that the shader poses', () => {
    for (const detail of [NEAR, FAR]) {
        for (const shares of createSkin(detail).corners) {
            const weights = [...shares.values()].map(({ weight }) => weight).sort((a, b) => b - a)
            assert.ok(weights.slice(2).every((weight) => weight < 0.15), `loses ${weights[2]}`)
        }
        const geometry = createCritterGeometry(detail)
        for (const name of ['position', 'normal', 'aBare', 'aFirst']) {
            assert.ok(geometry.getAttribute(name).array.every(Number.isFinite), name)
        }
    }
})

test('a plant is one closed skin, near by and far away', () => {
    assertOnePiece(plants.createPlantSkin(plants.NEAR))
    assertOnePiece(plants.createPlantSkin(plants.FAR))
})

test('in a crowd nobody changes back and forth between the two models while the camera stands still', () => {
    const near = new InstancedBufferGeometry(), count = 3000, records = new Float32Array(count * 4)
    for (let k = 0; k < count; k++) records.set([10, (k % 60 - 30) * 0.05, (Math.floor(k / 60) - 25) * 0.05, 0.02 + 0.3 * (k * 0.618 % 1)], k * 4)
    const crowd = new Crowd(new Scene(), {
        attributes: ['aPlace'], place: 0, size: (all, o) => all[o + 3], near, far: new InstancedBufferGeometry(),
        capacity: count, maxDetailed: 1000, material: new MeshBasicMaterial(), shadowMaterial: new MeshBasicMaterial(), radius: 10,
    })
    const detailed: number[] = []
    for (let t = 0; t < 200; t++) {
        crowd.setRecords(records, count)
        crowd.update(new Vector3(13, 0, 0))
        detailed.push(near.instanceCount)
    }
    assert.ok(detailed[0] > 500 && detailed[0] <= 1000, `${detailed[0]} detailed ones`)
    assert.equal(new Set(detailed.slice(1)).size, 1, `${[...new Set(detailed)]}`)
})
