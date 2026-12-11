import * as THREE from 'three';

const GEAR_RATIOS = [3.45, 2.28, 1.68, 1.32, 1.06, 0.88];
const FINAL_DRIVE = 3.55;
const WHEEL_RADIUS = 0.34;
const MAX_RPM = 8200;
const IDLE_RPM = 1050;

export class CarController {
  constructor(track) {
    this.track = track;

    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.heading = 0;
    this.angularVelocity = 0;

    this.steerAngle = 0;
    this.pitch = 0;
    this.roll = 0;
    this.wheelSpin = 0;

    this.gear = 1;
    this.rpm = IDLE_RPM;
    this.shiftCooldown = 0;

    this.speedMs = 0;
    this.lateralSlip = 0;
    this.surface = 'TARMAC';
    this.throttleInput = 0;
    this.brakeInput = 0;
    this.lastTrackT = 0;
  }

  reset(position, heading) {
    this.position.copy(position);
    this.velocity.set(0, 0, 0);
    this.heading = heading;
    this.angularVelocity = 0;
    this.steerAngle = 0;
    this.pitch = 0;
    this.roll = 0;
    this.gear = 1;
    this.rpm = IDLE_RPM;
    this.shiftCooldown = 0;
    this.speedMs = 0;
    this.lateralSlip = 0;
    this.surface = 'TARMAC';
  }

  recoverToTrack() {
    const info = this.track.projectPoint(this.position);
    const pose = this.track.getSpawnPose(info.t);
    this.reset(pose.position, pose.heading);
  }

  updateGridRev(dt, throttle) {
    this.throttleInput = throttle;
    this.brakeInput = 0;
    const targetRpm = throttle > 0.05 ? IDLE_RPM + throttle * 5600 : IDLE_RPM;
    const rate = throttle > 0.05 ? 11 : 6;
    this.rpm += (targetRpm - this.rpm) * (1 - Math.exp(-rate * dt));
  }

  step(dt, controls) {
    const { throttle, brake, steer, handbrake } = controls;
    this.throttleInput = throttle;
    this.brakeInput = brake;

    const trackInfo = this.track.projectPoint(this.position);
    this.lastTrackT = trackInfo.t;
    this.surface = trackInfo.surface;

    const surfaceGripMap = {
      TARMAC: 1.0,
      KERB: 0.93,
      RUNOFF: 0.68,
    };
    const surfaceDragMap = {
      TARMAC: 0.015,
      KERB: 0.025,
      RUNOFF: 0.14,
    };

    const surfaceGrip = surfaceGripMap[this.surface] ?? 1.0;
    const surfaceDrag = surfaceDragMap[this.surface] ?? 0.015;

    const forward = new THREE.Vector3(Math.sin(this.heading), 0, Math.cos(this.heading));
    const right = new THREE.Vector3(Math.cos(this.heading), 0, -Math.sin(this.heading));

    let forwardSpeed = this.velocity.dot(forward);
    let lateralSpeed = this.velocity.dot(right);
    this.speedMs = Math.hypot(forwardSpeed, lateralSpeed);

    const speedNorm = Math.min(1, this.speedMs / 72);
    const maxSteerAngle = THREE.MathUtils.lerp(0.46, 0.16, Math.pow(speedNorm, 0.85));
    const targetSteer = steer * maxSteerAngle;
    const steerRate = steer !== 0 ? 11.5 : 15.0;
    this.steerAngle += (targetSteer - this.steerAngle) * (1 - Math.exp(-steerRate * dt));

    this.updateDrivetrain(dt, forwardSpeed, throttle);

    let longAccel = 0;
    if (forwardSpeed >= -0.5 && throttle > 0) {
      const torqueCurve = this.evaluateTorqueCurve(this.rpm);
      const gearRatio = GEAR_RATIOS[this.gear - 1];
      const wheelForce = throttle * torqueCurve * gearRatio * FINAL_DRIVE * 2.45;
      longAccel += wheelForce * surfaceGrip;
    }

    if (brake > 0) {
      if (forwardSpeed > 1.2) {
        longAccel -= brake * 34.0 * surfaceGrip;
      } else {
        longAccel -= brake * 12.0 * surfaceGrip;
      }
    }

    if (handbrake > 0 && Math.abs(forwardSpeed) > 1.0) {
      longAccel -= Math.sign(forwardSpeed) * 20.0 * surfaceGrip;
    }

    const aeroDrag = 0.0048 * forwardSpeed * Math.abs(forwardSpeed);
    const rollingDrag = surfaceDrag * forwardSpeed * 4.2;
    longAccel -= aeroDrag + rollingDrag;

    forwardSpeed += longAccel * dt;

    const loadTransfer = THREE.MathUtils.clamp(-longAccel / 28, -0.35, 0.45);
    const frontGripBonus = 1.0 + loadTransfer * 0.25;
    const rearGripFactor = handbrake > 0 ? 0.38 : 1.0 - Math.max(0, loadTransfer) * 0.18;

    const wheelbase = 2.65;
    const effectiveSpeed = Math.max(Math.abs(forwardSpeed), 0.1);
    const speedDirection = forwardSpeed >= 0 ? 1 : -1;
    const desiredYawRate =
      (Math.tan(this.steerAngle) * Math.min(effectiveSpeed, 58) * speedDirection) / wheelbase;

    const yawGripAuthority = Math.min(1, this.speedMs / 4.5) * surfaceGrip * frontGripBonus;
    const targetAngularVel = desiredYawRate * yawGripAuthority * (handbrake > 0 ? 1.28 : 1.0);
    this.angularVelocity += (targetAngularVel - this.angularVelocity) * (1 - Math.exp(-12 * dt));
    this.heading += this.angularVelocity * dt;

    const newForward = new THREE.Vector3(Math.sin(this.heading), 0, Math.cos(this.heading));
    const newRight = new THREE.Vector3(Math.cos(this.heading), 0, -Math.sin(this.heading));

    const lateralGripRate = 7.8 * surfaceGrip * rearGripFactor;
    lateralSpeed *= Math.exp(-lateralGripRate * dt);

    this.lateralSlip = Math.min(
      1.5,
      Math.abs(lateralSpeed) / 7.5 + (handbrake > 0 && this.speedMs > 6 ? 0.55 : 0)
    );

    this.velocity
      .copy(newForward)
      .multiplyScalar(forwardSpeed)
      .addScaledVector(newRight, lateralSpeed);

    this.position.addScaledVector(this.velocity, dt);
    const postTrack = this.track.projectPoint(this.position);
    this.position.y += (postTrack.height - this.position.y) * (1 - Math.exp(-24 * dt));

    let wallImpact = 0;
    const halfBarrierLimit = this.track.roadHalfWidth + this.track.runoffWidth - 1.05;
    if (Math.abs(postTrack.signedOffset) > halfBarrierLimit) {
      const sign = Math.sign(postTrack.signedOffset);
      const penetration = Math.abs(postTrack.signedOffset) - halfBarrierLimit;
      const inwardNormal = postTrack.right.clone().multiplyScalar(-sign);

      this.position.addScaledVector(inwardNormal, penetration);

      const outwardSpeed = -this.velocity.dot(inwardNormal);
      if (outwardSpeed > 0) {
        wallImpact = THREE.MathUtils.clamp(outwardSpeed / 18, 0.08, 1.0);
        this.velocity.addScaledVector(inwardNormal, outwardSpeed * 1.22);
        this.velocity.multiplyScalar(0.84);
      }
    }

    const targetPitch = THREE.MathUtils.clamp(-longAccel * 0.0016, -0.045, 0.045);
    const lateralG = (this.angularVelocity * forwardSpeed) / 9.81;
    const targetRoll = THREE.MathUtils.clamp(lateralG * 0.022, -0.065, 0.065);

    this.pitch += (targetPitch - this.pitch) * (1 - Math.exp(-10 * dt));
    this.roll += (targetRoll - this.roll) * (1 - Math.exp(-10 * dt));
    this.wheelSpin += (forwardSpeed / WHEEL_RADIUS) * dt;

    return { wallImpact };
  }

  updateDrivetrain(dt, forwardSpeed, throttle) {
    if (this.shiftCooldown > 0) {
      this.shiftCooldown -= dt;
    }

    const wheelRpm = (Math.max(0, forwardSpeed) / (2 * Math.PI * WHEEL_RADIUS)) * 60;
    const gearRatio = GEAR_RATIOS[this.gear - 1];
    const drivenRpm = wheelRpm * gearRatio * FINAL_DRIVE;
    const slipRpmBoost = throttle * Math.min(1, this.lateralSlip) * 1100;
    const targetRpm = THREE.MathUtils.clamp(
      Math.max(IDLE_RPM, drivenRpm + slipRpmBoost),
      IDLE_RPM,
      MAX_RPM
    );

    this.rpm += (targetRpm - this.rpm) * (1 - Math.exp(-18 * dt));

    if (this.shiftCooldown <= 0) {
      if (this.rpm > 7650 && this.gear < GEAR_RATIOS.length && throttle > 0.2) {
        this.gear += 1;
        this.shiftCooldown = 0.28;
      } else if (this.rpm < 3300 && this.gear > 1 && forwardSpeed > 1) {
        this.gear -= 1;
        this.shiftCooldown = 0.24;
      }
    }
  }

  evaluateTorqueCurve(rpm) {
    const norm = (rpm - IDLE_RPM) / (MAX_RPM - IDLE_RPM);
    return 0.72 + 0.34 * Math.sin(Math.min(1, Math.max(0, norm)) * Math.PI * 0.85);
  }

  getRenderState() {
    return {
      position: this.position,
      heading: this.heading,
      pitch: this.pitch,
      roll: this.roll,
      steerAngle: this.steerAngle,
      wheelSpin: this.wheelSpin,
      brakeLight: this.brakeInput > 0.08,
    };
  }

  getTelemetry() {
    return {
      speedKmh: Math.round(this.speedMs * 3.6),
      speedMs: this.speedMs,
      gear: this.gear,
      rpm: this.rpm,
      maxRpm: MAX_RPM,
      rpmNormalized: (this.rpm - IDLE_RPM) / (MAX_RPM - IDLE_RPM),
      throttle: this.throttleInput,
      brake: this.brakeInput,
      lateralSlip: this.lateralSlip,
      surface: this.surface,
      angularVelocity: this.angularVelocity,
    };
  }
}
