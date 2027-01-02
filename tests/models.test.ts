import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FAR, NEAR, createCritterGeometry, createSkin } from '../src/Engine/World/critter-geometry.ts'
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
        for (const name of ['position', 'normal', 'aBare', 'aFirst', 'aWeights']) {
            assert.ok(geometry.getAttribute(name).array.every(Number.isFinite), name)
        }
    }
})

test('a plant is one closed skin, near by and far away', () => {
    assertOnePiece(plants.createPlantSkin(plants.NEAR))
    assertOnePiece(plants.createPlantSkin(plants.FAR))
})
