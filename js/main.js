// Titik masuk utama aplikasi Simulasi Fisika 3D Dam Break (SPH + Three.js).

import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CFG } from './config.js';
import { DamBreakSPH } from './sphSimulation.js';
import { createDamBreakScene } from './sceneBuilder.js';
import { WaterRenderer } from './waterRenderer.js';
import { setupUIControls } from './uiControls.js';

const container = document.getElementById('canvas-container');
const { renderer, scene, camera, gateController } = createDamBreakScene(container);

// OrbitControls untuk navigasi kamera bebas 360 derajat
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.target.set(0, 0.58, 0);
controls.minDistance = 1.4;
controls.maxDistance = 9.0;
controls.maxPolarAngle = Math.PI * 0.495;

// Inisialisasi engine fisika SPH dan renderer InstancedMesh air
const sim = new DamBreakSPH(CFG);
const waterRenderer = new WaterRenderer(scene, CFG);
waterRenderer.update(sim);

const ui = setupUIControls({
  sim,
  onBreakDam: () => {
    sim.breakDam();
  },
  onReset: () => {
    sim.reset();
    gateController.resetGateVisual();
    waterRenderer.update(sim);
  },
  onPresetApplied: () => {
    gateController.resetGateVisual();
    waterRenderer.update(sim);
  },
  onResolutionChange: () => {
    waterRenderer.update(sim);
  },
  onAddWater: () => {
    const added = sim.addWaterBurst(CFG.ADD_WATER_BATCH);
    if (added > 0) {
      waterRenderer.update(sim);
    }
    return added;
  }
});

let prevTime = performance.now();
let frameCounter = 0;
let lastFpsTime = prevTime;

function animate(now) {
  requestAnimationFrame(animate);

  const dtSec = Math.min(0.05, Math.max(0.001, (now - prevTime) / 1000));
  prevTime = now;

  // Jalankan langkah fisika SPH (tetap aktif sebelum pecah agar kolom air stabil & responsif terhadap gravitasi)
  sim.stepFrame();

  // Perbarui animasi pintu air & posisi/warna dinamis InstancedMesh
  gateController.updateGateVisual(sim.isDamBroken, dtSec);
  waterRenderer.update(sim);

  // Perbarui FPS & statistik kecepatan di panel kontrol
  frameCounter++;
  let reportedFps = null;
  if (now - lastFpsTime >= 450) {
    reportedFps = Math.round((frameCounter * 1000) / (now - lastFpsTime));
    frameCounter = 0;
    lastFpsTime = now;
  }
  ui.updateStats(sim, reportedFps);

  controls.update();
  renderer.render(scene, camera);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

requestAnimationFrame(animate);
