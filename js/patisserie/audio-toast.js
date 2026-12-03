/**
 * TraqHACCP Pâtisserie — Audio feedback & Toast notifications
 */
import { STORAGE_KEYS } from '../../src/domain/constants.js';

let audioCtx = null;
let toastTimer = null;

function sonsActifs() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.settings);
    if (!raw) return true;
    const parsed = JSON.parse(raw);
    return !parsed || parsed.sounds !== false;
  } catch {
    return true;
  }
}

export function playBeep(freq = 600, duration = 0.05) {
  if (!sonsActifs()) return;
  try {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume();
    }
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.frequency.value = freq;
    osc.type = 'sine';
    gain.gain.setValueAtTime(0.04, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + duration);
  } catch (e) {
    // AudioContext fallback
  }
}

export function showToast(msg) {
  if (typeof document === 'undefined') return;
  const toast = document.getElementById('toast');
  const msgEl = document.getElementById('toast-msg');
  if (!toast || !msgEl) return;
  if (toastTimer) {
    clearTimeout(toastTimer);
    toastTimer = null;
  }
  msgEl.innerText = msg;
  toast.classList.remove('translate-y-20', 'opacity-0');
  toast.classList.add('translate-y-0', 'opacity-100');
  toastTimer = setTimeout(() => {
    toastTimer = null;
    toast.classList.add('translate-y-20', 'opacity-0');
    toast.classList.remove('translate-y-0', 'opacity-100');
  }, 3000);
}
