// npm run evolve -- [seed] [ticks] [radius]: watch the balance over a long run, without a cap getting in the way
import { GENES, GENE_COUNT, FIRST_MARKER } from '../src/Engine/Simulation/genes.ts';
import { DEFAULT_SETTINGS, Simulation, TICKS_PER_SECOND } from '../src/Engine/Simulation/simulation.ts';
import { STRIDE, SnapshotWriter } from '../src/Engine/Simulation/snapshot.ts';

const [seed = 5, ticks = 108000, radius = 16] = process.argv.slice(2).map(Number);
const s = new Simulation({
    ...DEFAULT_SETTINGS, seed, radius, organisms: 20 * radius ** 2, maxPopulation: 100 * radius ** 2,
});
const writer = new SnapshotWriter(s), buffer = new Float32Array(s.capacity * 2 * STRIDE);
const every = Math.max(1, Math.floor(ticks / 12));

for (let t = 1; t <= ticks; t++) {
    s.step();
    if (t % every) continue;
    const { stats } = writer.write(buffer, 0), n = stats.population || 1;
    const share = (count: number) => `${Math.round(count / n * 100)}%`;
    console.log(`\n${(t / TICKS_PER_SECOND / 60).toFixed(0)} min: ${stats.population} critters, sun ${share(stats.sunFeeders)}, `
        + `plants ${share(stats.grazers)}, meat ${share(stats.meatEaters)}, in water ${share(stats.swimming)}, sick ${share(stats.sick)}, `
        + `deaths ${JSON.stringify(stats.deaths)}`);
    // mean and standard deviation: a deviation near 0 means everyone has settled on the same value
    console.log(GENES.slice(0, FIRST_MARKER).map((name, g) => {
        let sum = 0, squares = 0;
        for (let k = 0; k < s.population; k++) {
            const value = s.genes[s.alive[k] * GENE_COUNT + g];
            sum += value; squares += value * value;
        }
        return `${name} ${(sum / n).toFixed(2)}±${Math.sqrt(Math.max(0, squares / n - (sum / n) ** 2)).toFixed(2)}`;
    }).join('  '));
}
