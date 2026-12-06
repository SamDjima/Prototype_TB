// =============================================================================
// Thème commun de l'interface (direction artistique de l'accueil, décembre 2026).
// Les pages composent leurs styles à partir de ces fragments : une seule source
// pour les cartes, tableaux, champs, boutons, onglets et bandeaux.
// =============================================================================
import type { CSSProperties } from 'react';

export const C = {
  encre: '#101828',
  texte: '#344054',
  doux: '#667085',
  pale: '#98A2B3',
  bord: '#E6ECEA',
  bordChamp: '#D5DEDB',
  ligne: '#F0F3F2',
  fond: '#F3F6F5',
  surface: '#FFFFFF',
  surfaceDouce: '#F9FBFA',
  sarcelle: '#0E7490',
  sarcelleFonce: '#155E75',
  sarcelleClair: '#DFF6FB',
  vert: '#079455',
  vertClair: '#DCFAE6',
  menthe: '#34D399',
  ambre: '#B54708',
  ambreClair: '#FEF0C7',
  rouge: '#D92D20',
  rougeFonce: '#B42318',
  rougeClair: '#FEF3F2',
  violet: '#6D28D9',
  violetClair: '#EDE5FE',
  nuit: '#0A2A2F',
} as const;

const bouton: CSSProperties = {
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6,
  padding: '9px 16px', borderRadius: 999, fontSize: 12.5, fontWeight: 700,
  cursor: 'pointer', fontFamily: 'inherit', lineHeight: 1.2, whiteSpace: 'nowrap',
};

export const ui = {
  // Cartes
  carte: {
    background: C.surface, border: `1px solid ${C.bord}`, borderRadius: 20, padding: '20px 22px',
    boxShadow: '0 1px 2px rgba(16,24,40,.03), 0 8px 24px rgba(16,24,40,.03)',
  } as CSSProperties,
  carteTitre: { fontSize: 15, fontWeight: 800, color: C.encre, letterSpacing: '-.1px' } as CSSProperties,
  sousCarte: { background: C.surfaceDouce, border: `1px solid ${C.ligne}`, borderRadius: 16, padding: '14px 16px' } as CSSProperties,
  sectionTitre: {
    fontSize: 13, fontWeight: 800, color: C.encre, margin: '18px 0 10px', display: 'flex', alignItems: 'center', gap: 8,
  } as CSSProperties,

  // Tableaux
  table: { width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: 12.5 } as CSSProperties,
  th: {
    padding: '11px 12px', textAlign: 'left', fontWeight: 700, color: C.doux, background: C.surfaceDouce,
    fontSize: 11, textTransform: 'uppercase', letterSpacing: '.4px', borderBottom: `1px solid ${C.ligne}`, whiteSpace: 'nowrap',
  } as CSSProperties,
  td: { padding: '11px 12px', borderBottom: `1px solid ${C.ligne}`, color: C.texte, verticalAlign: 'middle' } as CSSProperties,

  // Champs
  label: { display: 'block', fontSize: 12, fontWeight: 600, color: '#475467', marginBottom: 5 } as CSSProperties,
  input: {
    padding: '9px 12px', borderRadius: 12, border: `1px solid ${C.bordChamp}`, background: C.surface,
    color: C.encre, fontSize: 13, fontFamily: 'inherit', width: '100%',
  } as CSSProperties,
  filtre: {
    height: 38, padding: '0 14px', borderRadius: 999, border: `1px solid ${C.bord}`, background: C.surface,
    color: C.encre, fontSize: 12.5, fontWeight: 600, fontFamily: 'inherit', boxShadow: '0 1px 2px rgba(16,24,40,.04)',
  } as CSSProperties,

  // Boutons
  btnPrimaire: { ...bouton, background: C.sarcelle, border: `1px solid ${C.sarcelle}`, color: '#fff' } as CSSProperties,
  btnSucces: { ...bouton, background: C.vert, border: `1px solid ${C.vert}`, color: '#fff' } as CSSProperties,
  btnDanger: { ...bouton, background: C.rouge, border: `1px solid ${C.rouge}`, color: '#fff' } as CSSProperties,
  btn: { ...bouton, background: C.surface, border: `1px solid ${C.bord}`, color: C.texte } as CSSProperties,
  btnMini: { ...bouton, padding: '5px 11px', fontSize: 11.5, background: C.surface, border: `1px solid ${C.bord}`, color: C.texte } as CSSProperties,
  btnMiniDanger: { ...bouton, padding: '5px 11px', fontSize: 11.5, background: C.rougeClair, border: '1px solid #FECDCA', color: C.rougeFonce } as CSSProperties,
  lien: { background: 'none', border: 'none', padding: 0, color: C.sarcelle, fontWeight: 700, cursor: 'pointer', fontSize: 12.5, fontFamily: 'inherit', textDecoration: 'none' } as CSSProperties,

  // Onglets (pilules)
  onglets: { display: 'flex', gap: 6, flexWrap: 'wrap' } as CSSProperties,
  onglet: {
    ...bouton, padding: '8px 16px', fontWeight: 600, background: C.surface, border: `1px solid ${C.bord}`, color: '#475467',
  } as CSSProperties,
  ongletActif: { background: C.nuit, color: '#fff', fontWeight: 700, border: `1px solid ${C.nuit}`, boxShadow: '0 4px 12px rgba(10,42,47,.18)' } as CSSProperties,
  compteur: { fontSize: 11, fontWeight: 700, background: 'rgba(16,24,40,.06)', borderRadius: 999, padding: '1px 8px', marginLeft: 4 } as CSSProperties,

  // Indicateurs
  kpi: { background: C.surface, border: `1px solid ${C.bord}`, borderRadius: 18, padding: '14px 16px' } as CSSProperties,
  kpiValeur: { fontSize: 24, fontWeight: 800, color: C.encre, letterSpacing: '-.4px', fontVariantNumeric: 'tabular-nums' } as CSSProperties,
  kpiLibelle: { fontSize: 12, color: C.doux, marginTop: 2 } as CSSProperties,

  // Bandeaux
  erreur: { display: 'flex', gap: 8, alignItems: 'center', padding: '11px 14px', borderRadius: 14, background: C.rougeClair, border: '1px solid #FECDCA', color: C.rougeFonce, fontSize: 12.5 } as CSSProperties,
  succes: { display: 'flex', gap: 8, alignItems: 'center', padding: '11px 14px', borderRadius: 14, background: '#ECFDF3', border: '1px solid #A6F4C5', color: '#067647', fontSize: 12.5 } as CSSProperties,
  info: { display: 'flex', gap: 8, alignItems: 'flex-start', padding: '11px 14px', borderRadius: 14, background: '#EFF8FF', border: '1px solid #B2DDFF', color: '#175CD3', fontSize: 12.5 } as CSSProperties,
  alerte: { display: 'flex', gap: 8, alignItems: 'flex-start', padding: '11px 14px', borderRadius: 14, background: '#FFFAEB', border: '1px solid #FEDF89', color: C.ambre, fontSize: 12.5 } as CSSProperties,

  // Divers
  petit: { fontSize: 11.5, color: C.doux } as CSSProperties,
  code: {
    fontSize: 11, fontWeight: 700, color: C.sarcelle, background: '#ECFDFF', borderRadius: 6, padding: '2px 7px',
    whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums',
  } as CSSProperties,
  pastille: { display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 700, borderRadius: 999, padding: '2px 9px' } as CSSProperties,
};
