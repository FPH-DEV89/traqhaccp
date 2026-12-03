/**
 * TraqHACCP Pâtisserie — Modales : opérateurs, PIN et équipe
 */
import { genererId, getCurrentOperator, saveState, setCurrentOperator, state } from './state.js';
import { todayLocalIso } from './calculations.js';
import { playBeep, showToast } from './audio-toast.js';
import { renderOperatorSwitchList, renderTeamGrid, updateOperatorUI } from './views.js';
import { closeModals } from './modals-core.js';

let pendingOperatorId = null;

export function openOperatorModal() {
  playBeep(550, 0.04);
  pendingOperatorId = null;
  const pinBox = document.getElementById('operator-pin-box');
  const pinInput = document.getElementById('operator-pin-input');
  if (pinBox) pinBox.hidden = true;
  if (pinInput) pinInput.value = '';
  renderOperatorSwitchList();
  const m = document.getElementById('modal-operator-switch');
  m?.classList.remove('hidden');
  m?.classList.add('flex');
}

export function openAddUserModal() {
  playBeep(600, 0.04);
  const m = document.getElementById('modal-add-user');
  m?.classList.remove('hidden');
  m?.classList.add('flex');
}

function appliquerChangementOperateur(userId) {
  pendingOperatorId = null;
  const pinBox = document.getElementById('operator-pin-box');
  const pinInput = document.getElementById('operator-pin-input');
  if (pinBox) pinBox.hidden = true;
  if (pinInput) pinInput.value = '';
  setCurrentOperator(userId);
  updateOperatorUI();
  renderTeamGrid();
  closeModals();
  const op = getCurrentOperator();
  showToast(op ? `${op.firstName} ${op.lastName} est maintenant en service.` : "L'opérateur est maintenant en service.");
  playBeep(680, 0.05);
}

async function hashPin(pin) {
  const clean = String(pin || '').trim();
  if (!clean) return '';
  if (typeof crypto === 'undefined' || !crypto.subtle) return clean;
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(clean));
  const hex = Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
  return `sha256:${clean.length}:${hex}`;
}

async function verifyPin(input, stored) {
  const s = String(stored || '');
  const candidate = String(input || '').trim();
  if (!s) return true;
  if (s.startsWith('sha256:')) {
    const [, lenStr, expectedHex] = s.split(':');
    const hashed = await hashPin(candidate);
    const actualHex = hashed.startsWith('sha256:') ? hashed.split(':')[2] : '';
    return { match: actualHex === expectedHex, expectedLen: Number(lenStr) || 4, legacy: false };
  }
  return { match: candidate === s, expectedLen: s.length, legacy: true };
}

export async function handleOperatorPinInput(val) {
  if (!pendingOperatorId) return;
  const target = state.teamMembers.find(m => m.id === pendingOperatorId);
  if (!target) return;
  const saisie = String(val || '').trim();
  const res = await verifyPin(saisie, target.pin);
  if (res.match) {
    if (res.legacy && target.pin) {
      target.pin = await hashPin(saisie);
      saveState();
    }
    appliquerChangementOperateur(target.id);
  } else if (saisie.length >= res.expectedLen) {
    playBeep(250, 0.1);
    showToast(`Code PIN incorrect pour ${target.firstName}.`);
    const pinInput = document.getElementById('operator-pin-input');
    if (pinInput) { pinInput.value = ''; pinInput.focus(); }
  }
}

export async function handleSwitchOperator(userId) {
  const target = state.teamMembers.find(m => m.id === userId);
  if (target && target.pin && target.id !== state.currentOperatorId) {
    const modal = document.getElementById('modal-operator-switch');
    if (modal && modal.classList.contains('hidden')) openOperatorModal();
    const pinBox = document.getElementById('operator-pin-box');
    const pinInput = document.getElementById('operator-pin-input');
    if (pinBox && pinInput) {
      if (pendingOperatorId === userId && (await verifyPin(pinInput.value, target.pin)).match) {
        appliquerChangementOperateur(userId);
        return;
      }
      pendingOperatorId = userId;
      pinBox.hidden = false;
      pinInput.value = '';
      pinInput.focus();
      showToast(`Saisissez le code PIN de ${target.firstName}.`);
      return;
    }
  }
  appliquerChangementOperateur(userId);
}

export async function handleAddUserSubmit(e) {
  e.preventDefault();
  const first = document.getElementById('user-firstname').value.trim();
  const last = document.getElementById('user-lastname').value.trim();
  const role = document.getElementById('user-role').value;
  const pin = document.getElementById('user-pin').value.trim();
  const pin2 = document.getElementById('user-pin-confirm').value.trim();

  if (pin && pin !== pin2) {
    showToast('Les deux codes PIN saisis sont différents.');
    playBeep(250, 0.1);
    return;
  }

  const initials = (first.charAt(0) + last.charAt(0)).toUpperCase();
  const newUser = {
    id: genererId('u', state.teamMembers),
    firstName: first,
    lastName: last,
    initials: initials,
    role: role,
    pin: pin ? await hashPin(pin) : '',
    active: true,
    joinedDate: todayLocalIso()
  };

  state.teamMembers.push(newUser);
  saveState();
  playBeep(750, 0.08);
  closeModals();
  renderTeamGrid();
  showToast(`Utilisateur ${newUser.firstName} ${newUser.lastName} créé avec succès !`);
  e.target.reset();
}

export function deleteTeamMember(id) {
  if (state.teamMembers.length <= 1) {
    showToast("Impossible de retirer le dernier membre de l'équipe.");
    return;
  }
  const cible = state.teamMembers.find(m => m.id === id);
  if (!cible) return;
  if (typeof confirm === 'function' && !confirm(`Retirer « ${cible.firstName} ${cible.lastName} » de l'équipe ?`)) return; // design-ignore: confirmation native demandée
  state.teamMembers = state.teamMembers.filter(m => m.id !== id);
  if (state.currentOperatorId === id && state.teamMembers[0]) {
    state.currentOperatorId = state.teamMembers[0].id;
  }
  saveState();
  playBeep(520, 0.06);
  renderTeamGrid();
  renderOperatorSwitchList();
  updateOperatorUI();
  showToast(`Membre « ${cible.firstName} ${cible.lastName} » retiré de l'équipe.`);
}
