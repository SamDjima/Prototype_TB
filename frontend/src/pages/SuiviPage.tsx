// Mises à jour des projets (Feuille de route BIS §7) : à traiter, historique, saisie.
import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { suiviApi, type MajListe, type ProjetSuivable } from '../api/suivi';
import { useAuth } from '../auth/AuthContext';
import { StatutBadge, STATUT_LABELS } from '../components/WorkflowSteps';
import { FormulaireMaj } from '../components/FormulaireMaj';
import { S, fmtDate } from '../components/stylesSuivi';

const STATUTS = ['brouillon', 'publiee', 'en_attente_entite', 'en_attente_dso', 'validee', 'rejetee'];
type Onglet = 'a-traiter' | 'toutes';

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
      return m.statut === 'rejetee' ? 'À corriger' : 'À finaliser';
    }
    if (m.statut === 'en_attente_entite' && can('suivi:validate:entite')) return 'À valider (entité)';
    if (m.statut === 'en_attente_dso' && can('suivi:validate:dso')) return 'À valider (DSO)';
    return null;
  };

  return (
    <>
      <div style={S.head}>
        <div>
          <h1 style={{ fontSize: 18, margin: 0, color: '#0F172A' }}>Mises à jour des projets</h1>
          <div style={{ fontSize: 12, color: '#64748B' }}>
            Mises à jour datées, à tout moment de l'année. Arrêtés semestriels automatiques au 30/06 et au 31/12.
          </div>
        </div>
        {peutSaisir && !formOuvert && (
          <button style={S.primary} onClick={() => ouvrirFormulaire(true)}>+ Nouvelle mise à jour</button>
        )}
      </div>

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
            <button style={{ ...S.onglet, ...(onglet === 'a-traiter' ? S.ongletActif : {}) }} onClick={() => setOnglet('a-traiter')}>
              À traiter
            </button>
          )}
          <button style={{ ...S.onglet, ...(onglet === 'toutes' ? S.ongletActif : {}) }} onClick={() => setOnglet('toutes')}>
            Toutes les mises à jour
          </button>
          {onglet === 'toutes' && (
            <select style={S.fSelect} value={statut} onChange={(e) => setStatut(e.target.value)} aria-label="Filtrer par statut">
              <option value="">Tous statuts</option>
              {STATUTS.map((s) => <option key={s} value={s}>{STATUT_LABELS[s]}</option>)}
            </select>
          )}
          {projetFiltre && (
            <button style={S.onglet} onClick={() => { const p = new URLSearchParams(params); p.delete('projet'); setParams(p); }}>
              Projet filtré ✕
            </button>
          )}
        </div>

        <table style={S.table}>
          <thead>
            <tr>{['Projet', "Date d'effet", 'Semestre', 'Type', 'Statut', 'Auteur', ''].map((h) => <th key={h} style={S.th}>{h}</th>)}</tr>
          </thead>
          <tbody>
            {liste.map((m) => {
              const attendue = actionAttendue(m);
              return (
                <tr key={m.id} style={{ cursor: 'pointer' }} onClick={() => nav(`/suivi/${m.id}`)}>
                  <td style={S.td}>
                    <div style={{ fontWeight: 600 }}>{m.code_projet}</div>
                    <div style={{ fontSize: 11, color: '#64748B' }}>{m.projet_nom}</div>
                  </td>
                  <td style={S.td}>{fmtDate(m.date_effet)}</td>
                  <td style={S.td}>S{m.semestre} {m.annee}</td>
                  <td style={S.td}>{m.type === 'soumise' ? 'Soumise à validation' : 'Libre'}{m.a_mrv ? ' · MRV' : ''}</td>
                  <td style={S.td}>
                    <StatutBadge statut={m.statut} />
                    {m.sans_validation_entite && m.statut === 'en_attente_dso' && (
                      <div style={{ fontSize: 10, color: '#92400E', marginTop: 2 }}>sans validation entité</div>
                    )}
                  </td>
                  <td style={S.td}>{m.auteur_nom ?? '—'}</td>
                  <td style={S.td}>
                    {attendue
                      ? <span style={{ fontSize: 11, fontWeight: 700, color: '#1A5276' }}>{attendue} →</span>
                      : <span style={{ fontSize: 11, color: '#64748B' }}>Voir →</span>}
                  </td>
                </tr>
              );
            })}
            {!chargement && liste.length === 0 && (
              <tr><td style={S.td} colSpan={7}>{onglet === 'a-traiter' ? 'Rien à traiter pour le moment.' : 'Aucune mise à jour.'}</td></tr>
            )}
            {chargement && <tr><td style={S.td} colSpan={7}>Chargement…</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
