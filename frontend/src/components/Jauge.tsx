// Jauge visuelle de progression avec pourcentage (briefing Mod 5/17).
// Taux = montant décaissé / montant approuvé × 100, calculé par l'appelant.
export function Jauge({ pct, large }: { pct: number; large?: boolean }) {
  const p = Math.max(0, Math.min(100, Math.round(pct)));
  const couleur = p >= 75 ? '#067647' : p >= 40 ? '#D97706' : '#EA580C';

  // Version compacte (tableaux) : pourcentage centré DANS la barre, pour libérer
  // la largeur de colonne (la colonne Actions reste visible sans défilement).
  if (!large) {
    return (
      <div role="img" aria-label={`${p} % décaissé`}
        style={{ position: 'relative', width: 76, height: 18, borderRadius: 999, background: '#EEF2F1', overflow: 'hidden' }}>
        <div style={{ width: `${p}%`, height: '100%', background: couleur, opacity: 0.22, transition: 'width 0.3s ease' }} />
        <div style={{ position: 'absolute', left: 0, bottom: 0, height: 3, width: `${p}%`, background: couleur }} />
        <span style={{
          position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: 10.5, fontWeight: 800, color: couleur, fontVariantNumeric: 'tabular-nums',
        }}>{p} %</span>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 160 }}>
      <div style={{ flex: 1, height: 6, borderRadius: 999, background: '#E2E8F0', overflow: 'hidden' }}>
        <div style={{ width: `${p}%`, height: '100%', background: couleur, borderRadius: 999, transition: 'width 0.3s ease' }} />
      </div>
      <span style={{ fontSize: 11, fontWeight: 700, color: couleur, minWidth: 32, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
        {p}%
      </span>
    </div>
  );
}

// Taux de décaissement (décaissé / approuvé). Renvoie 0 si l'approuvé est nul.
export function tauxDecaissement(decaisse: number | string, approuve: number | string): number {
  const d = Number(decaisse) || 0;
  const a = Number(approuve) || 0;
  return a > 0 ? (d / a) * 100 : 0;
}
