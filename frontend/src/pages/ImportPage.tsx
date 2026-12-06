// =============================================================================
// Import Excel des projets (lot E, L8) : 1. modèle, 2. analyse à blanc, 3. import.
//  • Déclarant / validateur : brouillons non soumis de SON entité (circuit habituel).
//  • Administrateur : reprise initiale, projets « Actif », motif obligatoire.
// Rien n'est enregistré tant que le fichier contient des erreurs (le serveur refait
// l'analyse au moment de l'import).
// =============================================================================
import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { importApi, type ResultatAnalyse, type ResultatImport } from '../api/import';
import { EnTetePage } from '../components/EnTetePage';
import { Icone } from '../components/Icones';
import { useToast } from '../components/toastContexte';
import { formatMontant } from '../lib/format';
import { C, ui } from '../styles/theme';
import { t } from '../i18n';

const msgErreur = (e: unknown, defaut: string) =>
  (e as { response?: { data?: { error?: string } } }).response?.data?.error ?? defaut;

export function ImportPage() {
  const { can } = useAuth();
  const toast = useToast();
  const reprise = can('projet:edit:all'); // Administrateur : reprise initiale
  const [fichier, setFichier] = useState<File | null>(null);
  const [analyse, setAnalyse] = useState<ResultatAnalyse | null>(null);
  const [resultat, setResultat] = useState<ResultatImport | null>(null);
  const [motif, setMotif] = useState('');
  const [enCours, setEnCours] = useState(false);
  const champ = useRef<HTMLInputElement>(null);

  const choisir = (f: File | null) => { setFichier(f); setAnalyse(null); setResultat(null); };
  const modele = async () => {
    try { await importApi.modele(); } catch (e) { toast.erreur(msgErreur(e, t('Téléchargement impossible.'))); }
  };
  const analyser = async () => {
    if (!fichier) return;
    setEnCours(true);
    try { setAnalyse(await importApi.analyser(fichier)); } catch (e) { toast.erreur(msgErreur(e, t("L'analyse a échoué."))); }
    finally { setEnCours(false); }
  };
  const importer = async () => {
    if (!fichier || !analyse) return;
    const n = analyse.projets.length;
    const r = await toast.confirmer({
      titre: t('Importer les projets'),
      message: reprise
        ? t('{n} projet(s) seront intégrés directement au registre (statut Actif). Confirmer ?', { n })
        : t('{n} projet(s) seront créés en brouillon pour votre entité. Confirmer ?', { n }),
      labelConfirmer: t('Importer'),
    });
    if (!r.ok) return;
    setEnCours(true);
    try {
      const res = await importApi.executer(fichier, reprise ? motif.trim() : undefined);
      setResultat(res);
      setAnalyse(null);
      toast.succes(t('{n} projet(s) importé(s).', { n: res.projets.length }));
    } catch (e) {
      const data = (e as { response?: { data?: { erreurs?: ResultatAnalyse['erreurs'] } } }).response?.data;
      if (data?.erreurs && analyse) setAnalyse({ ...analyse, erreurs: data.erreurs, projets: [] });
      toast.erreur(msgErreur(e, t("L'import a échoué.")));
    } finally {
      setEnCours(false);
    }
  };

  const pret = !!analyse && analyse.erreurs.length === 0 && analyse.projets.length > 0;
  const motifOk = !reprise || motif.trim().length >= 3;

  return (
    <div className="page">
      <EnTetePage icone="declarer" surtitre={reprise ? t('Administration — reprise initiale') : t('Workflow 1 — Déclaration')}
        titre={t('Importer des projets depuis Excel')}
        retour={reprise ? { vers: '/admin', libelle: t('Administration') } : { vers: '/declarer', libelle: t('Déclarer un projet') }}
        sous={reprise
          ? t('Reprise initiale : projets de toutes les entités, intégrés directement au registre (statut Actif). Un motif est obligatoire ; l’opération est journalisée.')
          : t('Les projets sont créés en brouillon non soumis pour votre entité ; vous les soumettez ensuite au circuit de validation habituel.')} />

      <div style={ui.carte}>
        <div style={S.etape}><span style={S.num}>1</span> {t('Télécharger le modèle')}</div>
        <p style={S.texte}>{t('Le modèle contient les feuilles Projets, Financements et Provinces, reliées par le code projet, avec les listes de valeurs autorisées et un mode d’emploi.')}</p>
        <button style={ui.btn} onClick={modele}><Icone nom="telecharger" taille={15} /> {t('Télécharger le modèle Excel')}</button>
      </div>

      <div style={ui.carte}>
        <div style={S.etape}><span style={S.num}>2</span> {t('Déposer le fichier et l’analyser')}</div>
        <p style={S.texte}>{t('L’analyse vérifie chaque ligne sans rien enregistrer. Classeur .xlsx, 2 Mo et 500 projets au plus.')}</p>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <input ref={champ} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            style={{ display: 'none' }} onChange={(e) => choisir(e.target.files?.[0] ?? null)} />
          <button style={ui.btn} onClick={() => champ.current?.click()}><Icone nom="trombone" taille={15} /> {t('Choisir un fichier')}</button>
          <span style={{ fontSize: 12.5, color: fichier ? C.encre : C.doux }}>{fichier ? fichier.name : t('Aucun fichier choisi')}</span>
          <button style={ui.btnPrimaire} disabled={!fichier || enCours} onClick={analyser}>
            <Icone nom="recherche" taille={15} /> {enCours && !analyse ? t('Analyse…') : t('Analyser')}
          </button>
        </div>

        {analyse && (
          <div style={{ marginTop: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: 12.5, color: C.texte }}>
              {t('{p} projet(s), {f} ligne(s) de financement, {v} ligne(s) de province lues.', { p: analyse.lignes.projets, f: analyse.lignes.financements, v: analyse.lignes.provinces })}
            </div>
            {analyse.erreurs.length > 0 ? (
              <>
                <div style={ui.erreur}><Icone nom="alerte" taille={16} /> {t('{n} erreur(s) à corriger dans le fichier, puis déposez-le de nouveau. Aucun projet n’a été enregistré.', { n: analyse.erreurs.length })}</div>
                <div style={{ overflowX: 'auto' }}>
                  <table style={ui.table}>
                    <thead><tr><th style={ui.th}>{t('Feuille')}</th><th style={ui.th}>{t('Ligne')}</th><th style={ui.th}>{t('Colonne')}</th><th style={ui.th}>{t('Erreur')}</th></tr></thead>
                    <tbody>
                      {analyse.erreurs.map((e, i) => (
                        <tr key={i}>
                          <td style={ui.td}>{e.feuille}</td><td style={ui.td}>{e.ligne ?? '—'}</td>
                          <td style={ui.td}>{e.colonne ?? '—'}</td><td style={{ ...ui.td, color: C.rougeFonce }}>{e.message}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              <div style={ui.succes}><Icone nom="coche" taille={16} /> {t('Aucune erreur : {n} projet(s) prêt(s) à être importé(s).', { n: analyse.projets.length })}</div>
            )}
            {analyse.avertissements.map((a) => <div key={a} style={ui.alerte}><Icone nom="info" taille={16} /> {a}</div>)}
            {analyse.projets.length > 0 && (
              <div style={{ overflowX: 'auto' }}>
                <table style={ui.table}>
                  <thead>
                    <tr>
                      <th style={ui.th}>{t('Ligne')}</th><th style={ui.th}>{t('Code projet')}</th><th style={ui.th}>{t('Projet')}</th>
                      <th style={ui.th}>{t('Entité')}</th><th style={{ ...ui.th, textAlign: 'right' }}>{t('Engagé')}</th>
                      <th style={ui.th}>{t('Bailleurs')}</th><th style={ui.th}>{t('Provinces')}</th><th style={ui.th}>NNO</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analyse.projets.map((p) => (
                      <tr key={p.code_projet}>
                        <td style={ui.td}>{p.ligne}</td><td style={{ ...ui.td, fontWeight: 700 }}>{p.code_projet}</td><td style={ui.td}>{p.nom}</td>
                        <td style={ui.td}>{p.entite ?? '—'}</td><td style={{ ...ui.td, textAlign: 'right' }}>{formatMontant(p.montant_engage)}</td>
                        <td style={ui.td}>{p.nb_bailleurs}</td><td style={ui.td}>{p.national ? t('National') : p.nb_provinces}</td>
                        <td style={ui.td}>{p.nno_requise ? t('Requise') : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {pret && (
        <div style={ui.carte}>
          <div style={S.etape}><span style={S.num}>3</span> {t('Importer')}</div>
          {reprise && (
            <label style={{ display: 'block', marginBottom: 12 }}>
              <span style={ui.label}>{t('Motif de la reprise (obligatoire, journalisé)')}</span>
              <textarea style={{ ...ui.input, minHeight: 70 }} value={motif} onChange={(e) => setMotif(e.target.value)} maxLength={1000}
                placeholder={t('Ex. : reprise du registre tenu sur tableur jusqu’en 2026')} />
            </label>
          )}
          <button style={ui.btnSucces} disabled={enCours || !motifOk} onClick={importer}>
            <Icone nom="envoyer" taille={15} /> {enCours ? t('Import en cours…') : t('Importer {n} projet(s)', { n: analyse!.projets.length })}
          </button>
        </div>
      )}

      {resultat && (
        <div style={ui.carte}>
          <div style={ui.succes}><Icone nom="coche" taille={16} />
            {resultat.mode === 'reprise'
              ? t('{n} projet(s) intégré(s) au registre.', { n: resultat.projets.length })
              : t('{n} brouillon(s) créé(s) : ouvrez-les pour les vérifier puis les soumettre (ils figurent aussi dans « À traiter »).', { n: resultat.projets.length })}
          </div>
          <ul style={{ margin: '12px 0 0 18px', fontSize: 12.5, lineHeight: 1.9 }}>
            {resultat.projets.map((p) => (
              <li key={p.id}>
                <Link style={ui.lien} to={resultat.mode === 'reprise' ? `/projets/${p.id}` : `/declarer?projet=${p.id}`}>{p.code_projet}</Link> — {p.nom}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

const S: Record<string, React.CSSProperties> = {
  etape: { display: 'flex', alignItems: 'center', gap: 10, fontSize: 15, fontWeight: 800, color: C.encre, marginBottom: 6 },
  num: {
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 26, height: 26, borderRadius: 999,
    background: C.nuit, color: '#fff', fontSize: 13, fontWeight: 800,
  },
  texte: { fontSize: 12.5, color: C.doux, margin: '0 0 12px' },
};
