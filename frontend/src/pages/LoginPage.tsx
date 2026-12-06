import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { MotionConfig, motion } from 'motion/react';
import { useAuth } from '../auth/AuthContext';
import { Icone } from '../components/Icones';
import { LogoAgadev } from '../components/LogoAgadev';
import { API_ORIGINE } from '../api/entites';
import '../styles/connexion.css';
import { t } from '../i18n';
import { SelecteurLangue } from '../components/SelecteurLangue';

// Un compte de démonstration par profil conservé (rbac.ts : 7 rôles).
const COMPTES_DEMO = [
  { email: 'admin@and.ga', libelle: t('Administrateur'), detail: t('Service informatique AND') },
  { email: 'dg@and.ga', libelle: t('DG AND'), detail: t('Direction générale') },
  { email: 'dso@and.ga', libelle: 'DSO', detail: t('Cellule AND') },
  { email: 'declarant@environnement.ga', libelle: t('Déclarant'), detail: t('Min. Environnement') },
  { email: 'pointfocal@environnement.ga', libelle: t('Validateur'), detail: t('Min. Environnement') },
  { email: 'bailleur@gcfund.org', libelle: t('Bailleur'), detail: 'GCF' },
  { email: 'consultation@and.ga', libelle: t('Consultation'), detail: t('Lecture seule') },
];

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [motDePasse, setMotDePasse] = useState('And2026!');
  const [erreur, setErreur] = useState<string | null>(null);
  const [chargement, setChargement] = useState(false);
  const [infoMdp, setInfoMdp] = useState(false);
  // État réel du service (API + base), affiché en haut du panneau : null = vérification en cours.
  const [enLigne, setEnLigne] = useState<boolean | null>(null);

  useEffect(() => {
    let actif = true;
    fetch(`${API_ORIGINE}/api/health`)
      .then((r) => { if (actif) setEnLigne(r.ok); })
      .catch(() => { if (actif) setEnLigne(false); });
    return () => { actif = false; };
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErreur(null);
    setChargement(true);
    try {
      await login(email, motDePasse);
      navigate('/');
    } catch {
      setErreur(t('Identifiants invalides.'));
    } finally {
      setChargement(false);
    }
  }

  return (
    <div className="cx">
      <MotionConfig reducedMotion="user">
      <section className="cx-visuel" aria-hidden="true">
        <svg className="cx-illu" viewBox="0 0 600 700" preserveAspectRatio="xMidYMax slice">
          <defs>
            <radialGradient id="cx-soleil" cx=".5" cy=".5" r=".5">
              <stop offset="0" stopColor="#FEF3C7" stopOpacity=".9" /><stop offset="1" stopColor="#FDE68A" stopOpacity="0" />
            </radialGradient>
          </defs>
          <circle cx="430" cy="210" r="120" fill="url(#cx-soleil)" />
          <circle cx="430" cy="210" r="38" fill="#FDE68A" opacity=".85" />
          <path d="M0 520C120 450 230 470 330 490S520 470 600 430V700H0Z" fill="#fff" fillOpacity=".06" />
          {[60, 120, 180, 250, 320, 390, 460, 530].map((x, i) => (
            <path key={x} d={`M${x} ${500 - (i % 3) * 14}l${22 + (i % 2) * 6} ${54}h-${44 + (i % 2) * 12}Z`} fill="#34D399" fillOpacity=".35" />
          ))}
          <path d="M0 580C140 540 260 560 380 570S540 540 600 530V700H0Z" fill="#10B981" fillOpacity=".25" />
          <path d="M-10 640C120 610 240 650 360 630S520 600 610 615" stroke="#7DD3FC" strokeOpacity=".45" strokeWidth="10" fill="none" strokeLinecap="round" />
          {[[90, 600, 34], [200, 615, 28], [330, 598, 40], [470, 610, 32], [560, 596, 36]].map(([x, y, r]) => (
            <g key={x}>
              <path d={`M${x} ${y}v${r}`} stroke="#064E3B" strokeOpacity=".6" strokeWidth="5" strokeLinecap="round" />
              <circle cx={x} cy={y - r * 0.3} r={r} fill="#34D399" fillOpacity=".4" />
              <circle cx={x - r * 0.5} cy={y + r * 0.1} r={r * 0.7} fill="#10B981" fillOpacity=".45" />
            </g>
          ))}
        </svg>
        <motion.div className="cx-texte" initial={{ y: 12, opacity: 0.6 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: 0.5 }}>
          <div className="cx-marque"><LogoAgadev taille={48} /> <span>AND <span className="cx-marque-sep">/</span> {t('AGADEV')}</span></div>
          <h1 className="cx-titre"><span className="cx-proto">{t('Prototype')}</span> {t('Registre national du financement climatique')}</h1>
          <p className="cx-accroche">{t('Autorité Nationale Désignée · République Gabonaise')}</p>
          <ul className="cx-points">
            <li><Icone nom="registre" taille={18} /> {t('Déclarer et suivre les projets climat')}</li>
            <li><Icone nom="nno" taille={18} /> {t('Instruire les lettres de non-objection')}</li>
            <li><Icone nom="tendance" taille={18} /> {t('Piloter les financements et l’impact')}</li>
          </ul>
        </motion.div>
      </section>

      <main className="cx-panneau">
        <div className="cx-barre">
          <span className={`cx-etat${enLigne === false ? ' cx-etat-hs' : ''}`} role="status">
            <span className="cx-etat-point" aria-hidden="true" />
            {enLigne === null ? t('Vérification…') : enLigne ? t('En ligne') : t('Service indisponible')}
          </span>
          <SelecteurLangue />
        </div>
        <motion.div className="cx-carte" initial={{ y: 14, opacity: 0.6 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: 0.45 }}>
          <div className="cx-carte-marque"><LogoAgadev taille={44} /> <span>{t('AND / AGADEV')}</span></div>
          <h2 className="cx-bienvenue">{t('Bienvenue')}</h2>
          <p className="cx-consigne">{t('Connectez-vous avec votre compte institutionnel.')}</p>

          <form onSubmit={handleSubmit}>
            <label className="cx-label" htmlFor="cx-email">{t('Email')}</label>
            <div className="cx-champ">
              <Icone nom="utilisateur" taille={16} />
              <input id="cx-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)}
                placeholder={t('prenom@institution.ga')} autoComplete="username" required />
            </div>
            <label className="cx-label" htmlFor="cx-mdp">{t('Mot de passe')}</label>
            <div className="cx-champ">
              <Icone nom="cadenas" taille={16} />
              <input id="cx-mdp" type="password" value={motDePasse} onChange={(e) => setMotDePasse(e.target.value)}
                autoComplete="current-password" required />
            </div>
            <div style={{ textAlign: 'right', marginTop: 8 }}>
              <button type="button" className="cx-lien" onClick={() => setInfoMdp((v) => !v)}>{t('Mot de passe oublié ?')}</button>
            </div>
            {infoMdp && (
              <div className="cx-info">
                {t("La réinitialisation du mot de passe sera disponible prochainement. En attendant, contactez l'administrateur AND pour réinitialiser votre accès.")}
              </div>
            )}
            {erreur && <div className="cx-erreur" role="alert"><Icone nom="alerte" taille={15} /> {erreur}</div>}
            <button className="cx-bouton" type="submit" disabled={chargement}>
              {chargement ? t('Connexion…') : <>{t('Se connecter')} <Icone nom="fleche" taille={16} /></>}
            </button>
          </form>

          <div className="cx-demo">
            <div className="cx-demo-titre">{t('Comptes de démonstration · mot de passe And2026!')}</div>
            <div className="cx-demo-grille">
              {COMPTES_DEMO.map((c) => (
                <button key={c.email} type="button" className={`cx-demo-btn${email === c.email ? ' cx-demo-actif' : ''}`}
                  onClick={() => setEmail(c.email)} title={c.email}>
                  <span className="cx-demo-role">{c.libelle}</span>
                  <span className="cx-demo-detail">{c.detail}</span>
                </button>
              ))}
            </div>
          </div>
        </motion.div>
        <footer className="cx-pied">
          {t('© 2026 AND / AGADEV · Registre national du financement climatique · République Gabonaise')}
        </footer>
      </main>
      </MotionConfig>
    </div>
  );
}
