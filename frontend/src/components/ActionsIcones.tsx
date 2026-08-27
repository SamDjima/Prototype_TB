// Deux icônes d'action standard (briefing Mod 6/16/21), utilisées dans le Registre,
// la file d'attente DSO et le module Entités :
//   👁️  Œil    → vue lecture (fiche + actions disponibles en bas selon profil)
//   ✏️  Crayon → accès aux actions de modification / validation / suivi
// Les deux ouvrent la même fiche ; le crayon n'est affiché que si l'utilisateur
// dispose d'au moins une action de modification (prop `peutModifier`).
export function ActionsIcones({
  onVoir,
  onModifier,
  peutModifier = true,
  titreVoir = 'Voir la fiche',
  titreModifier = 'Modifier / valider',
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
        👁️
      </button>
      {peutModifier && onModifier && (
        <button type="button" style={{ ...S.icone, ...S.modif }} onClick={onModifier} title={titreModifier} aria-label={titreModifier}>
          ✏️
        </button>
      )}
    </div>
  );
}

const S: Record<string, React.CSSProperties> = {
  icone: {
    width: 28, height: 28, borderRadius: 6, border: '1px solid #CBD5E1',
    background: '#FFFFFF', cursor: 'pointer', fontSize: 13, lineHeight: 1, padding: 0,
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
    transition: 'all 0.15s ease',
  },
  modif: { borderColor: '#BAE6FD', background: '#F0F9FF', color: '#0369A1' },
};
