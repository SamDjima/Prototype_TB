// QR code de vérification imprimé sur la lettre de NNO (lot F, décision MOA du 06/12/2026).
// Rendu SVG maison pour un aspect soigné : modules arrondis, repères d'angle en anneaux,
// logo AND au centre (correction d'erreur « H » : jusqu'à 30 % du code peut être masqué).
// Couleur très sombre sur fond blanc pour rester lisible à l'impression et au scanner.
import { useMemo } from 'react';
import QRCode from 'qrcode';
import logo from '../assets/logo-agadev.png';

const ENCRE = '#0A2A2F';
const ACCENT = '#155E75';   // sarcelle foncée : contraste suffisant pour les lecteurs

export function QrVerification({ url, taille = 112 }: { url: string; taille?: number }) {
  // Lien encodé en MAJUSCULES : mode alphanumérique du QR, nettement plus compact (modules
  // plus gros à l'impression). Le schéma, le domaine, la route et le code (hexadécimal,
  // remis en minuscules par le serveur) ne tiennent pas compte de la casse.
  const qr = useMemo(() => QRCode.create(url.toUpperCase(), { errorCorrectionLevel: 'H' }), [url]);
  const n = qr.modules.size;
  const marge = 3;   // zone de silence blanche (la norme en recommande 4 ; le cadre blanc complète)
  const total = n + marge * 2;
  // Zone centrale réservée au logo (~22 % du côté), arrondie à un nombre impair de modules.
  const logoModules = Math.max(5, Math.round(n * 0.22) | 1);
  const debutLogo = (n - logoModules) / 2;

  const estRepere = (r: number, c: number) =>
    (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);
  const dansLogo = (r: number, c: number) =>
    r >= debutLogo - 0.5 && r < debutLogo + logoModules + 0.5 && c >= debutLogo - 0.5 && c < debutLogo + logoModules + 0.5;

  const points: React.ReactElement[] = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!qr.modules.get(r, c) || estRepere(r, c) || dansLogo(r, c)) continue;
      points.push(<circle key={`${r}-${c}`} cx={c + marge + 0.5} cy={r + marge + 0.5} r={0.43} fill={ENCRE} />);
    }
  }
  // Repères d'angle : anneau arrondi + pastille centrale.
  const repere = (r: number, c: number) => (
    <g key={`rep-${r}-${c}`}>
      <rect x={c + marge + 0.5} y={r + marge + 0.5} width={6} height={6} rx={1.3} fill="none" stroke={ENCRE} strokeWidth={1} />
      <rect x={c + marge + 2} y={r + marge + 2} width={3} height={3} rx={0.6} fill={ACCENT} />
    </g>
  );
  const logoX = debutLogo + marge;

  return (
    <svg viewBox={`0 0 ${total} ${total}`} width={taille} height={taille} role="img"
      aria-label="QR code de vérification" style={{ display: 'block', flexShrink: 0 }} shapeRendering="geometricPrecision">
      <rect width={total} height={total} rx={2} fill="#fff" />
      {points}
      {repere(0, 0)}
      {repere(0, n - 7)}
      {repere(n - 7, 0)}
      <rect x={logoX - 0.3} y={logoX - 0.3} width={logoModules + 0.6} height={logoModules + 0.6} rx={1.6} fill="#fff" stroke={ACCENT} strokeWidth={0.25} />
      <image href={logo} x={logoX + 0.5} y={logoX + 0.5} width={logoModules - 1} height={logoModules - 1} preserveAspectRatio="xMidYMid meet" />
    </svg>
  );
}
