import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from '../../src/infrastructure/config.js';

/**
 * js/patisserie/ai-scanner.js
 * Module client pour la compression et l'analyse intelligente d'étiquettes alimentaires (Option B).
 * Détection automatique : DLC / DDM / DLUO, Numéro de lot, Nom de produit, Marque et Catégorie HACCP.
 */

/**
 * Compresse une photo d'étiquette via Canvas pour un envoi ultra-rapide (< 250 Ko).
 * @param {File|Blob} file 
 * @param {number} maxDimension - Largeur ou hauteur maximale (1280px par défaut)
 * @param {number} quality - Qualité JPEG (0.8 par défaut)
 * @returns {Promise<{ dataUrl: string, mimeType: string }>}
 */
export async function compressImage(file, maxDimension = 1280, quality = 0.8) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Impossible de lire le fichier image sélectionné."));
    reader.onload = (e) => {
      const img = new Image();
      img.onerror = () => reject(new Error("Format d'image non supporté ou fichier corrompu."));
      img.onload = () => {
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > maxDimension) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          }
        } else {
          if (height > maxDimension) {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, width);
        canvas.height = Math.max(1, height);

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          return resolve({ dataUrl: e.target.result, mimeType: file.type || 'image/jpeg' });
        }

        ctx.drawImage(img, 0, 0, width, height);
        const compressedDataUrl = canvas.toDataURL('image/jpeg', quality);
        resolve({ dataUrl: compressedDataUrl, mimeType: 'image/jpeg' });
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Data URL sentinelle du lien « Tester avec l'étiquette de démonstration »
 * (js/patisserie/modals.js, executeAutomatedScan -> processLabelImage(null)).
 * SEULE cette valeur déclenche le jeu de démonstration : une vraie photo ne doit
 * jamais produire de données inventées dans un registre HACCP.
 */
export const DEMO_LABEL_DATA_URL = 'data:image/jpeg;base64,demo';

/** Valeurs du jeu de démonstration — à ne jamais conserver pour un lot réel. */
export function demoLabelData() {
  const futureDlc = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
  return {
    name: "Beurre de Tourage AOP 84%",
    supplier: "Laiterie Montaigu",
    lot: "L-" + Math.floor(1000 + Math.random() * 9000),
    dlcDate: futureDlc.toISOString().split('T')[0],
    category: "cremerie",
    confidence: "medium"
  };
}

/**
 * Envoie l'image d'étiquette pour extraction par Vision IA.
 * Appelle l'Edge Function Supabase `extract-label`. Si elle échoue, LÈVE une erreur
 * explicite : aucune donnée d'étiquette n'est inventée (voir DEMO_LABEL_DATA_URL).
 * 
 * @param {string} dataUrl - Image encodée en data URL
 * @returns {Promise<{ name: string, supplier: string, lot: string, dlcDate: string, category: string, confidence: string }>}
 */
export async function extractLabelData(dataUrl) {
  // Jeu de démonstration explicite : jamais de données inventées pour une vraie photo.
  if (dataUrl === DEMO_LABEL_DATA_URL) return demoLabelData();

  const base64Data = dataUrl.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '');

  // 1. Edge Function Supabase (fonctionne sur GitHub Pages, Cloudflare Pages, Vercel et en PWA).
  let endpointError = null;
  if (SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    try {
      const fnResp = await fetch(`${SUPABASE_URL}/functions/v1/extract-label`, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          apikey: SUPABASE_PUBLISHABLE_KEY,
          Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}`,
        },
        body: JSON.stringify({ image: base64Data, mimeType: 'image/jpeg' })
      });
      if (fnResp.ok) {
        const res = await fnResp.json();
        if (res.success && res.data) {
          return normaliserExtraction(res.data);
        }
        endpointError = new Error(res.error || "Réponse inexploitable du service d'analyse.");
      } else if (fnResp.status !== 404) {
        const errJson = await fnResp.json().catch(() => null);
        endpointError = new Error(
          (errJson && errJson.error) || `Service d'analyse d'images indisponible (HTTP ${fnResp.status}).`
        );
      }
    } catch (err) {
      if (err && err.name === 'AbortError') {
        endpointError = new Error("Délai dépassé lors de l'analyse de l'étiquette (25 s).");
      } else {
        endpointError = /Failed to fetch|NetworkError|load failed/i.test(err.message || '')
          ? new Error("Service d'analyse d'images injoignable (réseau).")
          : err;
      }
      console.warn("Analyse d'étiquette indisponible via l'Edge Function Supabase.", err);
    } finally {
      clearTimeout(timer);
    }
  }

  // 2. Aucun moyen d'analyse disponible : on le dit explicitement à l'appelant.
  //    On n'invente JAMAIS de lot, de DLC ni de fournisseur : le formulaire de
  //    saisie manuelle reste vide et l'opérateur saisit les valeurs de l'étiquette.
  throw endpointError || new Error("Service d'analyse d'images non configuré : saisis les valeurs de l'étiquette à la main.");
}

const VALID_CATEGORIES = ['cremerie', 'chocolat', 'fruits', 'farine', 'oeufs'];

const MOIS_FR = {
  jan: 1, janv: 1, janvier: 1,
  fev: 2, fevr: 2, fevrier: 2,
  mar: 3, mars: 3,
  avr: 4, avril: 4,
  mai: 5,
  jun: 6, juin: 6,
  jul: 7, juil: 7, juillet: 7,
  aou: 8, aout: 8,
  sep: 9, sept: 9, septembre: 9,
  oct: 10, octobre: 10,
  nov: 11, novembre: 11,
  dec: 12, decembre: 12,
};

function lastDayOfMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function formatIsoDate(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return '';
  if (year < 2000 || year > 2100 || month < 1 || month > 12) return '';
  const maxDay = lastDayOfMonth(year, month);
  if (day < 1 || day > maxDay) return '';
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function normalizeYear(y) {
  const n = Number(y);
  return String(y).length === 2 ? 2000 + n : n;
}

/**
 * Convertit toute représentation courante de DLC / DDM / DLUO vers ISO YYYY-MM-DD
 * exigé par `<input type="date">`. Retourne '' si aucune date valide n'est trouvée.
 */
export function normaliserDateIso(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';

  const isoPrefix = s.match(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})(?=\D|$)/);
  if (isoPrefix) {
    return formatIsoDate(Number(isoPrefix[1]), Number(isoPrefix[2]), Number(isoPrefix[3]));
  }

  const dmy = s.match(/(?:^|[^\d])([0-3]?\d)[/.\-\s]+([01]?\d)[/.\-\s]+(\d{4}|\d{2})(?:[^\d]|$)/);
  if (dmy) {
    return formatIsoDate(normalizeYear(dmy[3]), Number(dmy[2]), Number(dmy[1]));
  }

  const ym = s.match(/^\s*(20\d{2})[-/.](\d{1,2})\s*$/);
  if (ym) {
    const y = Number(ym[1]);
    const m = Number(ym[2]);
    return m >= 1 && m <= 12 ? formatIsoDate(y, m, lastDayOfMonth(y, m)) : '';
  }

  const my = s.match(/(?:^|[^\d])([01]?\d)[/.\-\s]+(\d{4}|\d{2})\s*$/);
  if (my) {
    const m = Number(my[1]);
    const y = normalizeYear(my[2]);
    return m >= 1 && m <= 12 ? formatIsoDate(y, m, lastDayOfMonth(y, m)) : '';
  }

  const sansAccent = s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const frDayMonthYear = sansAccent.match(/(?:^|\b)([0-3]?\d)\s+([a-z]{3,10})\.?\s+(\d{4}|\d{2})\b/);
  if (frDayMonthYear) {
    const m = MOIS_FR[frDayMonthYear[2]];
    if (m) return formatIsoDate(normalizeYear(frDayMonthYear[3]), m, Number(frDayMonthYear[1]));
  }

  const frMonthYear = sansAccent.match(/\b([a-z]{3,10})\.?\s+(\d{4}|\d{2})\b/);
  if (frMonthYear) {
    const m = MOIS_FR[frMonthYear[1]];
    if (m) {
      const y = normalizeYear(frMonthYear[2]);
      return formatIsoDate(y, m, lastDayOfMonth(y, m));
    }
  }

  return '';
}

function parseJsonLoose(text) {
  try {
    return JSON.parse(text);
  } catch {
    const match = String(text || '').match(/\{[\s\S]*\}/);
    if (!match) throw new Error('Réponse IA invalide (JSON absent)');
    return JSON.parse(match[0]);
  }
}

function nettoyerLot(raw) {
  return String(raw || '')
    .trim()
    .replace(/^(?:N°?\s*DE\s*LOT|NUM[EÉ]RO\s*DE\s*LOT|LOT|BATCH|L)\s*[:.#-]?\s*/i, '')
    .toUpperCase()
    .trim();
}

export function normaliserExtraction(parsed) {
  const rawDate = parsed?.dlcDate ?? parsed?.dlc ?? parsed?.ddm ?? parsed?.dluo
    ?? parsed?.expirationDate ?? parsed?.expiryDate ?? parsed?.bestBefore ?? '';
  let dlcDate = normaliserDateIso(rawDate);
  let lot = nettoyerLot(parsed?.lot ?? parsed?.lotNumber ?? parsed?.numeroLot ?? parsed?.batch ?? '');

  if (!dlcDate && lot) {
    dlcDate = normaliserDateIso(lot);
  }
  if (!lot && dlcDate) {
    lot = `LOT-${dlcDate.replace(/-/g, '')}`;
  }

  const cat = String(parsed?.category || '').toLowerCase().trim();
  const conf = String(parsed?.confidence || 'medium').toLowerCase().trim();

  return {
    name: String(parsed?.name || '').trim(),
    supplier: String(parsed?.supplier || '').trim(),
    lot,
    dlcDate,
    category: VALID_CATEGORIES.includes(cat) ? cat : 'cremerie',
    confidence: ['high', 'medium', 'low'].includes(conf) ? conf : 'medium'
  };
}

// Purge des anciennes clés IA stockées dans le navigateur (le scan passe uniquement par Supabase).
try {
  localStorage.removeItem('traqhaccp_openrouter_api_key');
  const st = JSON.parse(localStorage.getItem('traq_settings') || 'null');
  if (st && 'aiApiKey' in st) { delete st.aiApiKey; localStorage.setItem('traq_settings', JSON.stringify(st)); }
} catch { /* ignore */ }
