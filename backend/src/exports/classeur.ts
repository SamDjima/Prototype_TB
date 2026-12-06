// =============================================================================
// Génération des exports (lot E) : classeur Excel (.xlsx, exceljs) ou CSV.
//
// Un export = une ou plusieurs feuilles (colonnes typées + lignes) et une feuille
// « Informations » (titre, date, auteur, filtres) qui documente l'extraction.
// Le CSV ne reprend que la première feuille de données.
//
// Sécurité : les cellules texte commençant par = + - @ (ou tabulation / retour) sont
// préfixées d'une apostrophe dans le CSV (injection de formules, OWASP). Dans le
// .xlsx, les textes sont écrits comme chaînes, jamais comme formules.
// =============================================================================
import ExcelJS from 'exceljs';
import { tr, type LangueExport } from './libelles.js';

export type TypeColonne = 'texte' | 'nombre' | 'montant' | 'pourcentage' | 'date' | 'entier';

export interface Colonne {
  cle: string;
  libelle: string; // libellé français (traduit à la génération si l'export est en anglais)
  type?: TypeColonne;
  largeur?: number;
  traduire?: boolean; // valeurs à traduire (statuts, Oui/Non) si l'export est en anglais
}

export interface Feuille {
  nom: string; // nom français
  colonnes: Colonne[];
  lignes: Record<string, unknown>[];
}

export interface MetaExport {
  titre: string;
  auteur: string;
  filtres?: string | null;
  langue: LangueExport;
}

const FORMATS: Record<TypeColonne, string | undefined> = {
  texte: undefined,
  nombre: '#,##0.##',
  entier: '#,##0',
  montant: '#,##0',
  pourcentage: '0.0',
  date: 'dd/mm/yyyy',
};

function valeurCellule(v: unknown, type: TypeColonne | undefined): unknown {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'boolean') return v ? 'Oui' : 'Non';
  if (type === 'date') {
    const d = new Date(String(v).length === 10 ? `${v}T00:00:00Z` : String(v));
    return Number.isNaN(d.getTime()) ? String(v) : d;
  }
  if (type && type !== 'texte') {
    const n = Number(v);
    return Number.isFinite(n) ? n : String(v);
  }
  return String(v);
}

function valeurTraduite(v: unknown, c: Colonne, L: LangueExport): unknown {
  const x = valeurCellule(v, c.type);
  return typeof x === 'string' && (c.traduire || typeof v === 'boolean') ? tr(x, L) : x;
}

export async function versXlsx(feuilles: Feuille[], meta: MetaExport): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'AND — Registre national du financement climatique';
  wb.created = new Date();
  const L = meta.langue;

  for (const f of feuilles) {
    // Nom d'onglet : 31 caractères maximum, sans caractères interdits par Excel.
    const ws = wb.addWorksheet(tr(f.nom, L).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31), {
      views: [{ state: 'frozen', ySplit: 1 }],
    });
    ws.columns = f.colonnes.map((c) => ({
      header: tr(c.libelle, L),
      key: c.cle,
      width: c.largeur ?? Math.min(48, Math.max(12, tr(c.libelle, L).length + 4)),
      style: FORMATS[c.type ?? 'texte'] ? { numFmt: FORMATS[c.type ?? 'texte'] } : {},
    }));
    for (const ligne of f.lignes) {
      const r: Record<string, unknown> = {};
      for (const c of f.colonnes) r[c.cle] = valeurTraduite(ligne[c.cle], c, L);
      ws.addRow(r);
    }
    const entete = ws.getRow(1);
    entete.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    entete.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0A2A2F' } };
    entete.alignment = { vertical: 'middle', wrapText: true };
    entete.height = 30;
    if (f.colonnes.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: f.colonnes.length } };
  }

  const info = wb.addWorksheet(tr('Informations', L));
  info.columns = [{ width: 26 }, { width: 90 }];
  const lignes: [string, string][] = [
    [tr('Document', L), meta.titre],
    [tr('Source', L), tr('AND — Registre national du financement climatique (Gabon)', L)],
    [tr('Généré le', L), new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC'],
    [tr('Généré par', L), meta.auteur],
    [tr('Filtres appliqués', L), meta.filtres || tr('Aucun', L)],
    [tr('Devise', L), tr('Montants en USD', L)],
  ];
  for (const l of lignes) info.addRow(l);
  info.getColumn(1).font = { bold: true };

  return Buffer.from(await wb.xlsx.writeBuffer());
}

function celluleCsv(v: unknown): string {
  if (v === null || v === undefined) return '';
  let s = v instanceof Date ? v.toISOString().slice(0, 10) : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// CSV : séparateur « ; » (Excel en français), BOM UTF-8, fins de ligne CRLF.
export function versCsv(feuille: Feuille, langue: LangueExport): Buffer {
  const lignes = [feuille.colonnes.map((c) => celluleCsv(tr(c.libelle, langue))).join(';')];
  for (const l of feuille.lignes) {
    lignes.push(feuille.colonnes.map((c) => celluleCsv(valeurTraduite(l[c.cle], c, langue))).join(';'));
  }
  return Buffer.from('﻿' + lignes.join('\r\n'), 'utf8');
}
