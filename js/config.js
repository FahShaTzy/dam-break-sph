// Konfigurasi fisika SPH, dimensi akuarium, pintu air, rintangan, preset resolusi, dan warna visual.
// Modul murni JavaScript (tanpa ketergantungan DOM/Three.js) agar mudah diuji terpisah.

export const CFG = {
  // Kapasitas & rentang dinamis jumlah/ukuran partikel air (pra-alokasi nol-GC)
  MAX_PARTICLES: 6000,
  DEFAULT_PARTICLE_COUNT: 1350,
  PARTICLE_COUNT: 1350,
  MIN_PARTICLE_COUNT: 800,
  MAX_SLIDER_PARTICLE_COUNT: 5500,

  DEFAULT_PARTICLE_SCALE: 1.00,
  MIN_PARTICLE_SCALE: 0.60,
  MAX_PARTICLE_SCALE: 1.00,

  BASE_SPACING: 0.09,            // jarak kisi partikel diam pada skala 100% (m)
  BASE_PARTICLE_RADIUS: 0.044,   // radius tumbukan partikel pada skala 100%
  BASE_RENDER_RADIUS: 0.052,     // radius bola render InstancedMesh pada skala 100%
  MASS: 1.0,
  ADD_WATER_BATCH: 400,          // jumlah partikel per klik "+ Tambah Air"

  // Preset cepat ukuran & jumlah partikel
  PRESETS: {
    standard: { id: 'standard', label: 'Standar', scale: 1.00, count: 1350 },
    fine: { id: 'fine', label: 'Rapat', scale: 0.72, count: 3000 },
    ultra: { id: 'ultra', label: 'Ultra', scale: 0.60, count: 5000 }
  },

  // Dimensi bagian dalam wadah akuarium persegi panjang (lantai pada y = 0)
  TANK_LENGTH_X: 3.40,
  TANK_HALF_X: 1.70,             // x dalam [-1.70, +1.70]
  TANK_HEIGHT_Y: 1.65,           // tinggi kaca visual akuarium
  TANK_CEILING_Y: 2.20,          // batas atas pengaman fisika agar cipratan ekstrem tetap jatuh ke dalam
  TANK_DEPTH_Z: 0.92,
  TANK_HALF_Z: 0.46,             // z dalam [-0.46, +0.46]
  WALL_THICKNESS: 0.036,

  // Dinding pintu air sementara (sluice gate) di sisi ujung kiri
  GATE_X: -0.86,
  GATE_THICKNESS: 0.040,

  // 4 balok rintangan (obstacles) tersusun selang-seling di dasar lantai akuarium
  OBSTACLES: [
    {
      id: 'pier-center',
      cx: -0.14,
      cz: 0.0,
      wx: 0.24,
      hy: 0.56,
      wz: 0.28,
      color: 0x2b4c65
    },
    {
      id: 'baffle-back',
      cx: 0.56,
      cz: -0.32,
      wx: 0.24,
      hy: 0.44,
      wz: 0.28,
      flushMinZ: true,
      color: 0x244259
    },
    {
      id: 'baffle-front',
      cx: 0.56,
      cz: 0.32,
      wx: 0.24,
      hy: 0.44,
      wz: 0.28,
      flushMaxZ: true,
      color: 0x244259
    },
    {
      id: 'sill-end',
      cx: 1.16,
      cz: 0.0,
      wx: 0.20,
      hy: 0.24,
      wz: 0.44,
      color: 0x315673
    }
  ],

  // Parameter solver SPH
  DEFAULT_GRAVITY: 9.81,
  DEFAULT_VISCOSITY: 0.030,
  SUBSTEPS: 4,                   // 4 substep per frame 60Hz -> dt = 1/240 detik (stabil CFL)
  DT: (1 / 60) / 4,
  SOUND_SPEED: 16.5,             // kecepatan suara numerik dasar untuk persamaan keadaan Tait
  MAX_SPEED: 9.0,                // batas kecepatan pengaman integrasi
  XSPH_BASE: 0.025,              // koefisien perataan kecepatan XSPH dasar
  WALL_RESTITUTION: 0.08,
  WALL_FRICTION: 0.004,
  OBSTACLE_RESTITUTION: 0.10,
  OBSTACLE_FRICTION: 0.008,

  // Pemetaan warna dinamis berbasis kecepatan partikel (InstancedMesh setColorAt)
  COLOR_CALM: 0x0a3a8c,          // biru tua saat tenang
  COLOR_MID: 0x16a5e6,           // biru cerah / sian saat mengalir
  COLOR_FOAM: 0xf2fcff,          // biru sangat muda / putih buih saat bergerak cepat
  FOAM_SPEED: 4.5                // kecepatan (m/s) untuk mencapai warna buih penuh
};
