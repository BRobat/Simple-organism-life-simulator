const SYLLABLES = ["ki", "cić", "mu", "buć", "mi", "na", "fi", "fka", "u", "la", "kaw", "ka", "psi", "czka"]

/** Relatives share a color, and so they share a name too. */
export function generateName(red: number, green: number, blue: number): string {
    return [red, green, blue]
        .map((value) => SYLLABLES[Math.min(SYLLABLES.length - 1, Math.floor(value * SYLLABLES.length))])
        .join('')
}
