import type { GeneName } from '../Simulation/genes.ts'

const SYLLABLES = ["ki", "cić", "mu", "buć", "mi", "na", "fi", "fka", "u", "la", "kaw", "ka", "psi", "czka"]

/** Every part of a name stands for some of the genes: its looks, how it lives, its temper, and its build. */
export const NAME_PARTS: GeneName[][] = [
    ['red', 'green', 'blue', 'size', 'fat', 'thrift', 'height'],
    ['diet', 'photosynthesis', 'roots', 'swimming', 'climbing', 'fruit', 'poison'],
    ['aggression', 'fear', 'social', 'waterAffinity', 'brain', 'hands', 'upright'],
    ['speed', 'attack', 'armor', 'vision', 'lifespan', 'fertility', 'immunity'],
]
/** How much the genes of a part have to change together before it sounds different. */
const STEP = 0.7

/**
 * All genes together make the name. Close relatives share it, and a family that changes in one way only changes one part of it.
 */
export function generateName(genes: Record<GeneName, number>): string {
    return NAME_PARTS.map((part, p) => {
        // opposite signs, so that two genes that grow together do not always end up on the same syllables
        const sum = part.reduce((total, name, i) => total + (i % 2 ? -1 : 1) * (1 + 0.15 * i) * genes[name], 0)
        const step = Math.floor(sum / STEP) + p * 5
        return SYLLABLES[(step % SYLLABLES.length + SYLLABLES.length) % SYLLABLES.length]
    }).join('')
}
