export class GameLoop {
  constructor({ fixedStep = 1 / 60, maxDelta = 0.05, onFixedUpdate, onRender }) {
    this.fixedStep = fixedStep;
    this.maxDelta = maxDelta;
    this.onFixedUpdate = onFixedUpdate;
    this.onRender = onRender;

    this.accumulator = 0;
    this.lastTime = 0;
    this.rafId = null;
    this.running = false;

    this.tick = this.tick.bind(this);
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this.tick);
  }

  stop() {
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  tick(now) {
    if (!this.running) return;

    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;

    // Clamp frame delta to prevent spiral-of-death or tunneling after tab switches
    const clampedDt = Math.min(Math.max(rawDt, 0), this.maxDelta);
    this.accumulator += clampedDt;

    while (this.accumulator >= this.fixedStep) {
      this.onFixedUpdate(this.fixedStep);
      this.accumulator -= this.fixedStep;
    }

    const alpha = this.accumulator / this.fixedStep;
    this.onRender(alpha, clampedDt);

    this.rafId = requestAnimationFrame(this.tick);
  }
}
