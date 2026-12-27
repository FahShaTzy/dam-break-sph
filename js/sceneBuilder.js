// Membangun scene 3D Three.js: pencahayaan studio, akuarium persegi panjang transparan,
// balok rintangan (obstacles) di lantai, dan dinding pintu air sementara yang dapat dihilangkan.

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CFG } from './config.js';

export function createDamBreakScene(container) {
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance'
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();

  // Environment map prosedural untuk refleksi kaca akuarium & kilau air
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
  pmremGenerator.dispose();

  const camera = new THREE.PerspectiveCamera(
    44,
    window.innerWidth / window.innerHeight,
    0.05,
    50
  );
  camera.position.set(0.25, 1.85, 3.55);

  // Pencahayaan studio
  scene.add(new THREE.HemisphereLight(0xd4eeff, 0x162436, 0.78));

  const keyLight = new THREE.DirectionalLight(0xffffff, 2.25);
  keyLight.position.set(2.8, 5.8, 3.6);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 1.0;
  keyLight.shadow.camera.far = 15.0;
  keyLight.shadow.camera.left = -2.4;
  keyLight.shadow.camera.right = 2.4;
  keyLight.shadow.camera.top = 2.4;
  keyLight.shadow.camera.bottom = -2.4;
  keyLight.shadow.bias = -0.0005;
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x52c4ff, 1.0);
  rimLight.position.set(-3.4, 2.6, -2.8);
  scene.add(rimLight);

  // =========================================================================
  //  ALAS STUDIO & LANTAI AKUARIUM
  // =========================================================================
  const tankW = CFG.TANK_LENGTH_X;
  const tankH = CFG.TANK_HEIGHT_Y;
  const tankD = CFG.TANK_DEPTH_Z;
  const wallT = CFG.WALL_THICKNESS;

  const baseGroup = new THREE.Group();

  // Pedestal studio gelap di bawah akuarium
  const pedestal = new THREE.Mesh(
    new THREE.BoxGeometry(tankW + 0.34, 0.14, tankD + 0.34),
    new THREE.MeshStandardMaterial({
      color: 0x121d2b,
      roughness: 0.48,
      metalness: 0.18
    })
  );
  pedestal.position.y = -0.078;
  pedestal.receiveShadow = true;
  baseGroup.add(pedestal);

  // Lantai dalam akuarium (kontras bagus untuk biru tua maupun buih putih)
  const floorPlate = new THREE.Mesh(
    new THREE.BoxGeometry(tankW + wallT * 2, 0.016, tankD + wallT * 2),
    new THREE.MeshStandardMaterial({
      color: 0x182b3e,
      roughness: 0.36,
      metalness: 0.12
    })
  );
  floorPlate.position.y = -0.008;
  floorPlate.receiveShadow = true;
  baseGroup.add(floorPlate);

  // Garis grid tipis di dasar lantai akuarium sebagai acuan skala aliran air
  const gridLinesGeo = new THREE.BufferGeometry();
  const gridVerts = [];
  const stepX = 0.34;
  for (let x = -CFG.TANK_HALF_X; x <= CFG.TANK_HALF_X + 0.001; x += stepX) {
    gridVerts.push(x, 0.0015, -CFG.TANK_HALF_Z, x, 0.0015, CFG.TANK_HALF_Z);
  }
  const stepZ = CFG.TANK_DEPTH_Z / 4;
  for (let z = -CFG.TANK_HALF_Z; z <= CFG.TANK_HALF_Z + 0.001; z += stepZ) {
    gridVerts.push(-CFG.TANK_HALF_X, 0.0015, z, CFG.TANK_HALF_X, 0.0015, z);
  }
  gridLinesGeo.setAttribute('position', new THREE.Float32BufferAttribute(gridVerts, 3));
  const floorGrid = new THREE.LineSegments(
    gridLinesGeo,
    new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.14 })
  );
  baseGroup.add(floorGrid);
  scene.add(baseGroup);

  // =========================================================================
  //  BALOK RINTANGAN (OBSTACLES) DI DASAR LANTAI
  // =========================================================================
  const obstaclesGroup = new THREE.Group();
  const obstacleEdgeMat = new THREE.LineBasicMaterial({
    color: 0x7dd3fc,
    transparent: true,
    opacity: 0.42
  });

  for (const obs of CFG.OBSTACLES) {
    const geo = new THREE.BoxGeometry(obs.wx, obs.hy, obs.wz);
    const mat = new THREE.MeshStandardMaterial({
      color: obs.color,
      roughness: 0.34,
      metalness: 0.25
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(obs.cx, obs.hy * 0.5, obs.cz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), obstacleEdgeMat);
    mesh.add(edges);

    obstaclesGroup.add(mesh);
  }
  scene.add(obstaclesGroup);

  // =========================================================================
  //  DINDING PINTU AIR SEMENTARA (TEMPORARY SLUICE GATE)
  // =========================================================================
  const gateGroup = new THREE.Group();
  const gateHeight = tankH + 0.04;

  const gatePanelMat = new THREE.MeshPhysicalMaterial({
    color: 0xf59e0b,
    emissive: 0x78350f,
    emissiveIntensity: 0.22,
    transparent: true,
    opacity: 0.52,
    roughness: 0.18,
    metalness: 0.08,
    clearcoat: 1.0,
    depthWrite: false
  });

  const gateGeo = new THREE.BoxGeometry(CFG.GATE_THICKNESS, gateHeight, tankD - 0.006);
  const gatePanel = new THREE.Mesh(gateGeo, gatePanelMat);
  gatePanel.position.set(CFG.GATE_X, gateHeight * 0.5, 0);
  gatePanel.renderOrder = 2;
  gateGroup.add(gatePanel);

  const gateEdgeMat = new THREE.LineBasicMaterial({
    color: 0xfde68a,
    transparent: true,
    opacity: 0.85
  });
  const gateEdges = new THREE.LineSegments(new THREE.EdgesGeometry(gateGeo), gateEdgeMat);
  gateEdges.position.copy(gatePanel.position);
  gateEdges.renderOrder = 3;
  gateGroup.add(gateEdges);

  // Pegangan logam di bagian atas pintu air
  const gateHandleMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    roughness: 0.25,
    metalness: 0.72,
    transparent: true,
    opacity: 0.95
  });
  const gateTopBar = new THREE.Mesh(
    new THREE.BoxGeometry(CFG.GATE_THICKNESS + 0.022, 0.042, tankD + 0.06),
    gateHandleMat
  );
  gateTopBar.position.set(CFG.GATE_X, gateHeight + 0.02, 0);
  gateTopBar.castShadow = true;
  gateGroup.add(gateTopBar);

  scene.add(gateGroup);

  // Rel pemandu kecil pada dinding depan & belakang kaca di posisi pintu air
  const railMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    roughness: 0.35,
    metalness: 0.65
  });
  const railGeo = new THREE.BoxGeometry(CFG.GATE_THICKNESS + 0.03, tankH + 0.02, 0.024);
  for (const zSign of [-1, 1]) {
    const rail = new THREE.Mesh(railGeo, railMat);
    rail.position.set(CFG.GATE_X, tankH * 0.5, zSign * (CFG.TANK_HALF_Z + wallT * 0.5));
    scene.add(rail);
  }

  // =========================================================================
  //  WADAH AKUARIUM PERSEGI PANJANG TRANSPARAN (OPEN-TOP GLASS BOX)
  // =========================================================================
  const aquariumGroup = new THREE.Group();

  // Material sisi belakang & depan kaca dengan depthWrite:false agar partikel air di dalam selalu tajam
  const glassBackMat = new THREE.MeshPhysicalMaterial({
    color: 0xc8ebff,
    transparent: true,
    opacity: 0.12,
    roughness: 0.08,
    metalness: 0.0,
    envMapIntensity: 1.1,
    side: THREE.BackSide,
    depthWrite: false
  });

  const glassFrontMat = new THREE.MeshPhysicalMaterial({
    color: 0xe2f5ff,
    transparent: true,
    opacity: 0.16,
    roughness: 0.06,
    metalness: 0.02,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    ior: 1.48,
    reflectivity: 0.9,
    envMapIntensity: 1.65,
    side: THREE.FrontSide,
    depthWrite: false
  });

  // Buat 4 panel dinding kaca (kiri, kanan, belakang, depan) tanpa tutup atas
  const outerW = tankW + wallT;
  const outerD = tankD + wallT;
  const wallSpecs = [
    // Dinding belakang (-Z)
    { w: outerW, h: tankH, x: 0, z: -outerD * 0.5, ry: 0 },
    // Dinding depan (+Z)
    { w: outerW, h: tankH, x: 0, z: outerD * 0.5, ry: 0 },
    // Dinding kiri (-X)
    { w: outerD, h: tankH, x: -outerW * 0.5, z: 0, ry: Math.PI / 2 },
    // Dinding kanan (+X)
    { w: outerD, h: tankH, x: outerW * 0.5, z: 0, ry: Math.PI / 2 }
  ];

  for (const spec of wallSpecs) {
    const planeGeo = new THREE.PlaneGeometry(spec.w, spec.h);

    const backPane = new THREE.Mesh(planeGeo, glassBackMat);
    backPane.position.set(spec.x, tankH * 0.5, spec.z);
    backPane.rotation.y = spec.ry;
    backPane.renderOrder = 2;
    aquariumGroup.add(backPane);

    const frontPane = new THREE.Mesh(planeGeo, glassFrontMat);
    frontPane.position.set(spec.x, tankH * 0.5, spec.z);
    frontPane.rotation.y = spec.ry;
    frontPane.renderOrder = 3;
    aquariumGroup.add(frontPane);
  }

  // Rangka tepi akuarium agar siluet prisma persegi panjang terlihat presisi dari segala sudut
  const frameGeo = new THREE.BoxGeometry(outerW, tankH, outerD);
  const frameEdges = new THREE.LineSegments(
    new THREE.EdgesGeometry(frameGeo),
    new THREE.LineBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.52
    })
  );
  frameEdges.position.y = tankH * 0.5;
  frameEdges.renderOrder = 4;
  aquariumGroup.add(frameEdges);

  // Tiang sudut tipis logam pada 4 sudut akuarium
  const postMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.3,
    metalness: 0.72
  });
  const postGeo = new THREE.BoxGeometry(0.028, tankH + 0.01, 0.028);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const post = new THREE.Mesh(postGeo, postMat);
      post.position.set(sx * (outerW * 0.5), tankH * 0.5, sz * (outerD * 0.5));
      aquariumGroup.add(post);
    }
  }

  scene.add(aquariumGroup);

  // =========================================================================
  //  KONTROL ANIMASI PINTU AIR (TERANGKAT & MENGHILANG SAAT BENDUNGAN PECAH)
  // =========================================================================
  let gateLiftProgress = 0;

  function updateGateVisual(isDamBroken, dt) {
    if (!isDamBroken) {
      if (gateLiftProgress !== 0 || !gateGroup.visible) {
        resetGateVisual();
      }
      return;
    }

    if (gateLiftProgress >= 1) {
      gateGroup.visible = false;
      return;
    }

    gateLiftProgress = Math.min(1, gateLiftProgress + dt / 0.22);
    // Ease-out cepat sehingga pintu air segera terangkat dan memudar
    const eased = 1 - Math.pow(1 - gateLiftProgress, 2);
    gateGroup.position.y = eased * 1.45;
    const alpha = Math.max(0, 1 - gateLiftProgress * 1.15);
    gatePanelMat.opacity = 0.52 * alpha;
    gateEdgeMat.opacity = 0.85 * alpha;
    gateHandleMat.opacity = 0.95 * alpha;

    if (gateLiftProgress >= 1) {
      gateGroup.visible = false;
    }
  }

  function resetGateVisual() {
    gateLiftProgress = 0;
    gateGroup.position.y = 0;
    gateGroup.visible = true;
    gatePanelMat.opacity = 0.52;
    gateEdgeMat.opacity = 0.85;
    gateHandleMat.opacity = 0.95;
  }

  return {
    renderer,
    scene,
    camera,
    gateController: {
      updateGateVisual,
      resetGateVisual
    }
  };
}
