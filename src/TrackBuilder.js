import * as THREE from 'three';

export class TrackBuilder {
  constructor(scene) {
    this.scene = scene;
    this.roadHalfWidth = 7.5;
    this.kerbWidth = 1.15;
    this.runoffWidth = 5.5;
    this.sampleCount = 600;

    const controlPoints = [
      new THREE.Vector3(0, 0.2, 0),
      new THREE.Vector3(0, 0.2, 130),
      new THREE.Vector3(38, 1.5, 240),
      new THREE.Vector3(135, 3.8, 285),
      new THREE.Vector3(240, 2.2, 245),
      new THREE.Vector3(280, 0.4, 150),
      new THREE.Vector3(220, 0.0, 65),
      new THREE.Vector3(265, 1.2, -30),
      new THREE.Vector3(235, 3.4, -145),
      new THREE.Vector3(130, 4.2, -205),
      new THREE.Vector3(45, 2.0, -165),
      new THREE.Vector3(12, 0.6, -90),
    ];

    this.spline = new THREE.CatmullRomCurve3(controlPoints, true, 'catmullrom', 0.45);
    this.samples = [];
    this.checkpoints = [];

    this.precomputeSamples();
    this.buildTerrain();
    this.buildRoadAndKerbs();
    this.buildBarriers();
    this.buildCornerMarkersAndGantry();
    this.buildScenery();
  }

  precomputeSamples() {
    for (let i = 0; i < this.sampleCount; i++) {
      const t = i / this.sampleCount;
      const point = this.spline.getPointAt(t);
      const tangent = this.spline.getTangentAt(t).normalize();
      const up = new THREE.Vector3(0, 1, 0);
      const right = new THREE.Vector3().crossVectors(up, tangent).normalize();

      const tNext = (t + 0.015) % 1;
      const tangentNext = this.spline.getTangentAt(tNext).normalize();
      const turnDot = THREE.MathUtils.clamp(tangent.dot(tangentNext), -1, 1);
      const curvature = Math.acos(turnDot);

      this.samples.push({ t, point, tangent, right, curvature });
    }

    const gateFractions = [0.0, 0.25, 0.52, 0.78];
    this.checkpoints = gateFractions.map((t, index) => ({
      index,
      t,
      position: this.spline.getPointAt(t),
      tangent: this.spline.getTangentAt(t).normalize(),
      radius: this.roadHalfWidth + this.runoffWidth + 2.5,
    }));
  }

  getSpawnPose(t = 0.985) {
    const point = this.spline.getPointAt(t);
    const tangent = this.spline.getTangentAt(t).normalize();
    const heading = Math.atan2(tangent.x, tangent.z);
    return {
      position: new THREE.Vector3(point.x, point.y, point.z),
      heading,
    };
  }

  projectPoint(worldPos) {
    let bestIdx = 0;
    let bestDistSq = Infinity;

    for (let i = 0; i < this.samples.length; i += 2) {
      const dSq = this.samples[i].point.distanceToSquared(worldPos);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = i;
      }
    }

    for (let offset = -3; offset <= 3; offset++) {
      const idx = (bestIdx + offset + this.samples.length) % this.samples.length;
      const dSq = this.samples[idx].point.distanceToSquared(worldPos);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = idx;
      }
    }

    const s = this.samples[bestIdx];
    const delta = new THREE.Vector3().subVectors(worldPos, s.point);
    const signedOffset = delta.dot(s.right);
    const absOffset = Math.abs(signedOffset);

    let surface = 'TARMAC';
    if (absOffset > this.roadHalfWidth + this.kerbWidth) {
      surface = 'RUNOFF';
    } else if (absOffset > this.roadHalfWidth - 0.15) {
      surface = 'KERB';
    }

    return {
      t: s.t,
      height: s.point.y,
      signedOffset,
      right: s.right,
      tangent: s.tangent,
      surface,
    };
  }

  buildTerrain() {
    const groundGeo = new THREE.PlaneGeometry(1400, 1400);
    const groundMat = new THREE.MeshStandardMaterial({
      color: 0x3b5932,
      roughness: 0.95,
      metalness: 0.0,
    });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.35;
    ground.receiveShadow = true;
    this.scene.add(ground);
  }

  buildRoadAndKerbs() {
    const asphaltTex = this.createAsphaltTexture();
    const kerbTex = this.createKerbTexture();

    const runoffGeo = this.createRibbonGeometry(
      this.roadHalfWidth + this.runoffWidth,
      -0.06,
      0.08
    );
    const runoffMat = new THREE.MeshStandardMaterial({
      color: 0x7b7870,
      roughness: 0.92,
      metalness: 0.02,
    });
    const runoffMesh = new THREE.Mesh(runoffGeo, runoffMat);
    runoffMesh.receiveShadow = true;
    this.scene.add(runoffMesh);

    const roadGeo = this.createRibbonGeometry(this.roadHalfWidth, 0.0, 0.02);
    const roadMat = new THREE.MeshStandardMaterial({
      map: asphaltTex,
      roughness: 0.42,
      metalness: 0.12,
    });
    const roadMesh = new THREE.Mesh(roadGeo, roadMat);
    roadMesh.receiveShadow = true;
    this.scene.add(roadMesh);

    const kerbGeo = this.createKerbRibbonGeometry();
    const kerbMat = new THREE.MeshStandardMaterial({
      map: kerbTex,
      roughness: 0.55,
      metalness: 0.05,
    });
    const kerbMesh = new THREE.Mesh(kerbGeo, kerbMat);
    kerbMesh.receiveShadow = true;
    this.scene.add(kerbMesh);
  }

  createRibbonGeometry(halfWidth, yOffset, uvScaleU) {
    const positions = [];
    const normals = [];
    const uvs = [];
    const indices = [];

    for (let i = 0; i <= this.sampleCount; i++) {
      const s = this.samples[i % this.sampleCount];
      const leftPos = s.point.clone().addScaledVector(s.right, -halfWidth);
      const rightPos = s.point.clone().addScaledVector(s.right, halfWidth);

      positions.push(leftPos.x, leftPos.y + yOffset, leftPos.z);
      positions.push(rightPos.x, rightPos.y + yOffset, rightPos.z);

      normals.push(0, 1, 0, 0, 1, 0);
      const vCoord = (i / this.sampleCount) * 140;
      uvs.push(0, vCoord, uvScaleU * 10, vCoord);

      if (i < this.sampleCount) {
        const base = i * 2;
        indices.push(base, base + 1, base + 2);
        indices.push(base + 1, base + 3, base + 2);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    return geo;
  }

  createKerbRibbonGeometry() {
    const positions = [];
    const normals = [];
    const uvs = [];
    const indices = [];

    const inner = this.roadHalfWidth - 0.1;
    const outer = this.roadHalfWidth + this.kerbWidth;

    for (const side of [-1, 1]) {
      const startVertex = positions.length / 3;
      for (let i = 0; i <= this.sampleCount; i++) {
        const s = this.samples[i % this.sampleCount];
        const pIn = s.point.clone().addScaledVector(s.right, side * inner);
        const pOut = s.point.clone().addScaledVector(s.right, side * outer);

        positions.push(pIn.x, pIn.y + 0.025, pIn.z);
        positions.push(pOut.x, pOut.y + 0.045, pOut.z);
        normals.push(0, 1, 0, 0, 1, 0);

        const v = (i / this.sampleCount) * 260;
        uvs.push(0, v, 1, v);

        if (i < this.sampleCount) {
          const base = startVertex + i * 2;
          if (side === 1) {
            indices.push(base, base + 1, base + 2);
            indices.push(base + 1, base + 3, base + 2);
          } else {
            indices.push(base, base + 2, base + 1);
            indices.push(base + 1, base + 2, base + 3);
          }
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    return geo;
  }

  buildBarriers() {
    const barrierOffset = this.roadHalfWidth + this.runoffWidth;
    const postGeo = new THREE.BoxGeometry(0.45, 1.05, 2.8);
    const lightMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.4 });
    const redMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.4 });

    const step = 3;
    const totalPerSide = Math.floor(this.sampleCount / step);
    const whiteInst = new THREE.InstancedMesh(postGeo, lightMat, totalPerSide);
    const redInst = new THREE.InstancedMesh(postGeo, redMat, totalPerSide);
    whiteInst.castShadow = true;
    redInst.castShadow = true;

    const dummy = new THREE.Object3D();
    let wIdx = 0;
    let rIdx = 0;

    for (let i = 0; i < this.sampleCount; i += step) {
      const s = this.samples[i];
      const yaw = Math.atan2(s.tangent.x, s.tangent.z);

      for (const side of [-1, 1]) {
        const pos = s.point.clone().addScaledVector(s.right, side * barrierOffset);
        dummy.position.set(pos.x, pos.y + 0.52, pos.z);
        dummy.rotation.set(0, yaw, 0);
        dummy.updateMatrix();

        if ((i / step + (side > 0 ? 1 : 0)) % 2 === 0) {
          whiteInst.setMatrixAt(wIdx++, dummy.matrix);
        } else {
          redInst.setMatrixAt(rIdx++, dummy.matrix);
        }
      }
    }

    whiteInst.count = wIdx;
    redInst.count = rIdx;
    this.scene.add(whiteInst, redInst);
  }

  buildCornerMarkersAndGantry() {
    const startSample = this.samples[0];
    const startYaw = Math.atan2(startSample.tangent.x, startSample.tangent.z);

    const gantryGroup = new THREE.Group();
    gantryGroup.position.copy(startSample.point);
    gantryGroup.rotation.y = startYaw;

    const pillarGeo = new THREE.BoxGeometry(0.9, 6.2, 0.9);
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.6, roughness: 0.3 });
    const leftPillar = new THREE.Mesh(pillarGeo, pillarMat);
    leftPillar.position.set(-this.roadHalfWidth - 1.2, 3.1, 0);
    const rightPillar = new THREE.Mesh(pillarGeo, pillarMat);
    rightPillar.position.set(this.roadHalfWidth + 1.2, 3.1, 0);

    const headerGeo = new THREE.BoxGeometry((this.roadHalfWidth + 1.6) * 2, 1.35, 1.0);
    const headerMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.35 });
    const header = new THREE.Mesh(headerGeo, headerMat);
    header.position.set(0, 6.0, 0);

    const stripGeo = new THREE.BoxGeometry(this.roadHalfWidth * 2, 0.04, 1.6);
    const stripMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3 });
    const finishLine = new THREE.Mesh(stripGeo, stripMat);
    finishLine.position.set(0, 0.03, 0);

    gantryGroup.add(leftPillar, rightPillar, header, finishLine);
    this.scene.add(gantryGroup);

    const brakingBoardMaterial = (label) => {
      const canvas = document.createElement('canvas');
      canvas.width = 128;
      canvas.height = 128;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(0, 0, 128, 128);
      ctx.strokeStyle = '#dc2626';
      ctx.lineWidth = 12;
      ctx.strokeRect(6, 6, 116, 116);
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 52px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, 64, 68);
      return new THREE.MeshStandardMaterial({ map: new THREE.CanvasTexture(canvas) });
    };

    const boardMats = [
      brakingBoardMaterial('200'),
      brakingBoardMaterial('100'),
      brakingBoardMaterial('50'),
    ];
    const boardGeo = new THREE.BoxGeometry(1.1, 1.1, 0.15);
    const apexGeo = new THREE.CylinderGeometry(0.28, 0.34, 1.35, 12);
    const apexMat = new THREE.MeshStandardMaterial({
      color: 0xff5500,
      emissive: 0x331100,
      roughness: 0.35,
    });

    for (let i = 15; i < this.sampleCount - 15; i++) {
      const prev = this.samples[i - 1].curvature;
      const curr = this.samples[i].curvature;
      const next = this.samples[i + 1].curvature;

      if (curr > 0.055 && curr >= prev && curr >= next) {
        const apexSample = this.samples[i];
        const cross = new THREE.Vector3().crossVectors(
          apexSample.tangent,
          this.samples[(i + 5) % this.sampleCount].tangent
        );
        const insideSide = cross.y > 0 ? -1 : 1;

        const apexPos = apexSample.point
          .clone()
          .addScaledVector(apexSample.right, insideSide * (this.roadHalfWidth + 0.8));
        const apexMarker = new THREE.Mesh(apexGeo, apexMat);
        apexMarker.position.set(apexPos.x, apexPos.y + 0.68, apexPos.z);
        this.scene.add(apexMarker);

        const leadOffsets = [26, 16, 8];
        leadOffsets.forEach((lead, bIdx) => {
          const entryIdx = (i - lead + this.sampleCount) % this.sampleCount;
          const es = this.samples[entryIdx];
          const boardPos = es.point
            .clone()
            .addScaledVector(es.right, -insideSide * (this.roadHalfWidth + 2.2));
          const board = new THREE.Mesh(boardGeo, boardMats[bIdx]);
          board.position.set(boardPos.x, boardPos.y + 1.05, boardPos.z);
          board.rotation.y = Math.atan2(es.tangent.x, es.tangent.z);
          this.scene.add(board);
        });

        i += 18;
      }
    }
  }

  buildScenery() {
    const trunkGeo = new THREE.CylinderGeometry(0.35, 0.5, 2.5, 7);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.9 });
    const foliageGeo = new THREE.ConeGeometry(2.4, 8.5, 8);
    const foliageMat = new THREE.MeshStandardMaterial({ color: 0x264b2b, roughness: 0.82 });

    const treeCount = 140;
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
    const crowns = new THREE.InstancedMesh(foliageGeo, foliageMat, treeCount);
    crowns.castShadow = true;

    const dummy = new THREE.Object3D();
    let placed = 0;

    for (let i = 0; i < this.sampleCount && placed < treeCount; i += 4) {
      const s = this.samples[i];
      const side = placed % 2 === 0 ? 1 : -1;
      const dist = this.roadHalfWidth + this.runoffWidth + 8 + ((i * 7) % 26);
      const pos = s.point.clone().addScaledVector(s.right, side * dist);

      const nearest = this.projectPoint(pos);
      if (Math.abs(nearest.signedOffset) < this.roadHalfWidth + this.runoffWidth + 5) {
        continue;
      }

      const scale = 0.85 + ((i * 13) % 10) * 0.05;
      dummy.position.set(pos.x, pos.y + 1.2 * scale, pos.z);
      dummy.scale.setScalar(scale);
      dummy.rotation.y = i * 0.7;
      dummy.updateMatrix();
      trunks.setMatrixAt(placed, dummy.matrix);

      dummy.position.set(pos.x, pos.y + 5.6 * scale, pos.z);
      dummy.updateMatrix();
      crowns.setMatrixAt(placed, dummy.matrix);
      placed++;
    }

    trunks.count = placed;
    crowns.count = placed;
    this.scene.add(trunks, crowns);
  }

  createAsphaltTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#252830';
    ctx.fillRect(0, 0, 512, 512);

    for (let i = 0; i < 9000; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const v = 30 + Math.floor(Math.random() * 24);
      ctx.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
      ctx.fillRect(x, y, 2, 2);
    }

    const grad = ctx.createLinearGradient(0, 0, 512, 0);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(0.5, 'rgba(10,12,16,0.34)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    ctx.fillStyle = '#e5e7eb';
    ctx.fillRect(10, 0, 10, 512);
    ctx.fillRect(492, 0, 10, 512);

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 8;
    return tex;
  }

  createKerbTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#dc2626';
    ctx.fillRect(0, 0, 64, 64);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 64, 64, 64);

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 4;
    return tex;
  }
}
