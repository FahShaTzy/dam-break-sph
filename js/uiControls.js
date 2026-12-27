// Pengikatan panel kontrol UI: Kekuatan Gravitasi, Kekentalan (Viscosity),
// tombol Pecahkan Bendungan / Reset, pintasan keyboard, serta pembacaan statistik langsung.

import { CFG } from './config.js';

export function setupUIControls({ sim, onBreakDam, onReset }) {
  const gravitySlider = document.getElementById('gravity-slider');
  const gravityValue = document.getElementById('gravity-value');
  const viscositySlider = document.getElementById('viscosity-slider');
  const viscosityValue = document.getElementById('viscosity-value');
  const btnBreak = document.getElementById('btn-break');
  const btnReset = document.getElementById('btn-reset');
  const statParticles = document.getElementById('stat-particles');
  const statStatus = document.getElementById('stat-status');
  const statSpeed = document.getElementById('stat-speed');
  const fpsBadge = document.getElementById('fps-badge');

  function formatNumber(n) {
    return n.toLocaleString('id-ID');
  }

  function syncSliders() {
    gravitySlider.value = sim.gravity.toFixed(1);
    gravityValue.textContent = `${sim.gravity.toFixed(1)} m/s²`;
    viscositySlider.value = sim.viscosity.toFixed(3);
    viscosityValue.textContent = sim.viscosity.toFixed(3);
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
  }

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
    syncButtons();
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
      syncButtons();
    }
  });

  statParticles.textContent = formatNumber(CFG.PARTICLE_COUNT);
  syncSliders();
  syncButtons();

  function updateStats(currentSim, fps) {
    statSpeed.textContent = `${currentSim.maxSpeed.toFixed(2)} m/s`;
    if (fps !== null) {
      fpsBadge.textContent = `${fps} FPS`;
    }
  }

  return {
    updateStats,
    syncButtons
  };
}
