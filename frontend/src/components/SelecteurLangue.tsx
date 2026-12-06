// Sélecteur de langue FR / EN (lot D) : portail de connexion (fond clair) et barre
// latérale (fond sombre). Changer de langue recharge la page (voir i18n/index.ts).
import type { CSSProperties } from 'react';
import { changerLangue, langueCourante, t, type Langue } from '../i18n';
import { Icone } from './Icones';

const LANGUES: { code: Langue; court: string; nom: string }[] = [
  { code: 'fr', court: 'FR', nom: 'Français' },
  { code: 'en', court: 'EN', nom: 'English' },
];

export function SelecteurLangue({ sombre = false, compact = false }: { sombre?: boolean; compact?: boolean }) {
  const courante = langueCourante();
  if (compact) {
    // Barre latérale repliée : un seul bouton qui bascule vers l'autre langue.
    const autre = LANGUES.find((l) => l.code !== courante)!;
    return (
      <button type="button" style={{ ...S.compact, ...(sombre ? S.compactSombre : null) }}
        onClick={() => changerLangue(autre.code)} title={autre.nom} aria-label={t('Langue : {nom}', { nom: autre.nom })} lang={autre.code}>
        {autre.court}
      </button>
    );
  }
  return (
    <div role="group" aria-label={t('Langue de l’interface')} style={{ ...S.groupe, ...(sombre ? S.groupeSombre : null) }}>
      <Icone nom="globe" taille={14} />
      {LANGUES.map((l) => {
        const actif = l.code === courante;
        return (
          <button key={l.code} type="button" lang={l.code} title={l.nom} aria-pressed={actif}
            onClick={() => changerLangue(l.code)}
            style={{ ...S.bouton, ...(sombre ? S.boutonSombre : null), ...(actif ? (sombre ? S.actifSombre : S.actif) : null) }}>
            {l.court}
          </button>
        );
      })}
    </div>
  );
}

const S: Record<string, CSSProperties> = {
  groupe: {
    display: 'inline-flex', alignItems: 'center', gap: 2, height: 32, padding: '0 4px 0 10px', borderRadius: 999,
    background: '#fff', border: '1px solid #E6ECEA', color: '#344054', boxShadow: '0 1px 2px rgba(16,24,40,.05)',
  },
  groupeSombre: { background: 'rgba(255,255,255,.06)', border: '1px solid rgba(255,255,255,.12)', color: 'rgba(255,255,255,.7)', boxShadow: 'none' },
  bouton: {
    border: 'none', background: 'transparent', color: 'inherit', fontFamily: 'inherit', fontSize: 12, fontWeight: 700,
    padding: '4px 9px', borderRadius: 999, cursor: 'pointer', lineHeight: 1.2,
  },
  boutonSombre: { color: 'rgba(255,255,255,.75)' },
  actif: { background: '#0A2A2F', color: '#fff' },
  actifSombre: { background: '#34D399', color: '#0A2A2F' },
  compact: {
    width: 36, height: 30, borderRadius: 10, border: '1px solid #E6ECEA', background: '#fff', color: '#344054',
    fontFamily: 'inherit', fontSize: 11.5, fontWeight: 800, cursor: 'pointer',
  },
  compactSombre: { background: 'rgba(255,255,255,.06)', border: '1px solid rgba(255,255,255,.12)', color: '#fff' },
};
