import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { projetsApi, type DonneesReference, type NouveauProjet } from '../api/projets';

const STATUTS_PROJET = ['Idée', 'Concept note', 'En recherche', 'Approuvé', 'En cours', 'Clôturé'];
const TYPES_ACTION = ['Adaptation', 'Atténuation', 'Transversal'];

export function DeclarerProjetPage() {
  const navigate = useNavigate();
  const [ref, setRef] = useState<DonneesReference | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [succes, setSucces] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);

  const [form, setForm] = useState<NouveauProjet>({
    nom: '',
    description: '',
    pipeline: 'amont_non_finance',
    statut_projet: 'Idée',
    type_action: 'Adaptation',
    secteur_id: 0,
    bailleur_id: null,
    localisation_id: 0,
    institution_id: '',
    est_fvc: false,
    est_redd: false,
    montant_engage: 0,
    montant_approuve: 0,
    montant_decaisse: 0,
    programme: '',
    code_partenaire: '',
    partenaire_execution: '',
    bailleur_principal: '',
    entite_execution_id: null,
    entite_supervision_id: null,
    entite_beneficiaire_id: null,
    entite_responsable_risques_id: null,
  });

  useEffect(() => {
    projetsApi
      .reference()
      .then((r) => {
        setRef(r);
        setForm((f) => ({
          ...f,
          secteur_id: r.secteurs[0]?.id ?? 0,
          localisation_id: r.provinces[0]?.id ?? 0,
          institution_id: r.institutions[0]?.id ?? '',
        }));
      })
      .catch(() => setErreur('Impossible de charger les données de référence.'));
  }, []);

  function set<K extends keyof NouveauProjet>(k: K, v: NouveauProjet[K]) {
    setForm((f) => ({ ...f, [k]: v }));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErreur(null);
    setSucces(null);
    setEnvoi(true);
    try {
      const projet = await projetsApi.creer({
        ...form,
        bailleur_id: form.pipeline === 'actif_finance' ? form.bailleur_id : null,
      });
      setSucces(`Projet « ${projet.nom} » créé au statut Brouillon. Redirection vers le registre…`);
      setTimeout(() => navigate('/registre'), 1400);
    } catch (e2) {
      const err = e2 as { response?: { data?: { error?: string } } };
      setErreur(err.response?.data?.error ?? 'Échec de la création.');
    } finally {
      setEnvoi(false);
    }
  }

  if (!ref) {
    return <div style={{ color: '#888', padding: '1rem' }}>{erreur ?? 'Chargement du formulaire…'}</div>;
  }

  // Message NNO si un bailleur GCF/FVC est sélectionné (bailleur principal ou bailleur financeur).
  const estGcfFvc = (code?: string | null) => code === 'FVC' || code === 'GCF';
  const bprincipal = ref.bailleurs.find((b) => b.nom === form.bailleur_principal);
  const bfinanceur = ref.bailleurs.find((b) => b.id === form.bailleur_id);
  const messageNno = estGcfFvc(bprincipal?.code) || estGcfFvc(bfinanceur?.code);

  return (
    <div style={S.card}>
      <div style={S.notice}>
        <strong>Workflow 1 — Déclaration projet</strong> · Brouillon → Validé tech. → Validé nat. → Actif.
        Le projet est créé au statut <strong>Brouillon</strong> ; sa validation suit dans le registre.
      </div>

      <form onSubmit={handleSubmit}>
        <div style={S.secTitle}>Identification du projet</div>
        <div style={S.grid}>
          <Field label="Nom du projet" req full>
            <input
              style={S.input}
              value={form.nom}
              onChange={(e) => set('nom', e.target.value)}
              placeholder="Ex : REDD+ Ogooué-Maritime"
              required
              minLength={3}
            />
          </Field>

          <Field label="Pipeline" req>
            <select style={S.input} value={form.pipeline} onChange={(e) => set('pipeline', e.target.value as NouveauProjet['pipeline'])}>
              <option value="amont_non_finance">Pipeline amont (non financé)</option>
              <option value="actif_finance">Pipeline actif (financé)</option>
            </select>
          </Field>

          <Field label="Statut projet" req>
            <select style={S.input} value={form.statut_projet} onChange={(e) => set('statut_projet', e.target.value)}>
              {STATUTS_PROJET.map((s) => <option key={s}>{s}</option>)}
            </select>
          </Field>

          <Field label="Secteur" req>
            <select style={S.input} value={form.secteur_id} onChange={(e) => set('secteur_id', Number(e.target.value))}>
              {ref.secteurs.map((s) => <option key={s.id} value={s.id}>{s.nom}</option>)}
            </select>
          </Field>

          <Field label="Type d'action" req>
            <select style={S.input} value={form.type_action ?? ''} onChange={(e) => set('type_action', e.target.value)}>
              {TYPES_ACTION.map((t) => <option key={t}>{t}</option>)}
            </select>
          </Field>

          <Field label="Province" req>
            <select style={S.input} value={form.localisation_id} onChange={(e) => set('localisation_id', Number(e.target.value))}>
              {ref.provinces.map((p) => <option key={p.id} value={p.id}>{p.province}</option>)}
            </select>
          </Field>

          <Field label="Institution déclarante" req>
            <select style={S.input} value={form.institution_id} onChange={(e) => set('institution_id', e.target.value)}>
              {ref.institutions.map((i) => <option key={i.id} value={i.id}>{i.nom}</option>)}
            </select>
          </Field>

          {form.pipeline === 'actif_finance' && (
            <Field label="Bailleur" req>
              <select
                style={S.input}
                value={form.bailleur_id ?? ''}
                onChange={(e) => set('bailleur_id', e.target.value ? Number(e.target.value) : null)}
                required
              >
                <option value="">— Sélectionner —</option>
                {ref.bailleurs.map((b) => <option key={b.id} value={b.id}>{b.nom}</option>)}
              </select>
            </Field>
          )}

          <Field label="Description" full>
            <textarea
              style={{ ...S.input, height: 70, resize: 'vertical' }}
              value={form.description}
              onChange={(e) => set('description', e.target.value)}
              placeholder="Objectifs, zone d'intervention, bénéficiaires…"
            />
          </Field>
        </div>

        <div style={S.secTitle}>Partenariat & financement climatique</div>
        <div style={S.grid}>
          <Field label="Programme">
            <input
              style={S.input}
              value={form.programme ?? ''}
              onChange={(e) => set('programme', e.target.value)}
              placeholder="Ex : Programme National REDD+ (texte libre)"
            />
          </Field>
          <Field label="Code partenaire">
            <input
              style={S.input}
              value={form.code_partenaire ?? ''}
              onChange={(e) => set('code_partenaire', e.target.value)}
              placeholder="Ex : GCP/GAB/017/GCR (facultatif)"
            />
          </Field>
          <ChampAutre
            label="Partenaire d'exécution"
            options={ref.partenaires.map((p) => p.nom)}
            value={form.partenaire_execution ?? ''}
            onChange={(v) => set('partenaire_execution', v)}
          />
          <ChampAutre
            label="Bailleur principal"
            options={ref.bailleurs.map((b) => b.nom)}
            value={form.bailleur_principal ?? ''}
            onChange={(v) => set('bailleur_principal', v)}
          />
        </div>
        {messageNno && (
          <div style={S.nnoNotice}>
            ⚠ Bailleur <strong>GCF/FVC</strong> sélectionné : une <strong>lettre de non-objection (NNO)</strong>{' '}
            sera requise pour la validation nationale.
          </div>
        )}

        <div style={S.secTitle}>Rôles des entités</div>
        <div style={S.grid}>
          {(
            [
              ['entite_execution_id', 'Qui exécute'],
              ['entite_supervision_id', 'Qui supervise'],
              ['entite_beneficiaire_id', 'Qui reçoit les fonds'],
              ['entite_responsable_risques_id', 'Qui porte les risques'],
            ] as const
          ).map(([k, lbl]) => (
            <Field key={k} label={lbl}>
              <select
                style={S.input}
                value={(form[k] as string | null) ?? ''}
                onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value || null }))}
              >
                <option value="">— Aucune —</option>
                {ref.institutions.map((i) => (
                  <option key={i.id} value={i.id}>{i.nom}</option>
                ))}
              </select>
            </Field>
          ))}
        </div>

        {form.pipeline === 'actif_finance' && (
          <>
            <div style={S.secTitle}>Financement (USD)</div>
            <div style={S.grid3}>
              <Field label="Montant engagé">
                <input type="number" min={0} style={S.input} value={form.montant_engage} onChange={(e) => set('montant_engage', Number(e.target.value))} />
              </Field>
              <Field label="Montant approuvé">
                <input type="number" min={0} style={S.input} value={form.montant_approuve} onChange={(e) => set('montant_approuve', Number(e.target.value))} />
              </Field>
              <Field label="Montant décaissé">
                <input type="number" min={0} style={S.input} value={form.montant_decaisse} onChange={(e) => set('montant_decaisse', Number(e.target.value))} />
              </Field>
            </div>
            <div style={{ display: 'flex', gap: 16, marginBottom: 12 }}>
              <label style={S.check}><input type="checkbox" checked={form.est_fvc} onChange={(e) => set('est_fvc', e.target.checked)} /> Projet FVC</label>
              <label style={S.check}><input type="checkbox" checked={form.est_redd} onChange={(e) => set('est_redd', e.target.checked)} /> Initiative REDD+</label>
            </div>
          </>
        )}

        {erreur && <div style={S.error}>{erreur}</div>}
        {succes && <div style={S.success}>{succes}</div>}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
          <button type="submit" style={S.submit} disabled={envoi}>
            {envoi ? 'Envoi…' : 'Soumettre — statut Brouillon'}
          </button>
        </div>
      </form>
    </div>
  );
}

// Liste déroulante avec option « Autre (préciser) » + champ texte libre.
function ChampAutre({
  label,
  req,
  full,
  options,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  req?: boolean;
  full?: boolean;
  options: string[];
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  const [autre, setAutre] = useState(false);
  const enAutre = autre || (value !== '' && !options.includes(value));
  return (
    <Field label={label} req={req} full={full}>
      <select
        style={S.input}
        value={enAutre ? '__autre__' : value}
        onChange={(e) => {
          if (e.target.value === '__autre__') {
            setAutre(true);
            onChange('');
          } else {
            setAutre(false);
            onChange(e.target.value);
          }
        }}
      >
        <option value="">— Sélectionner —</option>
        {options.map((o) => (
          <option key={o} value={o}>{o}</option>
        ))}
        <option value="__autre__">Autre (préciser)</option>
      </select>
      {enAutre && (
        <input
          style={{ ...S.input, marginTop: 4 }}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder ?? 'Préciser…'}
        />
      )}
    </Field>
  );
}

function Field({ label, req, full, children }: { label: string; req?: boolean; full?: boolean; children: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, gridColumn: full ? '1 / -1' : undefined }}>
      <label style={{ fontSize: 11, color: '#666', fontWeight: 600 }}>
        {label} {req && <span style={{ color: '#922B21' }}>*</span>}
      </label>
      {children}
    </div>
  );
}

const S: Record<string, React.CSSProperties> = {
  card: { background: '#fff', border: '1px solid #e0e0e0', borderRadius: 12, padding: '1.125rem' },
  notice: {
    background: '#FEF9E7',
    border: '1px solid #F9E79F',
    color: '#7D6608',
    borderRadius: 10,
    padding: '10px 14px',
    fontSize: 12,
    marginBottom: 16,
    lineHeight: 1.5,
  },
  secTitle: {
    fontSize: 13,
    fontWeight: 600,
    color: '#1A5276',
    marginBottom: 10,
    paddingBottom: 6,
    borderBottom: '2px solid #AED6F1',
  },
  grid: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 16 },
  grid3: { display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10, marginBottom: 12 },
  input: { padding: '7px 10px', borderRadius: 8, border: '1px solid #ddd', fontSize: 12, fontFamily: 'inherit', width: '100%' },
  check: { fontSize: 12, color: '#555', display: 'flex', alignItems: 'center', gap: 6 },
  error: { padding: '8px 12px', background: '#FDEDEC', border: '1px solid #F1948A', color: '#922B21', borderRadius: 8, fontSize: 12, marginTop: 12 },
  success: { padding: '8px 12px', background: '#EAFAF1', border: '1px solid #A9DFBF', color: '#1E8449', borderRadius: 8, fontSize: 12, marginTop: 12 },
  nnoNotice: { padding: '8px 12px', background: '#FDEBD0', border: '1px solid #F5CBA7', color: '#B9770E', borderRadius: 8, fontSize: 12, marginBottom: 16 },
  submit: { padding: '9px 20px', borderRadius: 8, border: 'none', background: '#1A5276', color: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer' },
};
