// Pengikatan panel kontrol UI: Preset Resolusi, Ukuran Partikel, Jumlah Partikel,
// Kekuatan Gravitasi, Kekentalan (Viscosity), Pecahkan Bendungan, Reset, dan + Tambah Air.

import { CFG } from './config.js';

export function setupUIControls({
  sim,
  onBreakDam,
  onReset,
  onResolutionChange,
  onPresetApplied,
  onAddWater
}) {
  const presetButtons = Array.from(document.querySelectorAll('.preset-btn'));
  const sizeSlider = document.getElementById('size-slider');
  const sizeValue = document.getElementById('size-value');
  const countSlider = document.getElementById('count-slider');
  const countValue = document.getElementById('count-value');
  const gravitySlider = document.getElementById('gravity-slider');
  const gravityValue = document.getElementById('gravity-value');
  const viscositySlider = document.getElementById('viscosity-slider');
  const viscosityValue = document.getElementById('viscosity-value');
  const btnBreak = document.getElementById('btn-break');
  const btnReset = document.getElementById('btn-reset');
  const btnAddWater = document.getElementById('btn-add-water');
  const statParticles = document.getElementById('stat-particles');
  const statStatus = document.getElementById('stat-status');
  const statSpeed = document.getElementById('stat-speed');
  const fpsBadge = document.getElementById('fps-badge');

  function formatNumber(n) {
    return n.toLocaleString('id-ID');
  }

  function syncPresetsHighlight() {
    const curScale = Math.round(sim.particleScale * 100);
    const curCount = sim.count;
    for (const btn of presetButtons) {
      const p = CFG.PRESETS[btn.dataset.preset];
      const matches = p && Math.round(p.scale * 100) === curScale && p.count === curCount;
      btn.classList.toggle('active', Boolean(matches));
    }
  }

  function syncSliders() {
    const scalePct = Math.round(sim.particleScale * 100);
    sizeSlider.value = String(scalePct);
    sizeValue.textContent = `${scalePct}%`;

    const clampedSliderCount = Math.min(CFG.MAX_SLIDER_PARTICLE_COUNT, sim.targetCount);
    countSlider.value = String(clampedSliderCount);
    countValue.textContent = formatNumber(sim.count);

    gravitySlider.value = sim.gravity.toFixed(1);
    gravityValue.textContent = `${sim.gravity.toFixed(1)} m/s²`;
    viscositySlider.value = sim.viscosity.toFixed(3);
    viscosityValue.textContent = sim.viscosity.toFixed(3);

    syncPresetsHighlight();
  }

  function syncButtons() {
    if (sim.isDamBroken) {
      btnBreak.textContent = 'Bendungan Pecah';
      btnBreak.disabled = true;
      statStatus.textContent = 'Bendungan Pecah';
      statStatus.classList.remove('status-ready');
      statStatus.classList.add('status-broken');
    } else {
      btnBreak.textContent = 'Pecahkan Bendungan';
      btnBreak.disabled = false;
      statStatus.textContent = 'Tertahan';
      statStatus.classList.remove('status-broken');
      statStatus.classList.add('status-ready');
    }

    const atMax = sim.count >= CFG.MAX_PARTICLES;
    btnAddWater.disabled = atMax;
    btnAddWater.textContent = atMax
      ? `Kapasitas Penuh (${formatNumber(CFG.MAX_PARTICLES)})`
      : `+ Tambah Air (+${formatNumber(CFG.ADD_WATER_BATCH)} Partikel)`;
  }

  for (const btn of presetButtons) {
    btn.addEventListener('click', () => {
      const preset = CFG.PRESETS[btn.dataset.preset];
      if (!preset) return;
      sim.applyPreset(preset.scale, preset.count);
      onPresetApplied();
      syncSliders();
      syncButtons();
    });
  }

  sizeSlider.addEventListener('input', () => {
    const scale = Number(sizeSlider.value) / 100;
    sim.setParticleScale(scale);
    onResolutionChange();
    syncSliders();
    syncButtons();
  });

  countSlider.addEventListener('input', () => {
    const target = Number(countSlider.value);
    sim.setTargetCount(target);
    onResolutionChange();
    syncSliders();
    syncButtons();
  });

  gravitySlider.addEventListener('input', () => {
    const val = Number(gravitySlider.value);
    sim.setGravity(val);
    gravityValue.textContent = `${val.toFixed(1)} m/s²`;
  });

  viscositySlider.addEventListener('input', () => {
    const val = Number(viscositySlider.value);
    sim.setViscosity(val);
    viscosityValue.textContent = val.toFixed(3);
  });

  btnBreak.addEventListener('click', () => {
    if (!sim.isDamBroken) {
      onBreakDam();
      syncButtons();
    }
  });

  btnReset.addEventListener('click', () => {
    onReset();
    syncSliders();
    syncButtons();
  });

  btnAddWater.addEventListener('click', () => {
    const added = onAddWater();
    if (added > 0) {
      syncSliders();
      syncButtons();
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) {
      return;
    }
    if (e.code === 'Space') {
      e.preventDefault();
      if (!sim.isDamBroken) {
        onBreakDam();
        syncButtons();
      }
    } else if (e.key === 'r' || e.key === 'R') {
      onReset();
      syncSliders();
      syncButtons();
    }
  });

  statParticles.textContent = formatNumber(sim.count);
  syncSliders();
  syncButtons();

  function updateStats(currentSim, fps) {
    statParticles.textContent = formatNumber(currentSim.count);
    statSpeed.textContent = `${currentSim.maxSpeed.toFixed(2)} m/s`;
    if (fps !== null) {
      fpsBadge.textContent = `${fps} FPS`;
    }
  }

  return {
    updateStats,
    syncButtons,
    syncSliders
  };
}
