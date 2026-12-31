import EventEmitter from './event-emitter'

export default class Time extends EventEmitter {
    start: number;
    current: number;
    elapsed: number;
    delta: number;
    currentFPS: number;
    constructor() {
        super()

        // Setup
        this.start = Date.now()
        this.current = this.start
        this.elapsed = 0
        this.delta = 16
        this.currentFPS = 0

        window.requestAnimationFrame(() => {
            this.tick()
        })
    }

    tick() {
        const currentTime = Date.now()
        this.delta = currentTime - this.current
        this.current = currentTime
        this.elapsed = this.current - this.start
        // smoothed, a single frame jumps around too much to read
        this.currentFPS += (1000 / Math.max(1, this.delta) - this.currentFPS) * 0.05
        this.trigger('tick')

        window.requestAnimationFrame(() => {
            this.tick();
        })
    }
}