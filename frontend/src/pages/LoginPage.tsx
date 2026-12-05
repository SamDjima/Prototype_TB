import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';

const COMPTES_DEMO = [
  { email: 'admin@agadev.ga', libelle: 'Super Admin' },
  { email: 'dg@agadev.ga', libelle: 'Directeur Général' },
  { email: 'dso@agadev.ga', libelle: 'DSO / Cellule AGADEV' },
  { email: 'pointfocal@environnement.ga', libelle: 'Point focal' },
  { email: 'referent@fao.org', libelle: 'Référent projet (FAO)' },
  { email: 'suivi@agriculture.ga', libelle: 'Référent projet (Agriculture)' },
  { email: 'bailleur@gcfund.org', libelle: 'Bailleur (GCF)' },
];

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [motDePasse, setMotDePasse] = useState('Agadev2026!');
  const [erreur, setErreur] = useState<string | null>(null);
  const [chargement, setChargement] = useState(false);
  const [infoMdp, setInfoMdp] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErreur(null);
    setChargement(true);
    try {
      await login(email, motDePasse);
      navigate('/');
    } catch {
      setErreur('Identifiants invalides.');
    } finally {
      setChargement(false);
    }
  }

  return (
    <div style={S.page}>
      <div style={S.card}>
        <div style={S.brand}>
          <div style={S.logo}>AG</div>
          <div>
            <div style={S.title}>Financement climatique</div>
            <div style={S.sub}>AGADEV · Autorité Nationale Désignée · Gabon</div>
          </div>
        </div>

        <form onSubmit={handleSubmit} style={{ marginTop: 20 }}>
          <label style={S.label}>Email</label>
          <input
            style={S.input}
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="prenom@institution.ga"
            required
          />
          <label style={S.label}>Mot de passe</label>
          <input
            style={S.input}
            type="password"
            value={motDePasse}
            onChange={(e) => setMotDePasse(e.target.value)}
            required
          />
          <div style={{ textAlign: 'right', marginTop: 6 }}>
            <button type="button" style={S.lienMdp} onClick={() => setInfoMdp((v) => !v)}>
              Mot de passe oublié ?
            </button>
          </div>
          {infoMdp && (
            <div style={S.infoMdp}>
              La réinitialisation du mot de passe sera disponible prochainement. En attendant,
              contactez l'administrateur AGADEV pour réinitialiser votre accès.
            </div>
          )}
          {erreur && <div style={S.error}>{erreur}</div>}
          <button style={S.button} type="submit" disabled={chargement}>
            {chargement ? 'Connexion…' : 'Se connecter'}
          </button>
        </form>

        <div style={S.demoBox}>
          <div style={S.demoTitle}>Comptes de démonstration (mot de passe : Agadev2026!)</div>
          <div style={S.demoGrid}>
            {COMPTES_DEMO.map((c) => (
              <button
                key={c.email}
                type="button"
                style={S.demoBtn}
                onClick={() => setEmail(c.email)}
                title={c.email}
              >
                {c.libelle}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

const S: Record<string, React.CSSProperties> = {
  page: {
    minHeight: '100vh',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: 'radial-gradient(ellipse at top, #1E8449 0%, #1A5276 45%, #0B2B3E 100%)',
    padding: '1.5rem',
  },
  card: {
    background: '#FFFFFF',
    borderRadius: 16,
    padding: '2.25rem',
    width: '100%',
    maxWidth: 440,
    boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.35)',
    border: '1px solid rgba(255,255,255,0.2)',
  },
  brand: { display: 'flex', alignItems: 'center', gap: 14 },
  logo: {
    width: 48,
    height: 48,
    borderRadius: 10,
    background: 'linear-gradient(135deg, #1E8449 0%, #1A5276 100%)',
    color: '#fff',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontWeight: 800,
    fontSize: 16,
    boxShadow: '0 4px 10px rgba(0,0,0,0.15)',
    border: '1px solid rgba(255,255,255,0.3)',
  },
  title: { fontSize: 18, fontWeight: 800, color: '#0F172A', letterSpacing: '-0.2px' },
  sub: { fontSize: 11, color: '#64748B', marginTop: 2, fontWeight: 500 },
  label: { display: 'block', fontSize: 12, color: '#334155', fontWeight: 600, margin: '14px 0 5px' },
  lienMdp: { background: 'transparent', border: 'none', color: '#0369A1', fontSize: 12, cursor: 'pointer', padding: 0, textDecoration: 'underline', fontFamily: 'inherit', fontWeight: 500 },
  infoMdp: { marginTop: 10, padding: '10px 12px', background: '#F0F9FF', border: '1px solid #BAE6FD', color: '#0369A1', borderRadius: 8, fontSize: 12, lineHeight: 1.45 },
  input: {
    width: '100%',
    padding: '10px 12px',
    borderRadius: 8,
    border: '1px solid #CBD5E1',
    background: '#FFFFFF',
    color: '#0F172A',
    fontSize: 14,
    transition: 'border-color 0.15s ease',
  },
  error: {
    marginTop: 14,
    padding: '10px 12px',
    background: '#FEF2F2',
    border: '1px solid #FECACA',
    color: '#991B1B',
    borderRadius: 8,
    fontSize: 13,
    fontWeight: 500,
  },
  button: {
    width: '100%',
    marginTop: 20,
    padding: '11px',
    borderRadius: 8,
    border: 'none',
    background: 'linear-gradient(135deg, #1A5276 0%, #154360 100%)',
    color: '#fff',
    fontSize: 14,
    fontWeight: 700,
    cursor: 'pointer',
    boxShadow: '0 2px 6px rgba(26,82,118,0.25)',
  },
  demoBox: { marginTop: 24, paddingTop: 16, borderTop: '1px solid #E2E8F0' },
  demoTitle: { fontSize: 11, color: '#64748B', marginBottom: 10, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.3px' },
  demoGrid: { display: 'flex', flexWrap: 'wrap', gap: 6 },
  demoBtn: {
    fontSize: 11,
    fontWeight: 600,
    padding: '5px 11px',
    borderRadius: 20,
    border: '1px solid #E2E8F0',
    background: '#F8FAFC',
    color: '#334155',
    cursor: 'pointer',
    transition: 'all 0.15s ease',
  },
};
