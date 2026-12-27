// Engine fisika fluida 3D Smoothed Particle Hydrodynamics (SPH) untuk skenario Dam Break.
// Menggunakan Structure-of-Arrays (Float32Array) + SpatialHashGrid + tumbukan AABB rintangan & akuarium.

import { CFG } from './config.js';
import { SpatialHashGrid } from './spatialHashGrid.js';

function deterministicJitter(index, salt) {
  const s = Math.sin(index * 12.9898 + salt * 78.233) * 43758.5453;
  return (s - Math.floor(s)) - 0.5;
}

export class DamBreakSPH {
  constructor(cfg = CFG) {
    this.cfg = cfg;
    this.count = cfg.PARTICLE_COUNT;
    const N = this.count;

    const h = cfg.H;
    this.h = h;
    this.h2 = h * h;
    this.mass = cfg.MASS;

    // Konstanta kernel SPH 3D (Müller et al., 2003)
    this.POLY6 = 315 / (64 * Math.PI * Math.pow(h, 9));
    this.SPIKY_GRAD = 45 / (Math.PI * Math.pow(h, 6));
    this.VISC_LAP = 45 / (Math.PI * Math.pow(h, 6));
    this.SELF_DENSITY = this.mass * this.POLY6 * Math.pow(this.h2, 3);

    // Kalibrasi rest density (rho0) dari kisi kubik 3D berjarak SPACING
    let latticeDensity = 0;
    const step = cfg.SPACING;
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
    // Persamaan keadaan Tait (gamma = 3): P = max(0, B * ((rho / rho0)^3 - 1))
    this.eosB = (this.restDensity * cfg.SOUND_SPEED * cfg.SOUND_SPEED) / 3;

    // Parameter dinamis yang diatur melalui UI
    this.gravity = cfg.DEFAULT_GRAVITY;
    this.viscosity = cfg.DEFAULT_VISCOSITY;
    this.isDamBroken = false;
    this.maxSpeed = 0;

    // Data partikel Structure-of-Arrays (zero GC, ramah cache CPU)
    this.px = new Float32Array(N);
    this.py = new Float32Array(N);
    this.pz = new Float32Array(N);
    this.vx = new Float32Array(N);
    this.vy = new Float32Array(N);
    this.vz = new Float32Array(N);
    this.ax = new Float32Array(N);
    this.ay = new Float32Array(N);
    this.az = new Float32Array(N);
    this.xsphX = new Float32Array(N);
    this.xsphY = new Float32Array(N);
    this.xsphZ = new Float32Array(N);
    this.rho = new Float32Array(N);
    this.pressure = new Float32Array(N);

    // Spatial Hash Grid dengan ukuran sel = H
    this.grid = new SpatialHashGrid(N, h, 4096);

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

    this.reset();
  }

  /**
   * Menyusun ulang 1.350 partikel menjadi kolom balok padat di sisi kiri akuarium
   * dan menutup kembali pintu air sementara.
   */
  reset() {
    const cfg = this.cfg;
    const rp = cfg.PARTICLE_RADIUS;
    const spacing = cfg.SPACING;
    const startX = -cfg.TANK_HALF_X + rp + 0.005;
    const startY = rp + 0.004;
    const startZ = -0.5 * (cfg.GRID_NZ - 1) * spacing;

    let idx = 0;
    for (let iy = 0; iy < cfg.GRID_NY; iy++) {
      for (let ix = 0; ix < cfg.GRID_NX; ix++) {
        for (let iz = 0; iz < cfg.GRID_NZ; iz++) {
          const jx = deterministicJitter(idx, 1) * 0.0028;
          const jy = deterministicJitter(idx, 2) * 0.0028;
          const jz = deterministicJitter(idx, 3) * 0.0028;

          this.px[idx] = startX + ix * spacing + jx;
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

  _computePressure() {
    const n = this.count;
    const invRest = 1 / this.restDensity;
    const eosB = this.eosB;
    const { rho, pressure } = this;

    for (let i = 0; i < n; i++) {
      const ratio = rho[i] * invRest;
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
    const coreDist = 0.55 * this.cfg.SPACING;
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
    const rp = cfg.PARTICLE_RADIUS;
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
            // Pusat partikel di luar AABB, permukaan menyentuh sisi/tepi/sudut balok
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
            // Pusat partikel masuk ke dalam AABB: dorong keluar melalui sisi terbuka terdekat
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
