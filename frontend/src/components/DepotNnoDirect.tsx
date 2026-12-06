// Dépôt direct d'une lettre NNO par le DSO (décision MOA du 06/12/2026).
// Réservé aux NNO DÉJÀ obtenues : lettre antérieure à la plateforme, ou NNO validée d'un
// autre projet du même périmètre. Tout nouveau projet sans NNO suit le circuit de demande
// avec signature du DG (le serveur refuse le dépôt direct si une demande est en cours).
import { useEffect, useState } from 'react';
import { projetsApi, type SourceNno } from '../api/projets';
import { useToast } from './toastContexte';
import { C, ui } from '../styles/theme';
import { t } from '../i18n';

const MOTIF_MIN = 3;   // aligné sur le serveur (workflow.ts)

interface Props {
  projetId: string;
  remplacement: boolean;
  onFini: () => void;
  onAnnuler: () => void;
}

export function DepotNnoDirect({ projetId, remplacement, onFini, onAnnuler }: Props) {
  const toast = useToast();
  const [origine, setOrigine] = useState<'anterieure' | 'meme_perimetre'>('anterieure');
  const [dateNno, setDateNno] = useState('');
  const [reference, setReference] = useState('');
  const [source, setSource] = useState('');
  const [sources, setSources] = useState<SourceNno[]>([]);
  const [motif, setMotif] = useState('');
  const [fichier, setFichier] = useState<File | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const aujourdhui = new Date().toISOString().slice(0, 10);

  useEffect(() => {
    projetsApi.sourcesNno().then((s) => setSources(s.filter((p) => p.id !== projetId))).catch(() => setSources([]));
  }, [projetId]);

  const valide = motif.trim().length >= MOTIF_MIN
    && (origine === 'anterieure' ? Boolean(fichier && dateNno && dateNno <= aujourdhui) : Boolean(source));

  async function envoyer() {
    if (!valide) return;
    setEnvoi(true);
    try {
      await projetsApi.deposerNno(projetId, {
        origine, motif: motif.trim(), fichier,
        date_nno: origine === 'anterieure' ? dateNno : undefined,
        reference: origine === 'anterieure' ? reference.trim() || undefined : undefined,
        projet_source_id: origine === 'meme_perimetre' ? source : undefined,
      });
      toast.succes(t('Lettre NNO déposée.'));
      onFini();
    } catch (e) {
      toast.erreur((e as { response?: { data?: { error?: string } } }).response?.data?.error ?? t('Échec du dépôt de la NNO.'));
    } finally { setEnvoi(false); }
  }

  const radio = (v: typeof origine, titre: string, aide: string) => (
    <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', cursor: 'pointer', fontSize: 12.5, color: C.texte }}>
      <input type="radio" name="origine-nno" checked={origine === v} onChange={() => setOrigine(v)} style={{ marginTop: 3 }} />
      <span><strong>{titre}</strong><br /><span style={{ color: C.doux, fontSize: 11.5 }}>{aide}</span></span>
    </label>
  );

  return (
    <div style={{ ...ui.sousCarte, marginTop: 10, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ fontSize: 13, fontWeight: 800, color: C.encre }}>
        {remplacement ? t('Remplacer la lettre — NNO déjà obtenue') : t('Déposer directement une NNO déjà obtenue')}
      </div>
      <div style={{ fontSize: 11.5, color: C.ambre }}>
        {t('Un projet sans NNO suit le circuit de demande avec signature du DG.')}
      </div>
      {radio('anterieure', t('Lettre antérieure à la plateforme'), t('NNO déjà signée hors plateforme : joindre le PDF scanné.'))}
      {radio('meme_perimetre', t('NNO d’un projet du même périmètre'), t('Reprendre la NNO validée d’un autre projet couvrant le même périmètre.'))}
      {origine === 'anterieure' ? (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <div>
            <label style={ui.label} htmlFor="nno-date">{t('Date de signature')}</label>
            <input id="nno-date" type="date" max={aujourdhui} value={dateNno} onChange={(e) => setDateNno(e.target.value)} style={ui.input} />
          </div>
          <div>
            <label style={ui.label} htmlFor="nno-ref">{t('Référence de la lettre (facultatif)')}</label>
            <input id="nno-ref" maxLength={120} value={reference} onChange={(e) => setReference(e.target.value)} style={ui.input} />
          </div>
        </div>
      ) : (
        <div>
          <label style={ui.label} htmlFor="nno-source">{t('Projet dont la NNO est reprise')}</label>
          <select id="nno-source" value={source} onChange={(e) => setSource(e.target.value)} style={ui.input}>
            <option value="">{sources.length ? t('— Choisir —') : t('Aucun projet avec une NNO validée')}</option>
            {sources.map((p) => (
              <option key={p.id} value={p.id}>{p.code_projet} — {p.nom} ({p.institution})</option>
            ))}
          </select>
        </div>
      )}
      <div>
        <label style={ui.label} htmlFor="nno-fichier">
          {origine === 'anterieure' ? t('Lettre signée (PDF)') : t('Lettre (PDF, facultatif : à défaut, celle du projet source est reprise)')}
        </label>
        <input id="nno-fichier" type="file" accept="application/pdf" onChange={(e) => setFichier(e.target.files?.[0] ?? null)} style={{ fontSize: 12 }} />
      </div>
      <div>
        <label style={ui.label} htmlFor="nno-motif">{t('Motif du dépôt direct (au moins {n} caractères)', { n: MOTIF_MIN })}</label>
        <textarea id="nno-motif" rows={2} maxLength={1000} value={motif} onChange={(e) => setMotif(e.target.value)} style={{ ...ui.input, resize: 'vertical' }} />
      </div>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        <button type="button" style={ui.btn} onClick={onAnnuler} disabled={envoi}>{t('Annuler')}</button>
        <button type="button" style={{ ...ui.btnPrimaire, opacity: valide && !envoi ? 1 : 0.5 }} onClick={envoyer} disabled={!valide || envoi}>
          {t('Déposer la lettre')}
        </button>
      </div>
    </div>
  );
}
