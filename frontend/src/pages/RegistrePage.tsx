import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { projetsApi, type ProjetListe, type DonneesReference } from '../api/projets';
import { useAuth } from '../auth/AuthContext';
import { StatutBadge } from '../components/WorkflowSteps';
import { ActionsIcones } from '../components/ActionsIcones';
import { Jauge } from '../components/Jauge';
import { tauxDecaissement } from '../lib/format';
import { formatMontant, formatDate } from '../lib/format';
import { evaluerDateFin } from '../lib/dateFin';
import { EnTetePage } from '../components/EnTetePage';
import { BoutonExporter } from '../components/BoutonExporter';
import { decrireFiltres, type ParametresExport } from '../api/exports';
import { Icone } from '../components/Icones';
import { LogoEntite } from '../components/LogoEntite';
import { C, ui } from '../styles/theme';
import { t } from '../i18n';

type Entite = DonneesReference['institutions'][number];
type Vue = 'projets' | 'entites';

interface FiltresRegistre {
  recherche: string; secteur: string; province: string; bailleur: string;
  statut: string; pipeline: string; typeAction: string; annee: string; suivi: string;
}
const FILTRES_REG_VIDES: FiltresRegistre = {
  recherche: '', secteur: '', province: '', bailleur: '', statut: '', pipeline: '', typeAction: '', annee: '', suivi: '',
};

// Signalement NNO (décision du 04/12/2026) : simple icône au registre ; le PDF ne
// s'ouvre que depuis la fiche, pour l'entité et le DSO.
function NnoIcon({ requise, validee, fournie }: { requise: boolean; validee: boolean; fournie: boolean }) {
  const pastille = (titre: string, nom: 'coche' | 'nno' | 'alerte', fg: string, bg: string) => (
    <span title={t(titre)} aria-label={t(titre)} role="img"
      style={{ display: 'inline-grid', placeItems: 'center', width: 28, height: 28, borderRadius: 9, color: fg, background: bg }}>
      <Icone nom={nom} taille={15} />
    </span>
  );
  if (!requise) return <span title={t('NNO non requise')} style={{ color: '#D0D5DD' }}>—</span>;
  if (validee) return pastille('NNO fournie et validée par le DSO', 'coche', '#067647', '#DCFAE6');
  if (fournie) return pastille('NNO fournie — vérification DSO en attente', 'nno', '#B54708', '#FEF0C7');
  return pastille('NNO requise, non fournie', 'alerte', '#C4320A', '#FFEAD5');
}

// Statut affiché : circuit tant que le projet n'est pas au registre, puis statut du projet
// et, s'il y a lieu, l'état de suivi (à actualiser / dormant).
function StatutRegistre({ p }: { p: ProjetListe }) {
  if (p.statut_registre !== 'Actif') {
    const soumis = p.statut_registre === 'Brouillon' && p.soumis;
    return <StatutBadge statut={soumis ? 'soumis_entite' : p.statut_registre} libelle={soumis ? t("Soumis à l'entité") : undefined} />;
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 3, alignItems: 'flex-start' }}>
      <StatutBadge statut={p.statut_projet} />
      {p.etat_suivi && p.etat_suivi !== 'a_jour' && <StatutBadge statut={p.etat_suivi} />}
    </div>
  );
}

// Cofinancement et multi-provinces (lot B) : un projet apparaît sous chacune de ses provinces
// et chacun de ses bailleurs ; « National » forme une catégorie à part.
const provincesDe = (p: ProjetListe): string[] =>
  p.est_national ? ['National'] : (p.localisations?.provinces ?? []).map((x) => x.province ?? '').filter(Boolean);
const bailleursDe = (p: ProjetListe): string[] => (p.financements ?? []).map((l) => l.bailleur_code ?? '').filter(Boolean);
const texteProvinces = (p: ProjetListe): string => {
  if (p.est_national) return t('National');
  const l = p.localisations?.provinces ?? [];
  return l.length > 1 ? l.map((x) => `${x.province} (${Number(x.part_pct)} %)`).join(', ') : (l[0]?.province ?? p.province ?? '—');
};
const texteBailleurs = (p: ProjetListe): string => {
  const l = p.financements ?? [];
  return l.length ? l.map((x) => `${x.bailleur_code}${l.length > 1 && x.principal ? ` (${t('principal')})` : ''}`).join(', ') : (p.bailleur ?? '—');
};

// Colonnes regroupées (9 au lieu de 14) pour que le tableau tienne sans défilement
// horizontal sur un écran courant : les informations liées sont empilées dans une cellule.
const COLS_PROJETS = [
  'Projet', 'Secteur · Province', 'Financement', 'Mise en œuvre', 'NNO', 'Statut',
  'Dates', 'Progression',
];

// En-têtes triables → clé de tri (clic sur l'en-tête). « Dates » trie par date de début.
const TRI_COLS: Record<string, keyof ProjetListe | undefined> = {
  Projet: 'code_projet', 'Secteur · Province': 'secteur', Financement: 'montant_approuve',
  'Mise en œuvre': 'partenaire_execution', Dates: 'date_debut',
};

// Liste déroulante de filtre générique.
function FSelect({ val, onCh, ph, options, labels }: {
  val: string; onCh: (v: string) => void; ph: string; options: string[]; labels?: Record<string, string>;
}) {
  return (
    <select style={S.fSelect} value={val} onChange={(e) => onCh(e.target.value)}>
      <option value="">{ph}</option>
      {options.map((o) => <option key={o} value={o}>{t(labels?.[o] ?? o)}</option>)}
    </select>
  );
}

export function RegistrePage() {
  const { can, user } = useAuth();
  const nav = useNavigate();
  const [vue, setVue] = useState<Vue>('projets');
  const [projets, setProjets] = useState<ProjetListe[]>([]);
  const [entites, setEntites] = useState<Entite[]>([]);
  const [erreur, setErreur] = useState<string | null>(null);
  const [filtres, setFiltres] = useState<FiltresRegistre>(FILTRES_REG_VIDES);
  const [tri, setTri] = useState<{ col: keyof ProjetListe; dir: 1 | -1 }>({ col: 'code_projet', dir: 1 });
  const fset = <K extends keyof FiltresRegistre>(k: K, v: FiltresRegistre[K]) => setFiltres((f) => ({ ...f, [k]: v }));

  const charger = useCallback(() => {
    projetsApi.liste().then((d) => setProjets(d.projets)).catch(() => setErreur(t('Impossible de charger le registre.')));
    projetsApi.reference().then((r) => setEntites(r.institutions)).catch(() => {});
  }, []);

  useEffect(() => charger(), [charger]);

  // Crayon par ligne : il mène à l'action réellement disponible pour ce profil sur ce projet.
  //  - auteur d'un brouillon non soumis (dont un projet rejeté) → formulaire de modification ;
  //  - membre de l'entité sur un projet actif → mise à jour, soumise au circuit de validation ;
  //  - validateur de l'entité / DSO avec une décision en attente → actions de la fiche ;
  //  - administration (NNO, suppression) → actions de la fiche.
  // Le contrôle réel reste côté serveur.
  const actionCrayon = (p: ProjetListe): { lien: string; titre: string } | null => {
    const membre = !!user?.institution_id && p.institution_id === user.institution_id;
    if (p.statut_registre === 'Brouillon' && !p.soumis && p.cree_par === user?.id && can('projet:create')) {
      return { lien: `/declarer?projet=${p.id}`, titre: t('Modifier le brouillon') };
    }
    if (p.statut_registre === 'Brouillon' && p.soumis && membre && p.cree_par !== user?.id && can('projet:validate:tech')) {
      return { lien: `/projets/${p.id}?action=1`, titre: t('Valider ou rejeter') };
    }
    if (['Validé tech.', 'En attente NNO', 'Validé nat.'].includes(p.statut_registre) && can('projet:validate:nat')) {
      return { lien: `/projets/${p.id}?action=1`, titre: t('Validation nationale') };
    }
    if (p.statut_registre === 'Actif' && membre && can('suivi:create')) {
      return { lien: `/suivi?nouvelle&projet=${p.id}`, titre: t('Mettre à jour (soumis à validation)') };
    }
    if (can('nno:manage') || can('projet:delete')) {
      return { lien: `/projets/${p.id}?action=1`, titre: t('Actions') };
    }
    return null;
  };

  // Options de filtres déduites des données (déjà scopées RBAC côté serveur).
  const opt = (sel: (p: ProjetListe) => string | null | undefined) =>
    [...new Set(projets.map(sel).filter(Boolean))].sort() as string[];
  const optMulti = (sel: (p: ProjetListe) => string[]) => [...new Set(projets.flatMap(sel))].sort();

  // Filtrage cumulable (intersection) + recherche (nom, ID national, bailleur).
  const projetsFiltres = projets.filter((p) => {
    const f = filtres;
    if (f.secteur && p.secteur !== f.secteur) return false;
    if (f.province && !provincesDe(p).includes(f.province)) return false;
    if (f.bailleur && !bailleursDe(p).includes(f.bailleur)) return false;
    if (f.statut === 'Soumis') { if (!(p.statut_registre === 'Brouillon' && p.soumis)) return false; }
    else if (f.statut && p.statut_registre !== f.statut) return false;
    if (f.suivi && (p.etat_suivi ?? '') !== f.suivi) return false;
    if (f.pipeline && p.pipeline !== f.pipeline) return false;
    if (f.typeAction && p.type_action !== f.typeAction) return false;
    if (f.annee && String(p.annee_declaration) !== f.annee) return false;
    if (f.recherche) {
      const q = f.recherche.toLowerCase();
      const cible = `${p.nom} ${p.code_projet} ${bailleursDe(p).join(' ')}`.toLowerCase();
      if (!cible.includes(q)) return false;
    }
    return true;
  });

  const projetsTries = [...projetsFiltres].sort((a, b) => {
    const va = a[tri.col], vb = b[tri.col];
    if (va == null) return 1;
    if (vb == null) return -1;
    return (va < vb ? -1 : va > vb ? 1 : 0) * tri.dir;
  });

  const trier = (col: keyof ProjetListe) =>
    setTri((tx) => ({ col, dir: tx.col === col && tx.dir === 1 ? -1 : 1 }));

  const filtreActif = Object.values(filtres).some((v) => v !== '');
  // Exports (lot E) : liste filtrée et triée de l'écran ; l'onglet Entités transmet la sienne.
  const selEntites = useRef<{ ids: string[]; filtres?: string }>({ ids: [] });
  const parametresExport = (): ParametresExport => (vue === 'projets'
    ? {
        ids: projetsTries.map((p) => p.id),
        filtres: decrireFiltres([
          [t('Recherche'), filtres.recherche], [t('Secteur'), filtres.secteur], [t('Province'), filtres.province],
          [t('Bailleur'), filtres.bailleur], [t("Type d'action"), filtres.typeAction], [t('Année'), filtres.annee],
          [t('Statut'), filtres.statut], [t('Suivi'), filtres.suivi], [t('Pipeline'), filtres.pipeline],
        ]),
      }
    : { ids: selEntites.current.ids, filtres: selEntites.current.filtres });

  // La colonne « Actions » (icônes 👁️/✏️) est toujours présente : 👁️ ouvre la fiche.
  const colonneActions = true;

  const onglets: { cle: Vue; label: string; n: number }[] = [
    { cle: 'projets', label: t('Projets'), n: projets.length },
    { cle: 'entites', label: t('Entités'), n: entites.length },
  ];

  return (
    <div className="page">
    <EnTetePage icone="registre" surtitre={t('Registre national')} titre={t('Registre climat du Gabon / AND')}
      sous={t('{p} projet(s) visibles · {e} entité(s) référencée(s)', { p: projets.length, e: entites.length })}
      actions={vue === 'projets' || can('registre:read:all') ? (
        // Entités : export réservé à la lecture globale (Admin, DG, DSO). Projets : un membre
        // d'entité n'exporte que ceux de son entité (le serveur applique ce périmètre).
        <BoutonExporter jeu={vue === 'projets' ? 'projets' : 'entites'}
          titre={vue === 'projets' ? t('Registre des projets') : t('Registre des entités')} parametres={parametresExport} />
      ) : undefined} />
    <div style={S.card}>
      {/* Sélecteur de vue */}
      <div style={S.tabs}>
        {onglets.map((o) => (
          <button
            key={o.cle}
            onClick={() => setVue(o.cle)}
            style={{ ...S.tab, ...(vue === o.cle ? S.tabActive : {}) }}
          >
            {o.label} <span style={S.tabCount}>{o.n}</span>
          </button>
        ))}
      </div>

      {erreur && <div style={S.error}>{erreur}</div>}

      {vue === 'projets' && (
        <>
          {/* Barre de filtres (§5) — filtrage cumulable, recalcul instantané */}
          <div style={S.filtres}>
            <label style={S.recherche}>
              <Icone nom="recherche" taille={16} />
              <input style={S.rechercheChamp} placeholder={t('Nom, ID national, bailleur…')} aria-label={t('Rechercher un projet')}
                value={filtres.recherche} onChange={(e) => fset('recherche', e.target.value)} />
            </label>
            <FSelect val={filtres.secteur} onCh={(v) => fset('secteur', v)} ph={t('Secteur')} options={opt((p) => p.secteur)} />
            <FSelect val={filtres.province} onCh={(v) => fset('province', v)} ph={t('Province')} options={optMulti(provincesDe)} />
            <FSelect val={filtres.bailleur} onCh={(v) => fset('bailleur', v)} ph={t('Bailleur')} options={optMulti(bailleursDe)} />
            <FSelect val={filtres.typeAction} onCh={(v) => fset('typeAction', v)} ph={t("Type d'action")} options={opt((p) => p.type_action)} />
            <FSelect val={filtres.annee} onCh={(v) => fset('annee', v)} ph={t('Année')} options={opt((p) => p.annee_declaration != null ? String(p.annee_declaration) : null)} />
            <FSelect val={filtres.statut} onCh={(v) => fset('statut', v)} ph={t('Statut')}
              options={['Brouillon', 'Soumis', 'Validé tech.', 'En attente NNO', 'Validé nat.', 'Actif']}
              labels={{ Soumis: "Soumis à l'entité" }} />
            <FSelect val={filtres.suivi} onCh={(v) => fset('suivi', v)} ph={t('Suivi')}
              options={['a_jour', 'a_actualiser', 'dormant']} labels={{ a_jour: 'À jour', a_actualiser: 'À actualiser', dormant: 'Dormant' }} />
            <FSelect val={filtres.pipeline} onCh={(v) => fset('pipeline', v)} ph={t('Pipeline')}
              options={['actif_finance', 'amont_non_finance']} labels={{ actif_finance: 'Actif', amont_non_finance: 'Amont' }} />
            {filtreActif && <button style={S.resetBtn} onClick={() => setFiltres(FILTRES_REG_VIDES)}><Icone nom="croix" taille={12} /> {t('Réinitialiser')}</button>}
          </div>
          <div style={S.compteur}>{projetsTries.length} {t('projet(s)')}{filtreActif ? t(' (filtré)') : ''}</div>

        <div style={S.cadre}>
        <table style={S.table}>
          <thead>
            <tr>
              {COLS_PROJETS.map((h, i) => {
                const sc = TRI_COLS[h];
                const stick = i === 0 ? S.stickTh0 : null;
                return (
                  <th key={h} style={{ ...S.th, ...(sc ? { cursor: 'pointer' } : {}), ...(stick ?? {}) }} onClick={sc ? () => trier(sc) : undefined}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>{t(h)}{sc && tri.col === sc && <Icone nom={tri.dir === 1 ? 'trierHaut' : 'trierBas'} taille={12} />}</span>
                  </th>
                );
              })}
              {colonneActions && <th style={{ ...S.th, ...S.stickThD }}>{t('Actions')}</th>}
            </tr>
          </thead>
          <tbody>
            {projetsTries.map((p) => (
                <tr key={p.id}>
                  <td style={{ ...S.td, ...S.stickTd0 }}>
                    <span style={S.pid}>{p.code_projet}</span>
                    <button style={S.lienNom} onClick={() => nav(`/projets/${p.id}`)} title={t('Voir la fiche détaillée')}>
                      {p.nom}
                    </button>
                  </td>
                  <td style={{ ...S.td, ...S.celluleTexte }}>
                    <div style={S.ligne1}>{p.secteur}</div>
                    <div style={S.ligne2}>{texteProvinces(p)}</div>
                  </td>
                  <td style={{ ...S.td, ...S.celluleTexte }}>
                    <div style={{ ...S.ligne1, fontWeight: 700, whiteSpace: 'nowrap' }}>{formatMontant(p.montant_approuve, true)}</div>
                    <div style={S.ligne2}>{texteBailleurs(p)}</div>
                  </td>
                  <td style={{ ...S.td, ...S.celluleTexte }}>
                    <div style={S.ligne1}>{p.partenaire_execution ?? '—'}</div>
                    {p.programme && <div style={S.ligne2}>{p.programme}</div>}
                    {p.code_partenaire && <span style={{ ...S.code, display: 'inline-block', marginTop: 4 }}>{p.code_partenaire}</span>}
                  </td>
                  <td style={{ ...S.td, textAlign: 'center' }}>
                    <NnoIcon requise={p.nno_requise} validee={p.nno_validee} fournie={p.nno_fournie} />
                  </td>
                  <td style={S.td}><StatutRegistre p={p} /></td>
                  <td style={S.td}>
                    {/* Dates fusionnées : début (texte standard) au-dessus, fin (texte coloré, sans badge) en dessous. */}
                    <div style={S.dateHaut}>{formatDate(p.date_debut)}</div>
                    <div style={{ ...S.dateBas, color: evaluerDateFin(p.date_fin_prevue, p.statut_projet, p.prolonge).couleur }}>
                      {formatDate(p.date_fin_prevue)}
                    </div>
                  </td>
                  <td style={S.td}><Jauge pct={tauxDecaissement(p.montant_decaisse, p.montant_approuve)} /></td>
                  <td style={{ ...S.td, ...S.stickTdD }}>
                    {(() => {
                      const crayon = actionCrayon(p);
                      return (
                        <ActionsIcones
                          onVoir={() => nav(`/projets/${p.id}`)}
                          onModifier={crayon ? () => nav(crayon.lien) : undefined}
                          peutModifier={!!crayon}
                          titreModifier={crayon?.titre}
                        />
                      );
                    })()}
                  </td>
                </tr>
            ))}
            {projetsTries.length === 0 && (
              <tr>
                <td style={S.td} colSpan={COLS_PROJETS.length + (colonneActions ? 1 : 0)}>
                  {projets.length === 0 ? t('Aucun projet visible pour ce profil.') : t('Aucun projet ne correspond aux filtres.')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
        </div>
        </>
      )}

      {vue === 'entites' && <RegistreEntites entites={entites} selectionRef={selEntites} />}
    </div>
    </div>
  );
}

// Onglet « Entités » du Registre — lecture seule pour tous les profils (aucune action).
// Alimenté par les entités validées (données de référence). Filtres : catégorie / type / membre / accréditée.
// Remplace les anciens onglets « Membres permanents AND » et « Entités accréditées » (filtres membre / accréditée).
function RegistreEntites({ entites, selectionRef }: {
  entites: Entite[];
  selectionRef: React.MutableRefObject<{ ids: string[]; filtres?: string }>;
}) {
  const [fCat, setFCat] = useState('');
  const [fType, setFType] = useState('');
  const [fMembre, setFMembre] = useState(''); // '', 'oui', 'non'
  const [fAccred, setFAccred] = useState(''); // '', 'oui', 'non'

  const categories = [...new Set(entites.map((e) => e.categorie).filter(Boolean))].sort() as string[];
  const types = [...new Set(entites.map((e) => e.type).filter(Boolean))].sort() as string[];
  const filtres = entites.filter((e) => {
    if (fCat && e.categorie !== fCat) return false;
    if (fType && e.type !== fType) return false;
    if (fMembre === 'oui' && !e.statut_membre_and) return false;
    if (fMembre === 'non' && e.statut_membre_and) return false;
    if (fAccred === 'oui' && !e.statut_accreditee) return false;
    if (fAccred === 'non' && e.statut_accreditee) return false;
    return true;
  });
  const filtreActif = !!(fCat || fType || fMembre || fAccred);
  // Liste filtrée transmise au bouton « Exporter » de l'en-tête.
  useEffect(() => {
    selectionRef.current = {
      ids: filtres.map((e) => e.id),
      filtres: decrireFiltres([
        [t('Catégorie'), fCat], [t('Type'), fType],
        [t('Membre AND'), fMembre && (fMembre === 'oui' ? t('Oui') : t('Non'))],
        [t('Accréditée'), fAccred && (fAccred === 'oui' ? t('Oui') : t('Non'))],
      ]),
    };
  });

  return (
    <>
      <div style={S.filtres}>
        <FSelect val={fCat} onCh={setFCat} ph={t('Catégorie')} options={categories} />
        <FSelect val={fType} onCh={setFType} ph={t('Type')} options={types} />
        <select style={S.fSelect} value={fMembre} onChange={(e) => setFMembre(e.target.value)}>
          <option value="">{t('Membre AND (tous)')}</option>
          <option value="oui">{t('Membre')}</option>
          <option value="non">{t('Non membre')}</option>
        </select>
        <select style={S.fSelect} value={fAccred} onChange={(e) => setFAccred(e.target.value)}>
          <option value="">{t('Accréditée (toutes)')}</option>
          <option value="oui">{t('Accréditée')}</option>
          <option value="non">{t('Non accréditée')}</option>
        </select>
        {filtreActif && <button style={S.resetBtn} onClick={() => { setFCat(''); setFType(''); setFMembre(''); setFAccred(''); }}><Icone nom="croix" taille={12} /> {t('Réinitialiser')}</button>}
      </div>
      <div style={S.compteur}>{filtres.length} {t('entité(s)')}{filtreActif ? ` / ${entites.length}` : ''}</div>

      <table style={S.table}>
        <thead>
          <tr>
            {[t('Nom de l’entité'), t('Catégorie'), t('Type'), t('Membre AND'), t('Accréditée')].map((h) => (
              <th key={h} style={S.th}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {filtres.map((e) => (
            <tr key={e.id}>
              <td style={{ ...S.td, fontWeight: 600 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 12 }}>
                  <LogoEntite nom={e.nom} logoUrl={e.logo_url} /> {e.nom}
                </span>
              </td>
              <td style={S.td}>{e.categorie ?? '—'}</td>
              <td style={S.td}>{e.type ?? '—'}</td>
              <td style={S.td}><OuiNon on={e.statut_membre_and} /></td>
              <td style={S.td}><OuiNon on={e.statut_accreditee} /></td>
            </tr>
          ))}
          {filtres.length === 0 && (
            <tr>
              <td style={S.td} colSpan={5}>
                {entites.length === 0 ? t('Aucune entité enregistrée.') : t('Aucune entité ne correspond aux filtres.')}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </>
  );
}

function OuiNon({ on }: { on: boolean }) {
  return (
    <span style={{ ...ui.pastille, background: on ? '#DCFAE6' : '#F2F4F7', color: on ? '#067647' : '#98A2B3' }}>
      {on ? t('Oui') : t('Non')}
    </span>
  );
}

const S: Record<string, React.CSSProperties> = {
  card: { ...ui.carte, overflowX: 'auto' },
  tabs: { ...ui.onglets, marginBottom: 16 },
  filtres: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 },
  recherche: { ...ui.filtre, display: 'flex', alignItems: 'center', gap: 8, flex: '1 1 220px', minWidth: 180, color: C.pale, fontWeight: 400 },
  rechercheChamp: { border: 'none', outline: 'none', background: 'transparent', font: 'inherit', fontSize: 13, color: C.encre, flex: 1, boxShadow: 'none', minWidth: 0 },
  fInput: ui.filtre,
  fSelect: { ...ui.filtre, cursor: 'pointer', maxWidth: 165 },
  resetBtn: { ...ui.btnMini, height: 38, padding: '0 14px', color: C.rougeFonce, borderColor: '#FECDCA', background: C.rougeClair },
  exportBtn: ui.btnSucces,
  compteur: { fontSize: 12, color: C.doux, marginBottom: 10, fontWeight: 600 },
  cadre: { border: `1px solid ${C.ligne}`, borderRadius: 16, overflowX: 'auto' },
  // Colonnes fixes (sticky) au scroll horizontal (écrans étroits) : Projet (ID national + nom, §5)
  // à gauche, Actions à droite — toujours visibles.
  stickTd0: { position: 'sticky', left: 0, zIndex: 2, background: '#FFFFFF', minWidth: 210, maxWidth: 260, boxShadow: '6px 0 8px -6px rgba(16,24,40,.12)' },
  stickTh0: { position: 'sticky', left: 0, zIndex: 4, minWidth: 210, boxShadow: '6px 0 8px -6px rgba(16,24,40,.12)' },
  stickTdD: { position: 'sticky', right: 0, zIndex: 2, background: '#FFFFFF', boxShadow: '-6px 0 8px -6px rgba(16,24,40,.12)' },
  stickThD: { position: 'sticky', right: 0, zIndex: 4, boxShadow: '-6px 0 8px -6px rgba(16,24,40,.12)' },
  celluleTexte: { minWidth: 130, maxWidth: 210 },
  ligne1: { fontSize: 12.5, color: C.encre, lineHeight: 1.4 },
  ligne2: { fontSize: 11.5, color: C.doux, lineHeight: 1.4, marginTop: 2 },
  tab: ui.onglet,
  tabActive: ui.ongletActif,
  tabCount: ui.compteur,
  error: { ...ui.erreur, marginBottom: 12 },
  table: ui.table,
  th: ui.th,
  td: ui.td,
  dateHaut: { whiteSpace: 'nowrap', fontSize: 12.5, lineHeight: 1.5, color: C.encre },
  dateBas: { whiteSpace: 'nowrap', fontSize: 11.5, lineHeight: 1.5, color: C.doux, fontWeight: 600 },
  pid: ui.code,
  lienNom: { ...ui.lien, display: 'block', color: C.encre, fontSize: 12.5, textAlign: 'left', marginTop: 5, lineHeight: 1.35 },
  code: { ...ui.code, color: C.violet, background: C.violetClair },
  actionBtn: ui.btnMini,
};
