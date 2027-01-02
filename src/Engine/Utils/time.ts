import EventEmitter from './event-emitter'

export default class Time extends EventEmitter {
    start: number;
    current: number;
    elapsed: number;
    delta: number;
    currentFPS: number;
    /** Most frames per second. The screen may allow fewer. */
    limit = Infinity;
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
        window.requestAnimationFrame(() => {
            this.tick();
        })
        const currentTime = Date.now()
        // a screen is rarely ready just in time, so a little early is fine
        if (currentTime - this.current < 1000 / this.limit - 5) return
        this.delta = currentTime - this.current
        this.current = currentTime
        this.elapsed = this.current - this.start
        // smoothed, a single frame jumps around too much to read
        this.currentFPS += (1000 / Math.max(1, this.delta) - this.currentFPS) * 0.05
        this.trigger('tick')
    }
}