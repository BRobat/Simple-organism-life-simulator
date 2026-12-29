import Engine from './Engine/engine.ts'
import { generateName } from './Engine/Utils/name-generator.ts'

const engine = new Engine(document.querySelector('canvas.webgl'))
const byId = (id) => document.getElementById(id)

const show = (id, visible) => { byId(id).style.display = visible ? 'block' : 'none' }
show('restartBox', false)
byId('closeInfoAction').addEventListener('click', () => show('basicInfo', false))
byId('closeRestartAction').addEventListener('click', () => show('restartBox', false))
byId('showRestartBox').addEventListener('click', () => show('restartBox', true))

let isOrbiting = false
byId('orbitAction').addEventListener('click', () => {
    engine.world.toggleOrbit()
    isOrbiting = !isOrbiting
    byId('orbitAction').innerText = isOrbiting ? 'Stop orbiting' : 'Start orbiting'
})

byId('speedInput').addEventListener('input', (event) => {
    const speed = Number(event.target.value)
    engine.world.setSpeed(speed)
    byId('speedValue').innerText = speed === 0 ? 'paused' : `${speed}x`
})

// --- Restart settings ---

const SETTINGS = [
    { key: 'organisms', label: 'number of organisms', min: 0, max: 20000, step: 100 },
    { key: 'maxPopulation', label: 'population limit', min: 1000, max: 20000, step: 1000 },
    { key: 'radius', label: 'size of planet', min: 4, max: 30, step: 1 },
    { key: 'water', label: 'water', min: 0, max: 100, step: 5, scale: 100, unit: '%' },
    { key: 'mountains', label: 'mountains', min: 0, max: 2, step: 0.1 },
    { key: 'gravity', label: 'gravity factor', min: 0.3, max: 2, step: 0.1 },
    { key: 'disease', label: 'disease', min: 0, max: 5, step: 0.5 },
    { key: 'volcanoes', label: 'volcanoes', min: 0, max: 5, step: 0.5 },
]

const inputs = {}
const addSetting = (id, label, input) => {
    const box = document.createElement('div')
    box.className = 'inputs-box'
    const name = document.createElement('label')
    name.textContent = `${label}:`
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
    engine.resetSimulation(settings)
    show('restartBox', false)
})

// --- Live info ---

const ACTIVITIES = ['resting', 'wandering', 'grazing', 'hunting', 'eating meat', 'running away', 'fighting']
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
    if (!stats) return [row('Growing a planet...', '')]
    const deaths = Object.entries(stats.deaths).filter(([, count]) => count > 0)
    return [
        row('FPS', Math.round(engine.time.currentFPS)),
        row('Ticks per second', Math.round(rate)),
        row('Seed', settings.seed),
        title(stats.population === 0 ? 'Everyone died' : `Population: ${stats.population}`),
        row('sun feeders', stats.sunFeeders),
        row('plant eaters', stats.grazers),
        row('meat eaters', stats.meatEaters),
        row('in water', stats.swimming),
        row('sick', stats.sick),
        row('volcano', engine.world.volcano?.erupting ? 'erupting!' : stats.eruptions ? `${stats.eruptions} so far` : 'quiet'),
        row('born', stats.births),
        ...(deaths.length ? [title('Deaths')] : []),
        ...deaths.map(([cause, count]) => row(readable(cause), count)),
    ]
}

const critterRows = () => {
    const critter = engine.world.selected
    if (!critter) return []
    const { genes, traits } = critter
    const name = generateName(genes.red, genes.green, genes.blue)
    return [
        title(name.charAt(0).toUpperCase() + name.slice(1)),
        row('is', ACTIVITIES[critter.activity] + (critter.sick ? ', sick' : '')),
        row('health', `${Math.round(critter.hp)} / ${Math.round(traits.maxHp * critter.growth)}`),
        row('energy', `${Math.round(critter.energy)} / ${Math.round(traits.maxEnergy)}`),
        row('age', `${Math.round(critter.age / traits.lifespan * 100)}%`),
        row('generation', critter.generation),
        title('Genes'),
        ...Object.entries(genes).filter(([gene]) => !HIDDEN_GENES.includes(gene)).map(([gene, value]) => row(readable(gene), bar(value))),
    ]
}

setInterval(() => {
    byId('worldInfo').replaceChildren(...worldRows())
    byId('critterInfo').replaceChildren(...critterRows())
}, 300)
