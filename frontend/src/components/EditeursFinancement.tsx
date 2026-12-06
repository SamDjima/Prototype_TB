// Éditeurs du cofinancement et des provinces (lot B).
//  • EditeurFinancements : une ligne par bailleur, un seul principal, montants en USD.
//    En mode « maj », le décaissement saisi est celui de la PÉRIODE (ajouté au cumul).
//  • EditeurLocalisations : provinces et parts (%) totalisant 100 %, ou « National ».
// Les contrôles sont refaits côté serveur : l'affichage ici n'est qu'une aide.
import type { CSSProperties } from 'react';
import type { DonneesReference, Localisations } from '../api/projets';
import { formatMontant } from '../lib/format';
import type { LigneSaisie } from '../lib/financement';
import { C, ui } from '../styles/theme';
import { Icone } from './Icones';
import { t } from '../i18n';

const st: Record<string, CSSProperties> = {
  table: { width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: 12.5, marginBottom: 8, border: `1px solid ${C.ligne}`, borderRadius: 14, overflow: 'hidden' },
  th: { ...ui.th, padding: '9px 10px' },
  td: { padding: '6px 10px', borderBottom: `1px solid ${C.ligne}`, verticalAlign: 'middle', color: C.texte },
  input: { ...ui.input, padding: '7px 10px', borderRadius: 10, fontSize: 12.5 },
  total: { fontWeight: 800, background: C.surfaceDouce },
  ajout: { ...ui.btnMini, border: `1px dashed ${C.sarcelle}`, color: C.sarcelle, background: '#F0FBFD' },
  retrait: { width: 28, height: 28, display: 'inline-grid', placeItems: 'center', background: C.rougeClair, border: '1px solid #FECDCA', borderRadius: 9, color: C.rougeFonce, cursor: 'pointer', padding: 0 },
  alerte: { fontSize: 12, color: C.rougeFonce, marginTop: 4, fontWeight: 600 },
  aide: { fontSize: 11.5, color: C.doux, marginTop: 4 },
};

const nombre = (v: string) => (v === '' ? 0 : Math.max(0, Number(v)));
const selectionner = (e: React.FocusEvent<HTMLInputElement>) => e.currentTarget.select();

export function EditeurFinancements({ lignes, onChange, reference, modeMaj = false, cumuls = {}, lectureSeule = false }: {
  lignes: LigneSaisie[];
  onChange: (l: LigneSaisie[]) => void;
  reference: DonneesReference;
  modeMaj?: boolean;
  cumuls?: Record<number, number>;   // cumul décaissé actuel par bailleur (mode maj)
  lectureSeule?: boolean;
}) {
  const maj = (i: number, patch: Partial<LigneSaisie>) =>
    onChange(lignes.map((l, j) => (j === i ? { ...l, ...patch } : patch.principal ? { ...l, principal: false } : l)));
  const somme = (k: keyof LigneSaisie) => lignes.reduce((tx, l) => tx + Number(l[k]), 0);
  const disponibles = (courant: number) =>
    reference.bailleurs.filter((b) => b.id === courant || !lignes.some((l) => l.bailleur_id === b.id));

  return (
    <div>
      <table style={st.table}>
        <thead>
          <tr>
            <th style={st.th}>{t('Bailleur')}</th>
            <th style={{ ...st.th, width: 70 }} title={t('Un seul bailleur principal par projet')}>{t('Principal')}</th>
            <th style={st.th}>{t('Engagé (USD)')}</th>
            <th style={st.th}>{t('Approuvé (USD)')}</th>
            <th style={st.th}>{modeMaj ? t('Décaissé sur la période (USD)') : t('Décaissé cumulé (USD)')}</th>
            {!lectureSeule && <th style={{ ...st.th, width: 30 }} />}
          </tr>
        </thead>
        <tbody>
          {lignes.map((l, i) => (
            <tr key={i}>
              <td style={st.td}>
                <select style={st.input} disabled={lectureSeule} value={l.bailleur_id || ''} aria-label={t('Bailleur ligne {v1}', { v1: i + 1 })}
                  onChange={(e) => maj(i, { bailleur_id: Number(e.target.value) })}>
                  <option value="">{t('— Choisir —')}</option>
                  {disponibles(l.bailleur_id).map((b) => <option key={b.id} value={b.id}>{b.code} — {b.nom}</option>)}
                </select>
              </td>
              <td style={{ ...st.td, textAlign: 'center' }}>
                <input type="radio" name="bailleur-principal" disabled={lectureSeule} checked={l.principal}
                  aria-label={t('Bailleur principal ligne {v1}', { v1: i + 1 })} onChange={() => maj(i, { principal: true })} />
              </td>
              {(['montant_engage', 'montant_approuve', 'montant_decaisse'] as const).map((k) => (
                <td key={k} style={st.td}>
                  <input type="number" min={0} style={st.input} disabled={lectureSeule} value={l[k]} onFocus={selectionner}
                    onChange={(e) => maj(i, { [k]: nombre(e.target.value) })} />
                  {modeMaj && k === 'montant_decaisse' && (
                    <div style={st.aide}>{t('cumul :')} {formatMontant((cumuls[l.bailleur_id] ?? 0) + l.montant_decaisse)}</div>
                  )}
                </td>
              ))}
              {!lectureSeule && (
                <td style={st.td}>
                  <button type="button" style={st.retrait} title={t('Retirer ce bailleur')} aria-label={t('Retirer ce bailleur')}
                    onClick={() => {
                      const reste = lignes.filter((_, j) => j !== i);
                      if (l.principal && reste.length) reste[0] = { ...reste[0], principal: true };
                      onChange(reste);
                    }}><Icone nom="croix" taille={13} /></button>
                </td>
              )}
            </tr>
          ))}
          {lignes.length > 1 && (
            <tr style={st.total}>
              <td style={st.td} colSpan={2}>{t('Total du projet')}</td>
              <td style={st.td}>{formatMontant(somme('montant_engage'))}</td>
              <td style={st.td}>{formatMontant(somme('montant_approuve'))}</td>
              <td style={st.td}>{formatMontant(somme('montant_decaisse'))}</td>
              {!lectureSeule && <td style={st.td} />}
            </tr>
          )}
        </tbody>
      </table>
      {!lectureSeule && (
        <button type="button" style={st.ajout}
          onClick={() => onChange([...lignes, { bailleur_id: 0, principal: lignes.length === 0, montant_engage: 0, montant_approuve: 0, montant_decaisse: 0 }])}>
          {t('+ Ajouter un')} {lignes.length ? 'cofinanceur' : 'bailleur'}
        </button>
      )}
    </div>
  );
}

export function EditeurLocalisations({ valeur, onChange, reference, lectureSeule = false }: {
  valeur: Localisations;
  onChange: (l: Localisations) => void;
  reference: DonneesReference;
  lectureSeule?: boolean;
}) {
  const total = valeur.provinces.reduce((tx, p) => tx + p.part_pct, 0);
  const setProvinces = (provinces: Localisations['provinces']) => onChange({ ...valeur, provinces });
  const repartir = () => {
    const n = valeur.provinces.length;
    if (!n) return;
    const base = Math.floor((100 / n) * 100) / 100;
    setProvinces(valeur.provinces.map((p, i) => ({ ...p, part_pct: i === 0 ? Math.round((100 - base * (n - 1)) * 100) / 100 : base })));
  };
  return (
    <div>
      <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
        <input type="checkbox" disabled={lectureSeule} checked={valeur.est_national}
          onChange={(e) => onChange({ est_national: e.target.checked, provinces: e.target.checked ? [] : valeur.provinces })} />
        {t('Projet « National » (sans rattachement à une province)')}
      </label>
      {!valeur.est_national && (
        <>
          <table style={st.table}>
            <thead>
              <tr>
                <th style={st.th}>{t('Province')}</th>
                <th style={{ ...st.th, width: 120 }}>{t('Part (%)')}</th>
                {!lectureSeule && <th style={{ ...st.th, width: 30 }} />}
              </tr>
            </thead>
            <tbody>
              {valeur.provinces.map((p, i) => (
                <tr key={i}>
                  <td style={st.td}>
                    <select style={st.input} disabled={lectureSeule} value={p.localisation_id || ''} aria-label={t('Province ligne {v1}', { v1: i + 1 })}
                      onChange={(e) => setProvinces(valeur.provinces.map((x, j) => (j === i ? { ...x, localisation_id: Number(e.target.value) } : x)))}>
                      <option value="">{t('— Choisir —')}</option>
                      {reference.provinces
                        .filter((r) => r.id === p.localisation_id || !valeur.provinces.some((x) => x.localisation_id === r.id))
                        .map((r) => <option key={r.id} value={r.id}>{r.province}</option>)}
                    </select>
                  </td>
                  <td style={st.td}>
                    <input type="number" min={0} max={100} step={0.01} style={st.input} disabled={lectureSeule} value={p.part_pct} onFocus={selectionner}
                      onChange={(e) => setProvinces(valeur.provinces.map((x, j) => (j === i ? { ...x, part_pct: Math.min(100, nombre(e.target.value)) } : x)))} />
                  </td>
                  {!lectureSeule && (
                    <td style={st.td}>
                      <button type="button" style={st.retrait} title={t('Retirer cette province')} aria-label={t('Retirer cette province')}
                        onClick={() => setProvinces(valeur.provinces.filter((_, j) => j !== i))}><Icone nom="croix" taille={13} /></button>
                    </td>
                  )}
                </tr>
              ))}
              <tr style={st.total}>
                <td style={st.td}>{t('Total')}</td>
                <td style={{ ...st.td, color: Math.abs(total - 100) > 0.01 ? '#B42318' : '#067647' }}>{Math.round(total * 100) / 100} %</td>
                {!lectureSeule && <td style={st.td} />}
              </tr>
            </tbody>
          </table>
          {!lectureSeule && (
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" style={st.ajout}
                onClick={() => setProvinces([...valeur.provinces, { localisation_id: 0, part_pct: valeur.provinces.length ? 0 : 100 }])}>
                {t('+ Ajouter une province')}
              </button>
              {valeur.provinces.length > 1 && (
                <button type="button" style={st.ajout} onClick={repartir}>{t('Répartir à parts égales')}</button>
              )}
            </div>
          )}
          <div style={st.aide}>{t('Les indicateurs financiers par province reprennent ces parts.')}</div>
        </>
      )}
    </div>
  );
}
