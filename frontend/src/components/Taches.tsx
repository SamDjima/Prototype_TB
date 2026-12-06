// =============================================================================
// « À traiter » — ce qui attend l'utilisateur connecté, accessible de partout.
//  • TachesProvider (monté dans le gabarit) charge et tient la liste à jour.
//  • L'entrée de la barre latérale et le bandeau d'accueil ouvrent le même panneau.
//  • Chaque point se déplie pour montrer les dossiers concernés (cliquables).
// Les données viennent des mêmes API que l'ancien bloc rouge : le serveur reste juge
// des droits, ce panneau n'est qu'un raccourci.
// =============================================================================
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { useAuth } from '../auth/AuthContext';
import { projetsApi, type Dataset } from '../api/projets';
import { suiviApi } from '../api/suivi';
import { nnoApi } from '../api/nno';
import { adminApi } from '../api/admin';
import { estEnRetard } from '../lib/dateFin';
import { formatDate, libSemestre } from '../lib/format';
import { Icone } from './Icones';
import { CtxTachesContexte as Ctx, type CtxTaches, type ElementTache, type Tache, type Ton } from './tachesContexte';
import { t } from '../i18n';

const TONS: Record<Ton, { fg: string; bg: string; anneau: string }> = {
  critique: { fg: '#B42318', bg: '#FEF3F2', anneau: '#FECDCA' },
  attention: { fg: '#B54708', bg: '#FFFAEB', anneau: '#FEDF89' },
  info: { fg: '#175CD3', bg: '#EFF8FF', anneau: '#B2DDFF' },
};



export function TachesProvider({ children }: { children: ReactNode }) {
  const { user, can } = useAuth();
  const { pathname } = useLocation();
  // Booléens primitifs : `can` est recréé à chaque rendu (ne pas le mettre en dépendance).
  const lectureDash = can('dashboard:read');
  const statsAdmin = can('admin:dashboard');
  const gereNno = can('nno:manage');
  const demandeNno = can('nno:request');
  const signeNno = can('nno:sign');   // DG : lettres à signer
  const role = user?.role;

  const [taches, setTaches] = useState<Tache[]>([]);
  const [ouvert, setOuvert] = useState(false);
  const [deplie, setDeplie] = useState<string | null>(null);
  const dataset = useRef<Dataset | null>(null);
  const dernier = useRef(0);

  const charger = useCallback(async (complet: boolean) => {
    const [projets, majs, stats, demandes, data] = await Promise.all([
      projetsApi.aTraiter().catch(() => []),
      suiviApi.aTraiter().catch(() => []),
      statsAdmin ? adminApi.stats().catch(() => null) : Promise.resolve(null),
      gereNno || demandeNno || signeNno ? nnoApi.liste().catch(() => []) : Promise.resolve([]),
      // Le jeu de données (projets dormants / en retard) est plus lourd : rechargé moins souvent.
      lectureDash && (complet || !dataset.current) ? projetsApi.dataset().catch(() => null) : Promise.resolve(dataset.current),
    ]);
    dataset.current = data;
    const tx: Tache[] = [];
    const versProjet = (p: { id: string; code_projet: string; nom: string }, meta?: string): ElementTache =>
      ({ id: p.id, code: p.code_projet, nom: p.nom, lien: `/projets/${p.id}`, meta });

    const aValider = projets.filter((x) => !x.motif_rejet || x.soumis);
    if (aValider.length) tx.push({
      cle: 'projets', ton: 'attention', icone: 'registre', nombre: aValider.length, lien: '/registre', action: t('Ouvrir le registre'),
      titre: t('Projets en attente de votre action'), sousTitre: t('Validation, transmission ou finalisation'),
      elements: aValider.map((p) => versProjet(p, t(p.statut_registre))),
    });
    const rejetes = projets.filter((x) => x.motif_rejet && !x.soumis);
    if (rejetes.length) tx.push({
      cle: 'rejetes', ton: 'critique', icone: 'alerte', nombre: rejetes.length, lien: '/registre', action: t('Ouvrir le registre'),
      titre: t('Projets rejetés à corriger'), sousTitre: t('Motif de rejet transmis par le validateur'),
      // Un projet rejeté s'ouvre directement dans le formulaire de correction.
      elements: rejetes.map((p) => ({ ...versProjet(p, p.motif_rejet ?? undefined), lien: `/declarer?projet=${p.id}` })),
    });
    const versMaj = (m: (typeof majs)[number]): ElementTache =>
      ({ id: m.id, code: m.code_projet, nom: m.projet_nom, lien: `/suivi/${m.id}`, meta: `${libSemestre(m.semestre, m.annee)}${m.auteur_nom ? ` · ${m.auteur_nom}` : ''}` });
    const majATraiter = majs.filter((x) => x.statut !== 'rejetee');
    if (majATraiter.length) tx.push({
      cle: 'maj', ton: 'attention', icone: 'maj', nombre: majATraiter.length, lien: '/suivi', action: t('Ouvrir les mises à jour'),
      titre: t('Mises à jour à traiter'), sousTitre: t('En attente de validation ou de soumission'),
      elements: majATraiter.map(versMaj),
    });
    const majRejetees = majs.filter((x) => x.statut === 'rejetee');
    if (majRejetees.length) tx.push({
      cle: 'majRejetees', ton: 'critique', icone: 'alerte', nombre: majRejetees.length, lien: '/suivi', action: t('Ouvrir les mises à jour'),
      titre: t('Mises à jour rejetées à corriger'), sousTitre: t('À reprendre puis soumettre à nouveau'),
      elements: majRejetees.map(versMaj),
    });

    if (gereNno && role === 'dso') {
      const aInstruire = demandes.filter((d) => d.statut === 'soumise' || d.statut === 'en_instruction');
      const retard = aInstruire.filter((d) => d.en_retard).length;
      if (aInstruire.length) tx.push({
        cle: 'nno', ton: retard ? 'critique' : 'attention', icone: 'nno', nombre: aInstruire.length, lien: '/nno', action: t('Ouvrir les demandes'),
        titre: t('Demandes de NNO à instruire'), sousTitre: retard ? t("Dont {retard} en retard sur l'échéance", { retard }) : t('Dans les délais'),
        elements: aInstruire.map((d) => ({
          id: d.id, code: d.numero, nom: `${d.code_projet} — ${d.projet_nom}`, lien: `/nno/${d.id}`,
          meta: t('Échéance {date}', { date: formatDate(d.echeance) }) + (d.en_retard ? t(' · en retard') : ''), alerte: d.en_retard,
        })),
      });
      const signees = demandes.filter((d) => d.statut === 'signee');
      if (signees.length) tx.push({
        cle: 'nnoSignees', ton: 'attention', icone: 'nno', nombre: signees.length, lien: '/nno', action: t('Ouvrir les demandes'),
        titre: t('Lettres de NNO signées à intégrer'), sousTitre: t('Téléversez la lettre signée et scannée'),
        elements: signees.map((d) => ({
          id: d.id, code: d.numero, nom: `${d.code_projet} — ${d.projet_nom}`, lien: `/nno/${d.id}`,
          meta: d.signe_le ? t('Signée le {date}', { date: formatDate(d.signe_le) }) : undefined,
        })),
      });
    }
    if (signeNno) {
      const aSigner = demandes.filter((d) => d.statut === 'a_signer');
      const retard = aSigner.filter((d) => d.en_retard).length;
      if (aSigner.length) tx.push({
        cle: 'nnoSignature', ton: retard ? 'critique' : 'attention', icone: 'nno', nombre: aSigner.length, lien: '/nno', action: t('Ouvrir les demandes'),
        titre: t('Lettres de NNO à signer'), sousTitre: retard ? t("Dont {retard} en retard sur l'échéance", { retard }) : t('Préparées par le DSO'),
        elements: aSigner.map((d) => ({
          id: d.id, code: d.numero, nom: `${d.code_projet} — ${d.projet_nom}`, lien: `/nno/${d.id}`,
          meta: (d.echeance_signature ? t('Échéance {date}', { date: formatDate(d.echeance_signature) }) : '') + (d.en_retard ? t(' · en retard') : ''),
          alerte: d.en_retard,
        })),
      });
    }
    if (demandeNno && !gereNno) {
      const complements = demandes.filter((d) => d.statut === 'complement_demande');
      if (complements.length) tx.push({
        cle: 'nnoComplement', ton: 'critique', icone: 'nno', nombre: complements.length, lien: '/nno', action: t('Ouvrir les demandes'),
        titre: t('Demandes de NNO à compléter'), sousTitre: t('Complément demandé par le DSO'),
        elements: complements.map((d) => ({ id: d.id, code: d.numero, nom: `${d.code_projet} — ${d.projet_nom}`, lien: `/nno/${d.id}`, meta: d.motif ?? undefined })),
      });
    }

    if (data && role !== 'bailleur') {
      const actifs = data.projets.filter((p) => p.statut_registre === 'Actif');
      const retards = actifs.filter((p) => estEnRetard(p.date_fin_prevue, p.statut_projet, p.prolonge));
      if (retards.length) tx.push({
        cle: 'retard', ton: 'attention', icone: 'horloge', nombre: retards.length, lien: '/registre', action: t('Ouvrir le registre'),
        titre: t('Projets en retard'), sousTitre: t('Date de fin prévue dépassée'),
        elements: retards.map((p) => versProjet(p, p.date_fin_prevue ? t('Fin prévue {v1}', { v1: formatDate(p.date_fin_prevue) }) : undefined)),
      });
      const dormants = actifs.filter((p) => p.etat_suivi === 'dormant');
      if (dormants.length) tx.push({
        cle: 'dormants', ton: 'info', icone: 'lune', nombre: dormants.length, lien: '/registre', action: t('Ouvrir le registre'),
        titre: t('Projets dormants'), sousTitre: t('2 semestres sans mise à jour validée'),
        elements: dormants.map((p) => versProjet(p, p.secteur)),
      });
    }
    if (stats?.entites_sans_membre) tx.push({
      cle: 'entites', ton: 'info', icone: 'batiment', nombre: Number(stats.entites_sans_membre), lien: '/admin', action: t('Gérer les entités'),
      titre: t('Entités sans membre actif'), sousTitre: t('Aucun déclarant ni validateur actif'), elements: [],
    });

    const poids: Record<Ton, number> = { critique: 0, attention: 1, info: 2 };
    setTaches(tx.sort((a, b) => poids[a.ton] - poids[b.ton]));
    dernier.current = Date.now();
  }, [lectureDash, statsAdmin, gereNno, demandeNno, signeNno, role]);

  // Chargement initial, puis rafraîchissement léger à chaque changement de page (au plus 1×/20 s).
  useEffect(() => {
    if (!user) return;
    if (Date.now() - dernier.current < 20_000 && dernier.current) return;
    const id = setTimeout(() => { charger(false).catch(() => {}); }, 0);
    return () => clearTimeout(id);
  }, [user, pathname, charger]);

  const ouvrir = useCallback((cle?: string) => {
    setDeplie(cle ?? null);
    setOuvert(true);
    charger(true).catch(() => {});
  }, [charger]);
  const fermer = useCallback(() => setOuvert(false), []);

  const valeur = useMemo<CtxTaches>(() => ({
    taches,
    total: taches.reduce((s, x) => s + Number(x.nombre), 0),
    critiques: taches.filter((x) => x.ton === 'critique').reduce((s, x) => s + Number(x.nombre), 0),
    ouvert, ouvrir, fermer,
  }), [taches, ouvert, ouvrir, fermer]);

  return (
    <Ctx.Provider value={valeur}>
      {children}
      <PanneauTaches ouvert={ouvert} fermer={fermer} taches={taches} deplie={deplie} setDeplie={setDeplie} />
    </Ctx.Provider>
  );
}

// ------------------------------------------------------------------ Panneau latéral
function PanneauTaches({ ouvert, fermer, taches, deplie, setDeplie }: {
  ouvert: boolean; fermer: () => void; taches: Tache[]; deplie: string | null; setDeplie: (c: string | null) => void;
}) {
  const nav = useNavigate();
  const boutonFermer = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!ouvert) return;
    boutonFermer.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') fermer(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [ouvert, fermer]);

  const aller = (lien: string) => { fermer(); nav(lien); };
  const total = taches.reduce((s, x) => s + Number(x.nombre), 0);

  return (
    <AnimatePresence>
      {ouvert && (
        <motion.div key="voile" className="tp-voile" onClick={fermer}
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
          <motion.aside className="tp-panneau" role="dialog" aria-modal="true" aria-labelledby="tp-titre"
            onClick={(e) => e.stopPropagation()}
            initial={{ x: 48, opacity: 0.6 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 48, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 380, damping: 34 }}>
            <header className="tp-entete">
              <div>
                <div className="tp-surtitre">{t('Votre file de travail')}</div>
                <h2 id="tp-titre" className="tp-titre">{t('À traiter')} <span className="tp-total">{total}</span></h2>
                <p className="tp-aide">{t('Cliquez sur un point pour voir les dossiers concernés.')}</p>
              </div>
              <button ref={boutonFermer} className="tp-fermer" onClick={fermer} aria-label={t('Fermer le panneau')}>
                <Icone nom="croix" />
              </button>
            </header>

            <div className="tp-liste">
              {taches.length === 0 && <EtatSerein />}
              {taches.map((tx, i) => {
                const ouvertT = deplie === tx.cle;
                const c = TONS[tx.ton];
                return (
                  <motion.section key={tx.cle} className="tp-carte" style={{ borderColor: ouvertT ? c.anneau : undefined }}
                    initial={{ y: 10, opacity: 0.4 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.03 * i, duration: 0.25 }}>
                    <button className="tp-ligne" aria-expanded={ouvertT} onClick={() => setDeplie(ouvertT ? null : tx.cle)}>
                      <span className="tp-pastille" style={{ background: c.bg, color: c.fg }}><Icone nom={tx.icone} taille={18} /></span>
                      <span className="tp-texte">
                        <span className="tp-libelle">{tx.titre}</span>
                        <span className="tp-sous">{tx.sousTitre}</span>
                      </span>
                      <span className="tp-nombre" style={{ background: c.bg, color: c.fg }}>{tx.nombre}</span>
                      <motion.span className="tp-chevron" animate={{ rotate: ouvertT ? 180 : 0 }}><Icone nom="chevron" taille={16} /></motion.span>
                    </button>
                    <AnimatePresence initial={false}>
                      {ouvertT && (
                        <motion.div key="detail" className="tp-detail"
                          initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.22, ease: [0.4, 0, 0.2, 1] }}>
                          <ul className="tp-elements">
                            {tx.elements.slice(0, 8).map((e) => (
                              <li key={e.id}>
                                <button className="tp-element" onClick={() => aller(e.lien)}>
                                  <span className="tp-code">{e.code}</span>
                                  <span className="tp-nom">{e.nom}{e.meta && <span className={`tp-meta${e.alerte ? ' tp-meta-alerte' : ''}`}>{e.meta}</span>}</span>
                                  <Icone nom="chevronD" taille={14} />
                                </button>
                              </li>
                            ))}
                          </ul>
                          {tx.elements.length > 8 && <div className="tp-plus">+ {tx.elements.length - 8} {t('autre(s)')}</div>}
                          <button className="tp-cta" style={{ color: c.fg }} onClick={() => aller(tx.lien)}>
                            {tx.action} <Icone nom="fleche" taille={14} />
                          </button>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </motion.section>
                );
              })}
            </div>
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// Illustration vectorielle de l'état « rien à traiter ».
function EtatSerein() {
  return (
    <div className="tp-vide">
      <svg viewBox="0 0 160 110" width="160" height="110" aria-hidden="true">
        <circle cx="80" cy="56" r="44" fill="#ECFDF3" />
        <path d="M30 92c18-10 34-10 50-4s32 6 50-4" stroke="#A6F4C5" strokeWidth="3" fill="none" strokeLinecap="round" />
        <path d="M80 86V50" stroke="#12B76A" strokeWidth="3" strokeLinecap="round" />
        <path d="M80 62c-14 0-22-8-22-20 12 0 22 6 22 20Z" fill="#32D583" />
        <path d="M80 56c12 0 20-8 20-18-11 0-20 6-20 18Z" fill="#12B76A" />
        <circle cx="122" cy="26" r="9" fill="#FEC84B" opacity=".8" />
      </svg>
      <div className="tp-vide-titre">{t('Tout est à jour')}</div>
      <div className="tp-vide-texte">{t('Aucune action ne vous attend pour le moment.')}</div>
    </div>
  );
}
