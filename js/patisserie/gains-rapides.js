/**
 * TraqHACCP Pâtisserie — gains rapides : étiquette DLC imprimable, export CSV,
 * suggestions de saisie (fournisseur / produit) tirées de l'historique.
 */
import { state } from './state.js';
import { formatDateFr, todayLocalIso } from './calculations.js';
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
import { showToast } from './audio-toast.js';

/** Imprime une étiquette DLC secondaire via un iframe (les popups sont bloquées sur iPhone). */
export function imprimerEtiquetteDlc(id) {
  const d = state.secondaryDlcs.find((s) => s.id === id);
  if (!d) return showToast('Étiquette introuvable.');
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden';
  f.srcdoc = `<!doctype html><meta charset="utf-8"><title>Étiquette DLC</title>
<style>@page{size:62mm 45mm;margin:2mm}body{font:12px system-ui,sans-serif;margin:0;color:#000}
h1{font-size:15px;margin:0 0 3px}.dlc{font-size:17px;font-weight:800;border:2px solid #000;padding:2px 4px;margin:4px 0}
small{display:block}</style>
<h1>${esc(d.name)}</h1><small>${esc(d.type)} — lot mère ${esc(d.parentLot)}</small>
<small>Préparé le ${esc(formatDateFr(d.creationDate))} par ${esc(d.operator)}</small>
<div class="dlc">À consommer avant le ${esc(formatDateFr(d.expiryDate))}</div>
<small>${esc(state.establishmentName || '')}</small>`;
  f.onload = () => {
    f.contentWindow.focus();
    f.contentWindow.print();
    setTimeout(() => f.remove(), 60000);
  };
  document.body.appendChild(f);
}

// Préfixe ' : neutralise l'exécution de formule (=, +, -, @) à l'ouverture dans Excel.
const csvCell = (v) => `"${String(v ?? '').replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`;
const csvLignes = (cols, rows) =>
  [cols.map((c) => csvCell(c[0])).join(';'), ...rows.map((r) => cols.map((c) => csvCell(r[c[1]])).join(';'))].join('\r\n');

/** Un seul CSV, trois sections (iOS bloque les téléchargements multiples). « ; » + BOM : s'ouvre dans Excel FR. */
export function exporterCsv() {
  const texte = [
    ['LOTS', csvLignes([['Lot', 'lot'], ['Produit', 'name'], ['Fournisseur', 'supplier'], ['Catégorie', 'category'], ['DLC', 'dlcDate'], ['Stock', 'stockQty'], ['Unité', 'stockUnit']], state.lots || [])],
    ['DLC SECONDAIRES', csvLignes([['Désignation', 'name'], ['Type', 'type'], ['Lot mère', 'parentLot'], ['Créée le', 'creationDate'], ['DLC', 'expiryDate'], ['Opérateur', 'operator']], state.secondaryDlcs || [])],
    ['ÉCHANTILLONS TÉMOINS', csvLignes([['Plat', 'dishName'], ['Service', 'service'], ['Date', 'serviceDate'], ['Conservé jusqu\'au', 'expiryDate'], ['Température', 'temp'], ['Opérateur', 'operator']], state.witnessSamples || [])],
  ].map(([titre, corps]) => `${titre}\r\n${corps}`).join('\r\n\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + texte], { type: 'text/csv;charset=utf-8' }));
  a.download = `traqhaccp_registre_${todayLocalIso()}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  showToast('Registre CSV téléchargé (lots, DLC secondaires, témoins).');
}

/** Alimente les listes de suggestions du formulaire de réception depuis les lots déjà saisis. */
export function remplirSuggestions() {
  const uniques = (cle) => [...new Set((state.lots || []).map((l) => l[cle]).filter(Boolean))].sort();
  [['dl-suppliers', 'supplier', 'form-supplier'], ['dl-products', 'name', 'form-name']].forEach(([id, cle, champ]) => {
    let dl = document.getElementById(id);
    if (!dl) {
      dl = document.createElement('datalist');
      dl.id = id;
      document.body.appendChild(dl);
      document.getElementById(champ)?.setAttribute('list', id);
    }
    dl.innerHTML = uniques(cle).map((v) => `<option value="${esc(v)}">`).join('');
  });
}

/** Ouvre la modale DLC secondaire préremplie depuis une DLC existante (préparation récurrente). */
export function dupliquerDlcSecondaire(id, ouvrir) {
  const d = state.secondaryDlcs.find((s) => s.id === id);
  if (!d) return;
  ouvrir();
  document.getElementById('sec-name').value = d.name;
  const parent = document.getElementById('sec-parent-lot');
  if (parent) parent.value = d.parentLot;
  const type = document.getElementById('sec-type');
  const opt = type && [...type.options].find((o) => o.text === d.type);
  if (opt) { type.value = opt.value; type.dispatchEvent(new Event('change')); }
}
