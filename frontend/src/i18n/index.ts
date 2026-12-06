// =============================================================================
// Interface bilingue FR / EN (lot D) — dictionnaire interne, sans dépendance.
//
// Le français est la langue source : chaque texte de l'interface est écrit en
// français et passé à t(). En anglais, t() cherche la traduction dans en.ts ; à
// défaut, il rend le texte français (jamais de clé brute à l'écran).
//
// Les DONNÉES ne sont pas traduites (décision MOA) : noms de projets, entités,
// secteurs, provinces, bailleurs, commentaires et motifs restent dans leur langue
// de saisie. Seuls les libellés de l'interface et les codes système (statuts,
// étapes du circuit, messages) le sont.
//
// Changer de langue recharge la page : les libellés définis au niveau des modules
// (colonnes, listes de valeurs) sont ainsi recalculés sans état global réactif.
// Les brouillons de déclaration sont sauvegardés localement et survivent au rechargement.
// =============================================================================
import { EN } from './en';

export type Langue = 'fr' | 'en';
const CLE = 'and_langue';

function langueInitiale(): Langue {
  try {
    return localStorage.getItem(CLE) === 'en' ? 'en' : 'fr';
  } catch {
    return 'fr';
  }
}

const langue: Langue = langueInitiale();
if (typeof document !== 'undefined') document.documentElement.lang = langue;

export function langueCourante(): Langue {
  return langue;
}

// Locale des nombres et des dates (séparateurs, noms de mois).
export function locale(): string {
  return langue === 'en' ? 'en-GB' : 'fr-FR';
}

type Variables = Record<string, string | number | null | undefined>;

function interpoler(s: string, vars?: Variables): string {
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k] ?? '') : m)) : s;
}

// t('Bonjour {nom}', { nom }) → « Hello Aline » en anglais.
export function t(fr: string, vars?: Variables): string {
  return interpoler(langue === 'en' ? (EN[fr] ?? fr) : fr, vars);
}

// Texte figé en français : documents officiels (lettre de non-objection).
export function tFr(fr: string, vars?: Variables): string {
  return interpoler(fr, vars);
}

export function changerLangue(l: Langue): void {
  if (l === langue) return;
  try {
    localStorage.setItem(CLE, l);
  } catch {
    /* stockage indisponible : la langue reste celle de la session */
  }
  window.location.reload();
}
