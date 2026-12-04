import type { CSSProperties } from 'react';

// Styles communs aux écrans de mises à jour (liste, formulaire, détail).
export const S: Record<string, CSSProperties> = {
  notice: { background: '#FEF3C7', border: '1px solid #FDE68A', color: '#92400E', borderRadius: 10, padding: '12px 16px', fontSize: 12, marginBottom: '.85rem', lineHeight: 1.5 },
  info: { background: '#EFF6FF', border: '1px solid #BFDBFE', color: '#1E3A8A', borderRadius: 10, padding: '10px 14px', fontSize: 12, marginBottom: '.85rem', lineHeight: 1.5 },
  card: { background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 10, padding: '1.25rem', marginBottom: '.85rem', overflowX: 'auto', boxShadow: '0 1px 3px rgba(0,0,0,0.02)' },
  cardTitle: { fontSize: 13, fontWeight: 700, color: '#0F172A', marginBottom: 12 },
  head: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 12 },
  filtres: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 },
  fSelect: { padding: '7px 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, fontFamily: 'inherit', background: '#FFFFFF', color: '#0F172A' },
  onglet: { padding: '7px 14px', borderRadius: 16, border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#475569', fontSize: 12, fontWeight: 600, cursor: 'pointer' },
  ongletActif: { background: '#1A5276', color: '#FFFFFF', borderColor: '#1A5276' },
  secTitle: { fontSize: 12, fontWeight: 700, color: '#0F172A', margin: '16px 0 4px', paddingBottom: 5, borderBottom: '1px solid #E2E8F0' },
  secAide: { fontSize: 11, color: '#64748B', marginBottom: 10 },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 },
  label: { fontSize: 11, color: '#475569', fontWeight: 600 },
  actuel: { fontSize: 10, color: '#64748B' },
  input: { padding: '7px 10px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#0F172A', fontSize: 12, fontFamily: 'inherit', width: '100%', boxSizing: 'border-box' },
  inputModifie: { borderColor: '#1A5276', background: '#F0F7FF' },
  table: { width: '100%', borderCollapse: 'collapse', fontSize: 12 },
  th: { padding: '10px', textAlign: 'left', fontWeight: 600, color: '#475569', borderBottom: '1px solid #E2E8F0', background: '#F8FAFC', fontSize: 11, whiteSpace: 'nowrap', textTransform: 'uppercase', letterSpacing: '0.3px' },
  td: { padding: '10px', borderBottom: '1px solid #F1F5F9', verticalAlign: 'middle', color: '#0F172A' },
  btn: { padding: '8px 16px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#0F172A', fontSize: 12, fontWeight: 600, cursor: 'pointer' },
  primary: { padding: '8px 16px', borderRadius: 6, border: 'none', background: '#1A5276', color: '#FFFFFF', fontSize: 12, fontWeight: 600, cursor: 'pointer' },
  valider: { padding: '8px 16px', borderRadius: 6, border: 'none', background: '#1E8449', color: '#FFFFFF', fontSize: 12, fontWeight: 600, cursor: 'pointer' },
  danger: { padding: '8px 16px', borderRadius: 6, border: 'none', background: '#922B21', color: '#FFFFFF', fontSize: 12, fontWeight: 600, cursor: 'pointer' },
  rejet: { marginTop: 10, padding: '10px 12px', background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', borderRadius: 8, fontSize: 12 },
  pastille: { fontSize: 10, padding: '1px 6px', borderRadius: 4, fontWeight: 700, marginLeft: 6, whiteSpace: 'nowrap' },
  lien: { background: 'none', border: 'none', color: '#1A5276', cursor: 'pointer', fontWeight: 600, padding: 0, fontSize: 12, textAlign: 'left' },
};

export const PASTILLE_VALIDATION: CSSProperties = { ...S.pastille, background: '#FEF3C7', color: '#92400E' };
export const PASTILLE_LIBRE: CSSProperties = { ...S.pastille, background: '#ECFDF5', color: '#047857' };

export const fmtNombre = (v: unknown): string =>
  v === null || v === undefined || v === '' ? '—' : Number(v).toLocaleString('fr-FR');
export const fmtDate = (v: unknown): string =>
  v ? new Date(String(v)).toLocaleDateString('fr-FR') : '—';
