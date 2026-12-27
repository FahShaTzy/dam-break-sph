// Renderer partikel air memakai THREE.InstancedMesh dengan skala ukuran dinamis
// dan pewarnaan berbasis kecepatan (setColorAt): biru tua -> sian -> putih buih.

import * as THREE from 'three';
import { CFG } from './config.js';

export class WaterRenderer {
  constructor(scene, cfg = CFG) {
    this.cfg = cfg;
    const maxCount = cfg.MAX_PARTICLES;

    // Geometri bola satuan (radius = 1) agar ukuran partikel bisa diskalakan langsung di matriks instance
    const geometry = new THREE.SphereGeometry(1, 12, 9);

    // Warna dasar material HARUS putih (0xffffff) karena InstancedMesh mengalikannya dengan instanceColor
    const material = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.1,
      metalness: 0.02,
      clearcoat: 1.0,
      clearcoatRoughness: 0.07,
      ior: 1.333,
      reflectivity: 0.9,
      envMapIntensity: 1.4
    });

    this.mesh = new THREE.InstancedMesh(geometry, material, maxCount);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = cfg.DEFAULT_PARTICLE_COUNT;
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;

    this.colorCalm = new THREE.Color(cfg.COLOR_CALM);
    this.colorMid = new THREE.Color(cfg.COLOR_MID);
    this.colorFoam = new THREE.Color(cfg.COLOR_FOAM);
    this.tempColor = new THREE.Color();
    this.dummyMatrix = new THREE.Matrix4();

    // Inisialisasi buffer instanceColor penuh untuk seluruh MAX_PARTICLES
    for (let i = 0; i < maxCount; i++) {
      this.mesh.setColorAt(i, this.colorCalm);
    }
    this.mesh.instanceColor.needsUpdate = true;

    scene.add(this.mesh);
  }

  /**
   * Memperbarui matriks posisi + skala radius dan warna setiap partikel berdasarkan laju geraknya.
   */
  update(sim) {
    const n = sim.count;
    const r = sim.renderRadius;
    const invFoamSpeed = 1 / this.cfg.FOAM_SPEED;
    const { px, py, pz, vx, vy, vz } = sim;
    const { mesh, dummyMatrix, colorCalm, colorMid, colorFoam, tempColor } = this;
    const e = dummyMatrix.elements;

    mesh.count = n;
    e[0] = r;
    e[5] = r;
    e[10] = r;

    for (let i = 0; i < n; i++) {
      e[12] = px[i];
      e[13] = py[i];
      e[14] = pz[i];
      mesh.setMatrixAt(i, dummyMatrix);

      const vxi = vx[i];
      const vyi = vy[i];
      const vzi = vz[i];
      const speed = Math.sqrt(vxi * vxi + vyi * vyi + vzi * vzi);
      const t = Math.min(1, speed * invFoamSpeed);

      // Gradasi 3 tahap: biru tua (0.0) -> sian terang (0.45) -> buih putih (1.0)
      if (t < 0.45) {
        tempColor.copy(colorCalm).lerp(colorMid, t / 0.45);
      } else {
        tempColor.copy(colorMid).lerp(colorFoam, (t - 0.45) / 0.55);
      }
      mesh.setColorAt(i, tempColor);
    }

    if (n > 0) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
    }
  }
}
