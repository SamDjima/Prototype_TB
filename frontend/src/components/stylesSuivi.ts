import type { CSSProperties } from 'react';
import { C, ui } from '../styles/theme';
import { locale } from '../i18n';

// Styles communs aux écrans de mises à jour (liste, formulaire, détail).
export const S: Record<string, CSSProperties> = {
  notice: { ...ui.alerte, display: 'block', marginBottom: '.85rem', lineHeight: 1.55 },
  info: { ...ui.info, display: 'block', marginBottom: '.85rem', lineHeight: 1.55 },
  card: { ...ui.carte, overflowX: 'auto' },
  cardTitle: { ...ui.carteTitre, marginBottom: 14 },
  head: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 14 },
  filtres: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 14 },
  fSelect: ui.filtre,
  onglet: ui.onglet,
  ongletActif: ui.ongletActif,
  secTitle: { fontSize: 13, fontWeight: 800, color: C.encre, margin: '20px 0 4px', paddingBottom: 6, borderBottom: `1px solid ${C.ligne}` },
  secAide: { fontSize: 11.5, color: C.doux, marginBottom: 10 },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 },
  label: { fontSize: 12, color: '#475467', fontWeight: 600 },
  actuel: { fontSize: 11, color: C.doux },
  input: ui.input,
  inputModifie: { borderColor: C.sarcelle, background: '#F0FBFD' },
  table: ui.table,
  th: ui.th,
  td: ui.td,
  btn: ui.btn,
  primary: ui.btnPrimaire,
  valider: ui.btnSucces,
  danger: ui.btnDanger,
  rejet: { ...ui.erreur, display: 'block', marginTop: 10 },
  pastille: { ...ui.pastille, fontSize: 10.5, padding: '1px 8px', marginLeft: 6 },
  lien: { ...ui.lien, textAlign: 'left' },
};

export const PASTILLE_VALIDATION: CSSProperties = { ...S.pastille, background: '#FEF3C7', color: '#92400E' };
export const PASTILLE_LIBRE: CSSProperties = { ...S.pastille, background: '#ECFDF5', color: '#047857' };

export const fmtNombre = (v: unknown): string =>
  v === null || v === undefined || v === '' ? '—' : Number(v).toLocaleString(locale());
export const fmtDate = (v: unknown): string =>
  v ? new Date(String(v)).toLocaleDateString(locale()) : '—';
