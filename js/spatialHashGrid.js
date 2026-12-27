// Spatial Hash Grid O(1) berbasis linked-list + pencarian tetangga half-shell (13 arah)
// tanpa alokasi memori per frame untuk mempercepat kalkulasi densitas, tekanan, dan viskositas SPH.

// 13 offset sel tetangga setengah-bola (half-shell) agar setiap pasangan antar-sel hanya dikunjungi 1 kali
const FWD_OX = new Int8Array([1, -1, 0, 1, -1, 0, 1, -1, 0, 1, -1, 0, 1]);
const FWD_OY = new Int8Array([0, 1, 1, 1, -1, -1, -1, 0, 0, 0, 1, 1, 1]);
const FWD_OZ = new Int8Array([0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1]);

export class SpatialHashGrid {
  constructor(maxParticles, cellSize, hashSize = 16384) {
    this.cellSize = cellSize;
    this.h2 = cellSize * cellSize;
    this.invCellSize = 1 / cellSize;

    // hashSize harus pangkat dua agar masking bit (& hashMask) super cepat
    this.hashSize = hashSize;
    this.hashMask = hashSize - 1;

    this.head = new Int32Array(hashSize);
    this.next = new Int32Array(maxParticles);
    this.cellX = new Int32Array(maxParticles);
    this.cellY = new Int32Array(maxParticles);
    this.cellZ = new Int32Array(maxParticles);

    // Cache daftar pasangan tetangga simetris (i, j) untuk dipakai ulang pada pass gaya tekanan & viskositas
    this.maxPairs = maxParticles * 56;
    this.pairI = new Int32Array(this.maxPairs);
    this.pairJ = new Int32Array(this.maxPairs);
    this.pairDx = new Float32Array(this.maxPairs);
    this.pairDy = new Float32Array(this.maxPairs);
    this.pairDz = new Float32Array(this.maxPairs);
    this.pairR2 = new Float32Array(this.maxPairs);
    this.pairCount = 0;
  }

  /**
   * Memperbarui ukuran sel hash spasial (= smoothing radius H) saat ukuran partikel diubah.
   */
  setCellSize(cellSize) {
    this.cellSize = cellSize;
    this.h2 = cellSize * cellSize;
    this.invCellSize = 1 / cellSize;
  }

  /**
   * Memasukkan seluruh partikel aktif ke bucket hash spasial dengan ukuran sel = H.
   */
  build(px, py, pz, count) {
    this.head.fill(-1);
    const invH = this.invCellSize;
    const hashMask = this.hashMask;
    const { head, next, cellX, cellY, cellZ } = this;

    for (let i = 0; i < count; i++) {
      const cx = Math.floor(px[i] * invH);
      const cy = Math.floor(py[i] * invH);
      const cz = Math.floor(pz[i] * invH);
      cellX[i] = cx;
      cellY[i] = cy;
      cellZ[i] = cz;

      const bucket =
        (Math.imul(cx, 73856093) ^ Math.imul(cy, 19349663) ^ Math.imul(cz, 83492791)) & hashMask;
      next[i] = head[bucket];
      head[bucket] = i;
    }
  }

  /**
   * Memindai sel sendiri + 13 sel half-shell untuk menghitung kepadatan Poly6 secara simetris
   * sekaligus menyimpan daftar pasangan aktif (r < H) bagi kalkulasi tekanan & viskositas.
   */
  findPairsAndAccumulateDensity(px, py, pz, count, rho, selfDensity, massPoly6) {
    const h2 = this.h2;
    const hashMask = this.hashMask;
    const maxPairs = this.maxPairs;
    const {
      head, next, cellX, cellY, cellZ,
      pairI, pairJ, pairDx, pairDy, pairDz, pairR2
    } = this;

    for (let i = 0; i < count; i++) {
      rho[i] = selfDensity;
    }

    let pCount = 0;

    for (let i = 0; i < count; i++) {
      const xi = px[i];
      const yi = py[i];
      const zi = pz[i];
      const cx = cellX[i];
      const cy = cellY[i];
      const cz = cellZ[i];

      // 1) Pasangan pada sel yang sama (hanya j > i agar tidak dobel)
      let j =
        head[(Math.imul(cx, 73856093) ^ Math.imul(cy, 19349663) ^ Math.imul(cz, 83492791)) & hashMask];
      while (j !== -1) {
        if (j > i && cellX[j] === cx && cellY[j] === cy && cellZ[j] === cz) {
          const dx = xi - px[j];
          const dy = yi - py[j];
          const dz = zi - pz[j];
          const r2 = dx * dx + dy * dy + dz * dz;
          if (r2 < h2) {
            const diff = h2 - r2;
            const wDens = massPoly6 * diff * diff * diff;
            rho[i] += wDens;
            rho[j] += wDens;
            if (pCount < maxPairs && r2 > 1e-12) {
              pairI[pCount] = i;
              pairJ[pCount] = j;
              pairDx[pCount] = dx;
              pairDy[pCount] = dy;
              pairDz[pCount] = dz;
              pairR2[pCount] = r2;
              pCount++;
            }
          }
        }
        j = next[j];
      }

      // 2) Pasangan pada 13 sel tetangga half-shell
      for (let k = 0; k < 13; k++) {
        const ncx = cx + FWD_OX[k];
        const ncy = cy + FWD_OY[k];
        const ncz = cz + FWD_OZ[k];
        j =
          head[(Math.imul(ncx, 73856093) ^ Math.imul(ncy, 19349663) ^ Math.imul(ncz, 83492791)) & hashMask];

        while (j !== -1) {
          if (cellX[j] === ncx && cellY[j] === ncy && cellZ[j] === ncz) {
            const dx = xi - px[j];
            const dy = yi - py[j];
            const dz = zi - pz[j];
            const r2 = dx * dx + dy * dy + dz * dz;
            if (r2 < h2) {
              const diff = h2 - r2;
              const wDens = massPoly6 * diff * diff * diff;
              rho[i] += wDens;
              rho[j] += wDens;
              if (pCount < maxPairs && r2 > 1e-12) {
                pairI[pCount] = i;
                pairJ[pCount] = j;
                pairDx[pCount] = dx;
                pairDy[pCount] = dy;
                pairDz[pCount] = dz;
                pairR2[pCount] = r2;
                pCount++;
              }
            }
          }
          j = next[j];
        }
      }
    }

    this.pairCount = pCount;
  }
}
