import * as THREE from 'three';

export class JuiceAndAudio {
  constructor(scene) {
    this.scene = scene;

    this.ctx = null;
    this.masterGain = null;
    this.engineOsc1 = null;
    this.engineOsc2 = null;
    this.engineFilter = null;
    this.engineGain = null;
    this.skidGain = null;
    this.skidFilter = null;
    this.muted = false;
    this.audioReady = false;

    this.shakeIntensity = 0;
    this.shakeOffset = new THREE.Vector3();

    this.particles = [];
    this.particleGeo = new THREE.SphereGeometry(0.18, 6, 6);
    this.smokeMat = new THREE.MeshBasicMaterial({
      color: 0xe2e8f0,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    this.sparkMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.95,
    });
    this.spawnAccumulator = 0;
  }

  unlockAudio() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.35;
      this.masterGain.connect(this.ctx.destination);

      this.setupEngineSynth();
      this.setupTireSkidNoise();
      this.audioReady = true;
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }

  setupEngineSynth() {
    this.engineOsc1 = this.ctx.createOscillator();
    this.engineOsc2 = this.ctx.createOscillator();
    this.engineOsc1.type = 'sawtooth';
    this.engineOsc2.type = 'triangle';

    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 320;
    this.engineFilter.Q.value = 3.2;

    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0.0;

    this.engineOsc1.connect(this.engineFilter);
    this.engineOsc2.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.masterGain);

    this.engineOsc1.start();
    this.engineOsc2.start();
  }

  setupTireSkidNoise() {
    const bufferSize = this.ctx.sampleRate * 1.5;
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    this.skidFilter = this.ctx.createBiquadFilter();
    this.skidFilter.type = 'bandpass';
    this.skidFilter.frequency.value = 1150;
    this.skidFilter.Q.value = 4.5;

    this.skidGain = this.ctx.createGain();
    this.skidGain.gain.value = 0.0;

    noise.connect(this.skidFilter);
    this.skidFilter.connect(this.skidGain);
    this.skidGain.connect(this.masterGain);
    noise.start();
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.35, this.ctx.currentTime, 0.03);
    }
    return this.muted;
  }

  setEngineActive(active) {
    if (!this.audioReady) return;
    const now = this.ctx.currentTime;
    if (!active) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      this.skidGain.gain.setTargetAtTime(0, now, 0.06);
    }
  }

  playGearShift(upshift) {
    if (!this.audioReady || this.muted) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(upshift ? 130 : 165, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.11);

    gain.gain.setValueAtTime(0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  playCountdownTone(isGo) {
    if (!this.audioReady || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isGo ? 880 : 440, now);
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (isGo ? 0.35 : 0.18));

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + (isGo ? 0.36 : 0.2));
  }

  triggerImpact(intensity) {
    this.shakeIntensity = Math.min(0.45, Math.max(this.shakeIntensity, intensity * 0.32));

    if (!this.audioReady || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(95 + intensity * 40, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.18);

    gain.gain.setValueAtTime(Math.min(0.45, intensity * 0.45), now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.21);
  }

  update(dt, telemetry, active) {
    if (this.shakeIntensity > 0.001) {
      this.shakeIntensity *= Math.exp(-16 * dt);
      this.shakeOffset.set(
        (Math.random() - 0.5) * this.shakeIntensity,
        (Math.random() - 0.5) * this.shakeIntensity * 0.7,
        (Math.random() - 0.5) * this.shakeIntensity
      );
    } else {
      this.shakeIntensity = 0;
      this.shakeOffset.set(0, 0, 0);
    }

    if (this.audioReady && active) {
      const now = this.ctx.currentTime;
      const rpmRatio = THREE.MathUtils.clamp(telemetry.rpmNormalized, 0, 1);

      const baseFreq = 46 + rpmRatio * 145;
      this.engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.025);
      this.engineOsc2.frequency.setTargetAtTime(baseFreq * 1.5, now, 0.025);

      const filterCutoff = 260 + rpmRatio * 1450 + telemetry.throttle * 650;
      this.engineFilter.frequency.setTargetAtTime(filterCutoff, now, 0.04);

      const targetEngineGain = 0.14 + telemetry.throttle * 0.14 + rpmRatio * 0.06;
      this.engineGain.gain.setTargetAtTime(targetEngineGain, now, 0.04);

      const slipAmount = THREE.MathUtils.clamp((telemetry.lateralSlip - 0.32) * 1.4, 0, 1);
      const activeSkid = telemetry.speedMs > 5 ? slipAmount : 0;
      const skidFreq = telemetry.surface === 'RUNOFF' ? 360 : 1100 + slipAmount * 420;

      this.skidFilter.frequency.setTargetAtTime(skidFreq, now, 0.04);
      this.skidGain.gain.setTargetAtTime(activeSkid * 0.18, now, 0.04);
    }

    if (active && telemetry.speedMs > 6 && telemetry.lateralSlip > 0.42) {
      this.spawnAccumulator += dt * 36;
      while (this.spawnAccumulator >= 1) {
        this.spawnAccumulator -= 1;
        this.spawnParticle(telemetry.surface === 'RUNOFF' ? 'DUST' : 'SMOKE');
      }
    }
  }

  spawnParticle(kind) {
    const carRoot = this.scene.children.find((obj) => obj.children?.length >= 5);
    if (!carRoot) return;

    const isSpark = kind === 'SPARK';
    const mesh = new THREE.Mesh(
      this.particleGeo,
      (isSpark ? this.sparkMat : this.smokeMat).clone()
    );

    if (kind === 'DUST') {
      mesh.material.color.setHex(0xa89f91);
    }

    const side = Math.random() > 0.5 ? 0.85 : -0.85;
    const localOffset = new THREE.Vector3(side, 0.18, -1.45);
    localOffset.applyAxisAngle(new THREE.Vector3(0, 1, 0), carRoot.rotation.y);

    mesh.position.copy(carRoot.position).add(localOffset);
    this.scene.add(mesh);

    this.particles.push({
      mesh,
      vel: new THREE.Vector3(
        (Math.random() - 0.5) * 1.6,
        0.7 + Math.random() * 1.1,
        (Math.random() - 0.5) * 1.6
      ),
      age: 0,
      maxAge: isSpark ? 0.25 : 0.55,
    });
  }

  renderParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age >= p.maxAge) {
        this.scene.remove(p.mesh);
        p.mesh.material.dispose();
        this.particles.splice(i, 1);
        continue;
      }

      const life = p.age / p.maxAge;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.scale.setScalar(1 + life * 2.2);
      p.mesh.material.opacity = (1 - life) * 0.42;
    }
  }

  getShakeOffset() {
    return this.shakeOffset;
  }
}
