/**
 * TraqHACCP Pâtisserie — Modales : fiches recettes et lignes d'ingrédients
 */
import { genererId, saveState, state } from './state.js';
import { DEFAULT_TVA_RATE } from './calculations.js';
import { playBeep, showToast } from './audio-toast.js';
import { esc } from './settings.js';
import { renderRecipes, renderSalesCatalog, renderSalesHistory, updateTopMetrics } from './views.js';
import { closeModals, retrouverParId, setModalMode } from './modals-core.js';

/* Édition d'une fiche recette existante (id + position de repli, voir modals-lots.js). */
let editingRecipeId = null;
let editingRecipeIndex = null;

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
    tvaRate: DEFAULT_TVA_RATE,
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

export function deleteRecipe(id) {
  const cible = state.recipes.find(r => r.id === id);
  if (!cible) return;
  if (typeof confirm === 'function' && !confirm(`Supprimer la fiche recette « ${cible.name} » ?`)) return; // design-ignore: confirmation native demandée
  state.recipes = state.recipes.filter(r => r.id !== id);
  saveState();
  playBeep(520, 0.06);
  renderRecipes();
  renderSalesCatalog();
  updateTopMetrics();
  showToast(`Fiche recette « ${cible.name} » supprimée.`);
}
