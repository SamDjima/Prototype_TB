// Jauge visuelle de progression avec pourcentage (briefing Mod 5/17).
// Taux = montant décaissé / montant approuvé × 100, calculé par l'appelant.
export function Jauge({ pct, large }: { pct: number; large?: boolean }) {
  const p = Math.max(0, Math.min(100, Math.round(pct)));
  const couleur = p >= 75 ? '#1E8449' : p >= 40 ? '#D4AC0D' : '#CA6F1E';
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: large ? 160 : 110 }}>
      <div style={{ flex: 1, height: 8, borderRadius: 6, background: '#eee', overflow: 'hidden' }}>
        <div style={{ width: `${p}%`, height: '100%', background: couleur }} />
      </div>
      <span style={{ fontSize: 11, fontWeight: 600, color: '#555', minWidth: 32, textAlign: 'right' }}>{p}%</span>
    </div>
  );
}

// Taux de décaissement (décaissé / approuvé). Renvoie 0 si l'approuvé est nul.
export function tauxDecaissement(decaisse: number | string, approuve: number | string): number {
  const d = Number(decaisse) || 0;
  const a = Number(approuve) || 0;
  return a > 0 ? (d / a) * 100 : 0;
}
