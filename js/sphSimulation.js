// Engine fisika fluida 3D Smoothed Particle Hydrodynamics (SPH) untuk skenario Dam Break.
// Mendukung ukuran partikel & jumlah partikel dinamis hingga MAX_PARTICLES tanpa realokasi buffer.

import { CFG } from './config.js';
import { SpatialHashGrid } from './spatialHashGrid.js';

function deterministicJitter(index, salt) {
  const s = Math.sin(index * 12.9898 + salt * 78.233) * 43758.5453;
  return (s - Math.floor(s)) - 0.5;
}

export class DamBreakSPH {
  constructor(cfg = CFG) {
    this.cfg = cfg;
    const maxN = cfg.MAX_PARTICLES;
    this.maxParticles = maxN;
    this.mass = cfg.MASS;

    // Parameter dinamis yang diatur melalui UI
    this.particleScale = cfg.DEFAULT_PARTICLE_SCALE;
    this.targetCount = cfg.DEFAULT_PARTICLE_COUNT;
    this.count = this.targetCount;
    this.gravity = cfg.DEFAULT_GRAVITY;
    this.viscosity = cfg.DEFAULT_VISCOSITY;
    this.isDamBroken = false;
    this.maxSpeed = 0;

    // Data partikel Structure-of-Arrays pra-alokasi penuh hingga MAX_PARTICLES (zero GC)
    this.px = new Float32Array(maxN);
    this.py = new Float32Array(maxN);
    this.pz = new Float32Array(maxN);
    this.vx = new Float32Array(maxN);
    this.vy = new Float32Array(maxN);
    this.vz = new Float32Array(maxN);
    this.ax = new Float32Array(maxN);
    this.ay = new Float32Array(maxN);
    this.az = new Float32Array(maxN);
    this.xsphX = new Float32Array(maxN);
    this.xsphY = new Float32Array(maxN);
    this.xsphZ = new Float32Array(maxN);
    this.rho = new Float32Array(maxN);
    this.pressure = new Float32Array(maxN);

    // Spatial Hash Grid pra-alokasi hingga MAX_PARTICLES
    this.grid = new SpatialHashGrid(maxN, cfg.BASE_SPACING * 2, 16384);

    // Bangun collider AABB rintangan (perpanjang ke bawah lantai & keluar dinding flush
    // agar resolusi penetrasi tidak pernah mendorong partikel keluar akuarium atau menembus lantai)
    this.obstacleColliders = cfg.OBSTACLES.map((obs) => ({
      minX: obs.cx - obs.wx * 0.5,
      maxX: obs.cx + obs.wx * 0.5,
      minY: -0.25,
      maxY: obs.hy,
      minZ: obs.flushMinZ ? -cfg.TANK_HALF_Z - 0.25 : obs.cz - obs.wz * 0.5,
      maxZ: obs.flushMaxZ ? cfg.TANK_HALF_Z + 0.25 : obs.cz + obs.wz * 0.5
    }));

    this._updateKernelFromScale(this.particleScale);
    this.reset();
  }

  /**
   * Menghitung ulang konstanta kernel SPH 3D & radius sel Spatial Hash Grid
   * ketika skala ukuran partikel diubah.
   */
  _updateKernelFromScale(scale) {
    const cfg = this.cfg;
    const clamped = Math.max(cfg.MIN_PARTICLE_SCALE, Math.min(cfg.MAX_PARTICLE_SCALE, scale));
    this.particleScale = clamped;
    this.spacing = cfg.BASE_SPACING * clamped;
    this.particleRadius = cfg.BASE_PARTICLE_RADIUS * clamped;
    this.renderRadius = cfg.BASE_RENDER_RADIUS * clamped;

    const h = 2.0 * this.spacing;
    this.h = h;
    this.h2 = h * h;

    // Konstanta kernel SPH 3D (Müller et al., 2003)
    this.POLY6 = 315 / (64 * Math.PI * Math.pow(h, 9));
    this.SPIKY_GRAD = 45 / (Math.PI * Math.pow(h, 6));
    this.VISC_LAP = 45 / (Math.PI * Math.pow(h, 6));
    this.SELF_DENSITY = this.mass * this.POLY6 * Math.pow(this.h2, 3);

    // Kalibrasi rest density (rho0) dari kisi kubik 3D berjarak this.spacing
    let latticeDensity = 0;
    const step = this.spacing;
    const span = Math.ceil(h / step);
    for (let ix = -span; ix <= span; ix++) {
      for (let iy = -span; iy <= span; iy++) {
        for (let iz = -span; iz <= span; iz++) {
          const r2 = (ix * ix + iy * iy + iz * iz) * step * step;
          if (r2 < this.h2) {
            const diff = this.h2 - r2;
            latticeDensity += this.mass * this.POLY6 * diff * diff * diff;
          }
        }
      }
    }
    this.restDensity = 0.88 * latticeDensity;

    // Skala kecepatan suara efektif agar stabil CFL pada 4 substep di seluruh skala partikel
    const effSound = cfg.SOUND_SPEED * Math.sqrt(Math.max(0.65, clamped));
    this.eosB = (this.restDensity * effSound * effSound) / 3;

    this.grid.setCellSize(h);
  }

  /**
   * Menghitung kapasitas maksimum partikel yang muat rapi di belakang pintu air sementara
   * pada skala partikel tertentu tanpa melampaui tinggi kaca akuarium.
   */
  getMaxReservoirCapacity(scale = this.particleScale) {
    const cfg = this.cfg;
    const spacing = cfg.BASE_SPACING * scale;
    const rp = cfg.BASE_PARTICLE_RADIUS * scale;
    const reservoirWidthX = (cfg.GATE_X - cfg.GATE_THICKNESS * 0.5) - (-cfg.TANK_HALF_X);

    const nx = Math.max(4, Math.floor((reservoirWidthX - 2 * rp - 0.006) / spacing) + 1);
    const nz = Math.max(4, Math.floor((cfg.TANK_DEPTH_Z - 2 * rp - 0.006) / spacing) + 1);
    const nyMax = Math.max(6, Math.floor((cfg.TANK_HEIGHT_Y - 0.05 - rp) / spacing));
    const maxCapacity = Math.min(cfg.MAX_PARTICLES, nx * nz * nyMax);

    return { nx, nz, nyMax, maxCapacity };
  }

  /**
   * Menyusun ulang partikel menjadi kolom balok padat di sisi kiri akuarium
   * dan menutup kembali pintu air sementara.
   */
  reset() {
    const cfg = this.cfg;
    const rp = this.particleRadius;
    const spacing = this.spacing;
    const cap = this.getMaxReservoirCapacity(this.particleScale);
    const activeTarget = Math.min(this.targetCount, cap.maxCapacity);

    const minX = -cfg.TANK_HALF_X + rp + 0.004;
    const maxGateX = cfg.GATE_X - cfg.GATE_THICKNESS * 0.5 - rp - 0.004;
    const spanX = Math.max(0, maxGateX - minX);
    const stepX = cap.nx > 1 ? Math.min(spacing, spanX / (cap.nx - 1)) : 0;

    const startY = rp + 0.004;
    const startZ = -0.5 * (cap.nz - 1) * spacing;
    const jitterAmp = 0.03 * spacing;

    let idx = 0;
    for (let iy = 0; iy < cap.nyMax && idx < activeTarget; iy++) {
      for (let ix = 0; ix < cap.nx && idx < activeTarget; ix++) {
        for (let iz = 0; iz < cap.nz && idx < activeTarget; iz++) {
          const jx = deterministicJitter(idx, 1) * jitterAmp;
          const jy = deterministicJitter(idx, 2) * jitterAmp;
          const jz = deterministicJitter(idx, 3) * jitterAmp;

          this.px[idx] = minX + ix * stepX + jx;
          this.py[idx] = startY + iy * spacing + jy;
          this.pz[idx] = startZ + iz * spacing + jz;

          this.vx[idx] = 0;
          this.vy[idx] = 0;
          this.vz[idx] = 0;
          this.ax[idx] = 0;
          this.ay[idx] = 0;
          this.az[idx] = 0;
          idx++;
        }
      }
    }

    this.count = idx;
    this.targetCount = idx;
    this.isDamBroken = false;
    this.maxSpeed = 0;
  }

  breakDam() {
    this.isDamBroken = true;
  }

  setGravity(gravity) {
    this.gravity = Math.max(0.5, Math.min(25.0, gravity));
  }

  setViscosity(viscosity) {
    this.viscosity = Math.max(0.001, Math.min(0.5, viscosity));
  }

  /**
   * Mengubah skala ukuran partikel (0.60 - 1.00).
   * Saat pintu air masih tertutup, kolom air langsung disusun ulang dengan rapi.
   */
  setParticleScale(scale) {
    this._updateKernelFromScale(scale);
    if (!this.isDamBroken) {
      const cap = this.getMaxReservoirCapacity(this.particleScale);
      this.targetCount = Math.min(this.targetCount, cap.maxCapacity);
      this.reset();
    }
  }

  /**
   * Mengubah jumlah partikel target. Jika melebihi kapasitas ruang di belakang pintu air
   * pada ukuran saat ini, ukuran partikel otomatis diperkecil agar muat rapi tanpa meluber.
   */
  setTargetCount(count) {
    const cfg = this.cfg;
    const desired = Math.max(cfg.MIN_PARTICLE_COUNT, Math.min(cfg.MAX_PARTICLES, Math.round(count)));

    if (desired > this.getMaxReservoirCapacity(this.particleScale).maxCapacity) {
      let s = this.particleScale;
      while (s > cfg.MIN_PARTICLE_SCALE) {
        s = Math.max(cfg.MIN_PARTICLE_SCALE, +(s - 0.01).toFixed(2));
        if (this.getMaxReservoirCapacity(s).maxCapacity >= desired) break;
      }
      this._updateKernelFromScale(s);
    }

    const cap = this.getMaxReservoirCapacity(this.particleScale);
    const nextTarget = Math.min(desired, cap.maxCapacity);

    if (!this.isDamBroken) {
      this.targetCount = nextTarget;
      this.reset();
    } else {
      this.targetCount = nextTarget;
      if (nextTarget > this.count) {
        this.addWaterBurst(nextTarget - this.count, false);
      } else if (nextTarget < this.count) {
        this.count = nextTarget;
      }
    }
  }

  /**
   * Menerapkan preset ukuran & jumlah partikel sekaligus lalu me-reset kolom bendungan.
   */
  applyPreset(scale, count) {
    this._updateKernelFromScale(scale);
    const cap = this.getMaxReservoirCapacity(this.particleScale);
    this.targetCount = Math.min(count, cap.maxCapacity);
    this.reset();
  }

  /**
   * Menambah volume air baru:
   * - Jika pintu air masih tertahan: menambah tinggi/kepadatan kolom bendungan.
   * - Jika bendungan sudah pecah: menjatuhkan blok guyuran air baru dari atas sisi kiri akuarium.
   */
  addWaterBurst(amount = this.cfg.ADD_WATER_BATCH, updateTarget = true) {
    const cfg = this.cfg;
    if (!this.isDamBroken) {
      if (this.targetCount >= cfg.MAX_PARTICLES) return 0;
      const prev = this.count;
      this.setTargetCount(Math.min(cfg.MAX_PARTICLES, this.targetCount + amount));
      return this.count - prev;
    }

    const room = cfg.MAX_PARTICLES - this.count;
    if (room <= 0) return 0;

    const toAdd = Math.min(amount, room);
    const rp = this.particleRadius;
    const step = this.spacing * 1.02;

    // Cari ketinggian air tertinggi di sisi kiri agar air tambahan tidak bertumpuk di dalam air lama
    let leftMaxY = 0;
    for (let i = 0; i < this.count; i++) {
      if (this.px[i] < cfg.GATE_X + 0.2 && this.py[i] > leftMaxY) {
        leftMaxY = this.py[i];
      }
    }

    const x0 = -cfg.TANK_HALF_X + rp + 0.04;
    const x1 = cfg.GATE_X - rp - 0.04;
    const z0 = -cfg.TANK_HALF_Z + rp + 0.04;
    const z1 = cfg.TANK_HALF_Z - rp - 0.04;
    const y1 = cfg.TANK_CEILING_Y - rp - 0.04;
    const y0 = Math.min(y1 - step * 3, Math.max(0.85, leftMaxY + step * 1.4));
    const jitterAmp = 0.03 * this.spacing;

    let added = 0;
    let idx = this.count;

    for (let y = y0; y <= y1 && added < toAdd; y += step) {
      for (let x = x0; x <= x1 && added < toAdd; x += step) {
        for (let z = z0; z <= z1 && added < toAdd; z += step) {
          this.px[idx] = x + deterministicJitter(idx, 11) * jitterAmp;
          this.py[idx] = y + deterministicJitter(idx, 17) * jitterAmp;
          this.pz[idx] = z + deterministicJitter(idx, 23) * jitterAmp;
          this.vx[idx] = 0.25;
          this.vy[idx] = -1.4;
          this.vz[idx] = 0;
          this.ax[idx] = 0;
          this.ay[idx] = 0;
          this.az[idx] = 0;
          idx++;
          added++;
        }
      }
    }

    this.count = idx;
    if (updateTarget) {
      this.targetCount = this.count;
    }
    return added;
  }

  _computePressure() {
    const n = this.count;
    const invRest = 1 / this.restDensity;
    const eosB = this.eosB;
    const { rho, pressure } = this;

    for (let i = 0; i < n; i++) {
      // Batasi rasio kepadatan maks agar perubahan ukuran partikel saat mengalir tetap mulus
      const rawRatio = rho[i] * invRest;
      const ratio = rawRatio > 1.38 ? 1.38 : rawRatio;
      const p = eosB * (ratio * ratio * ratio - 1.0);
      // Clamp tekanan >= 0 untuk mencegah clumping (tensile instability) di permukaan bebas
      pressure[i] = p > 0 ? p : 0;
    }
  }

  _computeForces() {
    const n = this.count;
    const grid = this.grid;
    const pCount = grid.pairCount;
    const h = this.h;
    const h2 = this.h2;
    const mass = this.mass;
    const spiky = this.SPIKY_GRAD;
    const viscCoef = this.viscosity * this.restDensity * mass * this.VISC_LAP;
    const poly6 = this.POLY6;
    const xsphEps = this.cfg.XSPH_BASE + Math.min(0.075, this.viscosity * 0.4);
    const gravityY = -this.gravity;
    const coreDist = 0.55 * this.spacing;
    const coreStiff = 44.0;

    const {
      vx, vy, vz, ax, ay, az,
      xsphX, xsphY, xsphZ, rho, pressure
    } = this;
    const { pairI, pairJ, pairDx, pairDy, pairDz, pairR2 } = grid;

    for (let i = 0; i < n; i++) {
      ax[i] = 0;
      ay[i] = gravityY;
      az[i] = 0;
      xsphX[i] = 0;
      xsphY[i] = 0;
      xsphZ[i] = 0;
    }

    for (let p = 0; p < pCount; p++) {
      const i = pairI[p];
      const j = pairJ[p];
      const dx = pairDx[p];
      const dy = pairDy[p];
      const dz = pairDz[p];
      const r2 = pairR2[p];
      const r = Math.sqrt(r2);
      const hr = h - r;
      const rhoI = rho[i];
      const rhoJ = rho[j];
      const invR = 1 / r;

      // Gaya tekanan simetris (gradien kernel Spiky)
      const pTerm = pressure[i] / (rhoI * rhoI) + pressure[j] / (rhoJ * rhoJ);
      let push = mass * pTerm * spiky * hr * hr * invR;

      // Tolakan jarak sangat dekat agar partikel tidak menggumpal saat tumbukan keras
      if (r < coreDist) {
        push += (coreStiff * (1 - r / coreDist)) * invR;
      }

      let fx = dx * push;
      let fy = dy * push;
      let fz = dz * push;

      // Gaya viskositas (Laplacian kernel viskositas)
      const dvx = vx[j] - vx[i];
      const dvy = vy[j] - vy[i];
      const dvz = vz[j] - vz[i];
      const vFactor = (viscCoef / (rhoI * rhoJ)) * hr;
      fx += dvx * vFactor;
      fy += dvy * vFactor;
      fz += dvz * vFactor;

      ax[i] += fx;
      ay[i] += fy;
      az[i] += fz;
      ax[j] -= fx;
      ay[j] -= fy;
      az[j] -= fz;

      // Koreksi kecepatan XSPH agar aliran tetap koheren & minim jitter numerik
      const diff = h2 - r2;
      const wPoly = poly6 * diff * diff * diff;
      const xsphW = (xsphEps * 2 * mass * wPoly) / (rhoI + rhoJ);
      const sx = dvx * xsphW;
      const sy = dvy * xsphW;
      const sz = dvz * xsphW;
      xsphX[i] += sx;
      xsphY[i] += sy;
      xsphZ[i] += sz;
      xsphX[j] -= sx;
      xsphY[j] -= sy;
      xsphZ[j] -= sz;
    }
  }

  _integrateAndCollide(dt) {
    const cfg = this.cfg;
    const n = this.count;
    const rp = this.particleRadius;
    const rp2 = rp * rp;
    const maxSpeed = cfg.MAX_SPEED;
    const maxSpeed2 = maxSpeed * maxSpeed;

    const minX = -cfg.TANK_HALF_X + rp;
    const maxX = cfg.TANK_HALF_X - rp;
    const minY = rp;
    const maxY = cfg.TANK_CEILING_Y - rp;
    const minZ = -cfg.TANK_HALF_Z + rp;
    const maxZ = cfg.TANK_HALF_Z - rp;

    const gateActive = !this.isDamBroken;
    const gateWallX = cfg.GATE_X - cfg.GATE_THICKNESS * 0.5 - rp;
    const obsCheckMinX = cfg.GATE_X - 0.1;

    const wallRest = cfg.WALL_RESTITUTION;
    const wallKeepTang = 1 - cfg.WALL_FRICTION;
    const obsRest = cfg.OBSTACLE_RESTITUTION;
    const obsFric = cfg.OBSTACLE_FRICTION;

    const obstacles = this.obstacleColliders;
    const obsCount = obstacles.length;

    const {
      px, py, pz, vx, vy, vz, ax, ay, az,
      xsphX, xsphY, xsphZ
    } = this;

    let frameMaxSp2 = 0;

    for (let i = 0; i < n; i++) {
      // 1) Integrasi Symplectic Euler + XSPH
      let nvx = vx[i] + ax[i] * dt + xsphX[i];
      let nvy = vy[i] + ay[i] * dt + xsphY[i];
      let nvz = vz[i] + az[i] * dt + xsphZ[i];

      const sp2 = nvx * nvx + nvy * nvy + nvz * nvz;
      if (sp2 > maxSpeed2) {
        const scale = maxSpeed / Math.sqrt(sp2);
        nvx *= scale;
        nvy *= scale;
        nvz *= scale;
      }

      let npx = px[i] + nvx * dt;
      let npy = py[i] + nvy * dt;
      let npz = pz[i] + nvz * dt;

      // 2) Dinding pintu air sementara (saat bendungan belum dipecahkan)
      if (gateActive && npx > gateWallX) {
        npx = gateWallX;
        if (nvx > 0) nvx = -nvx * wallRest;
        nvy *= wallKeepTang;
        nvz *= wallKeepTang;
      }

      // 3) Tumbukan bola-vs-AABB terhadap seluruh balok rintangan di dasar lantai
      if (npx > obsCheckMinX) {
        for (let o = 0; o < obsCount; o++) {
          const ob = obstacles[o];
          if (
            npx + rp <= ob.minX || npx - rp >= ob.maxX ||
            npy + rp <= ob.minY || npy - rp >= ob.maxY ||
            npz + rp <= ob.minZ || npz - rp >= ob.maxZ
          ) {
            continue;
          }

          const cx = npx < ob.minX ? ob.minX : (npx > ob.maxX ? ob.maxX : npx);
          const cy = npy < ob.minY ? ob.minY : (npy > ob.maxY ? ob.maxY : npy);
          const cz = npz < ob.minZ ? ob.minZ : (npz > ob.maxZ ? ob.maxZ : npz);

          const dx = npx - cx;
          const dy = npy - cy;
          const dz = npz - cz;
          const d2 = dx * dx + dy * dy + dz * dz;

          if (d2 > 1e-12 && d2 < rp2) {
            const dist = Math.sqrt(d2);
            const invD = 1 / dist;
            const nx = dx * invD;
            const ny = dy * invD;
            const nz = dz * invD;
            const pen = rp - dist;

            npx += nx * pen;
            npy += ny * pen;
            npz += nz * pen;

            const vn = nvx * nx + nvy * ny + nvz * nz;
            if (vn < 0) {
              const imp = -(1 + obsRest) * vn;
              nvx += nx * imp;
              nvy += ny * imp;
              nvz += nz * imp;
              const vnAfter = nvx * nx + nvy * ny + nvz * nz;
              nvx -= (nvx - vnAfter * nx) * obsFric;
              nvy -= (nvy - vnAfter * ny) * obsFric;
              nvz -= (nvz - vnAfter * nz) * obsFric;
            }
          } else if (d2 <= 1e-12) {
            const dLeft = npx - ob.minX;
            const dRight = ob.maxX - npx;
            const dTop = ob.maxY - npy;
            const dBack = npz - ob.minZ;
            const dFront = ob.maxZ - npz;

            let minPen = dLeft;
            let face = 0; // 0:-X, 1:+X, 2:+Y, 3:-Z, 4:+Z
            if (dRight < minPen) { minPen = dRight; face = 1; }
            if (dTop < minPen) { minPen = dTop; face = 2; }
            if (dBack < minPen) { minPen = dBack; face = 3; }
            if (dFront < minPen) { minPen = dFront; face = 4; }

            if (face === 0) {
              npx = ob.minX - rp;
              if (nvx > 0) nvx = -nvx * obsRest;
            } else if (face === 1) {
              npx = ob.maxX + rp;
              if (nvx < 0) nvx = -nvx * obsRest;
            } else if (face === 2) {
              npy = ob.maxY + rp;
              if (nvy < 0) nvy = -nvy * obsRest;
            } else if (face === 3) {
              npz = ob.minZ - rp;
              if (nvz > 0) nvz = -nvz * obsRest;
            } else {
              npz = ob.maxZ + rp;
              if (nvz < 0) nvz = -nvz * obsRest;
            }
          }
        }
      }

      // 4) Batas dinding persegi panjang akuarium (otoritas terakhir agar tidak ada partikel lolos)
      if (npx < minX) {
        npx = minX;
        if (nvx < 0) nvx = -nvx * wallRest;
        nvy *= wallKeepTang;
        nvz *= wallKeepTang;
      } else if (npx > maxX) {
        npx = maxX;
        if (nvx > 0) nvx = -nvx * wallRest;
        nvy *= wallKeepTang;
        nvz *= wallKeepTang;
      }

      if (npy < minY) {
        npy = minY;
        if (nvy < 0) nvy = -nvy * wallRest;
        nvx *= wallKeepTang;
        nvz *= wallKeepTang;
      } else if (npy > maxY) {
        npy = maxY;
        if (nvy > 0) nvy = -nvy * wallRest;
      }

      if (npz < minZ) {
        npz = minZ;
        if (nvz < 0) nvz = -nvz * wallRest;
        nvx *= wallKeepTang;
        nvy *= wallKeepTang;
      } else if (npz > maxZ) {
        npz = maxZ;
        if (nvz > 0) nvz = -nvz * wallRest;
        nvx *= wallKeepTang;
        nvy *= wallKeepTang;
      }

      px[i] = npx;
      py[i] = npy;
      pz[i] = npz;
      vx[i] = nvx;
      vy[i] = nvy;
      vz[i] = nvz;

      const finalSp2 = nvx * nvx + nvy * nvy + nvz * nvz;
      if (finalSp2 > frameMaxSp2) frameMaxSp2 = finalSp2;
    }

    this.maxSpeed = Math.sqrt(frameMaxSp2);
  }

  /**
   * Menjalankan 1 frame simulasi penuh (SUBSTEPS kali langkah fisika).
   */
  stepFrame() {
    const substeps = this.cfg.SUBSTEPS;
    const dt = this.cfg.DT;
    const massPoly6 = this.mass * this.POLY6;

    for (let s = 0; s < substeps; s++) {
      this.grid.build(this.px, this.py, this.pz, this.count);
      this.grid.findPairsAndAccumulateDensity(
        this.px,
        this.py,
        this.pz,
        this.count,
        this.rho,
        this.SELF_DENSITY,
        massPoly6
      );
      this._computePressure();
      this._computeForces();
      this._integrateAndCollide(dt);
    }
  }
}
