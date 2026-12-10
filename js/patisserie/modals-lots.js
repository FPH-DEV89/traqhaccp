/**
 * TraqHACCP Pâtisserie — Modales : réception, scan d'étiquette, ajustement de stock, suppression de lots
 */
import { computeLotStatus, genererId, saveState, state } from './state.js';
import { todayLocalIso } from './calculations.js';
import { playBeep, showToast } from './audio-toast.js';
import { compressImage, extractLabelData } from './ai-scanner.js';
import { renderLots, renderRecallOptions, renderRecipes, renderSalesCatalog, renderSecondaryDlcs, updateTopMetrics } from './views.js';
import { remplirSuggestions } from './gains-rapides.js';
import { closeModals, nomOperateurCourant, retrouverParId, setModalMode } from './modals-core.js';

/* ── Édition d'un lot existant ──────────────────────────────────────────
   Signale qu'une modale a été ouverte pour corriger un enregistrement déjà
   sauvegardé plutôt que pour en créer un nouveau. */
let editingLotId = null;
// Position affichée à l'ouverture : repli quand l'identifiant ne correspond plus à rien.
let editingLotIndex = null;

export function openScanModal() {
  playBeep(520, 0.04);
  const previewImg = document.getElementById('scan-preview-img');
  const placeholder = document.getElementById('scan-placeholder');
  const loader = document.getElementById('scan-loading');
  const statusText = document.getElementById('scan-status-text');
  if (previewImg) { previewImg.src = ''; previewImg.style.display = 'none'; }
  if (placeholder) placeholder.style.display = '';
  if (loader) loader.classList.remove('is-active');
  if (statusText) statusText.textContent = 'Cadrage détecté · Agrément sanitaire conforme';
  const m = document.getElementById('modal-scan');
  m?.classList.remove('hidden');
  m?.classList.add('flex');
}

export function openNewEntryModal() {
  playBeep(520, 0.04);
  editingLotId = null;
  document.getElementById('trace-form')?.reset();
  remplirSuggestions();
  setModalMode('entry', null);
  const m = document.getElementById('modal-entry');
  m?.classList.remove('hidden');
  m?.classList.add('flex');
}

/** Ouvre la modale de réception pré-remplie pour corriger un lot déjà enregistré. */
export function openLotEditModal(id, index) {
  const lot = retrouverParId(state.lots, id, index);
  if (!lot) {
    showToast("Ce lot n'est plus dans la liste affichée : rechargez la page, la liste va se reconstruire.");
    return;
  }
  editingLotId = lot.id;
  editingLotIndex = state.lots.indexOf(lot);
  playBeep(560, 0.04);
  const set = (elId, val) => { const el = document.getElementById(elId); if (el) el.value = val; };
  set('form-category', lot.category);
  set('form-name', lot.name);
  set('form-supplier', lot.supplier);
  set('form-lot', lot.lot);
  set('form-dlc-date', lot.dlcDate);
  set('form-temp', lot.temp);
  set('form-stock-qty', lot.stockQty);
  set('form-stock-unit', lot.stockUnit);
  set('form-unit-price', lot.unitPriceHT);
  setModalMode('entry', lot);
  const m = document.getElementById('modal-entry');
  m?.classList.remove('hidden');
  m?.classList.add('flex');
  showToast(`Correction du lot ${lot.lot} : modifiez le libellé puis enregistrez.`);
}

export function setCategoryFilter(cat) {
  state.currentCategory = cat;
  document.querySelectorAll('.category-pill').forEach(btn => {
    btn.classList.remove('bg-zinc-900', 'dark:bg-white', 'text-white', 'dark:text-zinc-900');
    btn.classList.add('bg-white', 'dark:bg-zinc-900', 'text-zinc-600', 'dark:text-zinc-400');
  });

  const activeBtn = document.getElementById(`pill-${cat}`);
  if (activeBtn) {
    activeBtn.classList.add('bg-zinc-900', 'dark:bg-white', 'text-white', 'dark:text-zinc-900');
    activeBtn.classList.remove('bg-white', 'dark:bg-zinc-900', 'text-zinc-600', 'dark:text-zinc-400');
  }

  playBeep(450, 0.03);
  renderLots();
}

export function toggleAlertsOnly() {
  state.alertsOnly = !state.alertsOnly;
  const pill = document.getElementById('pill-alerts');
  if (state.alertsOnly) {
    pill?.classList.add('bg-amber-100', 'dark:bg-amber-950/60', 'text-amber-800', 'dark:text-amber-300', 'font-bold');
  } else {
    pill?.classList.remove('bg-amber-100', 'dark:bg-amber-950/60', 'text-amber-800', 'dark:text-amber-300', 'font-bold');
  }
  playBeep(480, 0.03);
  renderLots();
}

export function openAdjustStockModal(id) {
  const lot = state.lots.find(l => l.id === id);
  if (!lot) return;
  state.lotToAdjust = lot;

  document.getElementById('adjust-lot-name').innerText = lot.name;
  document.getElementById('adjust-lot-id').innerText = `Lot ${lot.lot} (${lot.supplier})`;
  document.getElementById('adjust-stock-value').value = lot.stockQty;
  document.getElementById('adjust-stock-unit').innerText = lot.stockUnit;

  const m = document.getElementById('modal-adjust-stock');
  m?.classList.remove('hidden');
  m?.classList.add('flex');
}

export function saveAdjustedStock() {
  if (!state.lotToAdjust) return;
  const val = parseFloat(document.getElementById('adjust-stock-value')?.value);
  if (!isNaN(val) && val >= 0) {
    state.lotToAdjust.stockQty = val;
    saveState();
    renderLots();
    renderRecipes();
    renderSalesCatalog();
    showToast(`Stock de "${state.lotToAdjust.name}" réaligné à ${val} ${state.lotToAdjust.stockUnit}.`);
  }
  closeModals();
}

export async function executeAutomatedScan() {
  await processLabelImage(null);
}

export async function handleFileUpload(e) {
  const input = e.target;
  const file = input?.files && input.files[0];
  if (!file) return;
  try {
    await processLabelImage(file);
  } finally {
    if (input) input.value = '';
  }
}

export async function processLabelImage(file) {
  const previewImg = document.getElementById('scan-preview-img');
  const placeholder = document.getElementById('scan-placeholder');
  const loader = document.getElementById('scan-loading');
  const statusText = document.getElementById('scan-status-text');

  try {
    if (loader) loader.classList.add('is-active');
    if (statusText) statusText.textContent = "Extraction IA en cours...";

    let dataUrl;
    if (file) {
      const compressed = await compressImage(file, 1280, 0.8);
      dataUrl = compressed.dataUrl;
      if (previewImg && placeholder) {
        previewImg.src = dataUrl;
        previewImg.style.display = 'block';
        placeholder.style.display = 'none';
      }
    } else {
      // Cas de démonstration
      dataUrl = 'data:image/jpeg;base64,demo';
    }

    const extracted = await extractLabelData(dataUrl);

    // IMPORTANT : openNewEntryModal() réinitialise le formulaire (trace-form.reset()).
    // On ouvre donc la saisie AVANT d'y écrire, sinon les valeurs extraites sont effacées.
    if (loader) loader.classList.remove('is-active');
    closeModals();
    openNewEntryModal();

    if (extracted) {
      if (extracted.name) {
        const el = document.getElementById('form-name');
        if (el) el.value = extracted.name;
      }
      if (extracted.supplier) {
        const el = document.getElementById('form-supplier');
        if (el) el.value = extracted.supplier;
      }
      if (extracted.lot) {
        const el = document.getElementById('form-lot');
        if (el) el.value = extracted.lot;
      }
      if (extracted.dlcDate) {
        const el = document.getElementById('form-dlc-date');
        if (el) el.value = extracted.dlcDate;
      }
      if (extracted.category) {
        const el = document.getElementById('form-category');
        if (el) el.value = extracted.category;
      }

      playBeep(880, 0.15);
      showToast("Étiquette reconnue par IA — vérifiez les champs.");
    }
  } catch (err) {
    console.error("Erreur reconnaissance étiquette :", err);
    if (loader) loader.classList.remove('is-active');
    if (statusText) statusText.textContent = "Cadrage détecté · Agrément sanitaire conforme";
    playBeep(320, 0.2);
    showToast(`Information : ${err.message || 'saisie manuelle requise'}.`);
    closeModals();
    openNewEntryModal();
  }
}

export function handleTraceFormSubmit(e) {
  e.preventDefault();
  const numOrZero = (id) => {
    const v = parseFloat(document.getElementById(id)?.value);
    return Number.isFinite(v) ? v : 0;
  };
  const values = {
    category: document.getElementById('form-category').value,
    name: document.getElementById('form-name').value,
    supplier: document.getElementById('form-supplier').value,
    lot: document.getElementById('form-lot').value.toUpperCase(),
    dlcDate: document.getElementById('form-dlc-date').value,
    temp: numOrZero('form-temp'),
    stockQty: Math.max(0, numOrZero('form-stock-qty')),
    stockUnit: document.getElementById('form-stock-unit').value,
    unitPriceHT: Math.max(0, numOrZero('form-unit-price'))
  };

  /* Correction d'un lot existant : on met à jour la fiche, sans recréer le lot. */
  if (editingLotId) {
    const lot = retrouverParId(state.lots, editingLotId, editingLotIndex);
    editingLotId = null;
    editingLotIndex = null;
    if (lot) {
      const dlcChanged = lot.dlcDate !== values.dlcDate;
      Object.assign(lot, values);
      if (!lot.operator) lot.operator = nomOperateurCourant();
      if (dlcChanged) lot.status = computeLotStatus(values.dlcDate);
    }
    saveState();
    playBeep(750, 0.1);
    closeModals();
    setModalMode('entry', null);
    renderLots();
    renderRecipes();
    renderSalesCatalog();
    renderRecallOptions();
    updateTopMetrics();
    showToast(`Lot « ${values.name} » corrigé : libellé, DLC et valorisation mis à jour.`);
    e.target.reset();
    return;
  }

  const newLot = {
    id: genererId('L', state.lots),
    ...values,
    receiptDate: todayLocalIso(),
    status: computeLotStatus(values.dlcDate),
    operator: nomOperateurCourant()
  };

  state.lots.unshift(newLot);
  saveState();
  playBeep(750, 0.1);
  closeModals();
  renderLots();
  renderRecallOptions();
  updateTopMetrics();
  showToast(`Lot "${newLot.name}" enregistré et entré en stock.`);
  e.target.reset();
}

/* ── Suppression d'enregistrements (lots, recettes, DLC 2nd, témoins, équipe) ─ */

export function deleteLot(id) {
  const cible = state.lots.find(l => l.id === id);
  if (!cible) return;
  if (typeof confirm === 'function' && !confirm(`Supprimer le lot « ${cible.name} » (${cible.lot}) ?`)) return; // design-ignore: confirmation native demandée
  state.lots = state.lots.filter(l => l.id !== id);
  saveState();
  playBeep(520, 0.06);
  renderLots();
  renderRecipes();
  renderSalesCatalog();
  renderSecondaryDlcs();
  renderRecallOptions();
  updateTopMetrics();
  showToast(`Lot « ${cible.name} » retiré du stock.`);
}
