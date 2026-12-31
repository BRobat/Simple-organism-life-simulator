// npm run bench: how long a tick takes at different population sizes
import { DEFAULT_SETTINGS, Simulation, TICKS_PER_SECOND } from '../src/Engine/Simulation/simulation.ts';

for (const [organisms, plants, radius] of [[3000, 9000, 16], [10000, 20000, 22], [20000, 20000, 30], [20000, 40000, 30]]) {
    const s = new Simulation({ ...DEFAULT_SETTINGS, seed: 4, organisms, plants, maxPopulation: organisms, maxPlants: plants, radius });
    for (let t = 0; t < 100; t++) s.step();
    const start = performance.now(), ticks = 200;
    for (let t = 0; t < ticks; t++) s.step();
    const ms = (performance.now() - start) / ticks;
    console.log(`${String(s.animals).padStart(5)} animals, ${String(s.plants).padStart(5)} plants: ${ms.toFixed(1)} ms per tick, up to ${(1000 / ms / TICKS_PER_SECOND).toFixed(1)}x speed`);
}
