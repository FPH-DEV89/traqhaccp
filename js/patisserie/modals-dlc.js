/**
 * TraqHACCP Pâtisserie — Modales : DLC secondaires et échantillons témoins
 */
import { genererId, saveState, state } from './state.js';
import { todayLocalIso } from './calculations.js';
import { playBeep, showToast } from './audio-toast.js';
import { readSettings } from './settings.js';
import { renderAudit, renderSecondaryDlcs, renderWitnessSamples, updateTopMetrics } from './views.js';
import { closeModals, nomOperateurCourant } from './modals-core.js';

export function openWitnessSampleModal() {
  playBeep(560, 0.04);
  const m = document.getElementById('modal-witness');
  m?.classList.remove('hidden');
  m?.classList.add('flex');
}

export function openInspectionModal() {
  playBeep(620, 0.05);
  renderAudit();
  const m = document.getElementById('modal-inspection');
  m?.classList.remove('hidden');
  m?.classList.add('flex');
}

export function openNewSecondaryDlcModal() {
  playBeep(580, 0.05);
  const m = document.getElementById('modal-secondary');
  m?.classList.remove('hidden');
  m?.classList.add('flex');
  renderSecondaryDlcs();
  adjustSecondaryDelay('entame');
}

export function createSecondaryFromLot(lotNum) {
  openNewSecondaryDlcModal();
  const select = document.getElementById('sec-parent-lot');
  if (select) select.value = lotNum;
}

export function adjustSecondaryDelay(type) {
  const dlcCfg = (readSettings() && readSettings().dlc) || {};
  let days = Number(dlcCfg.standard) || 3;
  if (type === 'decong') days = Number(dlcCfg.decongele) || 1;
  if (type === 'cuisson' || type === 'entame') days = Number(dlcCfg.standard) || 3;
  if (type === 'sousvide') days = Number(dlcCfg.sousVide) || 5;

  const expiry = todayLocalIso(new Date(Date.now() + days * 86400000));
  const secExp = document.getElementById('sec-computed-dlc');
  if (secExp) secExp.value = expiry;
}

export function handleSecondaryDlcSubmit(e) {
  e.preventDefault();
  const parent = document.getElementById('sec-parent-lot').value || 'Interne';
  const name = document.getElementById('sec-name').value;
  const exp = document.getElementById('sec-computed-dlc').value;
  const type = document.getElementById('sec-type').selectedOptions[0].text;

  state.secondaryDlcs.unshift({
    id: genererId('SEC', state.secondaryDlcs),
    name: name,
    parentLot: parent,
    type: type,
    creationDate: todayLocalIso(),
    expiryDate: exp,
    operator: nomOperateurCourant()
  });

  saveState();
  playBeep(800, 0.08);
  closeModals();
  renderSecondaryDlcs();
  updateTopMetrics();
  showToast(`Étiquette DLC secondaire imprimée pour "${name}".`);
}

export function handleWitnessFormSubmit(e) {
  e.preventDefault();
  const name = document.getElementById('witness-name').value;
  const service = document.getElementById('witness-service').value;
  const temp = document.getElementById('witness-temp').value;

  const now = new Date();
  const exp = todayLocalIso(new Date(now.getTime() + 5 * 86400000));

  state.witnessSamples.unshift({
    id: genererId('WIT', state.witnessSamples),
    dishName: name,
    service: service,
    serviceDate: todayLocalIso(now),
    expiryDate: exp,
    temp: temp,
    operator: nomOperateurCourant()
  });

  saveState();
  playBeep(780, 0.06);
  closeModals();
  renderWitnessSamples();
  showToast(`Échantillon témoin J+5 consigné pour "${name}".`);
  e.target.reset();
}

export function deleteSecondaryDlc(id) {
  const cible = state.secondaryDlcs.find(s => s.id === id);
  if (!cible) return;
  if (typeof confirm === 'function' && !confirm(`Supprimer la DLC secondaire « ${cible.name} » ?`)) return; // design-ignore: confirmation native demandée
  state.secondaryDlcs = state.secondaryDlcs.filter(s => s.id !== id);
  saveState();
  playBeep(520, 0.06);
  renderSecondaryDlcs();
  updateTopMetrics();
  showToast(`DLC secondaire « ${cible.name} » retirée.`);
}

export function deleteWitnessSample(id) {
  const cible = state.witnessSamples.find(w => w.id === id);
  if (!cible) return;
  if (typeof confirm === 'function' && !confirm(`Supprimer l'échantillon témoin « ${cible.dishName} » ?`)) return; // design-ignore: confirmation native demandée
  state.witnessSamples = state.witnessSamples.filter(w => w.id !== id);
  saveState();
  playBeep(520, 0.06);
  renderWitnessSamples();
  renderAudit();
  showToast(`Échantillon témoin « ${cible.dishName} » retiré.`);
}
