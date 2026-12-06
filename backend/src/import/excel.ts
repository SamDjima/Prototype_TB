// =============================================================================
// Import Excel des projets (lot E, L8) : modèle téléchargeable et analyse d'un classeur.
//
// Le classeur comporte trois feuilles de données (Projets, Financements, Provinces),
// reliées par le code projet, plus « Listes » (valeurs autorisées, listes déroulantes)
// et « Instructions ». Les colonnes sont lues par POSITION ; l'en-tête doit correspondre
// au libellé français ou anglais (contrôle que le bon modèle est utilisé).
//
// L'analyse ne fait AUCUNE écriture : elle renvoie, pour chaque projet, les données prêtes
// pour la création, et la liste des erreurs (feuille, ligne, colonne, message). Les mêmes
// contrôles que la déclaration à l'écran s'appliquent (creationSchema, incoherencesProjet) ;
// toutes les erreurs d'un projet sont signalées en une seule analyse.
// =============================================================================
import ExcelJS from 'exceljs';
import type { z } from 'zod';
import type { PoolClient } from 'pg';
import { creationSchema, incoherencesProjet } from '../routes/projets.js';
import { tr, type LangueExport } from '../exports/libelles.js';
import type { LigneFinancement } from '../financement.js';

export const MAX_PROJETS = 500;
const MAX_LIGNES = 3000;

type Type = 'texte' | 'liste' | 'date' | 'entier' | 'montant' | 'pourcentage' | 'booleen';
interface Col { cle: string; libelle: string; obligatoire?: boolean; type?: Type; liste?: string; largeur?: number }

// Colonnes des feuilles (l'ordre fait foi).
const PROJETS: Col[] = [
  { cle: 'code_projet', libelle: 'Code projet', obligatoire: true, largeur: 20 },
  { cle: 'nom', libelle: 'Nom du projet', obligatoire: true, largeur: 40 },
  { cle: 'entite', libelle: 'Entité', type: 'liste', liste: 'Entités', largeur: 36 },
  { cle: 'secteur', libelle: 'Secteur', obligatoire: true, type: 'liste', liste: 'Secteurs', largeur: 26 },
  { cle: 'pipeline', libelle: 'Pipeline', obligatoire: true, type: 'liste', liste: 'Pipeline', largeur: 22 },
  { cle: 'statut_projet', libelle: 'Statut du projet', obligatoire: true, type: 'liste', liste: 'Statut du projet', largeur: 18 },
  { cle: 'type_action', libelle: "Type d'action", type: 'liste', liste: "Type d'action", largeur: 16 },
  { cle: 'code_partenaire', libelle: 'Code partenaire', obligatoire: true, largeur: 18 },
  { cle: 'programme', libelle: 'Programme', largeur: 26 },
  { cle: 'partenaire_execution', libelle: "Partenaire d'exécution", largeur: 26 },
  { cle: 'date_debut', libelle: 'Date de début', type: 'date', largeur: 14 },
  { cle: 'date_fin_prevue', libelle: 'Date de fin prévue', type: 'date', largeur: 14 },
  { cle: 'annee_declaration', libelle: 'Année de déclaration', type: 'entier', largeur: 12 },
  { cle: 'national', libelle: 'Projet national (Oui/Non)', type: 'booleen', liste: 'Oui/Non', largeur: 14 },
  { cle: 'est_gcf', libelle: 'Projet GCF (Oui/Non)', type: 'booleen', liste: 'Oui/Non', largeur: 12 },
  { cle: 'est_redd', libelle: 'Projet REDD+ (Oui/Non)', type: 'booleen', liste: 'Oui/Non', largeur: 12 },
  { cle: 'description', libelle: 'Description', largeur: 40 },
  { cle: 'resultats_attendus', libelle: 'Résultats attendus', largeur: 40 },
  { cle: 'beneficiaire', libelle: 'Bénéficiaire', largeur: 24 },
  { cle: 'referent_nom', libelle: 'Nom du référent', largeur: 22 },
  { cle: 'referent_tel', libelle: 'Téléphone du référent', largeur: 18 },
  { cle: 'referent_email', libelle: 'E-mail du référent', largeur: 26 },
];
const FINANCEMENTS: Col[] = [
  { cle: 'code_projet', libelle: 'Code projet', obligatoire: true, largeur: 20 },
  { cle: 'bailleur', libelle: 'Code bailleur', obligatoire: true, type: 'liste', liste: 'Bailleurs', largeur: 16 },
  { cle: 'principal', libelle: 'Bailleur principal (Oui/Non)', type: 'booleen', liste: 'Oui/Non', largeur: 16 },
  { cle: 'montant_engage', libelle: 'Montant engagé (USD)', obligatoire: true, type: 'montant', largeur: 18 },
  { cle: 'montant_approuve', libelle: 'Montant approuvé (USD)', obligatoire: true, type: 'montant', largeur: 18 },
  { cle: 'montant_decaisse', libelle: 'Montant décaissé (USD)', type: 'montant', largeur: 18 },
];
const PROVINCES: Col[] = [
  { cle: 'code_projet', libelle: 'Code projet', obligatoire: true, largeur: 20 },
  { cle: 'province', libelle: 'Province', obligatoire: true, type: 'liste', liste: 'Provinces', largeur: 22 },
  { cle: 'part_pct', libelle: 'Part (%)', obligatoire: true, type: 'pourcentage', largeur: 10 },
];
const FEUILLES: [string, Col[]][] = [['Projets', PROJETS], ['Financements', FINANCEMENTS], ['Provinces', PROVINCES]];

const PIPELINES: Record<string, string> = { 'Actif (financé)': 'actif_finance', 'Amont (non financé)': 'amont_non_finance' };
const STATUTS = ['Idée', 'Concept note', 'En recherche', 'Approuvé', 'En cours', 'Clôturé'];
const TYPES_ACTION = ['Adaptation', 'Atténuation', 'Transversal'];

// --- Référentiels (listes autorisées) -----------------------------------------------
export interface Referentiels {
  secteurs: Map<string, number>;
  bailleurs: Map<string, { id: number; nno: boolean }>;
  provinces: Map<string, number>;
  entites: Map<string, string>; // nom → id (entités validées accessibles)
}
const norm = (s: string) => s.normalize('NFC').trim().toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ');

export async function chargerReferentiels(db: PoolClient, entiteId: string | null): Promise<Referentiels> {
  const [s, b, p, e] = await Promise.all([
    db.query(`SELECT id, nom FROM secteurs WHERE actif ORDER BY ordre, nom`),
    db.query(`SELECT id, code, nno_requise FROM bailleurs WHERE actif ORDER BY ordre, code`),
    db.query(`SELECT id, province FROM localisation ORDER BY province`),
    db.query(
      `SELECT id, nom FROM institutions WHERE statut = 'Validée' ${entiteId ? 'AND id = $1' : ''} ORDER BY nom`,
      entiteId ? [entiteId] : [],
    ),
  ]);
  return {
    secteurs: new Map(s.rows.map((r) => [String(r.nom), Number(r.id)])),
    bailleurs: new Map(b.rows.map((r) => [String(r.code), { id: Number(r.id), nno: !!r.nno_requise }])),
    provinces: new Map(p.rows.map((r) => [String(r.province), Number(r.id)])),
    entites: new Map(e.rows.map((r) => [String(r.nom), String(r.id)])),
  };
}

// --- Modèle ------------------------------------------------------------------------
const INSTRUCTIONS_FR = [
  'Import de projets — mode d’emploi',
  '1. Une ligne par projet dans « Projets ». Le code projet relie les trois feuilles et doit être unique (absent du registre).',
  '2. « Financements » : une ligne par bailleur du projet (code bailleur), un seul bailleur principal ; montants en USD, décaissé ≤ approuvé ≤ engagé.',
  '3. « Provinces » : une ligne par province couverte avec sa part ; les parts d’un projet totalisent 100 %. Pour un projet national, indiquez « Oui » dans « Projet national » et ne saisissez aucune province.',
  '4. Les colonnes marquées * sont obligatoires. Les listes déroulantes reprennent les valeurs autorisées (feuille « Listes »).',
  '5. Dates au format JJ/MM/AAAA. Ne modifiez ni l’ordre ni les intitulés des colonnes.',
  '6. Déposez le fichier : une analyse signale chaque erreur (feuille, ligne, colonne). Rien n’est enregistré tant que le fichier contient des erreurs.',
  'Membres d’entité : les projets sont créés en brouillon non soumis, pour votre entité ; vous les soumettez ensuite au circuit habituel.',
  'Administrateur (reprise initiale) : les projets sont intégrés directement au registre (statut Actif), pour l’entité indiquée ; un motif est obligatoire et l’opération est journalisée.',
];
const INSTRUCTIONS_EN = [
  'Project import — instructions',
  '1. One row per project in “Projects”. The project code links the three sheets and must be unique (not already in the registry).',
  '2. “Funding”: one row per funder of the project (funder code), a single main funder; amounts in USD, disbursed ≤ approved ≤ committed.',
  '3. “Provinces”: one row per province covered with its share; a project’s shares total 100%. For a national project, enter “Yes” in “National project” and no province.',
  '4. Columns marked * are mandatory. Drop-down lists show the allowed values (“Lists” sheet).',
  '5. Dates in DD/MM/YYYY format. Do not change the order or the titles of the columns.',
  '6. Upload the file: an analysis reports each error (sheet, row, column). Nothing is saved while the file contains errors.',
  'Entity members: projects are created as unsubmitted drafts for your entity; you then submit them to the usual circuit.',
  'Administrator (initial load): projects are added directly to the registry (Active status) for the entity given; a reason is mandatory and the operation is logged.',
];

const entete = (c: Col, L: LangueExport) => `${tr(c.libelle, L)}${c.obligatoire ? ' *' : ''}`;

export async function genererModele(ref: Referentiels, L: LangueExport): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'AND — Registre national du financement climatique';
  const info = wb.addWorksheet(tr('Instructions', L));
  info.getColumn(1).width = 140;
  for (const [i, ligne] of (L === 'en' ? INSTRUCTIONS_EN : INSTRUCTIONS_FR).entries()) {
    const r = info.addRow([ligne]);
    r.alignment = { wrapText: true, vertical: 'top' };
    if (i === 0) r.font = { bold: true, size: 14 };
  }

  // Listes (valeurs autorisées) : une colonne par liste.
  const listes: [string, string[]][] = [
    ['Secteurs', [...ref.secteurs.keys()]],
    ['Bailleurs', [...ref.bailleurs.keys()]],
    ['Provinces', [...ref.provinces.keys()]],
    ['Entités', [...ref.entites.keys()]],
    ['Pipeline', Object.keys(PIPELINES).map((v) => tr(v, L))],
    ['Statut du projet', STATUTS.map((v) => tr(v, L))],
    ["Type d'action", TYPES_ACTION.map((v) => tr(v, L))],
    ['Oui/Non', [tr('Oui', L), tr('Non', L)]],
  ];
  const wsListes = wb.addWorksheet(tr('Listes', L));
  const plage = new Map<string, string>();
  listes.forEach(([nom, valeurs], i) => {
    const col = wsListes.getColumn(i + 1);
    col.width = 34;
    wsListes.getCell(1, i + 1).value = tr(nom, L);
    wsListes.getCell(1, i + 1).font = { bold: true };
    valeurs.forEach((v, j) => { wsListes.getCell(j + 2, i + 1).value = v; });
    const lettre = col.letter;
    plage.set(nom, `'${tr('Listes', L)}'!$${lettre}$2:$${lettre}$${Math.max(2, valeurs.length + 1)}`);
  });

  for (const [nom, cols] of FEUILLES) {
    const ws = wb.addWorksheet(tr(nom, L), { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = cols.map((c) => ({ header: entete(c, L), key: c.cle, width: c.largeur ?? 16 }));
    const h = ws.getRow(1);
    h.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    h.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0A2A2F' } };
    h.alignment = { vertical: 'middle', wrapText: true };
    h.height = 32;
    cols.forEach((c, i) => {
      const lettre = ws.getColumn(i + 1).letter;
      const zone = `${lettre}2:${lettre}${MAX_PROJETS + 1}`;
      if (c.liste && plage.has(c.liste)) {
        // dataValidations.add(plage) : présent dans exceljs 4.x mais absent de ses types.
        (ws as unknown as { dataValidations: { add: (z: string, v: ExcelJS.DataValidation) => void } }).dataValidations.add(zone, { type: 'list', allowBlank: !c.obligatoire, formulae: [plage.get(c.liste)!], showErrorMessage: true });
      }
      if (c.type === 'date') ws.getColumn(i + 1).numFmt = 'dd/mm/yyyy';
      if (c.type === 'montant') ws.getColumn(i + 1).numFmt = '#,##0.00';
    });
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

// --- Lecture -----------------------------------------------------------------------
export interface ErreurImport { feuille: string; ligne: number | null; colonne: string | null; message: string }
export interface ProjetImporte {
  ligne: number;
  code_projet: string;
  nom: string;
  entite_id: string | null;
  entite_nom: string | null;
  donnees: z.infer<typeof creationSchema>;
  nno_requise: boolean;
}
export interface Analyse {
  projets: ProjetImporte[];
  erreurs: ErreurImport[];
  avertissements: string[];
  lignes: { projets: number; financements: number; provinces: number };
}

// Valeur brute d'une cellule exceljs → texte, nombre ou date.
function brut(v: ExcelJS.CellValue): unknown {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    if ('result' in v) return brut((v as ExcelJS.CellFormulaValue).result as ExcelJS.CellValue);
    if ('richText' in v) return (v as ExcelJS.CellRichTextValue).richText.map((x) => x.text).join('');
    if ('text' in v) return String((v as ExcelJS.CellHyperlinkValue).text);
    return null;
  }
  return v;
}
const texte = (v: unknown) => (v === null || v === undefined ? '' : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim());

function nombre(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = texte(v).replace(/[\s  ]/g, '').replace(/USD$/i, '').replace(/%$/, '');
  if (!s) return null;
  // « 1 000 000,50 » ou « 1,000,000.50 »
  const n = Number(/,\d{1,2}$/.test(s) && !s.includes('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}
function dateIso(v: unknown): string | null | 'invalide' {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? 'invalide' : v.toISOString().slice(0, 10);
  const s = texte(v);
  if (!s) return null;
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  const iso = m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
  // Date réelle uniquement (le 31/02 est refusé, pas reporté au mois suivant).
  const d = iso ? new Date(`${iso}T00:00:00Z`) : null;
  return d && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : 'invalide';
}
function booleen(v: unknown): boolean | null | 'invalide' {
  const s = norm(texte(v));
  if (!s) return null;
  if (['oui', 'yes', 'vrai', 'true', '1', 'o', 'y'].includes(s)) return true;
  if (['non', 'no', 'faux', 'false', '0', 'n'].includes(s)) return false;
  return 'invalide';
}
// Valeur d'une liste : correspondance exacte (sans casse) en français ou en anglais.
function choisir(v: string, valeurs: string[]): string | null {
  const n = norm(v);
  return valeurs.find((x) => norm(x) === n || norm(tr(x, 'en')) === n) ?? null;
}

// Mappe un chemin d'erreur zod vers le libellé de colonne.
const LIBELLE_CHAMP: Record<string, string> = Object.fromEntries(
  [...PROJETS, ...FINANCEMENTS, ...PROVINCES, { cle: 'localisations', libelle: 'Province' }].map((c) => [c.cle, c.libelle]),
);

export async function analyserClasseur(
  buffer: Buffer,
  ref: Referentiels,
  opts: { entiteImposee: { id: string; nom: string } | null; db: PoolClient; langue: LangueExport },
): Promise<Analyse> {
  const a = await analyser(buffer, ref, opts);
  return opts.langue === 'en' ? traduireAnalyse(a) : a;
}

async function analyser(
  buffer: Buffer,
  ref: Referentiels,
  opts: { entiteImposee: { id: string; nom: string } | null; db: PoolClient },
): Promise<Analyse> {
  const erreurs: ErreurImport[] = [];
  const avertissements: string[] = [];
  const err = (feuille: string, ligne: number | null, colonne: string | null, message: string) =>
    erreurs.push({ feuille, ligne, colonne, message });
  const vide: Analyse = { projets: [], erreurs, avertissements, lignes: { projets: 0, financements: 0, provinces: 0 } };

  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  } catch {
    err('—', null, null, 'Fichier illisible : déposez un classeur Excel (.xlsx) établi à partir du modèle.');
    return vide;
  }

  // Lecture des trois feuilles (nom français ou anglais), contrôle des en-têtes.
  const donnees = new Map<string, { ligne: number; v: Record<string, unknown> }[]>();
  for (const [nom, cols] of FEUILLES) {
    const ws = wb.worksheets.find((w) => [norm(nom), norm(tr(nom, 'en'))].includes(norm(w.name)));
    if (!ws) {
      err(nom, null, null, `Feuille « ${nom} » absente : utilisez le modèle téléchargé.`);
      continue;
    }
    const enTete = ws.getRow(1);
    for (const [i, c] of cols.entries()) {
      const lu = norm(texte(brut(enTete.getCell(i + 1).value)).replace(/\s*\*$/, ''));
      if (lu !== norm(c.libelle) && lu !== norm(tr(c.libelle, 'en'))) {
        err(nom, 1, c.libelle, `En-tête inattendu (« ${texte(brut(enTete.getCell(i + 1).value)) || '—'} ») : ne modifiez ni l'ordre ni les intitulés des colonnes.`);
      }
    }
    const lignes: { ligne: number; v: Record<string, unknown> }[] = [];
    ws.eachRow({ includeEmpty: false }, (row, n) => {
      if (n === 1) return;
      const v: Record<string, unknown> = {};
      cols.forEach((c, i) => { v[c.cle] = brut(row.getCell(i + 1).value); });
      if (Object.values(v).some((x) => texte(x) !== '')) lignes.push({ ligne: n, v });
    });
    donnees.set(nom, lignes);
  }
  if (erreurs.length) return vide;

  const lp = donnees.get('Projets')!, lf = donnees.get('Financements')!, lv = donnees.get('Provinces')!;
  vide.lignes = { projets: lp.length, financements: lf.length, provinces: lv.length };
  if (lp.length === 0) err('Projets', null, null, 'Aucun projet dans la feuille « Projets ».');
  if (lp.length > MAX_PROJETS) err('Projets', null, null, `Au plus ${MAX_PROJETS} projets par import (le fichier en contient ${lp.length}).`);
  if (lf.length + lv.length > MAX_LIGNES) err('Financements', null, null, `Fichier trop volumineux (plus de ${MAX_LIGNES} lignes de financement et de provinces).`);
  if (erreurs.length) return vide;

  // Codes déjà présents au registre.
  const codes = lp.map((l) => texte(l.v.code_projet)).filter(Boolean);
  const existants = new Set(
    (await opts.db.query(`SELECT lower(code_projet) AS c FROM projets WHERE lower(code_projet) = ANY($1::text[])`, [codes.map((c) => c.toLowerCase())]))
      .rows.map((r) => String(r.c)),
  );

  // --- Projets
  const parCode = new Map<string, { ligne: number; v: Record<string, unknown>; d: Record<string, unknown>; ok: boolean; entite: { id: string; nom: string } | null }>();
  for (const { ligne, v } of lp) {
    const e0 = erreurs.length;
    const code = texte(v.code_projet);
    const d: Record<string, unknown> = {};
    for (const c of PROJETS) {
      const x = v[c.cle];
      const s = texte(x);
      if (c.obligatoire && !s) { err('Projets', ligne, c.libelle, 'Valeur obligatoire.'); continue; }
      if (!s) continue;
      switch (c.cle) {
        case 'secteur': {
          const k = choisir(s, [...ref.secteurs.keys()]);
          if (!k) err('Projets', ligne, c.libelle, `Secteur inconnu : « ${s} » (voir la feuille « Listes »).`);
          else d.secteur_id = ref.secteurs.get(k);
          break;
        }
        case 'pipeline': {
          const k = choisir(s, Object.keys(PIPELINES));
          if (!k) err('Projets', ligne, c.libelle, `Valeur inconnue : « ${s} ».`);
          else d.pipeline = PIPELINES[k];
          break;
        }
        case 'statut_projet': case 'type_action': {
          const k = choisir(s, c.cle === 'statut_projet' ? STATUTS : TYPES_ACTION);
          if (!k) err('Projets', ligne, c.libelle, `Valeur inconnue : « ${s} ».`);
          else d[c.cle] = k;
          break;
        }
        case 'entite': break; // traité plus bas
        default:
          if (c.type === 'date') {
            const iso = dateIso(x);
            if (iso === 'invalide') err('Projets', ligne, c.libelle, `Date invalide : « ${s} » (format JJ/MM/AAAA).`);
            else d[c.cle] = iso;
          } else if (c.type === 'entier') {
            const n = nombre(x);
            if (n === null || !Number.isInteger(n)) err('Projets', ligne, c.libelle, `Nombre entier attendu : « ${s} ».`);
            else d[c.cle] = n;
          } else if (c.type === 'booleen') {
            const b = booleen(x);
            if (b === 'invalide') err('Projets', ligne, c.libelle, `Oui ou Non attendu : « ${s} ».`);
            else d[c.cle] = b;
          } else {
            d[c.cle] = s;
          }
      }
    }
    // Entité : imposée (membre d'entité) ou choisie dans la liste (Administrateur).
    let entite: { id: string; nom: string } | null = null;
    const sEntite = texte(v.entite);
    if (opts.entiteImposee) {
      entite = opts.entiteImposee;
      if (sEntite && norm(sEntite) !== norm(entite.nom)) {
        err('Projets', ligne, 'Entité', 'Vous ne pouvez importer des projets que pour votre propre entité (laissez la colonne vide).');
      }
    } else if (!sEntite) {
      err('Projets', ligne, 'Entité', 'Valeur obligatoire pour une reprise par l’Administrateur.');
    } else {
      const k = choisir(sEntite, [...ref.entites.keys()]);
      if (!k) err('Projets', ligne, 'Entité', `Entité inconnue ou non validée : « ${sEntite} ».`);
      else entite = { id: ref.entites.get(k)!, nom: k };
    }
    if (code) {
      if (parCode.has(code.toLowerCase())) err('Projets', ligne, 'Code projet', `Code en double dans le fichier (déjà ligne ${parCode.get(code.toLowerCase())!.ligne}).`);
      else if (existants.has(code.toLowerCase())) err('Projets', ligne, 'Code projet', `Le code « ${code} » existe déjà au registre.`);
    }
    if (code && !parCode.has(code.toLowerCase())) parCode.set(code.toLowerCase(), { ligne, v, d, ok: erreurs.length === e0, entite });
  }

  // --- Financements et provinces, rattachés par code projet
  const fins = new Map<string, LigneFinancement[]>();
  const lignesFins = new Map<string, number[]>(); // n° de ligne Excel de chaque financement retenu
  for (const { ligne, v } of lf) {
    const code = texte(v.code_projet).toLowerCase();
    if (!code) { err('Financements', ligne, 'Code projet', 'Valeur obligatoire.'); continue; }
    if (!parCode.has(code)) { err('Financements', ligne, 'Code projet', `Code projet absent de la feuille « Projets » : « ${texte(v.code_projet)} ».`); continue; }
    const sb = texte(v.bailleur);
    const kb = sb ? choisir(sb, [...ref.bailleurs.keys()]) : null;
    if (!sb) err('Financements', ligne, 'Code bailleur', 'Valeur obligatoire.');
    else if (!kb) err('Financements', ligne, 'Code bailleur', `Bailleur inconnu : « ${sb} » (voir la feuille « Listes »).`);
    const montants: Record<string, number> = {};
    for (const c of FINANCEMENTS.filter((x) => x.type === 'montant')) {
      const s = texte(v[c.cle]);
      if (!s) { if (c.obligatoire) err('Financements', ligne, c.libelle, 'Valeur obligatoire.'); montants[c.cle] = 0; continue; }
      const n = nombre(v[c.cle]);
      if (n === null || n < 0) err('Financements', ligne, c.libelle, `Montant invalide : « ${s} ».`);
      else montants[c.cle] = Math.round(n * 100) / 100;
    }
    const p = booleen(v.principal);
    if (p === 'invalide') err('Financements', ligne, 'Bailleur principal (Oui/Non)', `Oui ou Non attendu : « ${texte(v.principal)} ».`);
    if (kb) {
      const liste = fins.get(code) ?? [];
      liste.push({
        bailleur_id: ref.bailleurs.get(kb)!.id, principal: p === true,
        montant_engage: montants.montant_engage ?? 0, montant_approuve: montants.montant_approuve ?? 0,
        montant_decaisse: montants.montant_decaisse ?? 0,
      });
      fins.set(code, liste);
      lignesFins.set(code, [...(lignesFins.get(code) ?? []), ligne]);
    }
  }
  // Un seul bailleur sans « principal » renseigné : il est le principal.
  for (const l of fins.values()) if (l.length === 1 && !l[0].principal) l[0].principal = true;

  const provs = new Map<string, { localisation_id: number; part_pct: number }[]>();
  const lignesProvs = new Map<string, number[]>();
  for (const { ligne, v } of lv) {
    const code = texte(v.code_projet).toLowerCase();
    if (!code) { err('Provinces', ligne, 'Code projet', 'Valeur obligatoire.'); continue; }
    if (!parCode.has(code)) { err('Provinces', ligne, 'Code projet', `Code projet absent de la feuille « Projets » : « ${texte(v.code_projet)} ».`); continue; }
    const sp = texte(v.province);
    const kp = sp ? choisir(sp, [...ref.provinces.keys()]) : null;
    if (!sp) err('Provinces', ligne, 'Province', 'Valeur obligatoire.');
    else if (!kp) err('Provinces', ligne, 'Province', `Province inconnue : « ${sp} ».`);
    const part = nombre(v.part_pct);
    if (part === null || part <= 0 || part > 100) err('Provinces', ligne, 'Part (%)', `Part invalide : « ${texte(v.part_pct)} » (entre 0 et 100).`);
    if (kp && part !== null) {
      const liste = provs.get(code) ?? [];
      liste.push({ localisation_id: ref.provinces.get(kp)!, part_pct: part });
      provs.set(code, liste);
      lignesProvs.set(code, [...(lignesProvs.get(code) ?? []), ligne]);
    }
  }

  // --- Contrôles de cohérence (mêmes règles que la déclaration à l'écran)
  const projets: ProjetImporte[] = [];
  const nnoIds = new Set([...ref.bailleurs.values()].filter((b) => b.nno).map((b) => b.id));
  const codesBailleurs = new Map([...ref.bailleurs].map(([code, b]) => [b.id, code]));
  const nomBailleur = (id: number) => codesBailleurs.get(id) ?? String(id);
  for (const [cle, p] of parCode) {
    if (!p.ok) continue;
    const national = p.d.national === true;
    const donnees = {
      ...p.d,
      code_projet: texte(p.v.code_projet),
      financements: fins.get(cle) ?? [],
      localisations: { est_national: national, provinces: national ? [] : (provs.get(cle) ?? []) },
    };
    delete (donnees as Record<string, unknown>).national;
    if (national && provs.has(cle)) {
      err('Provinces', null, 'Province', `Projet « ${donnees.code_projet} » déclaré national : il ne doit avoir aucune province.`);
      continue;
    }
    const parsed = creationSchema.safeParse(donnees);
    if (!parsed.success) {
      for (const i of parsed.error.issues) {
        // Feuille, ligne et colonne exactes : chemin zod [champ] ou [financements, n, champ]
        // ou [localisations, provinces, n, champ].
        const champ = String(i.path[0] ?? '');
        const feuille = champ === 'financements' ? 'Financements' : champ === 'localisations' ? 'Provinces' : 'Projets';
        const rang = i.path.find((x) => typeof x === 'number') as number | undefined;
        const ligne = feuille === 'Projets' ? p.ligne
          : rang === undefined ? null
            : (feuille === 'Financements' ? lignesFins : lignesProvs).get(cle)?.[rang] ?? null;
        const dernier = [...i.path].reverse().find((x) => typeof x === 'string') as string | undefined;
        err(feuille, ligne, LIBELLE_CHAMP[dernier ?? champ] ?? LIBELLE_CHAMP[champ] ?? champ,
          `Projet « ${donnees.code_projet} » : ${messageZod(i)}`);
      }
    }
    // Incohérences (financement, provinces, dates) : signalées aussi quand le format d'un champ
    // est en erreur, pour que toutes les corrections apparaissent en une seule analyse.
    const incoherences = incoherencesProjet(
      (parsed.success ? parsed.data : donnees) as Parameters<typeof incoherencesProjet>[0], nomBailleur,
    );
    for (const x of incoherences) {
      err(x.feuille, x.feuille === 'Projets' ? p.ligne : null, null, `Projet « ${donnees.code_projet} » : ${x.message}`);
    }
    if (!parsed.success || incoherences.length) continue;
    const nno = parsed.data.financements.some((l) => nnoIds.has(l.bailleur_id));
    projets.push({
      ligne: p.ligne, code_projet: parsed.data.code_projet, nom: parsed.data.nom,
      entite_id: p.entite?.id ?? null, entite_nom: p.entite?.nom ?? null,
      donnees: parsed.data, nno_requise: nno,
    });
  }
  const nbNno = projets.filter((p) => p.nno_requise).length;
  if (nbNno) avertissements.push(`${nbNno} projet(s) financé(s) par un bailleur soumis à NNO : la lettre de non-objection devra être demandée au DSO.`);
  return { projets: erreurs.length ? [] : projets, erreurs, avertissements, lignes: vide.lignes };
}

// Messages du validateur (zod 4) en français, avec la limite en cause.
type IssueZod = {
  code: string; message: string; origin?: string; minimum?: number | bigint; maximum?: number | bigint;
  inclusive?: boolean; expected?: string; format?: string;
};
const nb = (x: number | bigint | undefined) => (typeof x === 'bigint' ? x.toString() : String(x ?? ''));
function messageZod(issue: unknown): string {
  const i = issue as IssueZod;
  switch (i.code) {
    case 'too_small':
      if (i.origin === 'string') return `${nb(i.minimum)} caractère(s) au moins.`;
      if (i.origin === 'number' || i.origin === 'int') {
        return i.inclusive === false ? `doit être supérieur à ${nb(i.minimum)}.` : `doit être supérieur ou égal à ${nb(i.minimum)}.`;
      }
      if (i.origin === 'array') return `au moins ${nb(i.minimum)} ligne(s).`;
      return 'valeur trop petite.';
    case 'too_big':
      if (i.origin === 'string') return `${nb(i.maximum)} caractères au plus.`;
      if (i.origin === 'number' || i.origin === 'int') {
        return i.inclusive === false ? `doit être inférieur à ${nb(i.maximum)}.` : `doit être inférieur ou égal à ${nb(i.maximum)}.`;
      }
      if (i.origin === 'array') return `${nb(i.maximum)} lignes au plus.`;
      return 'valeur trop grande.';
    case 'invalid_type':
      if (/received undefined/.test(i.message)) return 'valeur obligatoire manquante.';
      if (i.expected === 'number' || i.expected === 'int') return 'nombre attendu.';
      if (i.expected === 'boolean') return 'Oui ou Non attendu.';
      if (i.expected === 'string') return 'texte attendu.';
      return 'valeur de type invalide.';
    case 'invalid_format':
      if (i.format === 'email') return 'adresse e-mail invalide.';
      if (i.format === 'url') return 'adresse web invalide.';
      if (i.format === 'date' || i.format === 'datetime') return 'date invalide (JJ/MM/AAAA).';
      return 'format invalide.';
    case 'invalid_value': return 'valeur non autorisée : choisissez une valeur de la liste déroulante.';
    default: return 'valeur invalide.';
  }
}

// Version anglaise des messages d'analyse (l'interface est en anglais). Les données
// citées (codes, noms, valeurs saisies) sont reprises telles quelles.
const MESSAGES_EN: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^Fichier illisible.*$/s, () => 'Unreadable file: upload an Excel workbook (.xlsx) based on the template.'],
  [/^Feuille « (.+?) » absente.*$/s, (m) => `Sheet “${tr(m[1], 'en')}” missing: use the downloaded template.`],
  [/^En-tête inattendu \(« (.*?) »\).*$/s, (m) => `Unexpected header (“${m[1]}”): do not change the order or the titles of the columns.`],
  [/^Aucun projet dans la feuille.*$/s, () => 'No project in the “Projects” sheet.'],
  [/^Au plus (\d+) projets par import \(le fichier en contient (\d+)\)\.$/s, (m) => `At most ${m[1]} projects per import (the file contains ${m[2]}).`],
  [/^Fichier trop volumineux \(plus de (\d+) .*$/s, (m) => `File too large (more than ${m[1]} funding and province rows).`],
  [/^Valeur obligatoire pour une reprise.*$/s, () => 'Mandatory for an initial load by the Administrator.'],
  [/^Valeur obligatoire\.$/s, () => 'Mandatory value.'],
  [/^Secteur inconnu : « (.*?) ».*$/s, (m) => `Unknown sector: “${m[1]}” (see the “Lists” sheet).`],
  [/^Valeur inconnue : « (.*?) »\.$/s, (m) => `Unknown value: “${m[1]}”.`],
  [/^Date invalide : « (.*?) ».*$/s, (m) => `Invalid date: “${m[1]}” (DD/MM/YYYY format).`],
  [/^Nombre entier attendu : « (.*?) »\.$/s, (m) => `Whole number expected: “${m[1]}”.`],
  [/^Oui ou Non attendu : « (.*?) »\.$/s, (m) => `Yes or No expected: “${m[1]}”.`],
  [/^Vous ne pouvez importer.*$/s, () => 'You can only import projects for your own entity (leave the column empty).'],
  [/^Entité inconnue ou non validée : « (.*?) »\.$/s, (m) => `Unknown or unvalidated entity: “${m[1]}”.`],
  [/^Code en double dans le fichier \(déjà ligne (\d+)\)\.$/s, (m) => `Duplicate code in the file (already row ${m[1]}).`],
  [/^Le code « (.*?) » existe déjà au registre\.$/s, (m) => `Code “${m[1]}” already exists in the registry.`],
  [/^Code projet absent de la feuille « Projets » : « (.*?) »\.$/s, (m) => `Project code not found in the “Projects” sheet: “${m[1]}”.`],
  [/^Bailleur inconnu : « (.*?) ».*$/s, (m) => `Unknown funder: “${m[1]}” (see the “Lists” sheet).`],
  [/^Montant invalide : « (.*?) »\.$/s, (m) => `Invalid amount: “${m[1]}”.`],
  [/^Province inconnue : « (.*?) »\.$/s, (m) => `Unknown province: “${m[1]}”.`],
  [/^Part invalide : « (.*?) ».*$/s, (m) => `Invalid share: “${m[1]}” (between 0 and 100).`],
  [/^Projet « (.*?) » déclaré national.*$/s, (m) => `Project “${m[1]}” is declared national: it must have no province.`],
  [/^(\d+) projet\(s\) financé\(s\) par un bailleur soumis à NNO.*$/s, (m) => `${m[1]} project(s) funded by a funder subject to NNO: the no-objection letter will have to be requested from the DSO.`],
];
const SOUS_MESSAGES_EN: Record<string, string> = {
  'valeur trop petite.': 'value too small.',
  'valeur trop grande.': 'value too large.',
  'valeur obligatoire manquante.': 'mandatory value missing.',
  'nombre attendu.': 'number expected.',
  'Oui ou Non attendu.': 'Yes or No expected.',
  'texte attendu.': 'text expected.',
  'valeur de type invalide.': 'invalid value type.',
  'adresse e-mail invalide.': 'invalid e-mail address.',
  'adresse web invalide.': 'invalid web address.',
  'date invalide (JJ/MM/AAAA).': 'invalid date (DD/MM/YYYY).',
  'format invalide.': 'invalid format.',
  'valeur non autorisée : choisissez une valeur de la liste déroulante.': 'value not allowed: choose a value from the drop-down list.',
  'valeur invalide.': 'invalid value.',
};
const SOUS_MOTIFS_EN: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^(\d+) caractère\(s\) au moins\.$/, (m) => `at least ${m[1]} character(s).`],
  [/^(\d+) caractères au plus\.$/, (m) => `at most ${m[1]} characters.`],
  [/^doit être supérieur ou égal à (.+)\.$/, (m) => `must be greater than or equal to ${m[1]}.`],
  [/^doit être supérieur à (.+)\.$/, (m) => `must be greater than ${m[1]}.`],
  [/^doit être inférieur ou égal à (.+)\.$/, (m) => `must be less than or equal to ${m[1]}.`],
  [/^doit être inférieur à (.+)\.$/, (m) => `must be less than ${m[1]}.`],
  [/^au moins (\d+) ligne\(s\)\.$/, (m) => `at least ${m[1]} row(s).`],
  [/^(\d+) lignes au plus\.$/, (m) => `at most ${m[1]} rows.`],
  [/^Les parts des provinces doivent totaliser 100 % \(actuellement (.*) %\)\.$/, (m) => `province shares must total 100% (currently ${m[1]}%).`],
  [/^Le bailleur (.+?) figure plusieurs fois dans le financement\.$/, (m) => `funder ${m[1]} appears more than once in the funding.`],
  [/^Bailleur (.+?) : les montants doivent vérifier décaissé ≤ approuvé ≤ engagé\.$/, (m) => `funder ${m[1]}: amounts must satisfy disbursed ≤ approved ≤ committed.`],
];

function traduireSousMessage(fr: string): string {
  if (SOUS_MESSAGES_EN[fr]) return SOUS_MESSAGES_EN[fr];
  for (const [motif, rendu] of SOUS_MOTIFS_EN) {
    const m = fr.match(motif);
    if (m) return rendu(m);
  }
  return tr(fr, 'en');
}

function traduireMessage(fr: string): string {
  const projet = /^Projet « (.*?) » : (.*)$/s.exec(fr);
  if (projet) return `Project “${projet[1]}”: ${traduireSousMessage(projet[2])}`;
  for (const [motif, rendu] of MESSAGES_EN) {
    const m = fr.match(motif);
    if (m) return rendu(m);
  }
  return fr;
}

function traduireAnalyse(a: Analyse): Analyse {
  return {
    ...a,
    erreurs: a.erreurs.map((e) => ({
      ...e,
      feuille: tr(e.feuille, 'en'),
      colonne: e.colonne ? tr(e.colonne, 'en') : null,
      message: traduireMessage(e.message),
    })),
    avertissements: a.avertissements.map(traduireMessage),
  };
}
