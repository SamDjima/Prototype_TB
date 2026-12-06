// Logo d'une entité : image téléversée si elle existe, sinon logo fictif généré
// (sigle sur pastille colorée + motif), stable pour un même nom. Les logos fictifs
// ne reproduisent aucun logo réel : ils servent uniquement à repérer l'entité d'un coup d'œil.
import { API_ORIGINE } from '../api/entites';

const PALETTES: [string, string][] = [
  ['#0E7490', '#22D3EE'], ['#047857', '#34D399'], ['#6D28D9', '#A78BFA'], ['#B45309', '#FBBF24'],
  ['#BE123C', '#FB7185'], ['#1D4ED8', '#60A5FA'], ['#0F766E', '#5EEAD4'], ['#4D7C0F', '#A3E635'],
];
const MOTS_VIDES = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'et', 'pour', 'd', 'l', 'au', 'aux', 'en']);

function hachage(t: string): number {
  let h = 0;
  for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) >>> 0;
  return h;
}

// Sigle : contenu entre parenthèses (« ANPN »), sinon premier mot en capitales (« FAO »),
// sinon initiales des mots significatifs (« Banque Mondiale » → « BM »).
function sigleEntite(nom: string): string {
  const par = nom.match(/\(([^)]+)\)/);
  if (par) return par[1].slice(0, 5);
  const premier = nom.split(/\s+/)[0];
  if (premier.length >= 2 && premier === premier.toUpperCase() && /[A-Z]/.test(premier)) return premier.slice(0, 5);
  const mots = nom.normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[\s'’-]+/)
    .filter((m) => m && !MOTS_VIDES.has(m.toLowerCase()));
  return mots.slice(0, 3).map((m) => m[0].toUpperCase()).join('');
}

export function LogoEntite({ nom, logoUrl, taille = 34 }: { nom: string; logoUrl?: string | null; taille?: number }) {
  if (logoUrl) {
    return (
      <span style={{ width: taille, height: taille, borderRadius: 10, background: '#fff', border: '1px solid #E6ECEA', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
        <img src={`${API_ORIGINE}${logoUrl}`} alt="" style={{ width: taille - 8, height: taille - 8, objectFit: 'contain' }} />
      </span>
    );
  }
  const h = hachage(nom);
  const [fonce, clair] = PALETTES[h % PALETTES.length];
  const sigle = sigleEntite(nom);
  const motif = h % 3;
  const id = `le-${h.toString(36)}`;
  return (
    <svg width={taille} height={taille} viewBox="0 0 40 40" aria-hidden="true" style={{ flexShrink: 0, display: 'block' }}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={fonce} /><stop offset="1" stopColor={clair} />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="11" fill={`url(#${id})`} />
      {motif === 0 && <circle cx="34" cy="6" r="12" fill="#fff" opacity=".14" />}
      {motif === 1 && <path d="M0 30c10-6 22-6 40 2v8H0Z" fill="#fff" opacity=".16" />}
      {motif === 2 && <path d="M28 2c8 2 12 8 10 16-7-1-11-7-10-16Z" fill="#fff" opacity=".2" />}
      <text x="20" y="21" textAnchor="middle" dominantBaseline="middle" fill="#fff"
        fontFamily="inherit" fontWeight="800" fontSize={sigle.length > 3 ? 9.5 : sigle.length === 3 ? 12 : 14} letterSpacing=".3">
        {sigle}
      </text>
    </svg>
  );
}
