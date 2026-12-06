// Mises à jour des projets (Feuille de route BIS §7) : à traiter, historique, saisie.
import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { suiviApi, type MajListe, type ProjetSuivable } from '../api/suivi';
import { useAuth } from '../auth/AuthContext';
import { StatutBadge } from '../components/WorkflowSteps';
import { STATUT_LABELS } from '../lib/etapes';
import { FormulaireMaj } from '../components/FormulaireMaj';
import { libSemestre } from '../lib/format';
import { EnTetePage } from '../components/EnTetePage';
import { BoutonExporter } from '../components/BoutonExporter';
import { decrireFiltres } from '../api/exports';
import { Icone } from '../components/Icones';
import { Pagination } from '../components/Pagination';
import { usePagination } from '../lib/pagination';
import { ui } from '../styles/theme';
import { S, fmtDate } from '../components/stylesSuivi';
import { t } from '../i18n';

const STATUTS = ['brouillon', 'publiee', 'en_attente_entite', 'en_attente_dso', 'validee', 'rejetee'];
type Onglet = 'a-traiter' | 'toutes';
// Période affichée (onglet « Toutes ») : rien n'est supprimé, les plus anciennes passent en archives.
type Periode = '12m' | 'archives' | 'tout';

// Date limite des 12 derniers mois (AAAA-MM-JJ), comparée à la date d'effet.
function ilYa12Mois(): string {
  const d = new Date();
  d.setFullYear(d.getFullYear() - 1);
  return d.toISOString().slice(0, 10);
}

export function SuiviPage() {
  const { can, user } = useAuth();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const peutSaisir = can('suivi:create');
  const peutValider = can('suivi:validate:entite') || can('suivi:validate:dso');
  const [onglet, setOnglet] = useState<Onglet>(peutSaisir || peutValider ? 'a-traiter' : 'toutes');
  const [statut, setStatut] = useState('');
  const [liste, setListe] = useState<MajListe[]>([]);
  const [chargement, setChargement] = useState(true);
  const [projets, setProjets] = useState<ProjetSuivable[]>([]);
  const formOuvert = params.get('nouvelle') !== null;
  const projetFiltre = params.get('projet') ?? undefined;
  // Par défaut : 12 derniers mois ; tout l'historique quand on arrive filtré sur un projet.
  const [periode, setPeriode] = useState<Periode>(projetFiltre ? 'tout' : '12m');

  const charger = useCallback(() => {
    const req = onglet === 'a-traiter'
      ? suiviApi.aTraiter()
      : suiviApi.liste({ statut: statut || undefined, projet_id: projetFiltre });
    req.then(setListe).catch(() => setListe([])).finally(() => setChargement(false));
  }, [onglet, statut, projetFiltre]);
  useEffect(() => charger(), [charger]);
  useEffect(() => {
    if (peutSaisir) suiviApi.projetsSuivables().then(setProjets).catch(() => {});
  }, [peutSaisir]);

  const ouvrirFormulaire = (ouvrir: boolean) => {
    const p = new URLSearchParams(params);
    if (ouvrir) p.set('nouvelle', ''); else p.delete('nouvelle');
    setParams(p, { replace: true });
  };

  // Ce qui attend l'utilisateur connecté (libellé de l'action attendue).
  const actionAttendue = (m: MajListe): string | null => {
    if ((m.statut === 'brouillon' || m.statut === 'rejetee') && m.auteur_id === user?.id) {
      return m.statut === 'rejetee' ? t('À corriger') : t('À finaliser');
    }
    if (m.statut === 'en_attente_entite' && can('suivi:validate:entite')) return t('À valider (entité)');
    if (m.statut === 'en_attente_dso' && can('suivi:validate:dso')) return t('À valider (DSO)');
    return null;
  };

  // Filtre de période (onglet « Toutes » uniquement ; « À traiter » montre tout ce qui attend).
  const limite = ilYa12Mois();
  const nbArchives = liste.filter((m) => m.date_effet < limite).length;
  const listeAffichee = onglet === 'a-traiter' || periode === 'tout'
    ? liste
    : liste.filter((m) => (periode === '12m' ? m.date_effet >= limite : m.date_effet < limite));

  // 12 lignes par page ; retour en page 1 à chaque changement d'onglet ou de filtre.
  const pag = usePagination(listeAffichee, 12);

  return (
    <div className="page">
      <EnTetePage icone="maj" surtitre={t('Suivi')} titre={t('Mises à jour des projets')}
        sous={t("Mises à jour datées, à tout moment de l'année. Arrêtés semestriels automatiques au 30/06 et au 31/12.")}
        actions={(
          <>
            <BoutonExporter jeu="mises_a_jour" classe={peutSaisir && !formOuvert ? '' : 'ep-principal'}
              titre={t('Mises à jour des projets')} parametres={() => ({
                ids: listeAffichee.map((m) => m.id),
                filtres: decrireFiltres([
                  [t('Onglet'), onglet === 'a-traiter' ? t('À traiter') : t('Toutes les mises à jour')],
                  [t('Statut'), statut && STATUT_LABELS[statut]],
                  [t('Période'), onglet === 'toutes' && (periode === '12m' ? t('12 derniers mois') : periode === 'archives' ? t('Archives (plus de 12 mois)') : t("Tout l'historique"))],
                  [t('Projet filtré'), projetFiltre],
                ]),
              })} />
            {peutSaisir && !formOuvert && (
              <button className="ep-principal" onClick={() => ouvrirFormulaire(true)}><Icone nom="plus" taille={15} /> {t('Nouvelle mise à jour')}</button>
            )}
          </>
        )} />

      {formOuvert && peutSaisir && (
        <FormulaireMaj
          projets={projets}
          projetInitial={projetFiltre}
          onAnnuler={() => ouvrirFormulaire(false)}
          onTermine={(id) => nav(`/suivi/${id}`)}
        />
      )}

      <div style={S.card}>
        <div style={S.filtres}>
          {(peutSaisir || peutValider) && (
            <button style={{ ...S.onglet, ...(onglet === 'a-traiter' ? S.ongletActif : {}) }} onClick={() => { setOnglet('a-traiter'); pag.allerA(1); }}>
              {t('À traiter')}
            </button>
          )}
          <button style={{ ...S.onglet, ...(onglet === 'toutes' ? S.ongletActif : {}) }} onClick={() => { setOnglet('toutes'); pag.allerA(1); }}>
            {t('Toutes les mises à jour')}
          </button>
          {onglet === 'toutes' && (
            <select style={S.fSelect} value={statut} onChange={(e) => { setStatut(e.target.value); pag.allerA(1); }} aria-label={t('Filtrer par statut')}>
              <option value="">{t('Tous statuts')}</option>
              {STATUTS.map((s) => <option key={s} value={s}>{STATUT_LABELS[s]}</option>)}
            </select>
          )}
          {onglet === 'toutes' && (
            <select style={S.fSelect} value={periode} onChange={(e) => { setPeriode(e.target.value as Periode); pag.allerA(1); }} aria-label={t('Période')}>
              <option value="12m">{t('12 derniers mois')}</option>
              <option value="archives">{t('Archives (plus de 12 mois) ·')} {nbArchives}</option>
              <option value="tout">{t("Tout l'historique")}</option>
            </select>
          )}
          {projetFiltre && (
            <button style={S.onglet} onClick={() => { const p = new URLSearchParams(params); p.delete('projet'); setParams(p); }}>
              {t('Projet filtré')} <Icone nom="croix" taille={12} />
            </button>
          )}
        </div>

        <table style={S.table}>
          <thead>
            <tr>{[t('Projet'), t("Date d'effet"), t('Semestre'), t('Type'), t('Statut'), t('Auteur'), ''].map((h) => <th key={h} style={S.th}>{h}</th>)}</tr>
          </thead>
          <tbody>
            {pag.visibles.map((m) => {
              const attendue = actionAttendue(m);
              return (
                <tr key={m.id} style={{ cursor: 'pointer' }} onClick={() => nav(`/suivi/${m.id}`)}>
                  <td style={S.td}>
                    <span style={ui.code}>{m.code_projet}</span>
                    <div style={{ fontSize: 12.5, color: '#344054', fontWeight: 600, marginTop: 4 }}>{m.projet_nom}</div>
                  </td>
                  <td style={S.td}>{fmtDate(m.date_effet)}</td>
                  <td style={S.td}>{libSemestre(m.semestre, m.annee)}</td>
                  <td style={S.td}>{m.type === 'soumise' ? t('Soumise à validation') : t('Libre')}{m.a_mrv ? t(' · MRV') : ''}</td>
                  <td style={S.td}>
                    <StatutBadge statut={m.statut} />
                    {m.sans_validation_entite && m.statut === 'en_attente_dso' && (
                      <div style={{ fontSize: 10, color: '#92400E', marginTop: 2 }}>{t('sans validation entité')}</div>
                    )}
                  </td>
                  <td style={S.td}>{m.auteur_nom ?? '—'}</td>
                  <td style={S.td}>
                    {attendue
                      ? <span style={{ ...ui.pastille, background: '#DFF6FB', color: '#0E7490' }}>{attendue} <Icone nom="fleche" taille={12} /></span>
                      : <span style={{ fontSize: 11.5, color: '#667085', display: 'inline-flex', alignItems: 'center', gap: 4 }}>{t('Voir')} <Icone nom="chevronD" taille={12} /></span>}
                  </td>
                </tr>
              );
            })}
            {!chargement && listeAffichee.length === 0 && (
              <tr><td style={S.td} colSpan={7}>
                {onglet === 'a-traiter' ? t('Rien à traiter pour le moment.')
                  : periode === '12m' && nbArchives > 0 ? t('Aucune mise à jour sur les 12 derniers mois — voir les archives.')
                  : t('Aucune mise à jour.')}
              </td></tr>
            )}
            {chargement && <tr><td style={S.td} colSpan={7}>{t('Chargement…')}</td></tr>}
          </tbody>
        </table>
        <Pagination etat={pag} libelle={t('mise(s) à jour')} />
      </div>
    </div>
  );
}
