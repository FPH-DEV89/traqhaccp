/**
 * TraqHACCP Pâtisserie — Modal Management & Form Submissions
 */
import { state, saveState, getCurrentOperator, setCurrentOperator, genererId, computeLotStatus, resolveFifoLot } from './state.js';
import { calculateRecipeMetrics, formatDateFr, todayLocalIso } from './calculations.js';
import { playBeep, showToast } from './audio-toast.js';
import { compressImage, extractLabelData } from './ai-scanner.js';
import { readSettings, esc } from './settings.js';
import {
  renderLots, renderRecipes, renderSalesCatalog, renderSalesHistory,
  renderSecondaryDlcs, renderWitnessSamples, renderTeamGrid,
  renderOperatorSwitchList, updateOperatorUI, updateTopMetrics,
  renderAudit, renderRecallOptions
} from './views.js';

function nomOperateurCourant() {
  const op = getCurrentOperator();
  return op ? `${op.firstName} ${op.lastName || ''} (${op.role})`.replace(/\s+/g, ' ').trim() : 'Opérateur';
}

/* ── Édition d'un enregistrement existant ───────────────────────────────────
   Ces identifiants signalent qu'une modale a été ouverte pour corriger un
   enregistrement déjà sauvegardé plutôt que pour en créer un nouveau. */
let editingLotId = null;
let editingRecipeId = null;
let editingSaleId = null;
// Position affichée au moment de l'ouverture : sert de repli quand l'identifiant
// ne correspond plus à rien (liste réaffichée entre l'affichage et le clic).
let editingLotIndex = null;
let editingRecipeIndex = null;
let editingSaleIndex = null;

/**
 * Retrouve un enregistrement par identifiant, avec repli sur la position affichée.
 * Un identifiant peut ne plus exister dans l'état (fusion de synchronisation, ligne
 * reconstruite) : sans ce repli, le clic ne ferait rien du tout, en silence.
 */
function retrouverParId(liste, id, index) {
  const parId = (liste || []).find((x) => String(x && x.id) === String(id));
  if (parId) return parId;
  const i = Number(index);
  return Number.isInteger(i) && i >= 0 && i < (liste || []).length ? liste[i] : null;
}

/** Libellés du mode de remise, partagés par la vente et sa correction. */
const ORDER_TYPE_LABELS = {
  livraison: '🛵 Livraison à domicile',
  emporter: '🛍️ À emporter (Retrait)'
};

/** Met une modale en mode création (editing = null) ou en mode modification. */
function setModalMode(prefix, editing) {
  const title = document.getElementById(`${prefix}-modal-title`);
  const subtitle = document.getElementById(`${prefix}-modal-subtitle`);
  const submit = document.getElementById(`${prefix}-submit-btn`);
  const isLot = prefix === 'entry';
  if (editing && title) {
    title.innerText = isLot ? 'Modifier le lot en stock' : 'Modifier la fiche technique';
    if (subtitle) subtitle.innerText = isLot
      ? `Correction d'un enregistrement existant : lot ${editing.lot}`
      : 'Ajoutez ou corrigez les ingrédients : marge et coût matières recalculés';
    if (submit) submit.innerText = 'Enregistrer les modifications';
  } else {
    if (title) title.innerText = isLot ? 'Réception Marchandise & Stock Initial' : 'Créer une Fiche Technique Recette';
    if (subtitle) subtitle.innerText = isLot
      ? 'Enregistrement réglementaire et approvisionnement'
      : 'Définissez vos ingrédients pour calculer la marge automatique';
    if (submit) submit.innerText = isLot ? 'Valider et Entrer en Stock' : 'Créer la Fiche';
  }
}

/* ── Accessibilité des modales statiques ────────────────────────────────────
   Chaque `#modal-*` reçoit role="dialog" + aria-modal + un nom accessible ; à
   l'ouverture le focus entre dans la fenêtre et reste piégé (Tab / Maj+Tab),
   Échap la ferme, et à la fermeture le focus revient sur le bouton d'origine. */
const FOCUSABLES_MODALE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const modaleOuverte = (m) => !m.classList.contains('hidden') && m.getAttribute('data-open') !== 'false';
const retourFocus = new WeakMap();

function preparerModale(m) {
  if (m.getAttribute('role')) return;
  m.setAttribute('role', 'dialog');
  m.setAttribute('aria-modal', 'true');
  const titre = m.querySelector('h1, h2, h3, [id$="-modal-title"]');
  if (titre) {
    if (!titre.id) titre.id = `${m.id}-titre`;
    m.setAttribute('aria-labelledby', titre.id);
  }
}

function surToucheModale(ev) {
  const m = ev.currentTarget;
  if (ev.key === 'Escape') { ev.stopPropagation(); closeModals(); return; }
  if (ev.key !== 'Tab') return;
  const cibles = [...m.querySelectorAll(FOCUSABLES_MODALE)].filter((el) => el.offsetParent !== null);
  if (!cibles.length) return;
  const premier = cibles[0], dernier = cibles[cibles.length - 1];
  if (ev.shiftKey && document.activeElement === premier) { ev.preventDefault(); dernier.focus(); }
  else if (!ev.shiftKey && document.activeElement === dernier) { ev.preventDefault(); premier.focus(); }
}

function synchroniserModale(m) {
  const ouverte = modaleOuverte(m);
  if (ouverte && !retourFocus.has(m)) {
    retourFocus.set(m, document.activeElement);
    m.addEventListener('keydown', surToucheModale);
    const cible = m.querySelector('input:not([type="hidden"]):not([disabled]), select, textarea') || m.querySelector(FOCUSABLES_MODALE);
    if (cible && cible.focus) cible.focus({ preventScroll: true });
  } else if (!ouverte && retourFocus.has(m)) {
    m.removeEventListener('keydown', surToucheModale);
    const precedent = retourFocus.get(m);
    retourFocus.delete(m);
    if (precedent && precedent.isConnected && precedent.focus) precedent.focus({ preventScroll: true });
  }
}

function initAccessibiliteModales() {
  const modales = [...document.querySelectorAll('[id^="modal-"]')];
  modales.forEach(preparerModale);
  const obs = new MutationObserver((muts) => muts.forEach((mu) => synchroniserModale(mu.target)));
  modales.forEach((m) => obs.observe(m, { attributes: true, attributeFilter: ['class', 'data-open'] }));
}
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initAccessibiliteModales, { once: true });
  else initAccessibiliteModales();
}

export function closeModals() {
  playBeep(320, 0.03);
  document.querySelectorAll('[id^="modal-"]').forEach(m => {
    m.classList.add('hidden');
    m.classList.remove('flex');
    if (m.hasAttribute('data-open')) m.setAttribute('data-open', 'false');
  });
}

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

export function openNewRecipeModal() {
  playBeep(590, 0.04);
  editingRecipeId = null;
  const m = document.getElementById('modal-recipe');
  document.getElementById('recipe-form')?.reset();
  const rows = document.getElementById('recipe-ingredients-inputs');
  if (rows) rows.innerHTML = '';
  addRecipeIngredientRow();
  setModalMode('recipe', null);
  m?.classList.remove('hidden');
  m?.classList.add('flex');
}

/** Ouvre la fiche technique pré-remplie pour corriger une recette existante. */
export function openRecipeEditModal(id, index) {
  const recipe = retrouverParId(state.recipes, id, index);
  if (!recipe) {
    showToast("Cette fiche n'est plus dans la liste affichée : rechargez la page, la liste va se reconstruire.");
    return;
  }
  editingRecipeId = recipe.id;
  editingRecipeIndex = state.recipes.indexOf(recipe);
  playBeep(620, 0.04);
  const set = (elId, val) => { const el = document.getElementById(elId); if (el) el.value = val; };
  set('recipe-form-name', recipe.name);
  set('recipe-form-icon', recipe.icon);
  set('recipe-form-price', recipe.sellingPriceTTC);

  const rows = document.getElementById('recipe-ingredients-inputs');
  if (rows) rows.innerHTML = '';
  if (recipe.ingredients && recipe.ingredients.length) {
    recipe.ingredients.forEach(ing => addRecipeIngredientRow(ing));
  } else {
    addRecipeIngredientRow();
  }

  setModalMode('recipe', recipe);
  const m = document.getElementById('modal-recipe');
  m?.classList.remove('hidden');
  m?.classList.add('flex');
  showToast(`Fiche technique « ${recipe.name} » : ajoutez l'ingrédient oublié puis enregistrez.`);
}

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

export function openCustomSaleModal() {
  startSaleWorkflow(state.recipes[0]?.id || 'REC-01');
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

export function handleRecipeFormSubmit(e) {
  e.preventDefault();
  const name = document.getElementById('recipe-form-name').value;
  const icon = document.getElementById('recipe-form-icon').value || '🍰';
  const rawPrice = parseFloat(document.getElementById('recipe-form-price').value);
  const price = Number.isFinite(rawPrice) && rawPrice >= 0 ? rawPrice : 0;

  const ingRows = document.querySelectorAll('.recipe-ing-row');
  const ingredients = [];

  ingRows.forEach(row => {
    const lotMatch = row.querySelector('.ing-lot-select')?.value;
    const nameIng = row.querySelector('.ing-name-input')?.value;
    const qty = parseFloat(row.querySelector('.ing-qty-input')?.value || 0);
    const unit = row.querySelector('.ing-unit-select')?.value || 'kg';

    if (lotMatch && nameIng && qty > 0) {
      ingredients.push({
        lotMatch: lotMatch,
        name: nameIng,
        qtyPerUnit: qty,
        unit: unit
      });
    }
  });

  /* Correction d'une fiche existante : les ingrédients saisis remplacent les anciens. */
  if (editingRecipeId) {
    const recipe = retrouverParId(state.recipes, editingRecipeId, editingRecipeIndex);
    editingRecipeId = null;
    editingRecipeIndex = null;
    if (recipe) {
      recipe.name = name;
      recipe.icon = icon;
      recipe.sellingPriceTTC = price;
      recipe.ingredients = ingredients;
    }
    saveState();
    playBeep(850, 0.1);
    closeModals();
    setModalMode('recipe', null);
    renderRecipes();
    renderSalesCatalog();
    renderSalesHistory();
    showToast(`Fiche technique « ${name} » mise à jour : ${ingredients.length} ingrédient(s), marge recalculée.`);
    e.target.reset();
    const editedRows = document.getElementById('recipe-ingredients-inputs');
    if (editedRows) editedRows.innerHTML = '';
    return;
  }

  const newRecipe = {
    id: genererId('REC', state.recipes),
    name: name,
    icon: icon,
    sellingPriceTTC: price,
    tvaRate: 0.055,
    ingredients: ingredients
  };

  state.recipes.push(newRecipe);
  saveState();
  playBeep(850, 0.1);
  closeModals();
  renderRecipes();
  renderSalesCatalog();
  showToast(`Fiche technique "${name}" créée avec succès.`);
  e.target.reset();
  const rowsContainer = document.getElementById('recipe-ingredients-inputs');
  if (rowsContainer) rowsContainer.innerHTML = '';
}

export function addRecipeIngredientRow(initial) {
  if (!initial) playBeep(520, 0.02);
  const container = document.getElementById('recipe-ingredients-inputs');
  if (!container) return;

  const lotOptions = state.lots.map(l => `<option value="${esc(l.lot)}">${esc(l.name)} (Lot ${esc(l.lot)})</option>`).join('');

  const row = document.createElement('div');
  row.className = 'recipe-ing-row grid grid-cols-12 gap-2 items-center';
  row.innerHTML = `
    <div class="col-span-4">
      <select class="ing-lot-select w-full px-2.5 py-1.5 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg text-xs" onchange="autoFillIngName(this)">
        <option value="">Associer au lot FIFO...</option>
        ${lotOptions}
      </select>
    </div>
    <div class="col-span-3">
      <input type="text" placeholder="Nom ingrédient" class="ing-name-input w-full px-2 py-1.5 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg text-xs">
    </div>
    <div class="col-span-2">
      <input type="number" step="0.001" placeholder="Qté" class="ing-qty-input w-full px-2 py-1.5 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg text-xs font-mono text-right">
    </div>
    <div class="col-span-2 flex items-center gap-1">
      <select class="ing-unit-select w-full px-1.5 py-1.5 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg text-xs">
        <option value="kg">kg</option>
        <option value="L">L</option>
        <option value="u">u</option>
      </select>
    </div>
    <div class="col-span-1 flex justify-end">
      <button type="button" class="icon-btn ing-remove-btn" title="Retirer cette ligne" aria-label="Retirer cet ingrédient" onclick="removeRecipeIngredientRow(this)">
        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/></svg>
      </button>
    </div>
  `;
  container.appendChild(row);
  if (initial) fillRecipeIngredientRow(row, initial);
  return row;
}

/** Recharge un ingrédient déjà enregistré dans une ligne de composition. */
function fillRecipeIngredientRow(row, ing) {
  const lotSelect = row.querySelector('.ing-lot-select');
  const nameInput = row.querySelector('.ing-name-input');
  const qtyInput = row.querySelector('.ing-qty-input');
  const unitSelect = row.querySelector('.ing-unit-select');

  if (lotSelect) {
    const lotConnu = Array.from(lotSelect.options).some(o => o.value === ing.lotMatch);
    if (ing.lotMatch && !lotConnu) {
      lotSelect.appendChild(new Option(`${ing.name} (lot ${ing.lotMatch} — lot sorti du stock)`, ing.lotMatch));
    }
    lotSelect.value = ing.lotMatch || '';
  }
  if (nameInput) nameInput.value = ing.name || '';
  if (qtyInput) qtyInput.value = ing.qtyPerUnit ?? '';
  if (unitSelect) unitSelect.value = ing.unit || 'kg';
}

/** Retire une ligne d'ingrédient ajoutée par erreur (bouton ✕ de la ligne). */
export function removeRecipeIngredientRow(bouton) {
  const row = bouton?.closest('.recipe-ing-row');
  if (!row) return;
  const container = row.parentElement;
  row.remove();
  if (container && container.querySelectorAll('.recipe-ing-row').length === 0) {
    addRecipeIngredientRow();
  }
}

export function autoFillIngName(selectEl) {
  const lotNum = selectEl.value;
  const lot = state.lots.find(l => l.lot === lotNum);
  const row = selectEl.closest('.recipe-ing-row');
  if (lot && row) {
    const nameInput = row.querySelector('.ing-name-input');
    const unitSelect = row.querySelector('.ing-unit-select');
    if (nameInput && !nameInput.value) nameInput.value = lot.name;
    if (unitSelect) unitSelect.value = lot.stockUnit;
  }
}

export function startSaleWorkflow(recipeId) {
  if (!state.recipes || state.recipes.length === 0) {
    showToast("Créez d'abord une fiche recette dans l'onglet Fiches Coût & Recettes.");
    return;
  }
  playBeep(640, 0.04);
  state.pendingSaleRecipe = state.recipes.find(r => r.id === recipeId) || state.recipes[0];
  state.pendingSaleMultiplier = 1;

  document.getElementById('destock-recipe-name').innerText = state.pendingSaleRecipe.name;
  document.getElementById('destock-units').innerText = state.pendingSaleMultiplier;
  const select = document.getElementById('destock-recipe-select');
  if (select) {
    select.innerHTML = state.recipes
      .map(r => `<option value="${esc(r.id)}"${r.id === state.pendingSaleRecipe.id ? ' selected' : ''}>${esc(r.name)} (${Number(r.sellingPriceTTC || 0).toFixed(2)} €)</option>`)
      .join('');
  }

  renderDestockIngredientsList();

  const modal = document.getElementById('modal-destock-confirm');
  modal?.classList.remove('hidden');
  modal?.classList.add('flex');
}

export function adjustDestockMultiplier(delta) {
  const next = state.pendingSaleMultiplier + delta;
  if (next < 1) return;
  state.pendingSaleMultiplier = next;
  document.getElementById('destock-units').innerText = state.pendingSaleMultiplier;
  playBeep(490, 0.03);
  renderDestockIngredientsList();
}

export function renderDestockIngredientsList() {
  if (!state.pendingSaleRecipe) return;
  const listContainer = document.getElementById('destock-ingredients-list');
  if (!listContainer) return;

  listContainer.innerHTML = (state.pendingSaleRecipe.ingredients || []).map((ing, idx) => {
    const lotItem = resolveFifoLot(ing);
    const totalNeeded = (ing.qtyPerUnit * state.pendingSaleMultiplier).toFixed(3);
    const stockAfter = lotItem ? (lotItem.stockQty - parseFloat(totalNeeded)).toFixed(2) : 0;
    const isShort = stockAfter < 0;

    return `
      <div class="p-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 flex items-center justify-between gap-2">
        <div>
          <div class="font-bold text-zinc-900 dark:text-white text-xs">${esc(ing.name)}</div>
          <div class="text-[10px] text-zinc-400 font-mono">Lot FIFO : ${lotItem ? esc(lotItem.lot) : 'N/A'} (DLC: ${lotItem ? esc(formatDateFr(lotItem.dlcDate)) : '-'})</div>
          <div class="text-[10px] ${isShort ? 'text-rose-500 font-bold' : 'text-zinc-500'}">
            Stock actuel : ${lotItem ? esc(lotItem.stockQty) : 0} ${esc(ing.unit)} → Reste : ${stockAfter} ${esc(ing.unit)}
          </div>
        </div>

        <div class="flex items-center gap-1.5">
          <span class="text-[10px] text-zinc-400">Déduire :</span>
          <input 
            type="number" 
            step="0.001" 
            id="destock-input-${idx}" 
            value="${totalNeeded}" 
            class="w-20 px-2 py-1 bg-zinc-100 dark:bg-zinc-800 rounded-lg text-right font-bold text-xs focus:ring-1 focus:ring-emerald-500"
          >
          <span class="text-[10px] text-zinc-500 font-mono">${esc(ing.unit)}</span>
        </div>
      </div>
    `;
  }).join('');
}

export function toggleCustomerTypeInputs(type) {
  const addressGroup = document.getElementById('delivery-address-group');
  const refLabel = document.getElementById('sale-ref-label');
  const refInput = document.getElementById('sale-customer-ref');
  const nameInput = document.getElementById('sale-customer-name');
  const phoneInput = document.getElementById('sale-customer-phone');

  if (type === 'livraison') {
    addressGroup?.classList.remove('hidden');
    if (refLabel) refLabel.innerText = 'Créneau de livraison & N° Course';
    if (refInput) refInput.value = 'Créneau 12h-13h · #LIV-512';
    if (nameInput && nameInput.value === 'Mme Sophie Legrand') nameInput.value = 'Cabinet Meunier & Associés';
    if (phoneInput && phoneInput.value === '06 42 18 90 33') phoneInput.value = '01 44 20 88 12';
  } else {
    addressGroup?.classList.add('hidden');
    if (refLabel) refLabel.innerText = 'Heure de retrait & Réf. Commande';
    if (refInput) refInput.value = 'Retrait 16h30 · Bon #CMD-884';
    if (nameInput && nameInput.value === 'Cabinet Meunier & Associés') nameInput.value = 'Mme Sophie Legrand';
    if (phoneInput && phoneInput.value === '01 44 20 88 12') phoneInput.value = '06 42 18 90 33';
  }
}

export function confirmStockDepletion() {
  if (!state.pendingSaleRecipe) return;
  playBeep(780, 0.08);

  const usedLotsList = [];
  // Quantités réellement déduites, conservées avec la vente pour pouvoir la supprimer sans perte.
  const usedDeductions = [];

  (state.pendingSaleRecipe.ingredients || []).forEach((ing, idx) => {
    const rawVal = parseFloat(document.getElementById(`destock-input-${idx}`)?.value);
    const customQty = Number.isFinite(rawVal) && rawVal >= 0
      ? rawVal
      : (ing.qtyPerUnit * state.pendingSaleMultiplier);
    const lotItem = resolveFifoLot(ing);
    if (lotItem) {
      lotItem.stockQty = Math.max(0, Math.round((lotItem.stockQty - customQty) * 1000) / 1000);
      usedLotsList.push(lotItem.lot);
      usedDeductions.push({ lot: lotItem.lot, qty: customQty, unit: ing.unit });
    }
  });

  const m = calculateRecipeMetrics(state.pendingSaleRecipe);
  const totalTTC = state.pendingSaleRecipe.sellingPriceTTC * state.pendingSaleMultiplier;
  const marginTotal = m.marginBrute * state.pendingSaleMultiplier;

  const custChannel = document.getElementById('sale-customer-type')?.value || 'emporter';
  const custName = document.getElementById('sale-customer-name')?.value.trim() || 'Client Pâtisserie';
  const custPhone = document.getElementById('sale-customer-phone')?.value.trim() || '06 00 00 00 00';
  const custRef = document.getElementById('sale-customer-ref')?.value.trim() || 'Commande';
  const custAddress = custChannel === 'livraison' ? (document.getElementById('sale-customer-address')?.value.trim() || '-') : '-';

  const orderTypeLabel = ORDER_TYPE_LABELS[custChannel] || ORDER_TYPE_LABELS.emporter;

  const now = new Date();
  const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  state.salesHistory.unshift({
    id: genererId('V', state.salesHistory),
    date: todayLocalIso(now),
    time: timeStr,
    recipeName: state.pendingSaleRecipe.name,
    channel: custChannel,
    orderType: orderTypeLabel,
    customerName: custName,
    customerPhone: custPhone,
    orderRef: custRef,
    address: custAddress,
    qty: state.pendingSaleMultiplier,
    totalTTC: totalTTC,
    marginTotal: marginTotal,
    lotsUsed: usedLotsList.join(', '),
    deductions: usedDeductions,
    operator: nomOperateurCourant()
  });

  saveState();
  closeModals();
  renderLots();
  renderRecipes();
  renderSalesCatalog();
  renderSalesHistory();
  updateTopMetrics();

  showToast(`Vente enregistrée ! Stocks débités en FIFO & Marge de +${marginTotal.toFixed(2)} € consolidée.`);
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

/* ── Correction d'une vente / d'un retrait déjà enregistré ────────────────── */

/** Ouvre la modale de correction, pré-remplie avec les coordonnées du client. */
export function openSaleEditModal(id, index) {
  const sale = retrouverParId(state.salesHistory, id, index);
  if (!sale) {
    showToast("Cette vente n'est plus dans la liste affichée : rechargez la page, la liste va se reconstruire.");
    return;
  }
  editingSaleId = sale.id;
  editingSaleIndex = state.salesHistory.indexOf(sale);
  playBeep(600, 0.04);

  const set = (elId, val) => { const el = document.getElementById(elId); if (el) el.value = val ?? ''; };
  set('sale-edit-name', sale.customerName);
  set('sale-edit-phone', sale.customerPhone);
  set('sale-edit-ref', sale.orderRef);
  set('sale-edit-address', sale.address === '-' ? '' : sale.address);
  set('sale-edit-type', sale.channel === 'livraison' ? 'livraison' : 'emporter');

  const recap = document.getElementById('sale-edit-recap');
  if (recap) {
    recap.innerText = [
      `${sale.recipeName} — ${sale.qty} pièce(s)`,
      `${Number(sale.totalTTC || 0).toFixed(2)} € TTC encaissés à ${sale.time}`,
      sale.lotsUsed ? `Lots déstockés : ${sale.lotsUsed}` : ''
    ].filter(Boolean).join(' · ');
  }

  toggleSaleEditAddress();
  const m = document.getElementById('modal-sale-edit');
  if (m) m.setAttribute('data-open', 'true');
}

/** N'affiche l'adresse de livraison que pour une remise en livraison. */
export function toggleSaleEditAddress() {
  const type = document.getElementById('sale-edit-type');
  const field = document.getElementById('sale-edit-address-field');
  if (!field) return;
  const enLivraison = (type ? type.value : 'emporter') === 'livraison';
  field.classList.toggle('sale-edit__field--off', !enLivraison);
}

export function handleSaleEditSubmit(e) {
  e.preventDefault();
  const sale = retrouverParId(state.salesHistory, editingSaleId, editingSaleIndex);
  editingSaleId = null;
  editingSaleIndex = null;
  if (!sale) {
    showToast("Vente introuvable — rechargez la page pour reconstruire la liste.");
    closeModals();
    return;
  }

  const channel = document.getElementById('sale-edit-type')?.value === 'livraison' ? 'livraison' : 'emporter';
  sale.customerName = document.getElementById('sale-edit-name').value.trim() || 'Client Pâtisserie';
  sale.customerPhone = document.getElementById('sale-edit-phone').value.trim() || '06 00 00 00 00';
  sale.orderRef = document.getElementById('sale-edit-ref').value.trim() || 'Commande';
  sale.address = channel === 'livraison'
    ? (document.getElementById('sale-edit-address').value.trim() || '-')
    : '-';
  sale.channel = channel;
  sale.orderType = ORDER_TYPE_LABELS[channel];

  saveState();
  playBeep(760, 0.08);
  closeModals();
  renderSalesHistory();
  updateTopMetrics();
  showToast(`Vente de ${sale.time} corrigée : client « ${sale.customerName} ».`);
}

/* ── Suppression d'une vente / d'un retrait (doublon, fausse manipulation) ── */

let deletingSaleId = null;
let deletingSaleIndex = null;

/**
 * Quantités à rendre au stock lors de la suppression d'une vente.
 * Les ventes enregistrées depuis la mise à jour portent leurs déductions exactes ;
 * pour une vente plus ancienne, on recalcule le déstockage FIFO depuis la recette.
 */
function deductionsDeVente(sale) {
  if (Array.isArray(sale.deductions) && sale.deductions.length > 0) {
    return sale.deductions.map(d => ({ ...d, estime: false }));
  }
  const recette = state.recipes.find(r => r.name === sale.recipeName)
    // Repli : la fiche a pu être renommée depuis la vente (nom tronqué ou complété).
    || state.recipes.find(r => r.name.startsWith(sale.recipeName) || sale.recipeName.startsWith(r.name));
  if (!recette) return [];
  return recette.ingredients
    .filter(ing => ing.lotMatch)
    .map(ing => ({
      lot: ing.lotMatch,
      qty: Number((ing.qtyPerUnit * sale.qty).toFixed(3)),
      unit: ing.unit,
      estime: true
    }));
}

/** Ouvre la confirmation de suppression, avec le rappel de ce qui sera rendu au stock. */
export function openSaleDeleteModal(id, index) {
  const sale = retrouverParId(state.salesHistory, id, index);
  if (!sale) {
    showToast("Cette vente n'est plus dans la liste affichée : rechargez la page, la liste va se reconstruire.");
    return;
  }
  deletingSaleId = sale.id;
  deletingSaleIndex = state.salesHistory.indexOf(sale);
  playBeep(420, 0.05);

  const rendus = deductionsDeVente(sale).map(d => `${d.lot} +${d.qty} ${d.unit}`);
  const recap = document.getElementById('sale-delete-recap');
  if (recap) {
    recap.innerText = [
      `${sale.time} — ${sale.recipeName} — ${sale.qty} pièce(s) — ${Number(sale.totalTTC || 0).toFixed(2)} € TTC`,
      `Client : ${sale.customerName}`,
      rendus.length ? `Rendu au stock : ${rendus.join(' · ')}` : 'Aucun lot lié : rien à rendre au stock'
    ].join(' · ');
  }
  const m = document.getElementById('modal-sale-delete');
  if (m) m.setAttribute('data-open', 'true');
}

/** Retire la vente du registre et rend les quantités déstockées aux lots. */
export function handleSaleDeleteSubmit(e) {
  e.preventDefault();
  const sale = retrouverParId(state.salesHistory, deletingSaleId, deletingSaleIndex);
  deletingSaleId = null;
  deletingSaleIndex = null;
  if (!sale) {
    showToast("Vente introuvable — rechargez la page pour reconstruire la liste.");
    closeModals();
    return;
  }

  const rendus = [];
  deductionsDeVente(sale).forEach(d => {
    const lotItem = state.lots.find(l => l.lot === d.lot);
    if (!lotItem) return;
    lotItem.stockQty = Math.round((lotItem.stockQty + d.qty) * 1000) / 1000;
    rendus.push(`${d.lot} +${d.qty} ${d.unit}`);
  });

  state.salesHistory = state.salesHistory.filter(s => s.id !== sale.id);
  saveState();
  playBeep(520, 0.1);
  closeModals();
  renderLots();
  renderRecipes();
  renderSalesCatalog();
  renderSalesHistory();
  updateTopMetrics();

  showToast(
    rendus.length
      ? `${sale.recipeName} (${sale.time}, ${sale.customerName}) supprimée · stock rendu : ${rendus.join(', ')}`
      : `${sale.recipeName} (${sale.time}, ${sale.customerName}) supprimée du registre.`
  );
}

/* ── Suppression d'enregistrements (lots, recettes, DLC 2nd, témoins, équipe) ─ */

export function deleteLot(id) {
  const cible = state.lots.find(l => l.id === id);
  if (!cible) return;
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

export function deleteRecipe(id) {
  const cible = state.recipes.find(r => r.id === id);
  if (!cible) return;
  state.recipes = state.recipes.filter(r => r.id !== id);
  saveState();
  playBeep(520, 0.06);
  renderRecipes();
  renderSalesCatalog();
  updateTopMetrics();
  showToast(`Fiche recette « ${cible.name} » supprimée.`);
}

export function deleteSecondaryDlc(id) {
  const cible = state.secondaryDlcs.find(s => s.id === id);
  if (!cible) return;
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
  state.witnessSamples = state.witnessSamples.filter(w => w.id !== id);
  saveState();
  playBeep(520, 0.06);
  renderWitnessSamples();
  renderAudit();
  showToast(`Échantillon témoin « ${cible.dishName} » retiré.`);
}

export function deleteTeamMember(id) {
  if (state.teamMembers.length <= 1) {
    showToast("Impossible de retirer le dernier membre de l'équipe.");
    return;
  }
  const cible = state.teamMembers.find(m => m.id === id);
  if (!cible) return;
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
