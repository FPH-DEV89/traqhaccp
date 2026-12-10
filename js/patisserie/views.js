/**
 * TraqHACCP Pâtisserie — UI Render Functions
 */
import { state, getCurrentOperator, computeLotStatus, resolveFifoLot } from './state.js';
import { calculateRecipeMetrics, DEFAULT_TVA_RATE, formatDateFr } from './calculations.js';
import { playBeep } from './audio-toast.js';
import { renderSettings, readSettings, esc } from './settings.js';
import { NORMS } from '../../src/domain/haccp_norms.js';
import { empty } from '../../src/presentation/ui.js';

/** État vide standard (composant `.empty` du design system) avec action directe optionnelle. */
function etatVide(icone, titre, texte, libelleAction, nomAction) {
  return empty({
    icon: icone, title: titre, body: texte,
    actionLabel: libelleAction,
    onAction: nomAction ? () => window[nomAction]?.() : undefined,
  });
}

const TRASH_SVG = (s) => `<svg width="${s}" height="${s}" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>`;
const EDIT_SVG = (s) => `<svg width="${s}" height="${s}" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg>`;

export function renderLots() {
  const grid = document.getElementById('lots-grid');
  if (!grid) return;

  const search = (document.getElementById('searchInput')?.value || '').toLowerCase().trim();

  const filtered = state.lots.filter(l => {
    if (l.dlcDate) l.status = computeLotStatus(l.dlcDate);
    const matchesCat = state.currentCategory === 'all' || l.category === state.currentCategory;
    const matchesSearch = !search ||
      String(l.name || '').toLowerCase().includes(search) ||
      String(l.lot || '').toLowerCase().includes(search) ||
      String(l.supplier || '').toLowerCase().includes(search);
    const matchesAlert = !state.alertsOnly || (l.status === 'urgent' || l.status === 'warning');
    return matchesCat && matchesSearch && matchesAlert;
  });

  if (filtered.length === 0) {
    grid.innerHTML = '<div class="col-span-full">' + etatVide('tag', 'Aucun lot trouvé', 'Modifiez les filtres ou enregistrez une nouvelle réception.') + '</div>';
    return;
  }

  grid.innerHTML = filtered.map(l => {
    let badgeColor = 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300';
    let badgeText = 'Conforme';
    if (l.status === 'urgent') {
      badgeColor = 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300 animate-pulse';
      badgeText = 'DLC Urgente ≤24h';
    } else if (l.status === 'warning') {
      badgeColor = 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300';
      badgeText = 'DLC ≤48h';
    }

    return `
      <div class="bg-white dark:bg-zinc-900 p-4 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 shadow-sm flex flex-col justify-between gap-3">
        <div>
          <div class="flex items-center justify-between gap-2">
            <span class="px-2 py-0.5 rounded text-[10px] font-bold ${badgeColor}">
              ${badgeText}
            </span>
            <span class="font-mono text-xs font-bold text-zinc-500 dark:text-zinc-400">${esc(l.lot)}</span>
          </div>
          
          <h3 class="font-bold text-sm text-zinc-900 dark:text-white mt-2">${esc(l.name)}</h3>
          <p class="text-xs text-zinc-500 dark:text-zinc-400">${esc(l.supplier)} · Reçu le ${esc(formatDateFr(l.receiptDate))}</p>

          <div class="grid grid-cols-2 gap-2 my-3 p-2.5 bg-zinc-50 dark:bg-zinc-800/50 rounded-xl text-xs">
            <div>
              <span class="text-[10px] text-zinc-400 block">Stock actuel</span>
              <span class="font-extrabold text-sm text-zinc-900 dark:text-white">${esc(l.stockQty)} ${esc(l.stockUnit)}</span>
              <span class="text-[10px] text-emerald-600 block">${Number(l.unitPriceHT || 0).toFixed(2)} € HT/${esc(l.stockUnit)}</span>
            </div>
            <div class="text-right">
              <span class="text-[10px] text-zinc-400 block">DLC Fabricant</span>
              <span class="font-bold text-xs ${l.status === 'urgent' ? 'text-rose-600' : 'text-zinc-800 dark:text-zinc-200'}">${esc(formatDateFr(l.dlcDate))}</span>
              <span class="text-[10px] text-zinc-400 block">Temp. : ${esc(l.temp)}°C</span>
            </div>
          </div>
        </div>

        <div class="flex items-center gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800">
          <button onclick="openAdjustStockModal('${esc(l.id)}')" class="flex-1 py-1.5 px-2 rounded-lg bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 font-semibold text-xs transition text-center">
            Ajuster Stock
          </button>
          <button onclick="createSecondaryFromLot('${esc(l.lot)}')" class="flex-1 py-1.5 px-2 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 font-semibold text-xs border border-emerald-200/60 dark:border-emerald-800/60 transition text-center">
            + DLC 2nd
          </button>
          <button type="button" onclick="openLotEditModal('${esc(l.id)}')" class="icon-btn" title="Modifier ce lot" aria-label="Modifier ce lot">${EDIT_SVG(15)}</button>
          <button type="button" onclick="deleteLot('${esc(l.id)}')" class="icon-btn icon-btn--danger" title="Supprimer ce lot" aria-label="Supprimer ce lot">${TRASH_SVG(15)}</button>
        </div>
      </div>
    `;
  }).join('');
}

export function renderRecipes() {
  const grid = document.getElementById('recipes-grid');
  if (!grid) return;

  if (state.recipes.length === 0) {
    grid.innerHTML = etatVide('clipboard', 'Aucune fiche recette', 'Créez une première fiche pour suivre les coûts et les marges.', 'Nouvelle fiche recette', 'openNewRecipeModal');
    return;
  }

  grid.innerHTML = state.recipes.map((r, i) => {
    const m = calculateRecipeMetrics(r);
    return `
      <div class="bg-white dark:bg-zinc-900 p-5 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 shadow-sm flex flex-col justify-between gap-4">
        <div>
          <div class="flex items-start justify-between gap-3">
            <div class="flex items-center gap-2.5">
              <span class="text-3xl">${esc(r.icon)}</span>
              <div>
                <h3 class="font-bold text-base text-zinc-900 dark:text-white leading-tight">${esc(r.name)}</h3>
                <span class="text-xs text-zinc-400">${(r.ingredients || []).length} ingrédients suivis</span>
              </div>
            </div>
            <span class="px-2 py-0.5 rounded text-[10px] font-bold ${m.fabricables > 0 ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'} shrink-0">
              ${m.fabricables} réalisables
            </span>
            <button type="button" onclick="openRecipeEditModal('${esc(r.id)}', ${i})" class="icon-btn" title="Modifier cette recette" aria-label="Modifier cette recette">${EDIT_SVG(15)}</button>
            <button type="button" onclick="deleteRecipe('${esc(r.id)}')" class="icon-btn icon-btn--danger" title="Supprimer cette recette" aria-label="Supprimer cette recette">${TRASH_SVG(15)}</button>
          </div>

          <div class="grid grid-cols-3 gap-2 my-4 p-3 bg-zinc-50 dark:bg-zinc-800/50 rounded-xl text-center">
            <div>
              <span class="text-[10px] text-zinc-400 block uppercase font-semibold">Prix Vente</span>
              <span class="font-extrabold text-sm text-zinc-900 dark:text-white">${Number(r.sellingPriceTTC || 0).toFixed(2)} € TTC</span>
              <span class="text-[9px] text-zinc-400 block">${Number(m.prixVenteHT || 0).toFixed(2)} € HT</span>
            </div>
            <div>
              <span class="text-[10px] text-zinc-400 block uppercase font-semibold">Coût Matière</span>
              <span class="font-extrabold text-sm text-zinc-700 dark:text-zinc-300">${m.costMatiereHT.toFixed(2)} € HT</span>
              <span class="text-[9px] ${m.foodCostRatio > 30 ? 'text-amber-500 font-bold' : 'text-emerald-500'} block">${m.foodCostRatio.toFixed(1)}% FC</span>
            </div>
            <div>
              <span class="text-[10px] text-zinc-400 block uppercase font-semibold">Marge Brute</span>
              <span class="font-extrabold text-sm text-emerald-600 dark:text-emerald-400">+${m.marginBrute.toFixed(2)} €</span>
              <span class="text-[9px] text-emerald-600 block">${m.margeRatio.toFixed(0)}% (${m.coefMarge.toFixed(1)}x)</span>
            </div>
          </div>

          <div class="space-y-1.5">
            <span class="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider block">Ingrédients & Déstockage FIFO :</span>
            ${(r.ingredients || []).map(ing => {
              const lotItem = resolveFifoLot(ing);
              const isShort = !lotItem || lotItem.stockQty < ing.qtyPerUnit;
              return `
                <div class="flex items-center justify-between text-xs py-1 px-2 rounded-lg bg-zinc-50/60 dark:bg-zinc-800/30">
                  <span class="text-zinc-700 dark:text-zinc-300 font-medium">${esc(ing.name)} (${esc(ing.qtyPerUnit)} ${esc(ing.unit)})</span>
                  <div class="flex items-center gap-1.5 font-mono text-[11px]">
                    <span class="${isShort ? 'text-rose-500 font-bold' : 'text-zinc-500'}">
                      ${lotItem ? `Stock: ${esc(lotItem.stockQty)} ${esc(ing.unit)}` : 'RUPTURE'}
                    </span>
                    <span class="text-zinc-300 dark:text-zinc-700">·</span>
                    <span class="text-zinc-400">${esc(lotItem ? lotItem.lot : ing.lotMatch)}</span>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </div>

        <button onclick="startSaleWorkflow('${esc(r.id)}')" class="w-full py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-100 text-white dark:text-zinc-900 font-semibold text-xs shadow-sm transition flex items-center justify-center gap-1.5 active:scale-95">
          <svg class="w-3.5 h-3.5 text-emerald-400 dark:text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z"/></svg>
          <span>Vendre & Déstocker</span>
        </button>
      </div>
    `;
  }).join('');
}

export function renderSalesCatalog() {
  const cat = document.getElementById('sales-catalog-grid');
  if (!cat) return;

  if (state.recipes.length === 0) {
    cat.innerHTML = etatVide('clipboard', 'Aucune recette à vendre', 'Créez une fiche recette pour pouvoir enregistrer des ventes.', 'Nouvelle fiche recette', 'openNewRecipeModal');
    return;
  }

  cat.innerHTML = state.recipes.map(r => {
    const m = calculateRecipeMetrics(r);
    return `
      <div class="bg-white dark:bg-zinc-900 p-4 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 shadow-sm flex flex-col justify-between gap-3">
        <div>
          <div class="flex items-center justify-between">
            <span class="text-3xl">${esc(r.icon)}</span>
            <span class="px-2 py-0.5 rounded text-[10px] font-bold ${m.fabricables > 0 ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' : 'bg-rose-100 text-rose-800'}">
              ${m.fabricables} fabricables
            </span>
          </div>
          <h3 class="font-bold text-sm text-zinc-900 dark:text-white mt-2">${esc(r.name)}</h3>
          <p class="text-xs text-zinc-400 mt-0.5">${(r.ingredients || []).length} matières débitées en FIFO</p>
          
          <div class="flex items-baseline justify-between mt-3">
            <span class="text-xl font-extrabold text-zinc-900 dark:text-white">${Number(r.sellingPriceTTC || 0).toFixed(2)} €</span>
            <span class="text-xs text-emerald-600 font-bold">+${m.marginBrute.toFixed(2)} € marge</span>
          </div>
        </div>

        <button onclick="startSaleWorkflow('${esc(r.id)}')" class="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs shadow transition flex items-center justify-center gap-1.5 active:scale-95">
          <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z"/></svg>
          <span>Vendre & Déstocker</span>
        </button>
      </div>
    `;
  }).join('');
}

export function renderSalesHistory() {
  const hist = document.getElementById('sales-history-body');
  if (!hist) return;

  if (state.salesHistory.length === 0) {
    hist.innerHTML = '<tr><td colspan="7">' + etatVide('tag', 'Aucune vente', 'Les ventes enregistrées apparaîtront ici.') + '</td></tr>';
    return;
  }

  // La position est transmise aux boutons : si l'identifiant disparaît de l'état
  // (fusion de synchronisation), l'action retombe sur la ligne réellement affichée.
  hist.innerHTML = state.salesHistory.map((s, i) => {
    const isDelivery = s.channel === 'livraison';
    const horodatage = s.date ? `${esc(formatDateFr(s.date))} · ${esc(s.time)}` : esc(s.time);
    return `
      <tr class="hover:bg-zinc-50 dark:hover:bg-zinc-800/40">
        <td class="p-3 font-mono text-zinc-400">
          <div>${horodatage}</div>
          <div class="sale-row__actions">
            <button type="button" onclick="openSaleEditModal('${esc(s.id)}', ${i})" class="icon-btn icon-btn--sm" title="Modifier les coordonnées client" aria-label="Modifier les coordonnées client">${EDIT_SVG(12)}</button>
            <button type="button" onclick="openSaleDeleteModal('${esc(s.id)}', ${i})" class="icon-btn icon-btn--sm icon-btn--danger" title="Supprimer cette ligne (doublon ou fausse manipulation)" aria-label="Supprimer cette ligne">${TRASH_SVG(12)}</button>
          </div>
        </td>
        <td class="p-3 font-bold text-zinc-900 dark:text-white">${esc(s.recipeName)}</td>
        <td class="p-3">
          <div class="flex items-center gap-1.5">
            <span class="font-semibold text-zinc-800 dark:text-zinc-200">${esc(s.customerName)}</span>
            <span class="px-1.5 py-0.2 rounded text-[10px] font-bold ${isDelivery ? 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300' : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'}">
              ${isDelivery ? 'Livraison' : 'À emporter'}
            </span>
          </div>
          <div class="text-[11px] text-zinc-500 flex items-center gap-1 mt-0.5">
            <span>📞 ${esc(s.customerPhone)}</span>
            <span class="text-zinc-300 dark:text-zinc-700">·</span>
            <span>${esc(s.orderRef)}</span>
          </div>
          ${isDelivery && s.address && s.address !== '-' ? `<div class="text-[10px] text-zinc-400 truncate max-w-[240px] mt-0.5">📍 ${esc(s.address)}</div>` : ''}
        </td>
        <td class="p-3 font-semibold">${esc(s.qty)}</td>
        <td class="p-3 font-bold text-zinc-900 dark:text-white">${Number(s.totalTTC || 0).toFixed(2)} €</td>
        <td class="p-3 text-emerald-600 font-semibold">+${Number(s.marginTotal || 0).toFixed(2)} €</td>
        <td class="p-3 text-zinc-400 font-mono text-[11px]">${esc(s.lotsUsed)}</td>
      </tr>
    `;
  }).join('');
}

export function renderSecondaryDlcs() {
  const container = document.getElementById('secondary-dlc-grid');
  const parentSelect = document.getElementById('sec-parent-lot');

  if (parentSelect) {
    parentSelect.innerHTML = '<option value="">Sélectionner un lot actif en stock...</option>' +
      state.lots.map(l => `<option value="${esc(l.lot)}">${esc(l.lot)} — ${esc(l.name)} (${esc(l.supplier)})</option>`).join('');
  }

  if (!container) return;

  if (state.secondaryDlcs.length === 0) {
    container.innerHTML = etatVide('clock', 'Aucune DLC secondaire active', 'Ouvrez une DLC secondaire dès qu\'un produit est entamé.', 'Nouvelle DLC secondaire', 'openNewSecondaryDlcModal');
    return;
  }

  container.innerHTML = state.secondaryDlcs.map(item => `
    <div class="p-4 rounded-2xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700/80 space-y-3">
      <div class="flex items-center justify-between">
        <span class="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
          ${esc(item.type)}
        </span>
        <span class="text-[11px] text-zinc-400 font-mono">Lot mère: ${esc(item.parentLot)}</span>
        <button type="button" onclick="imprimerEtiquetteDlc('${esc(item.id)}')" class="icon-btn icon-btn--sm" title="Imprimer l'étiquette" aria-label="Imprimer l'étiquette"><svg width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M8 9.5V4.5h8v5M5 9.5h14v6h-3M8 13.5h8v6H8z"/></svg></button>
        <button type="button" onclick="dupliquerDlcSecondaire('${esc(item.id)}')" class="icon-btn icon-btn--sm" title="Refaire cette préparation aujourd'hui" aria-label="Refaire cette préparation aujourd'hui"><svg width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M9 9h10v10H9zM5 15V5h10"/></svg></button>
        <button type="button" onclick="deleteSecondaryDlc('${esc(item.id)}')" class="icon-btn icon-btn--sm icon-btn--danger" title="Retirer cette DLC secondaire" aria-label="Retirer cette DLC secondaire">${TRASH_SVG(13)}</button>
      </div>
      <div>
        <h4 class="font-bold text-sm text-zinc-900 dark:text-white">${esc(item.name)}</h4>
        <p class="text-xs text-zinc-500 mt-0.5">Par : ${esc(item.operator)}</p>
      </div>
      <div class="p-2.5 bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200/60 dark:border-zinc-800 text-xs flex justify-between items-center">
        <div>
          <span class="text-[10px] text-zinc-400 block">Créé le</span>
          <span class="font-semibold">${esc(formatDateFr(item.creationDate))}</span>
        </div>
        <div class="text-right">
          <span class="text-[10px] text-zinc-400 block font-bold text-rose-500">DLC SECONDAIRE</span>
          <span class="font-extrabold text-rose-600 dark:text-rose-400 text-sm">${esc(formatDateFr(item.expiryDate))}</span>
        </div>
      </div>
    </div>
  `).join('');
}

export function renderWitnessSamples() {
  const container = document.getElementById('witness-grid');
  if (!container) return;

  if (state.witnessSamples.length === 0) {
    container.innerHTML = etatVide('thermometer', 'Aucun échantillon témoin', 'Les échantillons enregistrés sont listés ici.', 'Enregistrer un échantillon', 'openWitnessSampleModal');
    return;
  }

  container.innerHTML = state.witnessSamples.map(sample => `
    <div class="p-4 rounded-2xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700/80 space-y-3">
      <div class="flex justify-between items-center">
        <span class="text-[10px] font-bold px-2 py-0.5 rounded bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300">${esc(sample.service)}</span>
        <span class="text-[11px] text-zinc-400 font-mono">${esc(sample.id)}</span>
        <button type="button" onclick="deleteWitnessSample('${esc(sample.id)}')" class="icon-btn icon-btn--sm icon-btn--danger" title="Retirer cet échantillon témoin" aria-label="Retirer cet échantillon témoin">${TRASH_SVG(13)}</button>
      </div>
      <div>
        <h4 class="font-bold text-sm text-zinc-900 dark:text-white">${esc(sample.dishName)}</h4>
        <p class="text-xs text-zinc-500 mt-0.5">Prélevé le ${esc(formatDateFr(sample.serviceDate))}${sample.operator ? ` · ${esc(sample.operator)}` : ''}</p>
      </div>
      <div class="p-2.5 bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200/60 dark:border-zinc-800 text-xs flex justify-between items-center">
        <div>
          <span class="text-[10px] text-zinc-400 block">Conservation</span>
          <span class="font-bold text-emerald-600 dark:text-emerald-400">${esc(sample.temp)}</span>
        </div>
        <div class="text-right">
          <span class="text-[10px] text-zinc-400 block">Garder jusqu'au</span>
          <span class="font-bold text-zinc-800 dark:text-zinc-200">${esc(formatDateFr(sample.expiryDate))}</span>
        </div>
      </div>
    </div>
  `).join('');
}

export function updateOperatorUI() {
  const op = getCurrentOperator();
  if (!op) return;

  const initEl = document.getElementById('current-op-initials');
  const nameEl = document.getElementById('current-op-name');
  const roleEl = document.getElementById('current-op-role');

  if (initEl) initEl.innerText = op.initials;
  if (nameEl) nameEl.innerText = `${op.firstName} ${op.lastName ? op.lastName.charAt(0) + '.' : ''}`.trim();
  if (roleEl) roleEl.innerText = op.role;
}

export function renderTeamGrid() {
  const container = document.getElementById('team-grid');
  if (!container) return;

  if (state.teamMembers.length === 0) {
    container.innerHTML = etatVide('users', 'Aucun membre dans l\'équipe', 'Ajoutez les personnes qui saisissent les relevés.', 'Ajouter un utilisateur', 'openAddUserModal');
    return;
  }

  container.innerHTML = state.teamMembers.map(m => {
    const isCurrent = m.id === state.currentOperatorId;
    const canDelete = state.teamMembers.length > 1;
    return `
      <div class="p-4 rounded-2xl border ${isCurrent ? 'border-emerald-500 bg-emerald-50/30 dark:bg-emerald-950/20' : 'border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900'} shadow-sm flex flex-col justify-between gap-3">
        <div class="flex items-start justify-between">
          <div class="flex items-center gap-3">
            <span class="w-10 h-10 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 flex items-center justify-center font-extrabold text-sm">
              ${esc(m.initials)}
            </span>
            <div>
              <h4 class="font-bold text-sm text-zinc-900 dark:text-white">${esc(m.firstName)} ${esc(m.lastName)}</h4>
              <p class="text-xs text-zinc-500 dark:text-zinc-400">${esc(m.role)}</p>
            </div>
          </div>
          ${isCurrent ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-300">En service</span>' : ''}
        </div>

        <div class="flex items-center justify-between text-[11px] pt-2 border-t border-zinc-100 dark:border-zinc-800">
          <span class="text-zinc-400">PIN : ${m.pin ? '•••• (Défini)' : 'Non configuré'}</span>
          <div class="card-actions">
            ${!isCurrent ? `<button onclick="handleSwitchOperator('${esc(m.id)}')" class="px-3 py-1 rounded-lg bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 font-semibold transition active:scale-95">Choisir</button>` : '<span class="text-emerald-600 font-semibold">Actif</span>'}
            ${canDelete ? `<button type="button" onclick="deleteTeamMember('${esc(m.id)}')" class="icon-btn icon-btn--sm icon-btn--danger" title="Retirer ce membre" aria-label="Retirer ce membre">${TRASH_SVG(13)}</button>` : ''}
          </div>
        </div>
      </div>
    `;
  }).join('');
}

export function renderOperatorSwitchList() {
  const container = document.getElementById('operator-switch-list');
  if (!container) return;

  container.innerHTML = state.teamMembers.map(m => {
    const isCurrent = m.id === state.currentOperatorId;
    return `
      <button onclick="handleSwitchOperator('${esc(m.id)}')" class="w-full p-2.5 rounded-xl flex items-center justify-between ${isCurrent ? 'bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800' : 'hover:bg-zinc-100 dark:hover:bg-zinc-800/80 border border-transparent'} transition text-left">
        <div class="flex items-center gap-2.5">
          <span class="w-8 h-8 rounded-lg ${isCurrent ? 'bg-emerald-600 text-white' : 'bg-zinc-200 dark:bg-zinc-700 text-zinc-800 dark:text-zinc-200'} flex items-center justify-center font-bold text-xs">
            ${esc(m.initials)}
          </span>
          <div>
            <p class="font-bold text-xs text-zinc-900 dark:text-white">${esc(m.firstName)} ${esc(m.lastName)}</p>
            <p class="text-[10px] text-zinc-400">${esc(m.role)}${m.pin ? ' · PIN' : ''}</p>
          </div>
        </div>
        ${isCurrent ? '<svg class="w-4 h-4 text-emerald-600 dark:text-emerald-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg>' : ''}
      </button>
    `;
  }).join('');
}

export function updateTopMetrics() {
  const urgentCount = state.lots.filter(l => {
    const st = l.dlcDate ? computeLotStatus(l.dlcDate) : l.status;
    return st === 'urgent' || st === 'warning';
  }).length;
  const statLots = document.getElementById('stat-total-lots');
  const statWarn = document.getElementById('stat-warning-dlc');
  const statSec = document.getElementById('stat-sec-dlc');
  const countAll = document.getElementById('count-all');
  const statMargin = document.getElementById('stat-margin');
  const statMarginCoef = document.getElementById('stat-margin-coef');
  const statMarginSub = document.getElementById('stat-margin-sub');

  if (statLots) statLots.innerText = state.lots.length;
  if (statWarn) statWarn.innerText = urgentCount;
  if (statSec) statSec.innerText = state.secondaryDlcs.length;
  if (countAll) countAll.innerText = state.lots.length;

  if (statMargin) {
    if (state.salesHistory && state.salesHistory.length > 0) {
      let totalVentesTTC = 0;
      let totalMarge = 0;
      state.salesHistory.forEach(s => {
        totalVentesTTC += (s.totalTTC || 0);
        totalMarge += (s.marginTotal || 0);
      });
      const totalVentesHT = totalVentesTTC / (1 + DEFAULT_TVA_RATE);
      const margeRatio = totalVentesHT > 0 ? (totalMarge / totalVentesHT) * 100 : 0;
      const coutMatiere = Math.max(0, totalVentesHT - totalMarge);
      const coef = coutMatiere > 0 ? (totalVentesTTC / coutMatiere) : 0;
      const countVentes = state.salesHistory.length;

      statMargin.innerText = `${margeRatio.toFixed(1)}%`;
      if (statMarginCoef) statMarginCoef.innerText = coef > 0 ? `Coef. ~${coef.toFixed(1)}x` : '—';
      if (statMarginSub) statMarginSub.innerText = `${countVentes} vente${countVentes > 1 ? 's' : ''} enregistrée${countVentes > 1 ? 's' : ''}`;
    } else if (state.recipes && state.recipes.length > 0) {
      let sumMargeRatio = 0;
      let sumCoef = 0;
      let validCount = 0;
      state.recipes.forEach(r => {
        const m = calculateRecipeMetrics(r);
        sumMargeRatio += m.margeRatio;
        sumCoef += m.coefMarge;
        validCount++;
      });
      const avgMarge = validCount > 0 ? sumMargeRatio / validCount : 0;
      const avgCoef = validCount > 0 ? sumCoef / validCount : 0;

      statMargin.innerText = `${avgMarge.toFixed(1)}%`;
      if (statMarginCoef) statMarginCoef.innerText = avgCoef > 0 ? `Coef. ~${avgCoef.toFixed(1)}x` : '—';
      if (statMarginSub) statMarginSub.innerText = 'Moyenne fiches techniques';
    } else {
      statMargin.innerText = '—';
      if (statMarginCoef) statMarginCoef.innerText = '—';
      if (statMarginSub) statMarginSub.innerText = 'En attente de données';
    }
  }
}

export function switchView(tab) {
  playBeep(520, 0.03);
  ['traceability', 'recipes', 'sales', 'dlc', 'team', 'reglages'].forEach(t => {
    document.getElementById(`view-${t}`)?.classList.add('hidden');
    const dBtn = document.getElementById(`nav-${t === 'traceability' ? 'trace' : t}`);
    if (dBtn) {
      dBtn.removeAttribute('aria-current');
      dBtn.classList.remove('bg-zinc-900', 'dark:bg-zinc-700', 'text-white');
      dBtn.classList.add('text-zinc-600', 'dark:text-zinc-400');
    }
    const mBtn = document.getElementById(`mob-${t === 'traceability' ? 'trace' : t}`);
    if (mBtn) {
      mBtn.removeAttribute('aria-current');
      mBtn.classList.remove('text-emerald-600', 'dark:text-emerald-400', 'font-bold', 'is-active');
      mBtn.classList.add('text-zinc-500', 'dark:text-zinc-400');
    }
  });

  document.getElementById(`view-${tab}`)?.classList.remove('hidden');
  // KPI utiles sur Traçabilité seulement : ailleurs ils repoussent le contenu de ~300 px sur mobile
  document.getElementById('kpi-grid')?.classList.toggle('hidden', tab !== 'traceability');
  if (tab === 'reglages') renderSettings();

  const activeDesktop = document.getElementById(`nav-${tab === 'traceability' ? 'trace' : tab}`);
  if (activeDesktop) {
    activeDesktop.setAttribute('aria-current', 'page');
    activeDesktop.classList.add('bg-zinc-900', 'dark:bg-zinc-700', 'text-white');
    activeDesktop.classList.remove('text-zinc-600', 'dark:text-zinc-400');
  }
  const activeMobile = document.getElementById(`mob-${tab === 'traceability' ? 'trace' : tab}`);
  if (activeMobile) {
    activeMobile.setAttribute('aria-current', 'page');
    activeMobile.classList.add('text-emerald-600', 'dark:text-emerald-400', 'font-bold', 'is-active');
    activeMobile.classList.remove('text-zinc-500', 'dark:text-zinc-400');
  }
}

export function renderAudit() {
  const elTrace = document.getElementById('audit-trace');
  const elFroid = document.getElementById('audit-froid');
  const elTemoins = document.getElementById('audit-temoins');
  const elName = document.getElementById('audit-establishment-name');
  const elSiret = document.getElementById('audit-siret-line');
  const regSettings = readSettings();

  if (elName) elName.textContent = state.establishmentName;
  if (elSiret) {
    const siret = (regSettings.establishment || {}).siret || '';
    elSiret.textContent = siret
      ? `SIRET : ${siret} · Registre de traçabilité 100% numérique`
      : 'Registre de traçabilité 100% numérique';
  }

  if (elTrace) {
    if (state.lots.length === 0) {
      elTrace.textContent = '—';
      elTrace.dataset.audit = 'vide';
    } else {
      const tracedCount = state.lots.filter(l => l.lot).length;
      const pct = Math.round((tracedCount / state.lots.length) * 100);
      elTrace.textContent = `${pct}% tracé`;
      elTrace.dataset.audit = pct === 100 ? 'ok' : 'ko';
    }
  }

  if (elFroid) {
    const coldLots = state.lots.filter(l => ['cremerie', 'oeufs', 'fruits'].includes(l.category));
    if (coldLots.length === 0) {
      elFroid.textContent = '—';
      elFroid.dataset.audit = 'vide';
    } else {
      const coldNorm = (regSettings.norms && regSettings.norms.cold) || NORMS.cold;
      const conformCount = coldLots.filter(l => {
        const limit = l.category === 'fruits' ? coldNorm.vegetableMax : coldNorm.positiveMax;
        return l.temp <= limit;
      }).length;
      const pct = Math.round((conformCount / coldLots.length) * 100);
      elFroid.textContent = `${pct}% Conforme`;
      elFroid.dataset.audit = pct === 100 ? 'ok' : 'ko';
    }
  }

  if (elTemoins) {
    const now = new Date();
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const activeWitnesses = state.witnessSamples.filter(w => String(w.expiryDate || '').slice(0, 10) >= todayIso);
    if (activeWitnesses.length === 0) {
      elTemoins.textContent = 'Aucun témoin';
      elTemoins.dataset.audit = 'vide';
    } else {
      const sorted = [...activeWitnesses].sort((a, b) => new Date(b.serviceDate) - new Date(a.serviceDate));
      elTemoins.textContent = `${activeWitnesses.length} actifs (${sorted[0].temp})`;
      elTemoins.dataset.audit = 'ok';
    }
  }
}

export function renderRecallOptions() {
  const select = document.getElementById('recall-quick-select');
  if (!select) return;

  select.innerHTML = '<option value="">Sélectionner un lot actif...</option>';
  
  if (state.lots && state.lots.length > 0) {
    const uniqueLots = Array.from(new Set(state.lots.map(l => l.lot)))
      .map(lotId => state.lots.find(l => l.lot === lotId))
      .filter(l => l && l.lot);
    
    uniqueLots.sort((a, b) => a.lot.localeCompare(b.lot));

    uniqueLots.forEach(l => {
      const option = document.createElement('option');
      option.value = l.lot;
      option.textContent = `${l.lot} — ${l.name}`;
      select.appendChild(option);
    });
  }
}
