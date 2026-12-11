import { GameLoop } from './game/GameLoop.js';
import { TrackBuilder } from './track/TrackBuilder.js';
import { CarController } from './physics/CarController.js';
import { SceneManager } from './render/SceneManager.js';
import { JuiceAndAudio } from './fx/JuiceAndAudio.js';
import { HudController } from './ui/HudController.js';

const STORAGE_BEST_LAP_KEY = 'gt7_circuit_craft_best_lap_ms';
const STORAGE_BEST_SPLITS_KEY = 'gt7_circuit_craft_best_splits';

const RACE_CONFIG = {
  totalLaps: 3,
  goldLapTimeSec: 42.0,
  silverLapTimeSec: 46.5,
  bronzeLapTimeSec: 52.0,
};

class RacingGame {
  constructor() {
    this.canvas = document.getElementById('game-canvas');

    this.sceneManager = new SceneManager(this.canvas);
    this.track = new TrackBuilder(this.sceneManager.scene);
    this.car = new CarController(this.track);
    this.fx = new JuiceAndAudio(this.sceneManager.scene);
    this.hud = new HudController(RACE_CONFIG);

    this.state = 'TITLE'; // TITLE | COUNTDOWN | RACING | PAUSED | FINISHED
    this.countdownTimer = 0;

    // Lap & checkpoint validation state
    this.currentLap = 1;
    this.currentLapTime = 0;
    this.totalRaceTime = 0;
    this.nextCheckpointIndex = 1; // 0 is start/finish; must pass 1..N-1 in order before 0
    this.lastProgressT = 0;

    // Split / delta tracking
    this.bestLapTime = this.loadBestLap();
    this.bestLapSplitSamples = this.loadBestSplits();
    this.currentLapSplitSamples = [];
    this.liveDeltaSec = 0;

    // Input state
    this.keys = new Set();

    this.bindEvents();
    this.resetSession(true);

    this.loop = new GameLoop({
      fixedStep: 1 / 60,
      maxDelta: 0.05,
      onFixedUpdate: (dt) => this.fixedUpdate(dt),
      onRender: (alpha, frameDt) => this.render(alpha, frameDt),
    });
    this.loop.start();
  }

  loadBestLap() {
    const saved = Number(localStorage.getItem(STORAGE_BEST_LAP_KEY));
    return Number.isFinite(saved) && saved > 0 ? saved / 1000 : null;
  }

  saveBestLap(seconds) {
    localStorage.setItem(STORAGE_BEST_LAP_KEY, String(Math.round(seconds * 1000)));
  }

  loadBestSplits() {
    try {
      const raw = localStorage.getItem(STORAGE_BEST_SPLITS_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  saveBestSplits(samples) {
    try {
      localStorage.setItem(STORAGE_BEST_SPLITS_KEY, JSON.stringify(samples));
    } catch {
      // Ignore storage quota errors
    }
  }

  bindEvents() {
    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      this.fx.unlockAudio();

      if (!e.repeat) {
        if (e.code === 'KeyC') {
          const mode = this.sceneManager.cycleCameraMode();
          this.hud.setCameraLabel(mode);
        } else if (e.code === 'KeyM') {
          const muted = this.fx.toggleMute();
          this.hud.setAudioLabel(!muted);
        } else if (e.code === 'KeyR' && this.state === 'RACING') {
          this.car.recoverToTrack();
          this.fx.triggerImpact(0.35);
        } else if (e.code === 'KeyP' || e.code === 'Escape') {
          this.togglePause();
        }
      }

      this.keys.add(e.code);
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('resize', () => {
      this.sceneManager.resize();
    });

    this.hud.onStartClick(() => {
      this.fx.unlockAudio();
      if (this.state === 'PAUSED') {
        this.resumeRace();
      } else {
        this.startNewRace();
      }
    });

    this.hud.onCameraClick(() => {
      this.fx.unlockAudio();
      const mode = this.sceneManager.cycleCameraMode();
      this.hud.setCameraLabel(mode);
    });

    this.hud.onAudioClick(() => {
      this.fx.unlockAudio();
      const muted = this.fx.toggleMute();
      this.hud.setAudioLabel(!muted);
    });

    this.hud.onResetClick(() => {
      this.fx.unlockAudio();
      if (this.state === 'RACING') {
        this.car.recoverToTrack();
        this.fx.triggerImpact(0.35);
      }
    });
  }

  resetSession(stayOnTitle = false) {
    const startPose = this.track.getSpawnPose(0.985);
    this.car.reset(startPose.position, startPose.heading);

    this.currentLap = 1;
    this.currentLapTime = 0;
    this.totalRaceTime = 0;
    this.nextCheckpointIndex = 1;
    this.lastProgressT = 0.985;
    this.currentLapSplitSamples = [];
    this.liveDeltaSec = 0;

    this.hud.updateTiming({
      lap: this.currentLap,
      totalLaps: RACE_CONFIG.totalLaps,
      currentLapTime: 0,
      bestLapTime: this.bestLapTime,
      deltaSec: 0,
      hasBest: this.bestLapTime !== null,
    });

    if (stayOnTitle) {
      this.state = 'TITLE';
      this.hud.showTitleOverlay();
    }
  }

  startNewRace() {
    this.resetSession(false);
    this.state = 'COUNTDOWN';
    this.countdownTimer = 3.2;
    this.hud.hideOverlay();
    this.hud.showHud();
  }

  togglePause() {
    if (this.state === 'RACING') {
      this.state = 'PAUSED';
      this.fx.setEngineActive(false);
      this.hud.showPauseOverlay();
    } else if (this.state === 'PAUSED') {
      this.resumeRace();
    }
  }

  resumeRace() {
    if (this.state !== 'PAUSED') return;
    this.state = 'RACING';
    this.hud.hideOverlay();
  }

  readPlayerControls() {
    const gamepad = navigator.getGamepads ? navigator.getGamepads()[0] : null;
    let throttle = (this.keys.has('KeyW') || this.keys.has('ArrowUp')) ? 1 : 0;
    let brake = (this.keys.has('KeyS') || this.keys.has('ArrowDown')) ? 1 : 0;
    let steer = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) steer += 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) steer -= 1;
    let handbrake = this.keys.has('Space') ? 1 : 0;

    if (gamepad) {
      const deadzone = 0.12;
      const axisX = Math.abs(gamepad.axes[0]) > deadzone ? -gamepad.axes[0] : 0;
      if (axisX !== 0) steer = axisX;
      if (gamepad.buttons[7]?.value > 0.05) throttle = gamepad.buttons[7].value;
      if (gamepad.buttons[6]?.value > 0.05) brake = gamepad.buttons[6].value;
      if (gamepad.buttons[0]?.pressed) handbrake = 1;
    }

    return { throttle, brake, steer, handbrake };
  }

  fixedUpdate(dt) {
    if (this.state === 'TITLE') {
      this.sceneManager.updateTitleShowcase(dt, this.car.getRenderState());
      this.fx.setEngineActive(false);
      return;
    }

    if (this.state === 'PAUSED' || this.state === 'FINISHED') {
      this.fx.setEngineActive(false);
      return;
    }

    if (this.state === 'COUNTDOWN') {
      const prevCeiling = Math.ceil(this.countdownTimer);
      this.countdownTimer -= dt;
      const nextCeiling = Math.ceil(this.countdownTimer);

      if (nextCeiling !== prevCeiling && nextCeiling >= 1) {
        this.fx.playCountdownTone(false);
      }

      if (this.countdownTimer > 0) {
        const label = nextCeiling >= 1 ? String(nextCeiling) : 'GO!';
        this.hud.showCenterBanner(label, nextCeiling >= 1 ? 'LIGHTS OUT IN...' : 'FULL THROTTLE');
        const controls = this.readPlayerControls();
        this.car.updateGridRev(dt, controls.throttle);
        this.fx.update(dt, this.car.getTelemetry(), true);
      } else {
        this.state = 'RACING';
        this.fx.playCountdownTone(true);
        this.hud.showCenterBanner('GO!', 'SECTOR 1 LIVE', 0.85);
      }
      return;
    }

    const controls = this.readPlayerControls();
    const prevGear = this.car.gear;
    const stepEvents = this.car.step(dt, controls);

    if (this.car.gear !== prevGear) {
      this.fx.playGearShift(this.car.gear > prevGear);
    }

    if (stepEvents.wallImpact > 0.05) {
      this.fx.triggerImpact(stepEvents.wallImpact);
    }

    this.currentLapTime += dt;
    this.totalRaceTime += dt;
    this.updateLapAndCheckpoints();

    this.fx.update(dt, this.car.getTelemetry(), true);
  }

  updateLapAndCheckpoints() {
    const info = this.track.projectPoint(this.car.position);
    const t = info.t;
    const gateCount = this.track.checkpoints.length;

    const bucket = Math.min(99, Math.floor(t * 100));
    if (this.currentLapSplitSamples[bucket] === undefined) {
      this.currentLapSplitSamples[bucket] = this.currentLapTime;
    }
    if (this.bestLapSplitSamples && this.bestLapSplitSamples[bucket] !== undefined) {
      this.liveDeltaSec = this.currentLapTime - this.bestLapSplitSamples[bucket];
    }

    if (this.nextCheckpointIndex < gateCount) {
      const targetGate = this.track.checkpoints[this.nextCheckpointIndex];
      const distToGate = this.car.position.distanceTo(targetGate.position);
      if (distToGate < targetGate.radius) {
        this.hud.flashSector(`SECTOR ${this.nextCheckpointIndex}`, this.currentLapTime);
        this.nextCheckpointIndex += 1;
      }
    } else {
      const crossedLine = this.lastProgressT > 0.92 && t < 0.08;
      if (crossedLine) {
        this.completeLap();
      }
    }

    this.lastProgressT = t;
  }

  completeLap() {
    const finishedLapTime = this.currentLapTime;
    const isNewBest = this.bestLapTime === null || finishedLapTime < this.bestLapTime;

    if (isNewBest) {
      this.bestLapTime = finishedLapTime;
      this.bestLapSplitSamples = [...this.currentLapSplitSamples];
      this.saveBestLap(finishedLapTime);
      this.saveBestSplits(this.bestLapSplitSamples);
    }

    if (this.currentLap >= RACE_CONFIG.totalLaps) {
      this.state = 'FINISHED';
      this.fx.setEngineActive(false);
      this.hud.showFinishOverlay({
        totalTime: this.totalRaceTime,
        bestLap: this.bestLapTime,
        goldTarget: RACE_CONFIG.goldLapTimeSec,
        silverTarget: RACE_CONFIG.silverLapTimeSec,
      });
      return;
    }

    this.hud.flashSector(
      isNewBest ? `LAP ${this.currentLap} • NEW BEST!` : `LAP ${this.currentLap} COMPLETE`,
      finishedLapTime
    );

    this.currentLap += 1;
    this.currentLapTime = 0;
    this.nextCheckpointIndex = 1;
    this.currentLapSplitSamples = [];
  }

  render(alpha, frameDt) {
    const carRenderState = this.car.getRenderState();
    const telemetry = this.car.getTelemetry();

    if (this.state !== 'TITLE') {
      this.sceneManager.updateCamera(
        frameDt,
        carRenderState,
        telemetry,
        this.fx.getShakeOffset()
      );
    }

    this.sceneManager.updateCarVisuals(carRenderState, frameDt);
    this.fx.renderParticles(frameDt);

    if (this.state === 'RACING' || this.state === 'COUNTDOWN') {
      this.hud.updateTelemetry(telemetry);
      this.hud.updateTiming({
        lap: this.currentLap,
        totalLaps: RACE_CONFIG.totalLaps,
        currentLapTime: this.currentLapTime,
        bestLapTime: this.bestLapTime,
        deltaSec: this.liveDeltaSec,
        hasBest: this.bestLapTime !== null,
      });
    }

    this.sceneManager.render();
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new RacingGame();
});
