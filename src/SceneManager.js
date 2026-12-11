import * as THREE from 'three';

const CAMERA_MODES = ['CHASE', 'HOOD'];

export class SceneManager {
  constructor(canvas) {
    this.canvas = canvas;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x9ec5e8);
    this.scene.fog = new THREE.FogExp2(0xc9dcf0, 0.0014);

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.camera = new THREE.PerspectiveCamera(
      58,
      window.innerWidth / window.innerHeight,
      0.2,
      1200
    );

    this.cameraModeIndex = 0;
    this.currentCamPos = new THREE.Vector3(0, 4, -8);
    this.currentLookAt = new THREE.Vector3(0, 1, 10);
    this.titleOrbitAngle = 0.6;

    this.setupLighting();
    this.buildCarMesh();
  }

  setupLighting() {
    const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x4b5e3c, 0.95);
    this.scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfff1d6, 2.35);
    sunLight.position.set(160, 210, 110);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 20;
    sunLight.shadow.camera.far = 650;
    const d = 310;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.0004;
    this.scene.add(sunLight);
  }

  buildCarMesh() {
    this.carRoot = new THREE.Group();
    this.carBody = new THREE.Group();
    this.carRoot.add(this.carBody);

    const paintMat = new THREE.MeshStandardMaterial({
      color: 0x0284c7,
      metalness: 0.72,
      roughness: 0.2,
    });
    const carbonMat = new THREE.MeshStandardMaterial({
      color: 0x111827,
      metalness: 0.35,
      roughness: 0.45,
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      metalness: 0.9,
      roughness: 0.1,
    });

    const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.52, 4.38), paintMat);
    lowerBody.position.y = 0.56;
    lowerBody.castShadow = true;
    lowerBody.receiveShadow = true;
    this.carBody.add(lowerBody);

    const splitter = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.1, 0.55), carbonMat);
    splitter.position.set(0, 0.32, 2.02);
    this.carBody.add(splitter);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.48, 2.05), glassMat);
    cabin.position.set(0, 1.0, -0.15);
    cabin.castShadow = true;
    this.carBody.add(cabin);

    const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.07, 0.34), carbonMat);
    wingBlade.position.set(0, 1.24, -1.98);
    wingBlade.rotation.x = -0.12;
    wingBlade.castShadow = true;
    this.carBody.add(wingBlade);

    for (const side of [-0.55, 0.55]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.42, 0.22), carbonMat);
      strut.position.set(side, 1.02, -1.96);
      this.carBody.add(strut);
    }

    this.brakeLightMat = new THREE.MeshStandardMaterial({
      color: 0x7f1d1d,
      emissive: 0x450a0a,
      emissiveIntensity: 1.0,
    });
    const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.11, 0.06), this.brakeLightMat);
    tailBar.position.set(0, 0.72, -2.2);
    this.carBody.add(tailBar);

    this.wheelPivots = [];
    this.wheelMeshes = [];

    const tireGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.28, 20);
    tireGeo.rotateZ(Math.PI / 2);
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.78 });
    const rimGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.29, 12);
    rimGeo.rotateZ(Math.PI / 2);
    const rimMat = new THREE.MeshStandardMaterial({ color: 0xd4d4d8, metalness: 0.85, roughness: 0.25 });

    const wheelCoords = [
      { x: 0.88, z: 1.32, front: true },
      { x: -0.88, z: 1.32, front: true },
      { x: 0.9, z: -1.32, front: false },
      { x: -0.9, z: -1.32, front: false },
    ];

    for (const wc of wheelCoords) {
      const pivot = new THREE.Group();
      pivot.position.set(wc.x, 0.34, wc.z);

      const wheel = new THREE.Group();
      const tire = new THREE.Mesh(tireGeo, tireMat);
      tire.castShadow = true;
      const rim = new THREE.Mesh(rimGeo, rimMat);
      wheel.add(tire, rim);

      pivot.add(wheel);
      this.carRoot.add(pivot);
      this.wheelPivots.push({ pivot, front: wc.front });
      this.wheelMeshes.push(wheel);
    }

    this.scene.add(this.carRoot);
  }

  cycleCameraMode() {
    this.cameraModeIndex = (this.cameraModeIndex + 1) % CAMERA_MODES.length;
    return CAMERA_MODES[this.cameraModeIndex];
  }

  updateTitleShowcase(dt, carState) {
    this.titleOrbitAngle += dt * 0.28;
    const radius = 6.2;
    const camX = carState.position.x + Math.sin(this.titleOrbitAngle) * radius;
    const camZ = carState.position.z + Math.cos(this.titleOrbitAngle) * radius;
    this.camera.position.set(camX, carState.position.y + 2.1, camZ);
    this.camera.lookAt(carState.position.x, carState.position.y + 0.85, carState.position.z);
    this.camera.fov = 52;
    this.camera.updateProjectionMatrix();
  }

  updateCamera(dt, carState, telemetry, shakeOffset) {
    const mode = CAMERA_MODES[this.cameraModeIndex];
    const forward = new THREE.Vector3(Math.sin(carState.heading), 0, Math.cos(carState.heading));
    const right = new THREE.Vector3(Math.cos(carState.heading), 0, -Math.sin(carState.heading));

    const speedRatio = Math.min(1, telemetry.speedMs / 75);
    const targetFov = mode === 'CHASE' ? 58 + speedRatio * 14 : 64 + speedRatio * 12;
    this.camera.fov += (targetFov - this.camera.fov) * (1 - Math.exp(-8 * dt));
    this.camera.updateProjectionMatrix();

    const turnLookAhead = THREE.MathUtils.clamp(telemetry.angularVelocity * 1.45, -2.4, 2.4);

    if (mode === 'CHASE') {
      const desiredPos = carState.position
        .clone()
        .addScaledVector(forward, -6.1)
        .add(new THREE.Vector3(0, 2.25 - carState.pitch * 3.0, 0))
        .addScaledVector(right, -turnLookAhead * 0.35);

      const desiredLook = carState.position
        .clone()
        .addScaledVector(forward, 9.5)
        .add(new THREE.Vector3(0, 1.05, 0))
        .addScaledVector(right, turnLookAhead);

      const posLerp = 1 - Math.exp(-14 * dt);
      const lookLerp = 1 - Math.exp(-18 * dt);
      this.currentCamPos.lerp(desiredPos, posLerp);
      this.currentLookAt.lerp(desiredLook, lookLerp);

      this.camera.position.copy(this.currentCamPos).add(shakeOffset);
      this.camera.lookAt(this.currentLookAt);
      this.camera.rotation.z += carState.roll * 0.35;
    } else {
      const hoodPos = carState.position
        .clone()
        .addScaledVector(forward, 0.55)
        .add(new THREE.Vector3(0, 1.18 - carState.pitch * 1.2, 0));

      const hoodLook = carState.position
        .clone()
        .addScaledVector(forward, 18.0)
        .add(new THREE.Vector3(0, 0.95 - carState.pitch * 8.0, 0))
        .addScaledVector(right, turnLookAhead * 1.15);

      this.camera.position.copy(hoodPos).add(shakeOffset);
      this.camera.lookAt(hoodLook);
      this.camera.rotation.z += carState.roll * 0.65;
    }
  }

  updateCarVisuals(carState) {
    this.carRoot.position.copy(carState.position);
    this.carRoot.rotation.y = carState.heading;

    this.carBody.rotation.x = carState.pitch;
    this.carBody.rotation.z = carState.roll;

    if (carState.brakeLight) {
      this.brakeLightMat.color.setHex(0xff1e1e);
      this.brakeLightMat.emissive.setHex(0xff0000);
      this.brakeLightMat.emissiveIntensity = 3.2;
    } else {
      this.brakeLightMat.color.setHex(0x7f1d1d);
      this.brakeLightMat.emissive.setHex(0x450a0a);
      this.brakeLightMat.emissiveIntensity = 0.8;
    }

    for (let i = 0; i < this.wheelPivots.length; i++) {
      const { pivot, front } = this.wheelPivots[i];
      if (front) {
        pivot.rotation.y = carState.steerAngle;
      }
      this.wheelMeshes[i].rotation.x = carState.wheelSpin;
    }
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }

  resize() {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }
}
