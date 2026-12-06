import { Icone } from './Icones';
import { t } from '../i18n';
// Deux icônes d'action standard (briefing Mod 6/16/21), utilisées dans le Registre,
// la file d'attente DSO et le module Entités :
//   Œil    → vue lecture (fiche + actions disponibles en bas selon profil)
//   Crayon → accès aux actions de modification / validation / suivi
// Les deux ouvrent la même fiche ; le crayon n'est affiché que si l'utilisateur
// dispose d'au moins une action de modification (prop `peutModifier`).
export function ActionsIcones({
  onVoir,
  onModifier,
  peutModifier = true,
  titreVoir = t('Voir la fiche'),
  titreModifier = t('Modifier / valider'),
}: {
  onVoir: () => void;
  onModifier?: () => void;
  peutModifier?: boolean;
  titreVoir?: string;
  titreModifier?: string;
}) {
  return (
    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
      <button type="button" style={S.icone} onClick={onVoir} title={titreVoir} aria-label={titreVoir}>
        <Icone nom="oeil" taille={15} />
      </button>
      {peutModifier && onModifier && (
        <button type="button" style={{ ...S.icone, ...S.modif }} onClick={onModifier} title={titreModifier} aria-label={titreModifier}>
          <Icone nom="crayon" taille={14} />
        </button>
      )}
    </div>
  );
}

const S: Record<string, React.CSSProperties> = {
  icone: {
    width: 30, height: 30, borderRadius: 10, border: '1px solid #E6ECEA', color: '#475467',
    background: '#FFFFFF', cursor: 'pointer', lineHeight: 1, padding: 0,
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
  },
  modif: { borderColor: '#B9E6F2', background: '#ECFDFF', color: '#0E7490' },
};
