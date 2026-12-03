/**
 * TraqHACCP Pâtisserie — Modales : ventes / retraits : saisie, correction, suppression
 */
import { genererId, resolveFifoLot, saveState, state } from './state.js';
import { calculateRecipeMetrics, formatDateFr, todayLocalIso } from './calculations.js';
import { playBeep, showToast } from './audio-toast.js';
import { esc } from './settings.js';
import { renderLots, renderRecipes, renderSalesCatalog, renderSalesHistory, updateTopMetrics } from './views.js';
import { closeModals, nomOperateurCourant, retrouverParId } from './modals-core.js';

/* Correction d'une vente existante (id + position de repli, voir modals-lots.js). */
let editingSaleId = null;
let editingSaleIndex = null;

/** Libellés du mode de remise, partagés par la vente et sa correction. */
const ORDER_TYPE_LABELS = {
  livraison: '🛵 Livraison à domicile',
  emporter: '🛍️ À emporter (Retrait)'
};

export function openCustomSaleModal() {
  startSaleWorkflow(state.recipes[0]?.id || 'REC-01');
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
