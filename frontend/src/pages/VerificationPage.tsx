// Page PUBLIQUE de vérification d'une lettre de NNO, ouverte par le QR code imprimé sur la
// lettre (lot F, décision MOA du 06/12/2026). Sans connexion. Affiche seulement : authenticité,
// statut, n° NNO, date de signature, signataire, projet et entité.
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { MotionConfig, motion } from 'motion/react';
import { nnoApi, type StatutVerification, type VerificationNno } from '../api/nno';
import { LogoAgadev } from '../components/LogoAgadev';
import { SelecteurLangue } from '../components/SelecteurLangue';
import { Icone } from '../components/Icones';
import { formatDate } from '../lib/format';
import { t } from '../i18n';

const STATUTS: Record<StatutVerification, { titre: string; texte: string; fond: string; encre: string; icone: 'coche' | 'alerte' }> = {
  valide: {
    titre: t('Lettre authentique et en vigueur'),
    texte: t('Cette lettre de non-objection a été délivrée par l’Autorité Nationale Désignée et reste valide.'),
    fond: '#DCFAE6', encre: '#067647', icone: 'coche',
  },
  signee: {
    titre: t('Lettre authentique — signée'),
    texte: t('Cette lettre a été signée par le DG ; son intégration au registre est en cours.'),
    fond: '#DFF6FB', encre: '#155E75', icone: 'coche',
  },
  revoquee: {
    titre: t('Lettre révoquée'),
    texte: t('Cette lettre a bien été délivrée par l’AND, mais elle n’est plus en vigueur. Contactez l’AND.'),
    fond: '#FEF3F2', encre: '#B42318', icone: 'alerte',
  },
  refusee: {
    titre: t('Aucune non-objection délivrée'),
    texte: t('La demande correspondante a été refusée : aucune lettre de non-objection n’a été délivrée.'),
    fond: '#FEF3F2', encre: '#B42318', icone: 'alerte',
  },
  non_signee: {
    titre: t('Lettre non encore signée'),
    texte: t('Ce document est un projet de lettre en cours de traitement : il n’a pas encore été signé par le DG et n’a aucune valeur.'),
    fond: '#FEF0C7', encre: '#B54708', icone: 'alerte',
  },
};

export function VerificationPage() {
  const { code = '' } = useParams();
  const [res, setRes] = useState<VerificationNno | null>(null);
  const [erreur, setErreur] = useState<'introuvable' | 'limite' | null>(null);

  useEffect(() => {
    nnoApi.verifier(code).then(setRes).catch((e) => {
      setErreur((e as { response?: { status?: number } }).response?.status === 429 ? 'limite' : 'introuvable');
    });
  }, [code]);

  const s = res ? STATUTS[res.statut] : null;
  return (
    <MotionConfig reducedMotion="user">
      <div style={P.fond}>
        <div style={P.haut}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <LogoAgadev taille={36} />
            <div>
              <div style={{ fontWeight: 800, color: '#fff', fontSize: 15 }}>{t('AND — Registre national du financement climatique')}</div>
              <div style={{ color: '#A7F3D0', fontSize: 12 }}>{t('Vérification d’une lettre de non-objection')}</div>
            </div>
          </div>
          <SelecteurLangue sombre compact />
        </div>
        <motion.main style={P.carte} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: 'easeOut' }}>
          {!res && !erreur && <div style={{ color: '#667085', fontSize: 14 }}>{t('Vérification en cours…')}</div>}
          {erreur && (
            <div style={{ ...P.bandeau, background: '#FEF3F2', color: '#B42318' }}>
              <Icone nom="alerte" taille={22} />
              <div>
                <div style={P.titre}>{erreur === 'limite' ? t('Trop de vérifications') : t('Document non reconnu')}</div>
                <div style={P.texte}>
                  {erreur === 'limite'
                    ? t('Réessayez dans une minute.')
                    : t('Aucune lettre de non-objection ne correspond à ce code. Ce document n’a pas été émis par la plateforme de l’AND : contactez l’AND.')}
                </div>
              </div>
            </div>
          )}
          {res && s && (
            <>
              <motion.div style={{ ...P.bandeau, background: s.fond, color: s.encre }}
                initial={{ scale: 0.97 }} animate={{ scale: 1 }} transition={{ duration: 0.3, delay: 0.1 }}>
                <Icone nom={s.icone} taille={22} />
                <div>
                  <div style={P.titre}>{s.titre}</div>
                  <div style={P.texte}>{s.texte}</div>
                </div>
              </motion.div>
              <dl style={P.liste}>
                <Ligne k={t('N° de la demande')} v={res.numero} />
                <Ligne k={t('Projet')} v={`${res.code_projet} — ${res.projet_nom}`} />
                <Ligne k={t('Entité')} v={res.entite} />
                {res.signe_le && <Ligne k={t('Signée le')} v={formatDate(res.signe_le)} />}
                {res.signataire && <Ligne k={t('Signataire')} v={`${res.signataire}${res.fonction ? `, ${res.fonction}` : ''}`} />}
              </dl>
              <p style={P.note}>
                {t('Vérifiez que ces informations correspondent à la lettre présentée. Les montants et les pièces du dossier ne sont pas publiés.')}
              </p>
            </>
          )}
        </motion.main>
        <div style={P.pied}>{t('Autorité Nationale Désignée — République Gabonaise')}</div>
      </div>
    </MotionConfig>
  );
}

function Ligne({ k, v }: { k: string; v: string }) {
  return (
    <div style={P.ligne}>
      <dt style={{ color: '#667085', fontWeight: 600 }}>{k}</dt>
      <dd style={{ margin: 0, color: '#101828', fontWeight: 600 }}>{v}</dd>
    </div>
  );
}

const P: Record<string, React.CSSProperties> = {
  fond: {
    minHeight: '100vh', background: 'radial-gradient(1200px 500px at 20% -10%, #155E75 0%, #0A2A2F 55%, #061A1D 100%)',
    display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '24px 16px', gap: 22,
    fontFamily: 'inherit',
  },
  haut: { width: '100%', maxWidth: 640, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
  carte: {
    width: '100%', maxWidth: 640, background: '#fff', borderRadius: 22, padding: '24px 24px 18px',
    boxShadow: '0 24px 60px rgba(0,0,0,.28)', display: 'flex', flexDirection: 'column', gap: 18,
  },
  bandeau: { display: 'flex', gap: 14, alignItems: 'flex-start', padding: '16px 18px', borderRadius: 16 },
  titre: { fontSize: 17, fontWeight: 800, marginBottom: 4 },
  texte: { fontSize: 13.5, lineHeight: 1.5 },
  liste: { margin: 0, display: 'flex', flexDirection: 'column' },
  ligne: { display: 'grid', gridTemplateColumns: 'minmax(120px, 170px) 1fr', gap: 12, fontSize: 13.5, padding: '10px 2px', borderBottom: '1px solid #F0F3F2' },
  note: { fontSize: 12, color: '#667085', margin: 0, lineHeight: 1.5 },
  pied: { color: '#94A3B8', fontSize: 11.5 },
};
