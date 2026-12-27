// Renderer partikel air memakai THREE.InstancedMesh dengan pewarnaan dinamis berbasis kecepatan (setColorAt):
// biru tua saat tenang -> sian cerah saat mengalir -> biru muda / putih buih saat bergerak cepat.

import * as THREE from 'three';
import { CFG } from './config.js';

export class WaterRenderer {
  constructor(scene, cfg = CFG) {
    this.cfg = cfg;
    const count = cfg.PARTICLE_COUNT;

    const geometry = new THREE.SphereGeometry(cfg.RENDER_RADIUS, 14, 10);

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

    this.mesh = new THREE.InstancedMesh(geometry, material, count);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = count;
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;

    this.colorCalm = new THREE.Color(cfg.COLOR_CALM);
    this.colorMid = new THREE.Color(cfg.COLOR_MID);
    this.colorFoam = new THREE.Color(cfg.COLOR_FOAM);
    this.tempColor = new THREE.Color();
    this.dummyMatrix = new THREE.Matrix4();

    // Inisialisasi buffer instanceColor sejak awal
    for (let i = 0; i < count; i++) {
      this.mesh.setColorAt(i, this.colorCalm);
    }
    this.mesh.instanceColor.needsUpdate = true;

    scene.add(this.mesh);
  }

  /**
   * Memperbarui matriks posisi dan warna setiap partikel berdasarkan laju geraknya.
   */
  update(sim) {
    const n = sim.count;
    const invFoamSpeed = 1 / this.cfg.FOAM_SPEED;
    const { px, py, pz, vx, vy, vz } = sim;
    const { mesh, dummyMatrix, colorCalm, colorMid, colorFoam, tempColor } = this;

    mesh.count = n;

    for (let i = 0; i < n; i++) {
      dummyMatrix.makeTranslation(px[i], py[i], pz[i]);
      mesh.setMatrixAt(i, dummyMatrix);

      const speed = Math.hypot(vx[i], vy[i], vz[i]);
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
