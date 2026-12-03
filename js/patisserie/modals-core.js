/**
 * TraqHACCP Pâtisserie — Modales : noyau : accessibilité des modales, fermeture, aides communes
 */
import { getCurrentOperator } from './state.js';
import { playBeep } from './audio-toast.js';



export function nomOperateurCourant() {
  const op = getCurrentOperator();
  return op ? `${op.firstName} ${op.lastName || ''} (${op.role})`.replace(/\s+/g, ' ').trim() : 'Opérateur';
}

/**
 * Retrouve un enregistrement par identifiant, avec repli sur la position affichée.
 * Un identifiant peut ne plus exister dans l'état (fusion de synchronisation, ligne
 * reconstruite) : sans ce repli, le clic ne ferait rien du tout, en silence.
 */
export function retrouverParId(liste, id, index) {
  const parId = (liste || []).find((x) => String(x && x.id) === String(id));
  if (parId) return parId;
  const i = Number(index);
  return Number.isInteger(i) && i >= 0 && i < (liste || []).length ? liste[i] : null;
}

/** Met une modale en mode création (editing = null) ou en mode modification. */
export function setModalMode(prefix, editing) {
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
    if (!titre.id) titre.id = `titre-${m.id}`;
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
