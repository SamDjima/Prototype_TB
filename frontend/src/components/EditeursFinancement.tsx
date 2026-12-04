// Éditeurs du cofinancement et des provinces (lot B).
//  • EditeurFinancements : une ligne par bailleur, un seul principal, montants en USD.
//    En mode « maj », le décaissement saisi est celui de la PÉRIODE (ajouté au cumul).
//  • EditeurLocalisations : provinces et parts (%) totalisant 100 %, ou « National ».
// Les contrôles sont refaits côté serveur : l'affichage ici n'est qu'une aide.
import type { CSSProperties } from 'react';
import type { DonneesReference, Localisations } from '../api/projets';
import { formatUsd as formatMontant } from '../lib/format';
import type { LigneSaisie } from '../lib/financement';

const st: Record<string, CSSProperties> = {
  table: { width: '100%', borderCollapse: 'collapse', fontSize: 12, marginBottom: 6 },
  th: { textAlign: 'left', padding: '6px 6px', color: '#475569', fontWeight: 600, borderBottom: '1px solid #E2E8F0' },
  td: { padding: '4px 6px', borderBottom: '1px solid #F1F5F9', verticalAlign: 'middle' },
  input: { width: '100%', padding: '6px 8px', border: '1px solid #CBD5E1', borderRadius: 6, fontSize: 12, boxSizing: 'border-box' },
  total: { fontWeight: 700, background: '#F8FAFC' },
  ajout: { background: 'none', border: '1px dashed #94A3B8', borderRadius: 6, padding: '5px 10px', fontSize: 12, cursor: 'pointer', color: '#1A5276' },
  retrait: { background: 'none', border: 'none', color: '#922B21', cursor: 'pointer', fontSize: 14 },
  alerte: { fontSize: 12, color: '#922B21', marginTop: 4 },
  aide: { fontSize: 11, color: '#64748B', marginTop: 4 },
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
  const somme = (k: keyof LigneSaisie) => lignes.reduce((t, l) => t + Number(l[k]), 0);
  const disponibles = (courant: number) =>
    reference.bailleurs.filter((b) => b.id === courant || !lignes.some((l) => l.bailleur_id === b.id));

  return (
    <div>
      <table style={st.table}>
        <thead>
          <tr>
            <th style={st.th}>Bailleur</th>
            <th style={{ ...st.th, width: 70 }} title="Un seul bailleur principal par projet">Principal</th>
            <th style={st.th}>Engagé (USD)</th>
            <th style={st.th}>Approuvé (USD)</th>
            <th style={st.th}>{modeMaj ? 'Décaissé sur la période (USD)' : 'Décaissé cumulé (USD)'}</th>
            {!lectureSeule && <th style={{ ...st.th, width: 30 }} />}
          </tr>
        </thead>
        <tbody>
          {lignes.map((l, i) => (
            <tr key={i}>
              <td style={st.td}>
                <select style={st.input} disabled={lectureSeule} value={l.bailleur_id || ''} aria-label={`Bailleur ligne ${i + 1}`}
                  onChange={(e) => maj(i, { bailleur_id: Number(e.target.value) })}>
                  <option value="">— Choisir —</option>
                  {disponibles(l.bailleur_id).map((b) => <option key={b.id} value={b.id}>{b.code} — {b.nom}</option>)}
                </select>
              </td>
              <td style={{ ...st.td, textAlign: 'center' }}>
                <input type="radio" name="bailleur-principal" disabled={lectureSeule} checked={l.principal}
                  aria-label={`Bailleur principal ligne ${i + 1}`} onChange={() => maj(i, { principal: true })} />
              </td>
              {(['montant_engage', 'montant_approuve', 'montant_decaisse'] as const).map((k) => (
                <td key={k} style={st.td}>
                  <input type="number" min={0} style={st.input} disabled={lectureSeule} value={l[k]} onFocus={selectionner}
                    onChange={(e) => maj(i, { [k]: nombre(e.target.value) })} />
                  {modeMaj && k === 'montant_decaisse' && (
                    <div style={st.aide}>cumul : {formatMontant((cumuls[l.bailleur_id] ?? 0) + l.montant_decaisse)}</div>
                  )}
                </td>
              ))}
              {!lectureSeule && (
                <td style={st.td}>
                  <button type="button" style={st.retrait} title="Retirer ce bailleur" aria-label="Retirer ce bailleur"
                    onClick={() => {
                      const reste = lignes.filter((_, j) => j !== i);
                      if (l.principal && reste.length) reste[0] = { ...reste[0], principal: true };
                      onChange(reste);
                    }}>✕</button>
                </td>
              )}
            </tr>
          ))}
          {lignes.length > 1 && (
            <tr style={st.total}>
              <td style={st.td} colSpan={2}>Total du projet</td>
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
          + Ajouter un {lignes.length ? 'cofinanceur' : 'bailleur'}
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
  const total = valeur.provinces.reduce((t, p) => t + p.part_pct, 0);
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
        Projet « National » (sans rattachement à une province)
      </label>
      {!valeur.est_national && (
        <>
          <table style={st.table}>
            <thead>
              <tr>
                <th style={st.th}>Province</th>
                <th style={{ ...st.th, width: 120 }}>Part (%)</th>
                {!lectureSeule && <th style={{ ...st.th, width: 30 }} />}
              </tr>
            </thead>
            <tbody>
              {valeur.provinces.map((p, i) => (
                <tr key={i}>
                  <td style={st.td}>
                    <select style={st.input} disabled={lectureSeule} value={p.localisation_id || ''} aria-label={`Province ligne ${i + 1}`}
                      onChange={(e) => setProvinces(valeur.provinces.map((x, j) => (j === i ? { ...x, localisation_id: Number(e.target.value) } : x)))}>
                      <option value="">— Choisir —</option>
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
                      <button type="button" style={st.retrait} title="Retirer cette province" aria-label="Retirer cette province"
                        onClick={() => setProvinces(valeur.provinces.filter((_, j) => j !== i))}>✕</button>
                    </td>
                  )}
                </tr>
              ))}
              <tr style={st.total}>
                <td style={st.td}>Total</td>
                <td style={{ ...st.td, color: Math.abs(total - 100) > 0.01 ? '#922B21' : '#1E8449' }}>{Math.round(total * 100) / 100} %</td>
                {!lectureSeule && <td style={st.td} />}
              </tr>
            </tbody>
          </table>
          {!lectureSeule && (
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" style={st.ajout}
                onClick={() => setProvinces([...valeur.provinces, { localisation_id: 0, part_pct: valeur.provinces.length ? 0 : 100 }])}>
                + Ajouter une province
              </button>
              {valeur.provinces.length > 1 && (
                <button type="button" style={st.ajout} onClick={repartir}>Répartir à parts égales</button>
              )}
            </div>
          )}
          <div style={st.aide}>Les indicateurs financiers par province reprennent ces parts.</div>
        </>
      )}
    </div>
  );
}
