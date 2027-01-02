# SOLS 2, a Simple Organism Life Simulator

A planet where everything alive is a critter. They evolve into plants, hunters, farmers and builders, pass on what they learn, and
some of them work out fire, copper and steam.

It shares its name and its idea with the first SOLS (https://bartrobat.com/projects/sols) and was rebuilt from the ground up. The first version is on the branch `SOLS-v1`.

## Setup
Download [Node.js](https://nodejs.org/en/download/) (22 or newer to run the tests).
Run this followed commands:

``` bash
# Install dependencies (only the first time)
npm install

# Run the local server at localhost:5173
npm run dev

# Build for production in the dist/ directory
npm run build

# Check types, run the tests, measure tick times
npm run typecheck
npm test
npm run bench
```

## How it works

The simulation (`src/Engine/Simulation`) runs in a Web Worker and knows nothing about rendering, so it also runs in Node.
The page only draws the snapshots it receives. Each of them takes time from the simulation, so there are fewer while time
runs fast, and the page then draws at most 30 frames per second, or 20 when the computer still cannot keep up.
Now and then everyone gets a new id, so that neighbours are close in memory too (`tidy`): only `uid` says for good who is who.

| File | What is in it |
| --- | --- |
| `terrain.ts` | procedural heightmap on a cube-sphere, sea level, rain and cold in each cell, terrain brushes |
| `genes.ts` | the genes, their trade-offs (`express`) and inheritance |
| `simulation.ts` | behaviour, interactions, plants, soil, energy, births and deaths. The balance constants are at the top |
| `disasters.ts` | volcanoes and meteorites: they change the heightmap, burn and spread ash |
| `culture.ts` | memes: habits that are copied from others |
| `structures.ts` | the huts critters build |
| `items.ts` | stones, sticks, bones, coal, ore and copper on the ground, and the skills |
| `grid.ts` | neighbour search |
| `snapshot.ts` | packs the state for the GPU, picking, info about one critter |
| `ground.ts` | what the ground looks like, for the page |
| `worker.ts`, `protocol.ts` | the loop, and the messages between worker and page |

Animals (`World/critters.ts`) and plants (`World/plants.ts`) are two instanced draw calls each (`World/crowd.ts`): a detailed
model near the camera and a simple one far away. Plants work the same way as what follows, with `World/plant-geometry.ts` and
`shaders/plant`; since they stand still, their snapshots only come four times per second.
A plant is one closed skin too: a tube from the root to the top, whose outline the shader picks, with leaves, arms, thorns and
fruit pulled out of it.
Both are one closed skin with every body part a critter can have, modelled as a coarse cage and rounded off
(`World/critter-geometry.ts`, `World/skin.ts`), and `shaders/critter/vertex.glsl` shapes and
poses them from the traits (`Simulation/body.ts`). `Simulation/gait.ts` turns the jumpy moves of the simulation into those of
a body: slow ones walk with their feet planted, fast ones bound, and nobody turns at once. Nothing reads that back.

The builder (`World/preview.ts`) draws one critter with the same code, from genes set by hand.

The sun's shadow map (`World/light.ts`) only covers the ground in view. `World/soft-shadows.ts` smooths its edges.

The camera (`rig.ts`, `camera.ts`) hangs on an arm fixed to a point on the ground, so moving slides that point over the planet
and turning, tilting and zooming go around it. When it follows a critter, the critter is that point. If the critter dies,
the worker selects a relative (`successor` in `snapshot.ts`), and the camera glides over.

### Plants and soil

There is no grass: plants are critters. One whose `roots` gene is above `ROOTED` stays where it is, and `expressRooted` in
`genes.ts` turns the same genes into another kind of body. Whether it is a tree, a cactus, seaweed, a mushroom or a trap is
only a name for what its genes add up to (`plantKind` in `snapshot.ts`).

- Plants need light, rain (`terrain.moisture`) and nutrients (`soil`). Taller neighbours take the light, and seeds need a gap to sprout in.
- The sun gives every area only so much (`SUN_POWER`, and the `sunlight` setting: "sun power" in the page). All leaves there share it, taller ones get more, and the same light feeds sun animals. Nothing keeps anybody apart: where there are too many, they do not get enough (`shareSun`).
- Energy is not made on the way. A plant is worth to its eater what it cost to grow (`richness`), so a small one is a small meal. A body costs what it will be worth as a carcass, and the young get no more than their parents give (`energyIn`). So there can only be a few hunters for many plant eaters, and a test adds it all up.
- Everything dead, and droppings, become `litter`, which rots into `soil`. Mushrooms live off litter and speed that up.
- Grazers strip grown plants down to a stump that grows back. Sprouts are eaten whole. Height, thorns and poison protect; climbers and big animals reach further, `immunity` helps against poison.
- Animals that eat fruit drop the seeds somewhere else.
- Some roots already help sun feeders that rest, which is how animals become plants. It is rare, in both directions, because the way there is hard: half a root slows an animal down, shallow roots hardly feed a plant, and the gene changes in small steps.
- Plants live in strides of 16 ticks, which makes them about ten times cheaper than animals.

### Tools

- `hands` lets a critter hold one thing, `brain` lets it find out what the thing is for. Hands are the front legs, and fins and armor make them clumsy.
- `upright` is walking on the hind legs. It frees the hands, sees further and reaches higher, but is slower, climbs worse and shows the belly. Hands are only good with it, so the two tend to evolve together.
- Stones lie in the mountains and at volcanoes, sticks fall from trees, bones are left by carcasses. They run out where they are used a lot, wear out and rot.
- Nothing says what a thing is for. Every material has a hardness, a weight, a length and a toughness (`materials.ts`), and these decide how well it cuts, reaches and hits. So a stone cracks armor, a stick reaches into trees and a bone makes a good club, and each does the other jobs a little too.
- Two things can be joined, if somebody finds out how. An edge on a handle cuts better, a weight on a long arm hits harder, two sticks reach further. Too heavy a tool is hard to swing for the small. The weakest part breaks first, and the rest stays in the hand. There is no list of recipes, and most pairs are useless.
- A cutting edge also takes wood off trees, digs, and moves earth.
- Things can change (`struck`, `fired`). A blow splits a stone into a flake, which is sharper and lighter and does not last. Fire turns ore into copper, and clay from the shore into pots. Pots stand at the house, where up to four hold more food and keep it for longer.
- Small plants leave fibre and big carcasses leave a hide. Hands make a basket of the one and a cloak of the other. Both are worn on the back: a cloak keeps warm and softens blows, a basket holds more on a trip or a raid. Copper joined with ore becomes bronze in the fire, which is harder and lasts longer.
- What a critter knows is not inherited. It is found out by trying (`use`), seen from a neighbour who is doing it, or told by one with a culture, who picks something it knows itself (`think`). The young learn twice as fast.
- A house keeps traces of what was done in it (`Structures.traces`). Whoever lives there later can work it out from them, so a skill can outlive those who had it, for as long as the house stands.

### Culture

- With enough `brain` a critter carries memes: values from 0 to 1, like genes, that it copies from neighbours. Nobody is born with any.
- `fierceness`, `caution` and `togetherness` bend an instinct, the more the bigger the brain. `sharing` feeds hungry friends, `restraint` spares plants, `planting` gives seeds a better start.
- One meme is copied at a time, with small mistakes, and replaces an old one only when the other critter is better fed. Now and then somebody invents one.
- `sign` is the colour of a painted band. Those with about the same colour are a people and hardly attack each other.

### Crafts and trade

- Whoever does something gets better at it (`crafts.ts`): digging, firing, handwork, trading and fighting. Doing something else makes it fade. Nobody is given a job, but the good ones find the work more worthwhile, so they do more of it. Masters pass a part of what they can do on to those around them.
- A house keeps spare things on a shelf, and who lives there takes what it needs.
- Everything has a price in every house (`trade.ts`), which falls with how much of it is there. `trading` makes a critter carry what is cheap at home to a neighbour where it is dear, and bring back what is dear at home. Both sides have to gain, or it goes home with what it brought.
- Trade makes up for grudges, and traders learn from the traces in the houses they visit. Nobody trades with a people it is at war with.

### Building

- Anybody can have a den, whatever its brain: a nest of a stick or some fibre for those with hands, a hole for those with claws. It is a place to sleep and to raise young, which stay in until they get hungry. Empty ones are used again. Whoever can plan makes a house of its den.
- A house takes more brain than other habits, because it has to be planned (`foresight`). The cleverer those who add to it, the better it is built (`Structures.work`), and that decides how comfortable it is and how long it stands.
- Who slept well is `rested` for a while, needs less, heals faster, and has young that grow faster and start with more. Good houses also keep the dirt out. Who lives in one comes to like building.
- `building` makes critters with hands carry sticks and stones home. The first stick starts a hut, six finish it, and stones around it protect those inside. Huts wear out, burn, and drown when the ground sinks.
- A hut belongs to the people of whoever started it. They sleep there at night, heal faster and are harder to kill. `storing` puts spare energy in, and the hungry take it out.
- The kind of house follows from the strongest memes of whoever starts it (`houseFor`): tent, fort (protects without stones, small store), longhouse (more room and comfort), granary (large store that keeps) or earth house (lasts, does not burn).
- `earthworks` moves the ground, a few vertices at a time (`Terrain.dig`): walkers level it around home and fill up shallow water, swimmers dig the shore away. It costs energy.

### Fire and mining

- Fire, mining and smelting are skills, like the use of a stone: found out by chance, seen from others or told by them, and lost with those who know them. The memes `fire` and `mining` say how much somebody cares to do it.
- A hearth stores energy (`fuel`): 6 for a stick, 30 for coal. It burns while somebody is at home in the dark, cooks or smelts. Warmth halves what sleeping costs, cooking adds to a meal what it takes from the fuel, smoke keeps food, and animals are afraid of it. Sparks can burn a house down unless there are stones around it.
- Coal lies in clusters under the lowlands and copper under the hills (`layVeins`), a few pieces per patch, and shows as black and green ground. Volcanoes bring new ore. Mining digs pits.
- Ore and 12 fuel make a copper axe. It works as a stone and as a bone, 1.3 times as well and 8 times as long, and can be picked up by others.

### Industry

- Windmills and steam engines are two more skills, and the meme `industry` says who cares. Each costs a copper axe, stands next to a finished house and only runs while somebody lives there (`Structures.runs`).
- A mill adds `water` to the rain around it, which slowly dries up again when it stops.
- An engine needs 40 fuel to start. It digs coal for itself and ore for copper within reach (`Simulation.work`), so it grows rich and then runs dry.
- Everything that burns adds to `smog`, more on small planets. It clears slowly, and at its thickest takes 45% of the sunlight.

### Filth

- Every animal leaves `filth` on its patch of soil, the heavier the more, and so do carcasses. It fades in a few minutes, twice as fast where it rains and four times in the sea. 1 is what makes a place unhealthy.
- It keeps planets from filling up to the limit in the settings: broods take longer (7 times at 1, hardly at a half), wounds heal slower, disease breaks out by itself and spreads faster. Above 1 it also wears down health, which the young survive least. Animals steer away from it.
- `cleanliness` makes them sweep it into the soil around them, so a clean village can be denser than a herd.

### Farming and herding

- Nobody is a farmer or a herder. Both are habits (`planting`, `herding`) that bend what everybody does anyway, and they spread only when those who have them do well.
- Seeds travel in whoever eats fruit. The keener on `planting`, the longer an animal holds on to a seed until it is next to its home, the more often it swaps it for one of a plant that bears more, and the more filth it turns into soil. Fields and better crops are what comes out of that.
- `herding` makes an animal drink the milk of others and not kill them, stay near them, drive off their hunters and slaughter only out of large herds. Milk is energy the other one loses. The shy run away from it, so tameness has to evolve.

### War

- Every people keeps a grudge against every other (`Feuds` in `war.ts`), told apart by the colour of their signs. Blows, deaths and robberies add to it, also when a hunter only wanted to eat, and half of it is forgotten in two and a half minutes.
- From 0.3 on it is war: they attack each other on sight, also when they are related. How keen they are depends on aggression, `fierceness` and wits. Friends around count for both sides, help each other against enemies, and those who are outnumbered run.
- `raiding` makes them walk up to 4 units to the store of another people, in groups. They carry home food, at most 60% of what fits into them, or wood and coal from the hearth when there is none. Who can make fire and hates the owners may burn the house, less so when it has stones around it.
- Robbers are attacked by everybody they pass, with or without a grudge. The fierce also attack those who come close to their homes and are neither family nor of their people, which is how many wars start.

### Trade-offs

- `speed`, `swimming`, `climbing`, `attack`, `armor`, `vision` and `photosynthesis` share one body budget.
- Some work directly against each other: fins ruin climbing and walking, armor is slow, sinks and shades leaves, leaves slow you down and spoil digestion.
- `diet` goes from plants to meat, and being in between is worse than the average of both.
- `roots` slow you down, and above one half you never move again.
- For plants, `height` wins light and safety but has to be built and fed, `armor` keeps water in and mouths out but shades the leaves, `climbing` holds on in the cold, `fruit` and `poison` cost energy.
- `size` wins fights and light, but needs more food. Tiny bodies lose heat, so they get less out of what they eat.
- `lifespan` slows everything down: eating, moving, growing, the next brood. `fertility` gives more but smaller offspring and a shorter life.
- `immunity` protects from disease but has to be fed all the time.
- `fat` is how much somebody can store. It helps through lean times, but makes animals slower, costs plants some light, and has to be filled before there is anything left for offspring.
- `thrift` burns less, but eats, moves and catches light with less force. Both are for everybody, whatever it lives off.
- Living close together is safer from hunters, and is how diseases spread. They pass between relatives four times as easily as between strangers.
- Everything built costs upkeep.

The balance only shows over a long run. `npm run evolve` simulates a full hour (108,000 ticks) and prints who lives off
what and where the genes go. `npm run evolve -- <seed> <ticks> <radius> <share of plants>` changes the run; 0 plants shows how the first ones evolve.

Ideas for later are in [roadmap.md](roadmap.md).
