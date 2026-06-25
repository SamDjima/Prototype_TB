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
  { email: 'bailleur@gcfund.org', libelle: 'Bailleur (FVC)' },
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
    background: 'linear-gradient(135deg,#1A5276 0%,#1E8449 100%)',
    padding: '1.5rem',
  },
  card: {
    background: '#fff',
    borderRadius: 16,
    padding: '2rem',
    width: '100%',
    maxWidth: 420,
    boxShadow: '0 20px 60px rgba(0,0,0,.25)',
  },
  brand: { display: 'flex', alignItems: 'center', gap: 12 },
  logo: {
    width: 48,
    height: 48,
    borderRadius: 10,
    background: 'linear-gradient(135deg,#1A5276,#1E8449)',
    color: '#fff',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontWeight: 700,
  },
  title: { fontSize: 18, fontWeight: 700, color: '#1A5276' },
  sub: { fontSize: 11, color: '#888' },
  label: { display: 'block', fontSize: 12, color: '#666', fontWeight: 600, margin: '12px 0 4px' },
  lienMdp: { background: 'transparent', border: 'none', color: '#1A5276', fontSize: 12, cursor: 'pointer', padding: 0, textDecoration: 'underline', fontFamily: 'inherit' },
  infoMdp: { marginTop: 10, padding: '8px 12px', background: '#EBF5FB', border: '1px solid #AED6F1', color: '#1A5276', borderRadius: 8, fontSize: 12, lineHeight: 1.45 },
  input: {
    width: '100%',
    padding: '9px 12px',
    borderRadius: 8,
    border: '1px solid #ddd',
    fontSize: 14,
  },
  error: {
    marginTop: 12,
    padding: '8px 12px',
    background: '#FDEDEC',
    border: '1px solid #F1948A',
    color: '#922B21',
    borderRadius: 8,
    fontSize: 13,
  },
  button: {
    width: '100%',
    marginTop: 18,
    padding: '11px',
    borderRadius: 8,
    border: 'none',
    background: '#1A5276',
    color: '#fff',
    fontSize: 14,
    fontWeight: 600,
    cursor: 'pointer',
  },
  demoBox: { marginTop: 22, paddingTop: 16, borderTop: '1px solid #eee' },
  demoTitle: { fontSize: 11, color: '#888', marginBottom: 8 },
  demoGrid: { display: 'flex', flexWrap: 'wrap', gap: 6 },
  demoBtn: {
    fontSize: 11,
    padding: '4px 10px',
    borderRadius: 20,
    border: '1px solid #AED6F1',
    background: '#EBF5FB',
    color: '#1A5276',
    cursor: 'pointer',
  },
};
