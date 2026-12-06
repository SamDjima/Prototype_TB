// =============================================================================
// Bilan semestriel (lot E, L13) — page imprimable (PDF par le navigateur) et export
// Excel. Valeurs figées à l'arrêté, comparées à l'arrêté précédent. Admin, DG, DSO.
// =============================================================================
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { bilanApi, type AgregatBilan, type Bilan } from '../api/bilan';
import { EnTetePage } from '../components/EnTetePage';
import { BoutonExporter } from '../components/BoutonExporter';
import { StatutBadge } from '../components/WorkflowSteps';
import { Icone } from '../components/Icones';
import { formatDate, formatMontant, formatNombre, libSemestre } from '../lib/format';
import { t, locale } from '../i18n';
import '../styles/bilan.css';

const msgErreur = (e: unknown, defaut: string) =>
  (e as { response?: { data?: { error?: string } } }).response?.data?.error ?? defaut;

// Indicateurs exprimés en USD ou en pourcentage (le reste en nombre).
const estMontant = (i: string) => i.includes('(USD)');
const estPct = (i: string) => i.includes('(%)');

function valeur(i: string, v: number | null): string {
  if (v === null) return '—';
  if (estMontant(i)) return formatMontant(v);
  if (estPct(i)) return `${v.toLocaleString(locale(), { maximumFractionDigits: 1 })} %`;
  return formatNombre(v);
}

function Evolution({ v, montant = false, pct = false, inverse = false }: { v: number | null; montant?: boolean; pct?: boolean; inverse?: boolean }) {
  if (v === null) return <span className="bi-neutre">—</span>;
  if (v === 0) return <span className="bi-neutre">=</span>;
  // « inverse » : une hausse est défavorable (projets dormants, à actualiser).
  const favorable = inverse ? v < 0 : v > 0;
  const texte = montant ? formatMontant(Math.abs(v)) : pct ? `${Math.abs(v).toLocaleString(locale(), { maximumFractionDigits: 1 })} pt` : formatNombre(Math.abs(v));
  return <span className={favorable ? 'bi-hausse' : 'bi-baisse'}>{v > 0 ? '▲' : '▼'} {texte}</span>;
}

function TableAgregats({ titre, cle, lignes, comparer }: { titre: string; cle: string; lignes: AgregatBilan[]; comparer: boolean }) {
  const total = (k: 'engage' | 'approuve' | 'decaisse') => lignes.reduce((s, l) => s + l[k], 0);
  return (
    <section className="bi-carte">
      <h2>{titre}</h2>
      <table className="bi-table">
        <thead>
          <tr>
            <th>{cle}</th><th className="n">{t('Projets')}</th><th className="n">{t('Engagé')}</th>
            <th className="n">{t('Approuvé')}</th><th className="n">{t('Décaissé')}</th>
            {comparer && <th className="n">{t('Évolution du décaissé')}</th>}
          </tr>
        </thead>
        <tbody>
          {lignes.map((l) => (
            <tr key={l.cle}>
              <td>{l.cle === 'National' ? t('National') : l.cle}</td><td className="n">{l.nb}</td>
              <td className="n">{formatMontant(l.engage)}</td><td className="n">{formatMontant(l.approuve)}</td>
              <td className="n">{formatMontant(l.decaisse)}</td>
              {comparer && <td className="n"><Evolution v={l.evolution_decaisse} montant /></td>}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td>{t('Total')}</td><td />
            <td className="n">{formatMontant(total('engage'))}</td><td className="n">{formatMontant(total('approuve'))}</td>
            <td className="n">{formatMontant(total('decaisse'))}</td>{comparer && <td />}
          </tr>
        </tfoot>
      </table>
    </section>
  );
}

export function BilanPage() {
  const [bilan, setBilan] = useState<Bilan | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [choix, setChoix] = useState<string>(''); // « 2026-1 » ; vide = dernier arrêté
  const [entite, setEntite] = useState<string>(''); // vide = toutes les entités (lecture globale)

  useEffect(() => {
    const [a, s] = choix ? choix.split('-').map(Number) : [];
    bilanApi.lire(a, s, entite || undefined).then((b) => { setBilan(b); setErreur(null); })
      .catch((e) => setErreur(msgErreur(e, t('Aucun arrêté semestriel disponible.'))));
  }, [choix, entite]);

  if (erreur && !bilan) {
    return (
      <div className="page">
        <EnTetePage icone="tendance" surtitre={t('Suivi semestriel')} titre={t('Bilan semestriel')} />
        <div className="bi-carte bi-vide"><Icone nom="info" /> {erreur}</div>
      </div>
    );
  }
  if (!bilan) return <div className="page"><div className="bi-carte bi-vide">{t('Chargement…')}</div></div>;

  const { semestre: s0, precedent: p0 } = bilan;
  // Libellés de semestre dans la langue de l'interface (S1 / H1).
  const s = { ...s0, libelle: libSemestre(s0.semestre, s0.annee) };
  const p = p0 ? { ...p0, libelle: libSemestre(p0.semestre, p0.annee) } : null;
  const comparer = !!p;
  const aSuivre = bilan.projets.filter((x) => x.etat !== 'a_jour');
  const inverse = (i: string) => i === 'Projets à actualiser' || i === 'Projets dormants';

  return (
    <div className="page bi-page">
      <EnTetePage icone="tendance" surtitre={t('Suivi semestriel')}
        titre={t('Bilan semestriel — {s}', { s: s.libelle })}
        sous={`${bilan.entite ? `${bilan.entite.nom} · ` : bilan.entites ? `${t('Toutes les entités')} · ` : ''}${p
          ? t("Valeurs figées à l'arrêté du {d}, comparées à l'arrêté {p}.", { d: formatDate(s.date_arrete), p: p.libelle })
          : t("Valeurs figées à l'arrêté du {d} (premier arrêté : pas de comparaison).", { d: formatDate(s.date_arrete) })}`}
        actions={(
          <>
            {bilan.entites && (
              <label className="bi-choix">
                <span>{t('Entité')}</span>
                <select value={entite} onChange={(e) => setEntite(e.target.value)} aria-label={t('Entité du bilan')}>
                  <option value="">{t('Toutes les entités')}</option>
                  {bilan.entites.map((x) => <option key={x.id} value={x.id}>{x.nom}</option>)}
                </select>
              </label>
            )}
            <label className="bi-choix">
              <span>{t('Arrêté')}</span>
              <select value={choix || `${s.annee}-${s.semestre}`} onChange={(e) => setChoix(e.target.value)} aria-label={t('Arrêté semestriel')}>
                {bilan.disponibles.map((d) => (
                  <option key={`${d.annee}-${d.semestre}`} value={`${d.annee}-${d.semestre}`}>{libSemestre(d.semestre, d.annee)}</option>
                ))}
              </select>
            </label>
            <BoutonExporter jeu="bilan" titre={t('Bilan semestriel — {s}', { s: s.libelle })}
              parametres={() => ({
                annee: s.annee, semestre: s.semestre, ...(bilan.entite ? { entite: bilan.entite.id } : {}),
                filtres: `${s.libelle}${p ? ` / ${p.libelle}` : ''}${bilan.entite ? ` · ${bilan.entite.nom}` : ''}`,
              })} />
          </>
        )} />

      {/* En-tête réservé à l'impression : identifie le document. */}
      <div className="bi-imprime">
        <strong>{t('AND — Registre national du financement climatique')}</strong>
        {bilan.entite && <span>{t('Entité')} : {bilan.entite.nom}</span>}
        <span>{t('Document généré le {d}', { d: new Date().toLocaleDateString(locale()) })} · {t('Montants en USD')}</span>
      </div>

      <section className="bi-carte">
        <h2>{t('Synthèse')}</h2>
        <table className="bi-table">
          <thead>
            <tr>
              <th>{t('Indicateur')}</th><th className="n">{s.libelle}</th>
              {comparer && <><th className="n">{p!.libelle}</th><th className="n">{t('Évolution')}</th></>}
            </tr>
          </thead>
          <tbody>
            {bilan.synthese.map((i) => (
              <tr key={i.indicateur}>
                <td>{t(i.indicateur)}</td>
                <td className="n fort">{valeur(i.indicateur, i.valeur)}</td>
                {comparer && (
                  <>
                    <td className="n">{valeur(i.indicateur, i.precedent)}</td>
                    <td className="n"><Evolution v={i.evolution} montant={estMontant(i.indicateur)} pct={estPct(i.indicateur)} inverse={inverse(i.indicateur)} /></td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="bi-note">{t('Montants répartis selon les parts saisies par province et par bailleur. Les indicateurs physiques (CO₂, superficie, bénéficiaires) ne sont pas répartis.')}</p>
      </section>

      <div className="bi-grille">
        <TableAgregats titre={t('Par secteur')} cle={t('Secteur')} lignes={bilan.par_secteur} comparer={comparer} />
        <TableAgregats titre={t('Par province')} cle={t('Province')} lignes={bilan.par_province} comparer={comparer} />
      </div>
      <TableAgregats titre={t('Par bailleur (part de chaque bailleur)')} cle={t('Bailleur')} lignes={bilan.par_bailleur} comparer={comparer} />

      <section className="bi-carte">
        <h2>{t('Projets à suivre')} <span className="bi-compte">{aSuivre.length}</span></h2>
        {aSuivre.length === 0
          ? <p className="bi-note">{t('Tous les projets sont à jour à cet arrêté.')}</p>
          : (
            <table className="bi-table">
              <thead><tr><th>{t('Projet')}</th><th>{t('Entité')}</th><th>{t('État à l’arrêté')}</th><th>{t('État précédent')}</th><th className="n">{t('Avancement')}</th></tr></thead>
              <tbody>
                {aSuivre.map((x) => (
                  <tr key={x.id}>
                    <td><Link to={`/projets/${x.id}`} className="bi-lien">{x.code_projet}</Link> {x.nom}</td>
                    <td>{x.entite}</td>
                    <td><StatutBadge statut={x.etat} /></td>
                    <td>{x.etat_precedent ? <StatutBadge statut={x.etat_precedent} /> : '—'}</td>
                    <td className="n">{x.avancement} %</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
      </section>

      <section className="bi-carte">
        <h2>{t('Projets à l’arrêté')} <span className="bi-compte">{bilan.projets.length}</span></h2>
        <table className="bi-table bi-table-dense">
          <thead>
            <tr>
              <th>{t('Projet')}</th><th>{t('Secteur')}</th><th>{t('Bailleurs')}</th>
              <th className="n">{t('Engagé')}</th><th className="n">{t('Décaissé')}</th>
              {comparer && <th className="n">{t('Évolution du décaissé')}</th>}
              <th className="n">{t('Avancement')}</th><th>{t('Suivi')}</th>
            </tr>
          </thead>
          <tbody>
            {bilan.projets.map((x) => (
              <tr key={x.id}>
                <td><Link to={`/projets/${x.id}`} className="bi-lien">{x.code_projet}</Link><div className="bi-sous">{x.nom}</div></td>
                <td>{x.secteur}</td><td>{x.bailleurs || '—'}</td>
                <td className="n">{formatMontant(x.engage, true)}</td><td className="n">{formatMontant(x.decaisse, true)}</td>
                {comparer && <td className="n"><Evolution v={x.evolution_decaisse} montant /></td>}
                <td className="n">{x.avancement} %{x.corrige && <span className="bi-corrige" title={t('Instantané corrigé')}> *</span>}</td>
                <td><StatutBadge statut={x.etat} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        {bilan.projets.some((x) => x.corrige) && <p className="bi-note">* {t('Instantané corrigé après l’arrêté (correction motivée, journalisée).')}</p>}
      </section>
    </div>
  );
}
