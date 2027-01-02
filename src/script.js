import Engine from './Engine/engine.ts'
import Preview from './Engine/World/preview.ts'
import { CRAFTS } from './Engine/Simulation/crafts.ts'
import { GENES, G, SAFE_LAND, SAFE_SWIM } from './Engine/Simulation/genes.ts'
import { MEMES, M, reason } from './Engine/Simulation/culture.ts'
import { TICKS_PER_SECOND, dayOf } from './Engine/Simulation/simulation.ts'
import { HOUSES } from './Engine/Simulation/structures.ts'
import { PEOPLES } from './Engine/Simulation/war.ts'
import { generateName } from './Engine/Utils/name-generator.ts'

const engine = new Engine(document.querySelector('canvas.webgl'))
const byId = (id) => document.getElementById(id)

const show = (id, visible) => { byId(id).hidden = !visible }
const DIALOGS = ['basicInfo', 'restartBox', 'builderBox']
const openDialog = (id) => DIALOGS.forEach((other) => show(other, other === id))
byId('showInfoAction').addEventListener('click', () => openDialog('basicInfo'))
byId('closeInfoAction').addEventListener('click', () => show('basicInfo', false))
byId('showRestartBox').addEventListener('click', () => openDialog('restartBox'))
byId('closeRestartAction').addEventListener('click', () => show('restartBox', false))
// on small screens the numbers would cover the planet
if (window.innerWidth < 720) byId('infoBox').open = false

const press = (button, pressed) => button.setAttribute('aria-pressed', pressed)
byId('orbitAction').addEventListener('click', () => {
    engine.camera.orbiting = !engine.camera.orbiting
    press(byId('orbitAction'), engine.camera.orbiting)
})

// --- Tools ---

const touch = window.matchMedia('(pointer: coarse)').matches
const BRUSH_HINT = touch ? 'drag (two fingers move the view)' : 'hold and drag (arrow keys move the view, right button turns it)'
const CLICK = touch ? 'Tap' : 'Click'
const TOOLS = [
    { tool: 'look', label: 'Look' },
    { tool: 'spawn', label: 'Spawn', hint: `${CLICK} land or sea to release animals or plants` },
    { tool: 'volcano', label: 'Volcano', danger: true, hint: `${CLICK} where it should erupt`, divide: true },
    { tool: 'meteorite', label: 'Meteorite', danger: true, hint: `${CLICK} where it should hit` },
    { tool: 'raise', label: 'Raise', hint: `Raise the ground: ${BRUSH_HINT}`, divide: true },
    { tool: 'lower', label: 'Lower', hint: `Lower the ground: ${BRUSH_HINT}` },
    { tool: 'smooth', label: 'Smooth', hint: `Smooth the ground: ${BRUSH_HINT}` },
    { tool: 'level', label: 'Level', hint: `Level to where you start: ${BRUSH_HINT}` },
]

const toolButtons = new Map()
const useTool = (tool) => {
    const { hint } = TOOLS.find((entry) => entry.tool === tool)
    engine.tools.use(tool)
    toolButtons.forEach((button, name) => press(button, name === tool))
    show('toolOptions', Boolean(hint))
    show('strengthBox', engine.tools.isBrush)
    show('releases', tool === 'spawn')
    show('countBox', tool === 'spawn')
    byId('toolHint').textContent = hint ?? ''
}
for (const { tool, label, danger, divide } of TOOLS) {
    if (divide) byId('toolbar').append(Object.assign(document.createElement('div'), { className: 'divider' }))
    const button = document.createElement('button')
    button.className = danger ? 'link danger' : 'link'
    button.textContent = label
    button.addEventListener('click', () => useTool(tool))
    byId('toolbar').append(button)
    toolButtons.set(tool, button)
}
// Everyone released with one click is one family, except for the mixed ones
const RELEASES = { mixed: 'Mixed', plants: 'Plants', mushrooms: 'Mushrooms', sunFeeders: 'Sun feeders', plantEaters: 'Plant eaters', meatEaters: 'Meat eaters', copies: 'Copies', design: 'Your critter' }
const releaseButtons = new Map()
const useRelease = (kind) => {
    engine.tools.release = kind
    releaseButtons.forEach((button, name) => press(button, name === kind))
}
for (const [kind, label] of Object.entries(RELEASES)) {
    const button = document.createElement('button')
    button.className = 'link'
    button.textContent = label
    button.addEventListener('click', () => useRelease(kind))
    byId('releases').append(button)
    releaseButtons.set(kind, button)
}
useRelease('mixed')
/** Copies need a living critter to copy: the selected one. */
const updateCopies = (name) => {
    const button = releaseButtons.get('copies')
    button.hidden = !name
    button.textContent = `Copies of ${name}`
    if (!name && engine.tools.release === 'copies') useRelease('mixed')
}

useTool('look')
window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { show('builderBox', false); useTool('look'); engine.world.follow(false) }
    if (event.key === 'f' && !(event.target instanceof HTMLInputElement) && !event.ctrlKey && !event.metaKey) toggleFollow()
})

byId('sizeInput').addEventListener('input', (event) => {
    engine.tools.size = Number(event.target.value)
    byId('sizeValue').textContent = engine.tools.size.toFixed(1)
})
byId('countInput').addEventListener('input', (event) => {
    engine.tools.count = Number(event.target.value)
    byId('countValue').textContent = event.target.value
})
byId('strengthInput').addEventListener('input', (event) => {
    engine.tools.strength = Number(event.target.value) / 100
    byId('strengthValue').textContent = `${event.target.value}%`
})

const SPEEDS = [0, 0.5, 1, 1.5, 2, 3, 4, 6, 8, 12, 16]
byId('speedInput').addEventListener('input', (event) => {
    const speed = SPEEDS[Number(event.target.value)]
    engine.world.setSpeed(speed)
    byId('speedValue').textContent = speed === 0 ? 'paused' : `${speed}x`
})

// drawing shadows takes about as long as drawing the rest
byId('shadowsInput').addEventListener('change', (event) => { engine.world.light.sun.castShadow = event.target.checked })

// --- Restart settings ---

const SETTINGS = [
    { key: 'organisms', label: 'animals', min: 0, max: 20000, step: 100 },
    { key: 'plants', label: 'plants', min: 0, max: 40000, step: 500 },
    { key: 'maxPopulation', label: 'animal limit', min: 1000, max: 20000, step: 1000 },
    { key: 'maxPlants', label: 'plant limit', min: 1000, max: 40000, step: 1000 },
    { key: 'radius', label: 'size of planet', min: 4, max: 30, step: 1 },
    { key: 'water', label: 'water', min: 0, max: 100, step: 5, scale: 100, unit: '%' },
    { key: 'mountains', label: 'mountains', min: 0, max: 2, step: 0.1 },
    { key: 'gravity', label: 'gravity factor', min: 0.3, max: 2, step: 0.1 },
    { key: 'disease', label: 'disease', min: 0, max: 5, step: 0.5 },
    { key: 'sunlight', label: 'sun power', min: 0.25, max: 3, step: 0.25 },
    { key: 'volcanoes', label: 'volcanoes', min: 0, max: 5, step: 0.5 },
]

const inputs = {}
const addSetting = (id, label, input) => {
    const box = document.createElement('div')
    box.className = 'inputs-box'
    const name = document.createElement('label')
    name.textContent = label
    name.htmlFor = input.id = id
    box.append(name, input)
    byId('settings').append(box)
    return box
}

for (const { key, label, min, max, step, scale = 1, unit = '' } of SETTINGS) {
    const input = document.createElement('input')
    Object.assign(input, { type: 'range', min, max, step })
    input.value = engine.world.settings[key] * scale
    const value = document.createElement('label')
    const update = () => { value.textContent = input.value + unit }
    input.addEventListener('input', update)
    update()
    addSetting(`${key}Input`, label, input).append(value)
    inputs[key] = () => Number(input.value) / scale
}

const seedInput = document.createElement('input')
Object.assign(seedInput, { type: 'number', min: 0, step: 1, value: engine.world.settings.seed })
const randomSeed = document.createElement('label')
const randomSeedInput = document.createElement('input')
randomSeedInput.type = 'checkbox'
randomSeedInput.checked = true
randomSeed.append(randomSeedInput, ' new seed every time')
addSetting('seedInput', 'seed', seedInput).append(randomSeed)
seedInput.addEventListener('input', () => { randomSeedInput.checked = false })

byId('restartAction').addEventListener('click', () => {
    if (randomSeedInput.checked) seedInput.value = Math.floor(Math.random() * 1e6)
    const settings = Object.fromEntries(Object.entries(inputs).map(([key, read]) => [key, read()]))
    settings.seed = Math.floor(Number(seedInput.value)) || 0
    settings.maxPopulation = Math.max(settings.maxPopulation, settings.organisms)
    settings.maxPlants = Math.max(settings.maxPlants, settings.plants)
    engine.resetSimulation(settings)
    // an empty planet is waiting for life
    useTool(settings.organisms === 0 ? 'spawn' : 'look')
    show('restartBox', false)
})

// --- Live info ---

const ACTIVITIES = ['resting', 'wandering', 'grazing', 'hunting', 'eating meat', 'running away', 'fighting', 'growing', 'dormant', 'on a raid', 'milking', 'trading']
const PLANTS = { herb: 'herb or bush', tree: 'tree', cactus: 'cactus', seaweed: 'seaweed', mushroom: 'mushroom', trap: 'meat-eating plant' }
const TOOLS_HELD = ['nothing', 'a stone', 'a stick', 'a bone', 'coal', 'copper ore', 'a copper axe', 'clay', 'a sharp flake', 'a pot', 'fibre', 'a hide', 'a basket', 'a cloak', 'a bronze axe']
const nameTool = (kind) => kind > 15 ? `${TOOLS_HELD[kind & 15]} joined with ${TOOLS_HELD[kind >> 4]}` : TOOLS_HELD[kind]
const TRICKS = ['cutting and cracking', 'reaching high', 'hitting', 'making fire', 'mining', 'what fire does', 'windmills', 'steam engines', 'joining things', 'splitting stone', 'weaving and sewing']
const EXPERTS = ['miners', 'smiths and potters', 'weavers and toolmakers', 'traders', 'fighters']
const known = (knows) => TRICKS.filter((_, k) => knows >> k & 1).join(', ') || 'nothing yet'
const MACHINES = [, 'windmill', 'steam engine']
const HOUSE_NAMES = { tent: 'tents', fort: 'forts', longhouse: 'longhouses', granary: 'granaries', earthHouse: 'earth houses', nest: 'nests', burrow: 'holes' }
/** A people is named after the colour of its sign. */
const peopleName = (hue) => {
    const k = Math.floor(hue * PEOPLES) % PEOPLES, name = generateName((k * 0.618) % 1, (k * 0.381) % 1, (k * 0.271) % 1)
    return name.charAt(0).toUpperCase() + name.slice(1)
}
/** These do nothing until somebody takes root. */
const HIDDEN_GENES = ['red', 'green', 'blue']
const readable = (name) => name.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`)

const row = (name, value) => {
    const element = document.createElement('div')
    element.className = 'info-row'
    const label = document.createElement('span')
    label.textContent = name
    if (value instanceof Element) {
        element.append(label, value)
    } else {
        const text = document.createElement('span')
        text.textContent = value
        element.append(label, text)
    }
    return element
}

const title = (text) => {
    const element = document.createElement('h3')
    element.textContent = text
    return element
}

const bar = (share) => {
    const element = document.createElement('div')
    element.className = 'gene-bar'
    const fill = document.createElement('div')
    fill.style.width = `${Math.round(share * 100)}%`
    element.append(fill)
    return element
}

const worldRows = () => {
    const { stats, rate, settings } = engine.world
    if (!stats) return []
    const deaths = Object.entries(stats.deaths).filter(([, count]) => count > 0)
    return [
        row('FPS', Math.round(engine.time.currentFPS)),
        // less than the slider says when there is too much going on for this computer
        row('speed reached', `${(rate / TICKS_PER_SECOND).toFixed(1)}x`),
        row('Seed', settings.seed),
        title('Plants'),
        row('trees', stats.trees),
        row('herbs and bushes', stats.plants - stats.trees - stats.cacti - stats.seaweeds - stats.mushrooms - stats.traps),
        row('cacti', stats.cacti),
        row('seaweed', stats.seaweeds),
        row('mushrooms', stats.mushrooms),
        row('meat-eating plants', stats.traps),
        row('sprouted', stats.plantBirths),
        row('eaten up', stats.plantsEaten),
        row('evolved from animals', stats.tookRoot),
        title('Animals'),
        row('sun feeders', stats.sunFeeders),
        row('plant eaters', stats.grazers),
        row('meat eaters', stats.meatEaters),
        row('in water', stats.swimming),
        row('sick', stats.sick),
        row('filth around them', `${Math.round(stats.filth * 100)}%`),
        row('born', stats.births),
        row('evolved from plants', stats.pulledUp),
        title('Tools'),
        row('holding something', stats.holding),
        ...TRICKS.map((trick, k) => row(`know ${trick}`, stats.knowing[k])),
        row('found out alone', stats.discoveries),
        row('learned by watching', stats.lessons),
        row('learned from old houses', stats.studied),
        row('stones split', stats.flaked),
        row('pots made', stats.potted),
        row('baskets and cloaks made', stats.woven),
        row('worn now', stats.worn),
        row('bronze cast', stats.alloyed),
        row('tools joined', stats.joined),
        row('joined tools in use', stats.joinedHeld),
        title('Culture'),
        row('have a culture', stats.carriers[M.sign]),
        ...stats.peoples.map((count, k) => [count, k]).filter(([count]) => count > 0).sort((a, b) => b[0] - a[0]).slice(0, 3)
            .map(([count, k]) => row(`the ${peopleName((k + 0.5) / PEOPLES)}`, count)),
        ...MEMES.map((meme, m) => [meme, m]).filter(([, m]) => m !== M.sign && stats.carriers[m] > 0).map(([meme, m]) => row(meme, bar(stats.customs[m]))),
        row('new ideas', stats.ideas),
        row('ideas copied', stats.copied),
        row('meals shared', stats.gifts),
        row('seeds planted', stats.planted),
        row('of those, in fields', stats.fields),
        row('milk', Math.round(stats.milked)),
        title('Specialists and trade'),
        ...EXPERTS.map((name, k) => row(name, stats.experts[k])),
        row('bargains', stats.trades),
        title('War'),
        ...stats.wars.slice(0, 4).map(([a, b]) => row(`${peopleName((a + 0.5) / PEOPLES)} and ${peopleName((b + 0.5) / PEOPLES)}`, 'at war')),
        ...(stats.wars.length > 4 ? [row('more wars', stats.wars.length - 4)] : []),
        row('fallen', stats.fallen),
        row('raids', stats.raids),
        row('houses razed', stats.razed),
        title('Building'),
        ...HOUSES.map((house, k) => row(HOUSE_NAMES[house], stats.houses[k])),
        row('at home', stats.atHome),
        row('food in store', Math.round(stats.inStore)),
        row('earth moved', Math.round(stats.earth)),
        title('Industry'),
        row('windmills', stats.mills),
        row('steam engines', stats.engines),
        row('smoke in the air', `${Math.round(stats.smog * 100)}%`),
        title('Fire and copper'),
        row('hearths burning', stats.fires),
        row('wood and coal kept', Math.round(stats.fuel)),
        row('burnt down', stats.burntDown),
        row('coal and ore dug', stats.mined),
        row('copper made', stats.smelted),
        row('have a copper axe', stats.copper),
        title('Disasters'),
        row('eruptions', stats.eruptions),
        row('meteorites', stats.impacts),
        ...(deaths.length ? [title('Deaths')] : []),
        ...deaths.map(([cause, count]) => row(readable(cause), count)),
    ]
}

const critterRows = (critter) => {
    const { genes, traits, plant, growth } = critter
    return [
        ...(plant ? [row('kind', PLANTS[plant])] : []),
        row('is', ACTIVITIES[critter.activity] + (critter.sick ? ', sick' : '')),
        row('health', `${Math.round(critter.hp)} / ${Math.round(traits.maxHp * (plant ? growth * growth : growth))}`),
        row('energy', `${Math.round(critter.energy)} / ${Math.round(traits.maxEnergy)}`),
        row('age', `${Math.round(critter.age / traits.lifespan * 100)}%`),
        row('generation', critter.generation),
        ...(traits.grasp > 0 ? [row('holds', nameTool(critter.holding)), row('wears', TOOLS_HELD[critter.wears]), row('knows', known(critter.knows)),
            ...CRAFTS.map((craft, k) => [craft, critter.practice[k]]).filter(([, value]) => value > 0.1).map(([craft, value]) => row(`good at ${craft}`, bar(value)))] : []),
        ...(plant && traits.fruit > 0 ? [row('fruit', bar(critter.ripe / traits.fruit))] : []),
        ...(critter.home ? [
            title('Home'),
            row('kind', readable(critter.home.house)),
            ...(critter.home.den ? [] : [
            row('well built', bar(critter.home.work)),
            row('sticks', Math.ceil(critter.home.wood)),
            row('stones', Math.round(critter.home.stone)),
            row('food', Math.round(critter.home.store)),
            ...(critter.home.machine ? [row(MACHINES[critter.home.machine], critter.home.runs ? 'running' : 'stands still')] : []),
            row('fire', `${critter.home.burning ? 'burning' : 'out'}, ${Math.round(critter.home.fuel)} fuel`),
            ]),
        ] : []),
        ...(critter.memes[M.sign] >= 0 ? [
            title('Culture'),
            row('people', peopleName(critter.memes[M.sign])),
            ...MEMES.map((meme, m) => [meme, critter.memes[m]]).filter(([meme, value]) => meme !== 'sign' && value >= 0).map(([meme, value]) => row(meme, bar(value))),
        ] : []),
        title('Genes'),
        ...Object.entries(genes).filter(([gene]) => !HIDDEN_GENES.includes(gene)).map(([gene, value]) => row(readable(gene), bar(value))),
    ]
}

// --- Following ---

const toggleFollow = () => { engine.world.follow(!engine.world.following); updateFollow() }
byId('followAction').addEventListener('click', toggleFollow)
byId('stopFollowAction').addEventListener('click', toggleFollow)

const nameOf = ({ genes }) => {
    const name = generateName(genes)
    return name.charAt(0).toUpperCase() + name.slice(1)
}

let followedUid = 0, followedName = '', note = '', noteUntil = 0
const say = (text) => { note = text; noteUntil = performance.now() + 4000 }
engine.world.onSuccession = (critter) => {
    // a closed panel stays closed when the next one takes over
    if (closed === followedUid) closed = critter.uid
    followedUid = critter.uid
    say(`It died. Following another ${followedName}`)
}
engine.world.onExtinction = () => say(`The last ${followedName} died`)
const updateFollow = () => {
    const { following, selected } = engine.world
    if (following && selected) {
        // the name drifts with the genes, so it is taken from the one followed now
        followedUid = selected.uid
        followedName = nameOf(selected)
    }
    const noted = performance.now() < noteUntil
    press(byId('followAction'), following)
    byId('followAction').textContent = following ? 'Following' : 'Follow'
    show('stopFollowAction', following)
    show('followBox', following || noted)
    byId('followText').textContent = noted ? note : `Following ${followedName}`
}

/** Uid of the critter whose panel was closed. It stays closed until another one is clicked. */
let closed = 0
byId('closeCritterAction').addEventListener('click', () => {
    closed = engine.world.selected?.uid ?? 0
    show('critterBox', false)
})

const count = (number) => number.toLocaleString('en-US')

setInterval(() => {
    const { stats, selected } = engine.world
    byId('population').textContent = !stats ? 'Growing a planet...'
        : stats.population + stats.plants > 0 ? `${count(stats.population)} animals, ${count(stats.plants)} plants`
        : Object.values(stats.deaths).some(Boolean) || stats.plantDeaths ? 'Everyone died' : 'No critters yet'
    byId('day').textContent = stats ? `Day ${count(dayOf(stats.tick))}` : ''
    byId('worldInfo').replaceChildren(...worldRows())

    updateFollow()
    const visible = selected !== undefined && selected.uid !== closed
    show('critterBox', visible)
    if (!visible) return updateCopies()
    const name = nameOf(selected)
    byId('critterName').textContent = name
    updateCopies(name)
    byId('critterInfo').replaceChildren(...critterRows(selected))
}, 300)

// --- Builder ---

const design = new Float32Array(GENES.length).fill(0.4)
Object.entries({ roots: 0.1, diet: 0.1, photosynthesis: 0.1, swimming: 0.15, red: 0.35, green: 0.6, blue: 0.75 })
    .forEach(([gene, value]) => { design[G[gene]] = value })
releaseButtons.get('design').hidden = true
let preview
const designInputs = []
/** Below 0 is a meme it does not have. */
const designMemes = new Float32Array(MEMES.length).fill(-1)
const memeInputs = []

const describeDesign = ({ traits, plant }) => {
    const { photoGain, plantGain, meatGain, swim, damage } = traits
    const best = Math.max(photoGain, plantGain, meatGain)
    const eats = best === photoGain ? 'lives off sunlight' : best === plantGain ? 'eats plants'
        : !plant ? 'eats meat' : damage > 0 ? 'bites whoever comes close' : 'lives off the dead'
    const kind = plant ? PLANTS[plant] : 'animal'
    const place = swim < SAFE_SWIM ? 'drowns in deep water' : swim > SAFE_LAND ? 'dries out on land' : 'survives on land and in water'
    const hands = traits.grasp > 0.1 ? ', can hold tools' : ''
    return `${kind.charAt(0).toUpperCase()}${kind.slice(1)}: ${eats}, ${place}${hands}`
}
const updateDesign = () => {
    preview.show(design)
    // culture takes a brain
    const clever = reason(preview.traits.wits) > 0
    memeInputs.forEach((input) => { input.disabled = !clever })
    byId('designCulture').textContent = clever ? 'Culture' : 'Culture (needs more brain)'
    preview.show(design, clever ? designMemes[M.sign] : -1)
    byId('designName').textContent = nameOf({ genes: Object.fromEntries(GENES.map((gene, g) => [gene, design[g]])) })
    byId('designText').textContent = describeDesign(preview)
}
const designSlider = (name, id, min, value, onInput) => {
    const box = document.createElement('div'), label = document.createElement('label'), input = document.createElement('input')
    box.className = 'slider'
    label.textContent = readable(name)
    label.htmlFor = input.id = id
    Object.assign(input, { type: 'range', min, max: 1, step: 0.01 })
    input.value = value
    input.addEventListener('input', () => { onInput(Number(input.value)); updateDesign() })
    box.append(label, input)
    byId('designGenes').append(box)
    return input
}
GENES.forEach((gene, g) => designInputs.push(designSlider(gene, `${gene}Gene`, 0, design[g], (value) => { design[g] = value })))
const cultureTitle = document.createElement('p')
cultureTitle.id = 'designCulture'
cultureTitle.className = 'builder-title'
byId('designGenes').append(cultureTitle)
// all the way to the left it goes by instinct
MEMES.forEach((meme, m) => memeInputs.push(designSlider(meme, `${meme}Meme`, -0.05, -0.05, (value) => { designMemes[m] = value < 0 ? -1 : value })))
byId('showBuilder').addEventListener('click', () => {
    openDialog('builderBox')
    preview ??= new Preview(byId('designCanvas'))
    updateDesign()
})
byId('closeBuilderAction').addEventListener('click', () => show('builderBox', false))
byId('randomDesignAction').addEventListener('click', () => {
    designInputs.forEach((input, g) => { input.value = Math.random(); design[g] = Number(input.value) })
    updateDesign()
})
byId('spawnDesignAction').addEventListener('click', () => {
    engine.tools.design = design.slice()
    engine.tools.memes = designMemes.slice()
    releaseButtons.get('design').hidden = false
    releaseButtons.get('design').textContent = byId('designName').textContent
    show('builderBox', false)
    useRelease('design')
    useTool('spawn')
})
engine.time.on('tick', () => { if (!byId('builderBox').hidden) preview.update(engine.time.delta) })
