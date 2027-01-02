import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BODY_SHAPE, packed, writeBody } from '../src/Engine/Simulation/body.ts'
import { GENES, GENE_COUNT, founderGenes, inherit } from '../src/Engine/Simulation/genes.ts'
import type { GeneName } from '../src/Engine/Simulation/genes.ts'
import { Random } from '../src/Engine/Simulation/random.ts'
import { DEFAULT_SETTINGS, Simulation } from '../src/Engine/Simulation/simulation.ts'
import { NAME_PARTS, generateName } from '../src/Engine/Utils/name-generator.ts'

const named = (genes: Float32Array) => generateName(Object.fromEntries(GENES.map((gene, g) => [gene, genes[g]])) as Record<GeneName, number>)

test('every gene has a say in the name, exactly once', () => {
    assert.deepEqual(NAME_PARTS.flat().sort(), [...GENES].sort())
    for (let g = 0; g < GENE_COUNT; g++) {
        const names = [0, 0.25, 0.5, 0.75, 1].map((value) => named(new Float32Array(GENE_COUNT).fill(0.5).fill(value, g, g + 1)))
        assert.ok(new Set(names).size > 1, GENES[g])
    }
})

test('children mostly share the name of their parent, and strangers do not', () => {
    const random = new Random(3), names = new Set<string>()
    let same = 0
    for (let n = 0; n < 400; n++) {
        const genes = new Float32Array(GENE_COUNT), child = new Float32Array(GENE_COUNT)
        founderGenes(random, genes, 0, 'mixed', false)
        inherit(random, genes, 0, -1, 0, child)
        names.add(named(genes))
        if (named(genes) === named(child)) same++
    }
    assert.ok(names.size > 250, `${names.size} names for 400 strangers`)
    assert.ok(same > 200, `${same} of 400 children are called like their parent`)
})

test('every gene shows on the body of an animal', () => {
    // these show in the record next to the body: its size and its colour
    const elsewhere = ['size', 'red', 'green', 'blue', 'roots']
    const body = (gene: number, value: number) => {
        const s = new Simulation({ ...DEFAULT_SETTINGS, seed: 4, organisms: 0, plants: 0 }), out = new Float32Array(BODY_SHAPE)
        const genes = new Float32Array(GENE_COUNT).fill(0.3)
        if (gene >= 0) genes[gene] = value
        s.release('design', [1, 0, 0], 0.1, 1, 0, genes)
        writeBody(s, s.alive[0], out, 0)
        return Array.from(out).join()
    }
    const usual = body(-1, 0)
    for (const [g, gene] of GENES.entries()) if (!elsewhere.includes(gene)) assert.notEqual(body(g, 0.45), usual, gene)
})

test('four numbers fit into one float', () => {
    const value = Math.fround(packed(1, 0, 0.5, 1))
    const back = [1, 64, 4096, 262144].map((unit) => Math.floor(value / unit) % 64 / 63)
    back.forEach((number, k) => assert.ok(Math.abs(number - [1, 0, 0.5, 1][k]) < 0.01))
})
