// GET /api/verification/nno/:code — vérification PUBLIQUE (sans connexion) de l'authenticité
// d'une lettre de NNO, ouverte par le QR code imprimé sur la lettre (lot F, décision MOA du
// 06/12/2026). Contenu volontairement réduit : authenticité, statut, n° NNO, date de signature,
// signataire, code et nom du projet, entité. Ni montant, ni pièce, ni PDF.
// Le code (32 caractères hexadécimaux aléatoires, 122 bits) n'est pas devinable ; un plafond de requêtes
// par adresse limite en plus les essais automatisés.
import { Router, type Request } from 'express';
import { pool } from '../db.js';

export const verificationRouter = Router();

const FENETRE_MS = 60_000;
const MAX_PAR_FENETRE = 30;
const essais = new Map<string, { debut: number; n: number }>();

function tropDEssais(req: Request): boolean {
  const cle = req.ip ?? 'inconnu';
  const maintenant = Date.now();
  const e = essais.get(cle);
  if (!e || maintenant - e.debut > FENETRE_MS) {
    essais.set(cle, { debut: maintenant, n: 1 });
    if (essais.size > 10_000) {
      for (const [k, v] of essais) if (maintenant - v.debut > FENETRE_MS) essais.delete(k);
    }
    return false;
  }
  e.n += 1;
  return e.n > MAX_PAR_FENETRE;
}

// Statut public : valide (accordée et NNO toujours validée sur le projet par le circuit),
// revoquee (accordée puis invalidée ou remplacée), signee (signée par le DG, intégration en
// cours), refusee, non_signee (instruction ou signature en cours).
verificationRouter.get('/nno/:code', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (tropDEssais(req)) {
    res.status(429).json({ error: 'Trop de vérifications : réessayez dans une minute.' });
    return;
  }
  const code = String(req.params.code).toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(code)) {
    res.status(404).json({ authentique: false });
    return;
  }
  const { rows: [d] } = await pool.query(
    `SELECT d.numero, d.statut, d.signe_le, p.code_projet, p.nom AS projet_nom, i.nom AS entite,
            p.nno_validee, p.nno_origine, sg.prenom || ' ' || sg.nom AS signataire, sg.fonction
       FROM demandes_nno d
       JOIN projets p ON p.id = d.projet_id
       JOIN institutions i ON i.id = p.institution_id
       LEFT JOIN utilisateurs sg ON sg.id = d.signe_par
      WHERE d.code_verification = $1`,
    [code],
  );
  if (!d) {
    res.status(404).json({ authentique: false });
    return;
  }
  const statut = d.statut === 'accordee'
    ? (d.nno_validee && d.nno_origine === 'circuit' ? 'valide' : 'revoquee')
    : d.statut === 'signee' ? 'signee'
      : d.statut === 'refusee' ? 'refusee' : 'non_signee';
  const signe = statut === 'valide' || statut === 'revoquee' || statut === 'signee';
  res.json({
    authentique: true,
    statut,
    numero: d.numero,
    signe_le: signe ? d.signe_le : null,
    signataire: signe ? d.signataire : null,
    fonction: signe ? d.fonction : null,
    code_projet: d.code_projet,
    projet_nom: d.projet_nom,
    entite: d.entite,
  });
});
