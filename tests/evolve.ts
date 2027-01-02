// npm run evolve -- [seed] [ticks] [radius] [share of the usual plants]: watch the balance over a long run
import { GENES, GENE_COUNT, FIRST_MARKER } from '../src/Engine/Simulation/genes.ts';
import { M } from '../src/Engine/Simulation/culture.ts';
import { DEFAULT_SETTINGS, Simulation, TICKS_PER_SECOND } from '../src/Engine/Simulation/simulation.ts';
import { STRIDE, SnapshotWriter } from '../src/Engine/Simulation/snapshot.ts';

const [seed = 5, ticks = 108000, radius = DEFAULT_SETTINGS.radius, plants = 1] = process.argv.slice(2).map(Number);
const area = (radius / DEFAULT_SETTINGS.radius) ** 2, of = (count: number) => Math.round(count * area);
const s = new Simulation({
    ...DEFAULT_SETTINGS, seed, radius, organisms: of(DEFAULT_SETTINGS.organisms), plants: of(DEFAULT_SETTINGS.plants * plants),
    maxPopulation: of(DEFAULT_SETTINGS.maxPopulation), maxPlants: of(DEFAULT_SETTINGS.maxPlants),
});
const writer = new SnapshotWriter(s), buffer = new Float32Array(s.capacity * 2 * STRIDE);
const every = Math.max(1, Math.floor(ticks / 12));

let started = performance.now();
for (let t = 1; t <= ticks; t++) {
    s.step();
    if (t % every) continue;
    const ms = (performance.now() - started) / every;
    const { stats } = writer.write(buffer, 0), n = stats.population || 1, p = stats.plants || 1;
    const share = (count: number, all = n) => `${Math.round(count / all * 100)}%`;
    const soil = s.soil.reduce((sum, value) => sum + value, 0) / s.soil.length;
    console.log(`\n${(t / TICKS_PER_SECOND / 60).toFixed(1)} min (${ms.toFixed(1)} ms per tick): ${stats.population} animals, sun ${share(stats.sunFeeders)}, `
        + `plants ${share(stats.grazers)}, meat ${share(stats.meatEaters)}, in water ${share(stats.swimming)}, sick ${share(stats.sick)}, `
        + `deaths ${JSON.stringify(stats.deaths)}`);
    console.log(`${stats.plants} plants, trees ${share(stats.trees, p)}, cacti ${share(stats.cacti, p)}, seaweed ${share(stats.seaweeds, p)}, `
        + `mushrooms ${share(stats.mushrooms, p)}, traps ${share(stats.traps, p)}; ${stats.plantBirths} sprouted, `
        + `${stats.plantDeaths} died, ${stats.plantsEaten} of them eaten, ${stats.tookRoot} born to animals, ${stats.pulledUp} animals born to plants; ${stats.holding} hold something, know stone/stick/bone/fire/mining/smelting/mills/steam ${stats.knowing.join('/')}, on the ground ${stats.lying.join('/')}, ${stats.discoveries} discoveries, ${stats.lessons} lessons; ${stats.huts} huts (${stats.houses.join('/')}), ${stats.atHome} at home, store ${stats.inStore.toFixed(0)}, earth ${stats.earth.toFixed(0)}; fires ${stats.fires}, fuel ${stats.fuel.toFixed(0)}, ${stats.burntDown} burnt down, mined ${stats.mined}, smelted ${stats.smelted}, ${stats.copper} hold copper, ${stats.mills} mills, ${stats.engines} engines, smog ${stats.smog.toFixed(2)}; land ${(100 * s.terrain.heights.reduce((sum, h) => sum + (h > 0 ? 1 : 0), 0) / s.terrain.heights.length).toFixed(1)}%; culture: ${stats.carriers[M.sign]} with a sign, peoples ${stats.peoples.join(' ')}, customs ${stats.customs.map((c) => c.toFixed(2)).join(' ')}, ${stats.ideas} ideas, ${stats.copied} copied, ${stats.gifts} gifts, ${stats.planted} planted; soil ${soil.toFixed(2)}, litter ${(s.litter.reduce((sum, value) => sum + value, 0) / s.litter.length).toFixed(2)}`);
    // mean and standard deviation: a deviation near 0 means everyone has settled on the same value
    for (const rooted of [0, 1]) console.log((rooted ? 'plants:  ' : 'animals: ') + GENES.slice(0, FIRST_MARKER).map((name, g) => {
        let sum = 0, squares = 0, count = 0;
        for (let k = 0; k < s.population; k++) {
            if (s.traits.rooted[s.alive[k]] !== rooted) continue;
            const value = s.genes[s.alive[k] * GENE_COUNT + g];
            sum += value; squares += value * value; count++;
        }
        return `${name} ${(sum / count).toFixed(2)}±${Math.sqrt(Math.max(0, squares / count - (sum / count) ** 2)).toFixed(2)}`;
    }).join('  '));
    started = performance.now();
}
