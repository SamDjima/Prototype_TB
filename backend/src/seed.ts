// =============================================================================
// Seeder — données de démonstration AND, modèle « Feuille de route BIS ».
// Valeurs FIXES (aucun aléa). Usage : npm run seed (après npm run migrate).
// Idempotent : TRUNCATE de toutes les tables avant insertion.
//
// Principe : les projets ne portent que leurs DERNIÈRES VALEURS VALIDÉES. Le seed
// rejoue donc chronologiquement les mises à jour validées pour calculer ces valeurs,
// puis fige les instantanés semestriels S1 2025, S2 2025 et S1 2026 avec la même
// règle que l'arrêté automatique (§7.4 / §7.5).
//
// Scénarios de démonstration couverts (§12 étape 2) :
//   • comptes Déclarant, Validateur (dont 2 validateurs dans la même entité), Consultation ;
//   • entités d'une seule personne (FAO Gabon, Ministère de l'Énergie, ANPN) ;
//   • projet dormant (GAB-CLIM-2024-002) et projet à actualiser (GAB-CLIM-2025-008) ;
//   • mises à jour en attente (entité, DSO), publiée, rejetée, en brouillon ;
//   • nouveaux projets à chaque étape du circuit, dont un projet GCF « En attente NNO »
//     dont la NNO a été déposée par le déclarant (à vérifier par le DSO) ;
//   • entité candidate à l'accréditation ; lecture sectorielle (Environnement → Forêts).
// =============================================================================
import bcrypt from 'bcryptjs';
import fs from 'node:fs';
import path from 'node:path';
import { pool } from './db.js';
import { DOSSIER_NNO } from './upload.js';

const MOT_DE_PASSE_DEMO = 'And2026!'; // commun à tous les comptes de démonstration (dette connue, CLAUDE.md §6)

// PDF minimal valide servant de lettre NNO de démonstration.
const PDF_DEMO = `%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj
4 0 obj<</Length 66>>stream
BT /F1 18 Tf 72 760 Td (Lettre de non-objection - demonstration) Tj ET
endstream endobj
5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj
trailer<</Root 1 0 R>>
%%EOF
`;

type Trim = 'T1' | 'T2' | 'T3' | 'T4';
const FIN_TRIM: Record<Trim, string> = { T1: '03-31', T2: '06-30', T3: '09-30', T4: '12-31' };

// Bornes d'un semestre (AAAA-MM-JJ).
const finSemestre = (a: number, s: 1 | 2) => (s === 1 ? `${a}-06-30` : `${a}-12-31`);
const debutSemestre = (a: number, s: 1 | 2) => (s === 1 ? `${a}-01-01` : `${a}-07-01`);

async function seed(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    await client.query(`
      TRUNCATE demandes_nno_evenements, demandes_nno, redd_paiements, redd_elements, parametres,
               historique, notifications, correspondances_codes, instantanes_semestriels,
               indicateurs_mrv, mises_a_jour, projet_financements, projet_localisations, projets, utilisateurs, institution_secteurs,
               institutions, localisation, bailleurs, secteurs, programmes, partenaires_execution
      RESTART IDENTITY CASCADE;
    `);

    // -------------------------------------------------------------------------
    // RÉFÉRENTIELS
    // -------------------------------------------------------------------------
    const secteurs: Array<[number, string, string, string, number]> = [
      [1, 'ENE', 'Énergie renouvelable', '#1E8449', 1],
      [2, 'FOR', 'Forêts et biodiversité', '#1A5276', 2],
      [3, 'AGR', 'Agriculture durable', '#D4AC0D', 3],
      [4, 'EAU', 'Eau et assainissement', '#2471A3', 4],
      [5, 'COT', 'Zones côtières et marines', '#0E6655', 5],
      [6, 'TRV', 'Transversal / Renforcement capacités', '#5D6D7E', 6],
    ];
    const secteurById: Record<number, number> = {};
    for (const [bid, code, nom, couleur, ordre] of secteurs) {
      const { rows } = await client.query(
        `INSERT INTO secteurs (code, nom, couleur, ordre) VALUES ($1,$2,$3,$4) RETURNING id`,
        [code, nom, couleur, ordre],
      );
      secteurById[bid] = rows[0].id;
    }

    const bailleurs: Array<[number, string, string, string, string, string]> = [
      [1, 'GCF', 'Fonds Vert pour le Climat', 'Fonds vertical', 'Corée du Sud', '#1A5276'],
      [2, 'FEM', 'Fonds pour l’Environnement Mondial (GEF)', 'Fonds vertical', 'États-Unis', '#1E8449'],
      [3, 'BM', 'Banque Mondiale', 'Multilatéral', 'États-Unis', '#2471A3'],
      [4, 'FAO', 'Organisation des Nations Unies pour l’alimentation et l’agriculture', 'Agence ONU', 'Italie', '#D4AC0D'],
      [5, 'AFD', 'Agence Française de Développement', 'Bilatéral', 'France', '#922B21'],
      [6, 'BAfD', 'Banque Africaine de Développement', 'Multilatéral', "Côte d'Ivoire", '#6C3483'],
      [7, 'PNUD', 'Programme des Nations Unies pour le Développement (UNDP)', 'Agence ONU', 'États-Unis', '#5D6D7E'],
    ];
    // Bailleurs soumis à NNO (liste paramétrable, lot C) : le GCF.
    const bailleursNno = new Set([1]);
    const bailleurById: Record<number, number> = {};
    for (const [bid, code, nom, type, pays, couleur] of bailleurs) {
      const { rows } = await client.query(
        `INSERT INTO bailleurs (code, nom, type, pays_siege, couleur, ordre, nno_requise)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
        [code, nom, type, pays, couleur, bid, bailleursNno.has(bid)],
      );
      bailleurById[bid] = rows[0].id;
    }

    const provinces: Array<[number, string, string, string, number, number, string]> = [
      [1, 'Estuaire', 'EST', 'Libreville', 0.4162, 9.4673, '#215F8A'],
      [2, 'Haut-Ogooué', 'HOG', 'Franceville', -1.6333, 13.5833, '#55AED3'],
      [3, 'Moyen-Ogooué', 'MOG', 'Lambaréné', -0.7, 10.2333, '#72C0DE'],
      [4, 'Ngounié', 'NGO', 'Mouila', -1.8667, 11.0556, '#92D2E9'],
      [5, 'Nyanga', 'NYA', 'Tchibanga', -2.9333, 11.0167, '#CEEEFA'],
      [6, 'Ogooué-Ivindo', 'OIV', 'Makokou', 0.5667, 12.8667, '#2E7DA8'],
      [7, 'Ogooué-Lolo', 'OLO', 'Koulamoutou', -1.1333, 12.4667, '#B0E0F2'],
      [8, 'Ogooué-Maritime', 'OMA', 'Port-Gentil', -0.7193, 8.7815, '#1A5276'],
      [9, 'Woleu-Ntem', 'WNT', 'Oyem', 1.5993, 11.5793, '#3B9BC6'],
    ];
    const provById: Record<number, number> = {};
    for (const [bid, province, code, chef, lat, lng, couleur] of provinces) {
      const { rows } = await client.query(
        `INSERT INTO localisation (province, code, chef_lieu, latitude, longitude, couleur)
         VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
        [province, code, chef, lat, lng, couleur],
      );
      provById[bid] = rows[0].id;
    }

    const programmes: Array<[string, string, number]> = [
      ['PNREDD', 'Programme National REDD+', 1],
      ['PANA', 'Plan National d’Adaptation', 2],
      ['CDN', 'Contribution Déterminée au niveau National (CDN)', 3],
      ['PSGE', 'Plan Stratégique Gabon Émergent — volet climat', 4],
    ];
    for (const [code, nom, ordre] of programmes) {
      await client.query(`INSERT INTO programmes (code, nom, ordre) VALUES ($1,$2,$3)`, [code, nom, ordre]);
    }
    const partenaires: Array<[string, string, string, number]> = [
      ['FAO', 'FAO Gabon', 'Agence ONU', 1],
      ['PNUD', 'PNUD Gabon', 'Agence ONU', 2],
      ['ANPN', 'Agence Nationale des Parcs Nationaux', 'Agence publique', 3],
      ['WWF', 'WWF Gabon', 'ONG', 4],
      ['WCS', 'Wildlife Conservation Society', 'ONG', 5],
    ];
    for (const [code, nom, type, ordre] of partenaires) {
      await client.query(
        `INSERT INTO partenaires_execution (code, nom, type, ordre) VALUES ($1,$2,$3,$4)`,
        [code, nom, type, ordre],
      );
    }

    // -------------------------------------------------------------------------
    // ENTITÉS
    // [id, nom, type, categorie, email, pointFocal, referentTech, membre, accreditee, candidate]
    // -------------------------------------------------------------------------
    const entites: Array<
      [number, string, string, string, string, string | null, string | null, boolean, boolean, boolean]
    > = [
      [1, 'Ministère de l’Environnement et du Climat', 'Ministère', 'Ministère sectoriel', 'contact@environnement.ga', 'Marie Obame', 'Joseph Ekomi', true, false, false],
      [2, 'Ministère de l’Agriculture et de l’Élevage', 'Ministère', 'Ministère sectoriel', 'contact@agriculture.ga', 'Henri Nzamba', 'Lucie Ondo', true, false, false],
      [3, 'Ministère de l’Énergie et des Ressources', 'Ministère', 'Ministère sectoriel', 'contact@energie.ga', 'Georges Bouanga', null, true, false, false],
      [4, 'FAO Gabon', 'Agence ONU', "Agence d'exécution", 'gabon@fao.org', 'Paul Nguema', null, true, true, false],
      [5, 'PNUD Gabon', 'Agence ONU', "Agence d'exécution", 'gabon@undp.org', null, null, true, true, false],
      [6, 'Agence Nationale des Parcs Nationaux (ANPN)', 'Agence publique', "Agence d'exécution", 'contact@anpn.ga', 'Serge Mboumba', null, true, false, false],
      [7, 'Agence Gabonaise d’Études et d’Observations Spatiales (AGEOS)', 'Agence publique', "Agence d'exécution", 'contact@ageos.ga', 'Thierry Nkoghe', 'Rose Mintsa', true, false, true],
      [8, 'Gabon Oil Company (GOC)', 'Secteur privé', 'Secteur privé', 'contact@goc.ga', null, null, false, false, false],
      [9, 'Fonds Vert pour le Climat', 'Secteur privé', 'Bailleur de fonds', 'contact@gcfund.org', null, null, false, false, false],
      [10, 'Banque Mondiale', 'Secteur privé', 'Bailleur de fonds', 'contact@worldbank.org', null, null, false, false, false],
    ];
    const splitNom = (full: string): [string, string] => {
      const parts = full.trim().split(/\s+/);
      return [parts[0], parts.slice(1).join(' ') || parts[0]]; // [prenom, nom]
    };
    const entiteId: Record<number, string> = {};
    for (const [bid, nom, type, categorie, email, pf, rt, membre, accreditee, candidate] of entites) {
      const [pfPrenom, pfNom] = pf ? splitNom(pf) : ['', ''];
      const [rtPrenom, rtNom] = rt ? splitNom(rt) : ['', ''];
      const { rows } = await client.query(
        `INSERT INTO institutions
          (nom, type, categorie, email, referent_principal, statut,
           statut_membre_and, date_validation_membre, statut_accreditee, date_accreditation,
           candidate_accreditation, date_candidature,
           point_focal_nom, point_focal_prenom, point_focal_email,
           referent_technique_nom, referent_technique_prenom)
         VALUES ($1,$2,$3,$4,$5,'Validée',$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`,
        [
          nom, type, categorie, email, pf ?? 'À désigner',
          membre, membre ? '2024-01-10' : null,
          accreditee, accreditee ? '2024-01-10' : null,
          candidate, candidate ? '2026-09-15' : null,
          pf ? pfNom : null, pf ? pfPrenom : null, pf ? email : null,
          rt ? rtNom : null, rt ? rtPrenom : null,
        ],
      );
      entiteId[bid] = rows[0].id;
    }
    // Lecture sectorielle (option §5.1) : le Ministère de l'Environnement lit tous les
    // projets du secteur « Forêts et biodiversité », sans droit de validation.
    await client.query(`UPDATE institutions SET lecture_sectorielle = TRUE WHERE id = $1`, [entiteId[1]]);
    await client.query(`INSERT INTO institution_secteurs (institution_id, secteur_id) VALUES ($1, $2)`, [
      entiteId[1], secteurById[2],
    ]);

    // -------------------------------------------------------------------------
    // UTILISATEURS — 7 profils
    // [id, nom, prenom, email, role, qualite, fonction, entite|null, bailleur|null]
    // -------------------------------------------------------------------------
    const hash = await bcrypt.hash(MOT_DE_PASSE_DEMO, 10);
    const utilisateurs: Array<
      [number, string, string, string, string, string | null, string, number | null, number | null]
    > = [
      [1, 'Système', 'Admin', 'admin@and.ga', 'admin', null, 'Administrateur · Service informatique AND', null, null],
      [2, 'Moussavou', 'Diane', 'dg@and.ga', 'dg', null, 'Directrice Générale', null, null],
      [3, 'Moukala', 'Jean-Pierre', 'dso@and.ga', 'dso', null, 'DSO · Cellule AND', null, null],
      // Ministère de l'Environnement : 1 déclarant + 2 validateurs (envoi groupé).
      [4, 'Obame', 'Marie', 'pointfocal@environnement.ga', 'validateur', 'Point focal', 'Validatrice · Environnement', 1, null],
      [11, 'Mba', 'Aline', 'declarant@environnement.ga', 'declarant', 'Référent projet', 'Déclarante · Environnement', 1, null],
      [12, 'Ekomi', 'Joseph', 'validateur2@environnement.ga', 'validateur', 'Technique', 'Validateur technique · Environnement', 1, null],
      // Ministère de l'Agriculture : binôme déclarant / validateur.
      [5, 'Ondo', 'Lucie', 'suivi@agriculture.ga', 'declarant', 'Référent projet', 'Déclarante · Agriculture', 2, null],
      [8, 'Nzamba', 'Henri', 'pf@agriculture.ga', 'validateur', 'Opérationnel', 'Validateur · Agriculture', 2, null],
      // Entités d'une seule personne → envoi direct au DSO (« sans validation entité »).
      [6, 'Nguema', 'Paul', 'referent@fao.org', 'declarant', 'Point focal', 'Déclarant · FAO Gabon', 4, null],
      [9, 'Bouanga', 'Georges', 'pf@energie.ga', 'validateur', 'Point focal', 'Validateur · Énergie', 3, null],
      [10, 'Mboumba', 'Serge', 'pf@anpn.ga', 'validateur', 'Technique', 'Validateur · ANPN', 6, null],
      // Profils transverses.
      [7, 'Diallo', 'Ahmed', 'bailleur@gcfund.org', 'bailleur', null, 'Représentant GCF', 9, 1],
      [13, 'Partenaire', 'Observateur', 'consultation@and.ga', 'consultation', null, 'Observateur (lecture seule)', null, null],
    ];
    const telDemo = (bid: number) => `+241 07 40 ${String(10 + bid).padStart(2, '0')} ${String(20 + bid).padStart(2, '0')}`;
    const userById: Record<number, string> = {};
    for (const [bid, nom, prenom, email, role, qualite, fonction, ent, bail] of utilisateurs) {
      const { rows } = await client.query(
        `INSERT INTO utilisateurs (nom, prenom, email, mot_de_passe_hash, role, qualite, fonction, telephone, institution_id, bailleur_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
        // Téléphone fictif de démonstration (affiché comme contact du déclarant sur la fiche projet).
        [nom, prenom, email, hash, role, qualite, fonction, telDemo(bid), ent ? entiteId[ent] : null, bail ? bailleurById[bail] : null],
      );
      userById[bid] = rows[0].id;
    }

    // Circuit par entité : auteur habituel, validateur (null = entité d'une seule personne).
    const circuitEntite: Record<number, { auteur: number; validateur: number | null }> = {
      1: { auteur: 11, validateur: 4 },
      2: { auteur: 5, validateur: 8 },
      3: { auteur: 9, validateur: null },
      4: { auteur: 6, validateur: null },
      6: { auteur: 10, validateur: null },
    };

    // -------------------------------------------------------------------------
    // PROJETS
    // reg   : statut du registre ; pub : date d'intégration au registre (projets Actifs)
    // Montants engagés / approuvés en USD ; décaissé, avancement et MRV sont
    // recalculés plus bas à partir des mises à jour validées.
    // -------------------------------------------------------------------------
    type ProjetSeed = {
      id: number; code: string; titre: string;
      sect: number; prov: number; bail: number | null; ent: number;
      pipe: 'actif_finance' | 'amont_non_finance'; reg: string; proj: string; act: string;
      gcf: boolean; redd: boolean; engage: number; approuve: number;
      debut: string | null; fin: string | null; annee: number; desc: string;
      prog: string; part: string; codeP: string; benef: string;
      refNom: string; refTel: string; refEmail: string;
      pub?: string;
    };
    const projets: ProjetSeed[] = [
      { id: 1, code: 'GAB-CLIM-2024-001', titre: 'REDD+ Ogooué-Maritime — Conservation forêts côtières', sect: 2, prov: 8, bail: 1, ent: 1, pipe: 'actif_finance', reg: 'Actif', proj: 'En cours', act: 'Atténuation', gcf: true, redd: true, engage: 25_000_000, approuve: 25_000_000, debut: '2024-03-01', fin: '2028-02-28', annee: 2024, desc: 'Conservation et gestion durable des forêts côtières de l’Ogooué-Maritime via mécanisme REDD+.', prog: 'Programme National REDD+', part: 'WWF Gabon', codeP: 'GCP/GAB/017/GCR', benef: 'Communautés forestières de l’Ogooué-Maritime', refNom: 'Marie Obame', refTel: '+241 06 10 20 01', refEmail: 'm.obame@environnement.ga', pub: '2024-02-15' },
      { id: 2, code: 'GAB-CLIM-2024-002', titre: 'Électrification rurale solaire — Haut-Ogooué', sect: 1, prov: 2, bail: 2, ent: 3, pipe: 'actif_finance', reg: 'Actif', proj: 'En cours', act: 'Atténuation', gcf: false, redd: false, engage: 12_000_000, approuve: 12_000_000, debut: '2024-05-01', fin: '2027-04-30', annee: 2024, desc: 'Déploiement de mini-réseaux solaires dans 3 districts ruraux du Haut-Ogooué.', prog: 'Plan Stratégique Gabon Émergent — volet climat', part: 'PNUD Gabon', codeP: 'GEF-GAB-002', benef: 'Populations rurales du Haut-Ogooué', refNom: 'Georges Bouanga', refTel: '+241 06 10 20 02', refEmail: 'g.bouanga@energie.ga', pub: '2024-04-01' },
      { id: 3, code: 'GAB-CLIM-2024-003', titre: 'Adaptation agricole — Woleu-Ntem', sect: 3, prov: 9, bail: 1, ent: 2, pipe: 'actif_finance', reg: 'Actif', proj: 'Clôturé', act: 'Adaptation', gcf: true, redd: false, engage: 8_500_000, approuve: 8_500_000, debut: '2024-07-01', fin: '2026-06-30', annee: 2024, desc: 'Renforcement de la résilience climatique des exploitations agricoles du Woleu-Ntem.', prog: 'Plan National d’Adaptation', part: 'FAO Gabon', codeP: 'GCP/GAB/021/GFA', benef: 'Exploitations agricoles du Woleu-Ntem', refNom: 'Lucie Ondo', refTel: '+241 06 10 20 03', refEmail: 'l.ondo@agriculture.ga', pub: '2024-06-01' },
      { id: 4, code: 'GAB-CLIM-2024-004', titre: 'Conservation Ogooué-Ivindo — Biodiversité', sect: 2, prov: 6, bail: 4, ent: 4, pipe: 'actif_finance', reg: 'Actif', proj: 'En cours', act: 'Atténuation', gcf: false, redd: true, engage: 18_500_000, approuve: 18_500_000, debut: '2024-09-01', fin: '2028-08-31', annee: 2024, desc: 'Protection de la biodiversité forestière de l’Ogooué-Ivindo, corridor écologique.', prog: 'Programme National REDD+', part: 'Wildlife Conservation Society', codeP: 'GCP/GAB/004/GCF', benef: 'Populations riveraines de l’Ogooué-Ivindo', refNom: 'Paul Nguema', refTel: '+241 06 10 20 04', refEmail: 'p.nguema@fao.org', pub: '2024-08-01' },
      { id: 5, code: 'GAB-CLIM-2025-005', titre: 'Restauration mangroves — Estuaire et Ogooué-Maritime', sect: 5, prov: 1, bail: 1, ent: 1, pipe: 'actif_finance', reg: 'Actif', proj: 'En cours', act: 'Adaptation', gcf: true, redd: false, engage: 15_000_000, approuve: 15_000_000, debut: '2025-04-01', fin: '2029-03-31', annee: 2025, desc: 'Restauration de 3 200 ha de mangroves dégradées le long du littoral gabonais.', prog: 'Plan National d’Adaptation', part: 'WWF Gabon', codeP: 'GCP/GAB/005/GCR', benef: 'Communautés littorales de l’Estuaire', refNom: 'Marie Obame', refTel: '+241 06 10 20 05', refEmail: 'm.obame@environnement.ga', pub: '2025-03-02' },
      { id: 6, code: 'GAB-CLIM-2025-006', titre: 'Centrale solaire Franceville — Haut-Ogooué', sect: 1, prov: 2, bail: 1, ent: 3, pipe: 'actif_finance', reg: 'Actif', proj: 'En cours', act: 'Atténuation', gcf: true, redd: false, engage: 22_000_000, approuve: 22_000_000, debut: '2025-06-01', fin: '2026-05-31', annee: 2025, desc: 'Construction d’une centrale solaire photovoltaïque de 15 MW à Franceville.', prog: 'Plan Stratégique Gabon Émergent — volet climat', part: 'PNUD Gabon', codeP: 'GCF-GAB-006', benef: 'Réseau électrique du Haut-Ogooué', refNom: 'Georges Bouanga', refTel: '+241 06 10 20 06', refEmail: 'g.bouanga@energie.ga', pub: '2025-05-02' },
      { id: 7, code: 'GAB-CLIM-2025-007', titre: 'Eau potable et assainissement — Ngounié', sect: 4, prov: 4, bail: 3, ent: 2, pipe: 'actif_finance', reg: 'Actif', proj: 'En cours', act: 'Adaptation', gcf: false, redd: false, engage: 9_200_000, approuve: 9_200_000, debut: '2025-08-01', fin: '2026-04-30', annee: 2025, desc: 'Extension du réseau d’eau potable et construction de latrines dans 12 villages.', prog: 'Plan National d’Adaptation', part: 'PNUD Gabon', codeP: 'WB-GAB-007', benef: '12 villages de la Ngounié', refNom: 'Lucie Ondo', refTel: '+241 06 10 20 07', refEmail: 'l.ondo@agriculture.ga', pub: '2025-07-02' },
      { id: 8, code: 'GAB-CLIM-2025-008', titre: 'REDD+ Ogooué-Lolo — Gestion communautaire', sect: 2, prov: 7, bail: 1, ent: 6, pipe: 'actif_finance', reg: 'Actif', proj: 'En cours', act: 'Atténuation', gcf: true, redd: true, engage: 19_000_000, approuve: 19_000_000, debut: '2025-11-01', fin: '2029-10-31', annee: 2025, desc: 'Mise en place de concessions forestières communautaires avec paiements REDD+.', prog: 'Programme National REDD+', part: 'Agence Nationale des Parcs Nationaux', codeP: 'GCP/GAB/008/GCR', benef: 'Concessions communautaires de l’Ogooué-Lolo', refNom: 'Serge Mboumba', refTel: '+241 06 10 20 08', refEmail: 's.mboumba@anpn.ga', pub: '2025-10-02' },
      { id: 9, code: 'GAB-CLIM-2026-009', titre: 'Agriculture durable — Ngounié (en instruction)', sect: 3, prov: 4, bail: null, ent: 2, pipe: 'amont_non_finance', reg: 'Validé tech.', proj: 'En recherche', act: 'Adaptation', gcf: false, redd: false, engage: 0, approuve: 0, debut: null, fin: null, annee: 2026, desc: 'Projet d’agriculture climato-intelligente dans la vallée de la Ngounié.', prog: 'Plan National d’Adaptation', part: 'FAO Gabon', codeP: 'GCP/GAB/009/AGR', benef: 'Producteurs de la Ngounié', refNom: 'Lucie Ondo', refTel: '+241 06 10 20 09', refEmail: 'l.ondo@agriculture.ga' },
      { id: 10, code: 'GAB-CLIM-2026-010', titre: 'Énergie hydraulique — Moyen-Ogooué', sect: 1, prov: 3, bail: null, ent: 3, pipe: 'amont_non_finance', reg: 'Brouillon', proj: 'Concept note', act: 'Atténuation', gcf: false, redd: false, engage: 0, approuve: 0, debut: null, fin: null, annee: 2026, desc: 'Étude de faisabilité pour une micro-centrale hydroélectrique sur l’Ogooué.', prog: 'Plan Stratégique Gabon Émergent — volet climat', part: 'PNUD Gabon', codeP: 'PSGE-HYD-010', benef: 'Localités du Moyen-Ogooué', refNom: 'Georges Bouanga', refTel: '+241 06 10 20 10', refEmail: 'g.bouanga@energie.ga' },
      { id: 11, code: 'GAB-CLIM-2026-011', titre: 'Renforcement capacités MRV — National', sect: 6, prov: 1, bail: null, ent: 1, pipe: 'amont_non_finance', reg: 'Actif', proj: 'Concept note', act: 'Transversal', gcf: false, redd: false, engage: 0, approuve: 0, debut: null, fin: null, annee: 2026, desc: 'Programme national de renforcement des capacités de mesure, rapport et vérification.', prog: 'Contribution Déterminée au niveau National (CDN)', part: 'PNUD Gabon', codeP: 'CDN-MRV-011', benef: 'Administrations nationales (MRV)', refNom: 'Équipe MRV nationale', refTel: '+241 06 10 20 11', refEmail: 'mrv@and.ga', pub: '2026-09-15' },
      { id: 12, code: 'GAB-CLIM-2026-012', titre: 'Zones côtières Port-Gentil — Résilience', sect: 5, prov: 8, bail: null, ent: 1, pipe: 'amont_non_finance', reg: 'Brouillon', proj: 'Idée', act: 'Adaptation', gcf: false, redd: false, engage: 0, approuve: 0, debut: null, fin: null, annee: 2026, desc: 'Protection des zones côtières de Port-Gentil face à la montée des eaux.', prog: 'Plan National d’Adaptation', part: 'WWF Gabon', codeP: 'PANA-COT-012', benef: 'Population de Port-Gentil', refNom: 'Cellule littoral', refTel: '+241 06 10 20 12', refEmail: 'littoral@environnement.ga' },
      { id: 13, code: 'GAB-CLIM-2026-013', titre: 'Note conceptuelle GCF — Agroforesterie Woleu-Ntem', sect: 3, prov: 9, bail: 1, ent: 2, pipe: 'amont_non_finance', reg: 'Actif', proj: 'Concept note', act: 'Adaptation', gcf: true, redd: false, engage: 0, approuve: 0, debut: null, fin: null, annee: 2026, desc: 'Note conceptuelle soumise au GCF pour un programme d’agroforesterie résiliente.', prog: 'Plan National d’Adaptation', part: 'FAO Gabon', codeP: 'GCF-CN-2026-013', benef: 'Petits producteurs du Woleu-Ntem', refNom: 'Lucie Ondo', refTel: '+241 06 10 20 13', refEmail: 'l.ondo@agriculture.ga', pub: '2026-03-10' },
      { id: 14, code: 'GAB-CLIM-2026-014', titre: 'Résilience côtière de la Nyanga (proposition GCF)', sect: 5, prov: 5, bail: 1, ent: 1, pipe: 'actif_finance', reg: 'En attente NNO', proj: 'Approuvé', act: 'Adaptation', gcf: true, redd: false, engage: 12_000_000, approuve: 12_000_000, debut: '2027-01-01', fin: '2030-12-31', annee: 2026, desc: 'Protection des écosystèmes côtiers et des moyens de subsistance de la Nyanga.', prog: 'Plan National d’Adaptation', part: 'WWF Gabon', codeP: 'GCF-FP-2026-014', benef: 'Communautés côtières de la Nyanga', refNom: 'Aline Mba', refTel: '+241 06 10 20 14', refEmail: 'a.mba@environnement.ga' },
      { id: 15, code: 'GAB-CLIM-2026-015', titre: 'Gestion durable des tourbières — Estuaire', sect: 2, prov: 1, bail: 5, ent: 1, pipe: 'actif_finance', reg: 'Brouillon', proj: 'Approuvé', act: 'Atténuation', gcf: false, redd: false, engage: 6_000_000, approuve: 6_000_000, debut: '2027-02-01', fin: '2029-01-31', annee: 2026, desc: 'Cartographie et gestion durable des tourbières de l’Estuaire.', prog: 'Contribution Déterminée au niveau National (CDN)', part: 'WWF Gabon', codeP: 'AFD-GAB-2026-015', benef: 'Communes de l’Estuaire', refNom: 'Aline Mba', refTel: '+241 06 10 20 15', refEmail: 'a.mba@environnement.ga' },
      { id: 16, code: 'GAB-CLIM-2026-016', titre: 'Systèmes alimentaires résilients — Ogooué-Lolo', sect: 3, prov: 7, bail: 4, ent: 4, pipe: 'actif_finance', reg: 'Validé tech.', proj: 'Approuvé', act: 'Adaptation', gcf: false, redd: false, engage: 3_500_000, approuve: 3_500_000, debut: '2027-01-15', fin: '2028-12-31', annee: 2026, desc: 'Appui aux systèmes alimentaires locaux face aux aléas climatiques.', prog: 'Plan National d’Adaptation', part: 'FAO Gabon', codeP: 'GCP/GAB/030/FAO', benef: 'Ménages ruraux de l’Ogooué-Lolo', refNom: 'Paul Nguema', refTel: '+241 06 10 20 16', refEmail: 'p.nguema@fao.org' },
    ];
    const docsProjet: Record<number, { res: string; reco: string; src: string }> = {
      1: { res: '30 000 ha de forêts côtières sous gestion durable ; 195 000 tCO₂ évitées ; 24 500 bénéficiaires directs.', reco: 'Renforcer l’implication des communautés locales dans la surveillance ; sécuriser le foncier forestier.', src: 'Stratégie nationale REDD+ (2019) ; Rapport GCF/GAB/017/GCR ; Inventaire forestier national 2022.' },
      2: { res: '3 mini-réseaux solaires opérationnels ; 28 500 bénéficiaires ; réduction des groupes diesel.', reco: 'Prévoir un plan de maintenance décentralisé et la formation d’opérateurs locaux.', src: 'Plan directeur d’électrification rurale (2021) ; Étude GEF-GAB-002.' },
      3: { res: 'Résilience climatique renforcée pour 6 800 exploitations ; semences adaptées diffusées.', reco: 'Poursuivre l’accompagnement post-projet via les coopératives agricoles.', src: 'Plan National d’Adaptation (2020) ; Rapport FAO GCP/GAB/021/GFA.' },
      4: { res: 'Corridor écologique protégé ; 132 000 tCO₂ évitées ; 8 500 riverains impliqués.', reco: 'Étendre le dispositif anti-braconnage et la cartographie satellitaire.', src: 'Programme National REDD+ ; Données AGEOS 2023.' },
      5: { res: '3 200 ha de mangroves en restauration ; protection du littoral renforcée.', reco: 'Suivre la reprise végétale sur 5 ans ; associer les pêcheurs artisanaux.', src: 'Plan National d’Adaptation ; Étude littorale WWF 2024.' },
      6: { res: 'Centrale solaire de 15 MW en construction ; injection réseau prévue.', reco: 'Sécuriser le calendrier d’approvisionnement des équipements photovoltaïques.', src: 'PSGE — volet climat ; Étude de faisabilité GCF-GAB-006.' },
      7: { res: 'Réseau d’eau potable étendu à 12 villages ; latrines construites.', reco: 'Mettre en place des comités villageois de gestion de l’eau.', src: 'Plan National d’Adaptation ; Étude Banque Mondiale WB-GAB-007.' },
      8: { res: 'Concessions forestières communautaires établies ; paiements REDD+ amorcés.', reco: 'Clarifier les modalités de partage des bénéfices REDD+.', src: 'Programme National REDD+ ; Rapport ANPN 2025.' },
      9: { res: 'Projet d’agriculture climato-intelligente en instruction (résultats à préciser).', reco: '', src: '' },
    };

    const decale = (iso: string, jours: number): string => {
      const d = new Date(`${iso}T12:00:00Z`);
      d.setUTCDate(d.getUTCDate() + jours);
      return d.toISOString().slice(0, 10);
    };

    // Lettre NNO de démonstration (projets 13 et 14).
    fs.mkdirSync(DOSSIER_NNO, { recursive: true });
    const nnoDemo = (code: string): string => {
      const nom = `nno-demo-${code}.pdf`;
      fs.writeFileSync(path.join(DOSSIER_NNO, nom), PDF_DEMO);
      return nom;
    };

    // --- Lot B : cofinancement et provinces ------------------------------------
    // Cofinanceurs [bailleur, part] ; le bailleur principal (p.bail) reçoit le reste.
    //   • 2024-001 : GCF principal + FEM 20 % ;
    //   • 2024-002 : FEM principal + AFD 30 % ;
    //   • 2024-004 : FAO principal + GCF cofinanceur 40 % → NNO exigée ;
    //   • 2026-016 : FAO principal + GCF cofinanceur 30 % → demande de NNO en complément (lot C).
    const cofinancements: Record<number, Array<[number, number]>> = {
      1: [[2, 0.2]], 2: [[5, 0.3]], 4: [[1, 0.4]], 16: [[1, 0.3]],
    };
    // Provinces [province, part %] ; à défaut, la province du projet à 100 %.
    const provincesProjet: Record<number, Array<[number, number]>> = { 5: [[1, 60], [8, 40]] };
    // Projets « National » (aucune province).
    const projetsNationaux = new Set([11]);
    type Montants = { montant_engage: number; montant_approuve: number; montant_decaisse: number };
    const arrondi = (x: number) => Math.round(x * 100) / 100;
    // Ventile des totaux entre bailleurs (mêmes parts pour les trois montants).
    const repartir = (pid: number, e: Montants) => {
      const def = projets.find((x) => x.id === pid)!;
      if (!def.bail) return [];
      const cofi = (cofinancements[pid] ?? []).map(([b, part]) => ({
        bailleur: b, principal: false,
        montant_engage: arrondi(e.montant_engage * part),
        montant_approuve: arrondi(e.montant_approuve * part),
        montant_decaisse: arrondi(e.montant_decaisse * part),
      }));
      const somme = (k: keyof Montants) => cofi.reduce((t, c) => t + c[k], 0);
      return [{
        bailleur: def.bail, principal: true,
        montant_engage: arrondi(e.montant_engage - somme('montant_engage')),
        montant_approuve: arrondi(e.montant_approuve - somme('montant_approuve')),
        montant_decaisse: arrondi(e.montant_decaisse - somme('montant_decaisse')),
      }, ...cofi];
    };
    const localisationsDe = (pid: number, prov: number) =>
      projetsNationaux.has(pid) ? [] : (provincesProjet[pid] ?? [[prov, 100]]);

    const projetId: Record<number, string> = {};
    const projetEnt: Record<number, number> = {};
    const projetPub: Record<number, string | undefined> = {};
    for (const p of projets) {
      const circuit = circuitEntite[p.ent];
      const auteur = circuit.auteur;
      const sansValidationEntite = circuit.validateur === null;
      // NNO : le GCF figure parmi les bailleurs (principal ou cofinanceur).
      const nnoRequise = (p.bail !== null && bailleursNno.has(p.bail))
        || (cofinancements[p.id] ?? []).some(([b]) => bailleursNno.has(b));
      // Jalons du circuit, déduits de la date d'intégration (projets actifs).
      let soumission: string | null = null;
      let validEntite: string | null = null;
      let validNat: string | null = null;
      let publication: string | null = null;
      let nnoFichier: string | null = null;
      let nnoDepose: { par: number; le: string } | null = null;
      let nnoValidee = false;
      let rejet: { par: number; le: string; motif: string } | null = null;

      if (p.reg === 'Actif' && p.pub) {
        soumission = decale(p.pub, -20);
        validEntite = sansValidationEntite ? null : decale(p.pub, -14);
        validNat = decale(p.pub, -2);
        publication = p.pub;
        nnoValidee = nnoRequise;
        // NNO accordée : lettre signée téléversée par le DSO à la validation nationale.
        if (nnoRequise) {
          nnoFichier = nnoDemo(p.code);
          nnoDepose = { par: 3, le: validNat };
        }
      } else if (p.id === 9) {
        soumission = '2026-10-20';
        validEntite = '2026-10-25';
      } else if (p.id === 14) {
        soumission = '2026-11-02';
        validEntite = '2026-11-10';
      } else if (p.id === 15) {
        soumission = '2026-11-28';
      } else if (p.id === 16) {
        soumission = '2026-11-30';
      } else if (p.id === 12) {
        rejet = {
          par: 4,
          le: '2026-11-05',
          motif: 'Localisation à préciser : indiquer les communes concernées et joindre l’étude de vulnérabilité.',
        };
      }

      const { rows } = await client.query(
        `INSERT INTO projets
          (code_projet, nom, description, pipeline, statut_projet, statut_registre, type_action,
           secteur_id, bailleur_id, localisation_id, institution_id,
           cree_par, date_soumission, sans_validation_entite,
           valide_entite_par, date_validation_entite, valide_nat_par, date_validation_nat, date_publication,
           rejete_par, date_rejet, motif_rejet,
           referent_nom, referent_tel, referent_email, beneficiaire,
           programme, partenaire_execution, code_partenaire,
           est_gcf, est_redd, montant_engage, montant_approuve,
           date_debut, date_fin_prevue, annee_declaration,
           nno_requise, nno_fichier_pdf, date_nno, nno_depose_par, nno_depose_le,
           nno_validee, nno_validee_par, nno_validee_le,
           resultats_attendus, recommandations, sources_biblio, cree_le)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,
                 $25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38,$39,$40,$41,$42,$43,$44,$45,$46,$47,$48)
         RETURNING id`,
        [
          p.code, p.titre, p.desc, p.pipe, p.proj, p.reg, p.act,
          secteurById[p.sect], p.bail ? bailleurById[p.bail] : null, provById[p.prov], entiteId[p.ent],
          userById[auteur], soumission, soumission !== null && sansValidationEntite,
          validEntite && circuit.validateur ? userById[circuit.validateur] : null, validEntite,
          validNat ? userById[3] : null, validNat, publication,
          rejet ? userById[rejet.par] : null, rejet?.le ?? null, rejet?.motif ?? null,
          p.refNom, p.refTel, p.refEmail, p.benef,
          p.prog, p.part, p.codeP,
          p.gcf, p.redd, p.engage, p.approuve,
          p.debut, p.fin, p.annee,
          nnoRequise, nnoFichier, nnoFichier ? (nnoDepose?.le ?? p.pub ?? null) : null,
          nnoDepose ? userById[nnoDepose.par] : null, nnoDepose?.le ?? null,
          nnoValidee, nnoValidee ? userById[3] : null, nnoValidee && validNat ? validNat : null,
          docsProjet[p.id]?.res ?? null, docsProjet[p.id]?.reco ?? null, docsProjet[p.id]?.src ?? null,
          soumission ? decale(soumission, -5) : '2026-11-01',
        ],
      );
      projetId[p.id] = rows[0].id;
      projetEnt[p.id] = p.ent;
      if (projetsNationaux.has(p.id)) {
        await client.query(`UPDATE projets SET est_national = TRUE, localisation_id = NULL WHERE id = $1`, [rows[0].id]);
      }
      for (const [prov, part] of localisationsDe(p.id, p.prov)) {
        await client.query(
          `INSERT INTO projet_localisations (projet_id, localisation_id, part_pct) VALUES ($1, $2, $3)`,
          [rows[0].id, provById[prov], part],
        );
      }
      projetPub[p.id] = p.pub;
    }

    await client.query(
      `INSERT INTO correspondances_codes (code_projet, code_partenaire, organisme) VALUES
        ('GAB-CLIM-2024-001', 'GCF-GAB-001', 'GCF'),
        ('GAB-CLIM-2024-004', 'GCP/GAB/017/GCR', 'FAO'),
        ('GAB-CLIM-2025-005', 'GCF-GAB-005', 'GCF')`,
    );

    // -------------------------------------------------------------------------
    // MISES À JOUR — historique converti du suivi trimestriel + scénarios BIS
    // fin[p|a|t] = [décaissement de la période, avancement %]
    // ind[p|a|t] = [CO₂ évité cumulé (t), superficie cumulée (ha), bénéficiaires cumulés]
    // -------------------------------------------------------------------------
    const fin: Record<string, [number, number]> = {};
    const F = (p: number, a: number, t: Trim, d: number, av: number) => { fin[`${p}|${a}|${t}`] = [d, av]; };
    F(1,2024,'T2',1_200_000,5); F(1,2024,'T3',1_800_000,12); F(1,2024,'T4',2_200_000,21);
    F(1,2025,'T1',2_500_000,31); F(1,2025,'T2',2_800_000,42); F(1,2025,'T3',2_600_000,52);
    F(1,2025,'T4',2_400_000,62); F(1,2026,'T1',2_100_000,70); F(1,2026,'T3',2_000_000,76);
    F(2,2024,'T3',800_000,7); F(2,2024,'T4',1_100_000,16); F(2,2025,'T1',1_300_000,27); F(2,2026,'T2',900_000,33);
    F(3,2024,'T3',400_000,5); F(3,2024,'T4',600_000,12); F(3,2025,'T1',700_000,20);
    F(3,2025,'T2',850_000,30); F(3,2025,'T3',900_000,41); F(3,2025,'T4',800_000,50);
    F(3,2026,'T1',750_000,59); F(3,2026,'T2',650_000,100);
    F(4,2024,'T4',900_000,5); F(4,2025,'T1',1_200_000,11); F(4,2025,'T2',1_500_000,19);
    F(4,2025,'T3',1_800_000,29); F(4,2025,'T4',1_700_000,38); F(4,2026,'T1',1_600_000,47); F(4,2026,'T3',1_500_000,55);
    F(5,2025,'T2',600_000,4); F(5,2025,'T3',900_000,10); F(5,2025,'T4',1_100_000,17); F(5,2026,'T1',1_200_000,25);
    F(6,2025,'T3',800_000,4); F(6,2025,'T4',1_200_000,9); F(6,2026,'T1',1_500_000,16);
    F(7,2025,'T4',450_000,5); F(7,2026,'T1',680_000,12);
    F(8,2026,'T1',700_000,4);

    const ind: Record<string, [number, number, number]> = {};
    const I = (p: number, a: number, t: Trim, co2: number, ha: number, b: number) => { ind[`${p}|${a}|${t}`] = [co2, ha, b]; };
    I(1,2024,'T2',15_000,1_200,3_500); I(1,2024,'T3',28_000,2_100,5_200); I(1,2024,'T4',45_000,3_000,7_800);
    I(1,2025,'T1',68_000,4_200,10_200); I(1,2025,'T2',94_000,5_600,13_500); I(1,2025,'T3',124_000,7_100,17_200);
    I(1,2025,'T4',158_000,8_800,21_000); I(1,2026,'T1',195_000,10_200,24_500); I(1,2026,'T3',215_000,11_000,26_800);
    I(2,2024,'T3',2_000,0,1_800); I(2,2024,'T4',5_500,0,4_200); I(2,2025,'T1',10_200,0,7_500);
    I(3,2024,'T3',1_200,180,600); I(3,2024,'T4',3_800,320,1_400); I(3,2025,'T1',7_500,520,2_200);
    I(3,2025,'T2',12_000,750,3_100); I(3,2025,'T3',17_200,1_020,4_200); I(3,2025,'T4',22_800,1_320,5_500);
    I(3,2026,'T1',28_500,1_580,6_800);
    I(4,2024,'T4',12_000,8_500,1_200); I(4,2025,'T1',28_000,15_200,2_400); I(4,2025,'T2',48_000,22_000,3_800);
    I(4,2025,'T3',72_000,30_000,5_200); I(4,2025,'T4',100_000,38_500,6_800); I(4,2026,'T1',132_000,47_000,8_500);
    I(4,2026,'T3',150_000,52_000,9_400);
    I(5,2025,'T2',8_000,320,1_500); I(5,2025,'T3',18_500,680,3_200); I(5,2025,'T4',31_000,1_050,5_100);
    I(5,2026,'T1',46_000,1_420,7_200);

    // statut : validee | en_attente_entite | en_attente_dso | publiee | rejetee | brouillon
    // ds = soumission ; ve = validation entité ; vd = validation DSO / application ; rj = rejet
    type MajSeed = {
      p: number; an: number; tr: Trim; au: number; st: string;
      ds?: string; ve?: string; vd?: string; rj?: string; motif?: string;
      extra?: Record<string, unknown>;           // valeurs proposées supplémentaires
      narr?: [string, string, string];          // avancement, difficultés, mesures
      libreSeul?: boolean;                      // mise à jour de champs libres uniquement
    };
    const M = (p: number, an: number, tr: Trim, au: number, st: string, o: Partial<MajSeed> = {}): MajSeed =>
      ({ p, an, tr, au, st, ...o });
    const majs: MajSeed[] = [
      M(1,2024,'T2',11,'validee',{ ds:'2024-07-05', ve:'2024-07-08', vd:'2024-07-12' }),
      M(1,2024,'T3',11,'validee',{ ds:'2024-10-04', ve:'2024-10-07', vd:'2024-10-11' }),
      M(1,2024,'T4',11,'validee',{ ds:'2025-01-06', ve:'2025-01-09', vd:'2025-01-13' }),
      M(1,2025,'T1',11,'validee',{ ds:'2025-04-05', ve:'2025-04-08', vd:'2025-04-12' }),
      M(1,2025,'T2',11,'validee',{ ds:'2025-07-04', ve:'2025-07-07', vd:'2025-07-11' }),
      M(1,2025,'T3',11,'validee',{ ds:'2025-10-03', ve:'2025-10-06', vd:'2025-10-10' }),
      M(1,2025,'T4',11,'validee',{ ds:'2026-01-08', ve:'2026-01-11', vd:'2026-01-15' }),
      M(1,2026,'T1',11,'validee',{ ds:'2026-04-04', ve:'2026-04-07', vd:'2026-04-11' }),
      M(1,2026,'T3',11,'validee',{ ds:'2026-10-05', ve:'2026-10-08', vd:'2026-10-12',
        narr:['Extension de la surveillance communautaire à 4 nouveaux villages.','Accès difficile en saison des pluies.','Recrutement de 6 éco-gardes supplémentaires.'] }),
      // Narration seule → publiée sans validation.
      M(1,2026,'T4',11,'publiee',{ ds:'2026-11-15', vd:'2026-11-15', libreSeul:true,
        narr:['Atelier de restitution tenu à Port-Gentil avec 120 participants.','',''] }),
      // Révision des montants → en attente des 2 validateurs de l'entité (envoi groupé).
      M(1,2026,'T4',11,'en_attente_entite',{ ds:'2026-11-30',
        extra:{ montant_engage: 27_000_000, montant_approuve: 27_000_000 },
        narr:['Avenant de financement signé avec le GCF (+2 M USD).','',''] }),
      // Projet dormant : plus aucune mise à jour validée depuis le S1 2025.
      M(2,2024,'T3',9,'validee',{ ds:'2024-10-06', vd:'2024-10-13' }),
      M(2,2024,'T4',9,'validee',{ ds:'2025-01-07', vd:'2025-01-14' }),
      M(2,2025,'T1',9,'validee',{ ds:'2025-04-06', vd:'2025-04-13' }),
      M(2,2026,'T2',9,'brouillon',{ narr:['Saisie en cours.','',''] }),
      M(3,2024,'T3',5,'validee',{ ds:'2024-10-07', ve:'2024-10-10', vd:'2024-10-14' }),
      M(3,2024,'T4',5,'validee',{ ds:'2025-01-08', ve:'2025-01-11', vd:'2025-01-15' }),
      M(3,2025,'T1',5,'validee',{ ds:'2025-04-07', ve:'2025-04-10', vd:'2025-04-14' }),
      M(3,2025,'T2',5,'validee',{ ds:'2025-07-06', ve:'2025-07-09', vd:'2025-07-13' }),
      M(3,2025,'T3',5,'validee',{ ds:'2025-10-06', ve:'2025-10-09', vd:'2025-10-13' }),
      M(3,2025,'T4',5,'validee',{ ds:'2026-01-10', ve:'2026-01-13', vd:'2026-01-17' }),
      M(3,2026,'T1',5,'validee',{ ds:'2026-04-06', ve:'2026-04-09', vd:'2026-04-13' }),
      M(3,2026,'T2',5,'en_attente_entite',{ ds:'2026-06-18' }),
      M(4,2024,'T4',6,'validee',{ ds:'2025-01-09', vd:'2025-01-16' }),
      M(4,2025,'T1',6,'validee',{ ds:'2025-04-08', vd:'2025-04-15' }),
      M(4,2025,'T2',6,'validee',{ ds:'2025-07-07', vd:'2025-07-14' }),
      M(4,2025,'T3',6,'validee',{ ds:'2025-10-07', vd:'2025-10-14' }),
      M(4,2025,'T4',6,'validee',{ ds:'2026-01-11', vd:'2026-01-18' }),
      M(4,2026,'T1',6,'validee',{ ds:'2026-04-07', vd:'2026-04-14' }),
      M(4,2026,'T3',6,'validee',{ ds:'2026-10-09', vd:'2026-10-15' }),
      M(5,2025,'T2',11,'validee',{ ds:'2025-07-08', ve:'2025-07-11', vd:'2025-07-15' }),
      M(5,2025,'T3',11,'validee',{ ds:'2025-10-08', ve:'2025-10-11', vd:'2025-10-15' }),
      M(5,2025,'T4',11,'validee',{ ds:'2026-01-12', ve:'2026-01-15', vd:'2026-01-19' }),
      // Saisie d'une validatrice → directement au DSO.
      M(5,2026,'T1',4,'en_attente_dso',{ ds:'2026-04-08' }),
      M(6,2025,'T3',9,'validee',{ ds:'2025-10-09', vd:'2025-10-17' }),
      M(6,2025,'T4',9,'validee',{ ds:'2026-01-13', vd:'2026-01-20' }),
      M(6,2026,'T1',9,'en_attente_dso',{ ds:'2026-04-09' }),
      M(7,2025,'T4',5,'validee',{ ds:'2026-01-14', ve:'2026-01-17', vd:'2026-01-21' }),
      M(7,2026,'T1',5,'rejetee',{ ds:'2026-05-02', rj:'2026-05-06',
        motif:'Bénéficiaires incohérents avec le rapport annuel 2025 : corriger puis soumettre de nouveau.' }),
      // Projet « à actualiser » : seule une mise à jour en attente au S1 2026.
      M(8,2026,'T1',10,'en_attente_dso',{ ds:'2026-04-11' }),
    ];

    // État validé courant de chaque projet, rejoué chronologiquement.
    type Etat = {
      montant_engage: number; montant_approuve: number; montant_decaisse: number; avancement_pct: number;
      co2_evite_tco2: number; superficie_ha: number; beneficiaires_directs: number; beneficiaires_femmes: number;
    };
    const etat: Record<number, Etat> = {};
    for (const p of projets) {
      etat[p.id] = {
        montant_engage: p.engage, montant_approuve: p.approuve, montant_decaisse: 0, avancement_pct: 0,
        co2_evite_tco2: 0, superficie_ha: 0, beneficiaires_directs: 0, beneficiaires_femmes: 0,
      };
    }
    // Historique des états validés, pour figer les instantanés à la bonne date.
    const historiqueEtat: Record<number, Array<{ le: string; etat: Etat }>> = {};
    const majValidees: Record<number, string[]> = {}; // dates de validation DSO par projet

    const auditMaj: Array<[string, string | null, string, string | null, string | null, Record<string, unknown>, string]> = [];

    const ordre = [...majs].sort((a, b) => (a.vd ?? a.ds ?? '9999').localeCompare(b.vd ?? b.ds ?? '9999'));
    for (const m of ordre) {
      // Date d'effet = fin de trimestre, ramenée à la date de soumission si le trimestre n'est pas échu
      // (une mise à jour ne peut pas porter une date future).
      const finTrim = `${m.an}-${FIN_TRIM[m.tr]}`;
      const dateEffet = m.ds && m.ds < finTrim ? m.ds : finTrim;
      const ent = projetEnt[m.p];
      const validateurEntite = circuitEntite[ent].validateur;
      const auteurEstValidateur = validateurEntite === null || m.au === validateurEntite || m.au === 4 || m.au === 12;
      const sansValidationEntite = !m.libreSeul && m.st !== 'brouillon' && auteurEstValidateur;

      const f = fin[`${m.p}|${m.an}|${m.tr}`];
      const mrv = ind[`${m.p}|${m.an}|${m.tr}`];
      const proposees: Record<string, unknown> = {};
      if (!m.libreSeul) {
        if (f) { proposees.decaissement_periode = f[0]; proposees.avancement_pct = f[1]; }
        Object.assign(proposees, m.extra ?? {});
      }
      const type = m.st === 'brouillon' || m.st === 'rejetee' ? null : m.libreSeul ? 'libre' : 'soumise';
      const applique = m.st === 'validee' || m.st === 'publiee';

      const courant = etat[m.p];
      let avant: Record<string, unknown> | null = null;
      if (applique && !m.libreSeul) {
        avant = { ...courant };
        if (f) {
          courant.montant_decaisse += f[0];
          courant.avancement_pct = f[1];
        }
        if (mrv) {
          courant.co2_evite_tco2 = mrv[0];
          courant.superficie_ha = mrv[1];
          courant.beneficiaires_directs = mrv[2];
          courant.beneficiaires_femmes = Math.round(mrv[2] * 0.45);
        }
        for (const [k, v] of Object.entries(m.extra ?? {})) (courant as Record<string, number>)[k] = v as number;
        (historiqueEtat[m.p] ??= []).push({ le: m.vd!, etat: { ...courant } });
        (majValidees[m.p] ??= []).push(m.vd!);
      }
      if (applique && m.libreSeul) avant = { narration: 'champs libres uniquement' };

      const validEntitePar = m.ve && validateurEntite ? userById[validateurEntite] : null;
      const { rows } = await client.query(
        `INSERT INTO mises_a_jour
          (projet_id, date_effet, type, statut, valeurs_proposees, valeurs_avant,
           narration_avancement, narration_difficultes, narration_mesures,
           auteur_id, sans_validation_entite, date_soumission,
           valide_entite_par, date_validation_entite,
           valide_dso_par, date_validation_dso, date_application,
           rejete_par, date_rejet, motif_rejet, cree_le)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21) RETURNING id`,
        [
          projetId[m.p], dateEffet, type, m.st, JSON.stringify(proposees), avant ? JSON.stringify(avant) : null,
          m.narr?.[0] || null, m.narr?.[1] || null, m.narr?.[2] || null,
          userById[m.au], sansValidationEntite, m.ds ?? null,
          validEntitePar, m.ve ?? null,
          m.st === 'validee' ? userById[3] : null, m.st === 'validee' ? m.vd : null, applique ? m.vd : null,
          m.rj ? userById[validateurEntite ?? 3] : null, m.rj ?? null, m.motif ?? null,
          m.ds ? decale(m.ds, -1) : '2026-11-20',
        ],
      );
      const majId = rows[0].id;
      if (mrv && !m.libreSeul) {
        await client.query(
          `INSERT INTO indicateurs_mrv
             (mise_a_jour_id, projet_id, co2_evite_tco2, superficie_ha, beneficiaires_directs, beneficiaires_femmes, verifie)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [majId, projetId[m.p], mrv[0], mrv[1], mrv[2], Math.round(mrv[2] * 0.45), m.st === 'validee'],
        );
      }
      // Journal d'audit des jalons de la mise à jour.
      const nouveauStatutSoumission = m.libreSeul ? 'publiee' : sansValidationEntite ? 'en_attente_dso' : 'en_attente_entite';
      if (m.ds) auditMaj.push([majId, userById[m.au], 'CHANGEMENT_STATUT', 'brouillon', nouveauStatutSoumission, { action: 'soumettre' }, `${m.ds} 09:00:00`]);
      if (m.ve && validateurEntite) auditMaj.push([majId, userById[validateurEntite], 'VALIDATION', 'en_attente_entite', 'en_attente_dso', { action: 'valider-entite' }, `${m.ve} 10:00:00`]);
      if (m.st === 'validee') auditMaj.push([majId, userById[3], 'VALIDATION', 'en_attente_dso', 'validee', { action: 'valider-dso' }, `${m.vd} 11:00:00`]);
      if (m.rj) auditMaj.push([majId, userById[validateurEntite ?? 3], 'REJET', 'en_attente_entite', 'rejetee', { action: 'rejeter', motif: m.motif }, `${m.rj} 11:00:00`]);
    }

    // Applique l'état validé final aux projets.
    for (const p of projets) {
      const e = etat[p.id];
      await client.query(
        `UPDATE projets SET montant_engage = $1, montant_approuve = $2, montant_decaisse = $3, avancement_pct = $4,
                co2_evite_tco2 = $5, superficie_ha = $6, beneficiaires_directs = $7, beneficiaires_femmes = $8
          WHERE id = $9`,
        [e.montant_engage, e.montant_approuve, e.montant_decaisse, e.avancement_pct,
         e.co2_evite_tco2, e.superficie_ha, e.beneficiaires_directs, e.beneficiaires_femmes, projetId[p.id]],
      );
      for (const f of repartir(p.id, e)) {
        await client.query(
          `INSERT INTO projet_financements (projet_id, bailleur_id, principal, montant_engage, montant_approuve, montant_decaisse)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [projetId[p.id], bailleurById[f.bailleur], f.principal, f.montant_engage, f.montant_approuve, f.montant_decaisse],
        );
      }
    }

    // -------------------------------------------------------------------------
    // LOT C — DEMANDES DE NNO, REDD+, PARAMÈTRES
    //   • projets actifs soumis à NNO : demande accordée (lettre signée) ;
    //   • 2026-014 (« En attente NNO ») : une demande refusée, puis une demande en instruction
    //     dont l'échéance est dépassée ;
    //   • 2026-016 (GCF cofinanceur) : complément demandé par le DSO.
    // -------------------------------------------------------------------------
    await client.query(
      `INSERT INTO parametres (cle, valeur, libelle) VALUES
         ('nno_delai_instruction_jours', '15', 'Délai cible d''instruction d''une demande de NNO par le DSO (jours)'),
         ('nno_delai_signature_jours', '7', 'Délai cible de signature d''une lettre de NNO par le DG (jours)'),
         ('delai_validation_entite_jours', '15', 'Délai cible de validation par l''entité (jours)'),
         ('delai_validation_dso_jours', '15', 'Délai cible de validation par le DSO (jours)'),
         ('delai_escalade_jours', '7', 'Délai supplémentaire avant escalade au niveau supérieur (jours)')`,
    );
    const DELAI_NNO = 15;
    const numeroNno: Record<string, number> = {};  // numérotation annuelle NNO-AAAA-NNN
    const demandeNno = async (d: {
      pid: number; statut: string; soumise: string; objet: string; montant: number; entiteAccreditee: string;
      justification: string; evenements: Array<[string, string | null, string, number, string, string | null]>;
      motif?: string; lettre?: string | null; decide?: string | null;
      signatureDemandee?: string; signee?: string;  // circuit de signature du DG (06/12/2026)
    }) => {
      const annee = d.soumise.slice(0, 4);
      numeroNno[annee] = (numeroNno[annee] ?? 0) + 1;
      const numero = `NNO-${annee}-${String(numeroNno[annee]).padStart(3, '0')}`;
      const def = projets.find((x) => x.id === d.pid)!;
      const { rows } = await client.query(
        `INSERT INTO demandes_nno (numero, projet_id, statut, objet, montant_demande, entite_accreditee, justification,
                                   demandeur_id, soumise_le, echeance, instruit_par, motif, lettre_pdf, decide_le, cree_le, maj_le,
                                   signature_demandee_le, echeance_signature, signe_par, signe_le)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $9, now(), $15, $16, $17, $18) RETURNING id`,
        [numero, projetId[d.pid], d.statut, d.objet, d.montant, d.entiteAccreditee, d.justification,
         userById[circuitEntite[def.ent].auteur], `${d.soumise} 09:00:00`, decale(d.soumise, DELAI_NNO),
         d.statut === 'soumise' ? null : userById[3], d.motif ?? null, d.lettre ?? null,
         d.decide ? `${d.decide} 16:00:00` : null,
         d.signatureDemandee ? `${d.signatureDemandee} 11:00:00` : null,
         d.signatureDemandee ? decale(d.signatureDemandee, 7) : null,
         d.signee ? userById[2] : null, d.signee ? `${d.signee} 15:00:00` : null],
      );
      for (const [action, de, vers, acteur, le, commentaire] of d.evenements) {
        await client.query(
          `INSERT INTO demandes_nno_evenements (demande_id, action, de_statut, vers_statut, acteur_id, commentaire, le)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [rows[0].id, action, de, vers, userById[acteur], commentaire, `${le} 10:00:00`],
        );
      }
    };
    for (const p of projets) {
      const nnoReq = (p.bail !== null && bailleursNno.has(p.bail)) || (cofinancements[p.id] ?? []).some(([b]) => bailleursNno.has(b));
      if (!nnoReq || p.reg !== 'Actif' || !p.pub) continue;
      const auteur = circuitEntite[p.ent].auteur;
      const soumise = decale(p.pub, -30);
      await demandeNno({
        pid: p.id, statut: 'accordee', soumise, objet: `Non-objection — ${p.titre}`,
        montant: p.engage, entiteAccreditee: p.part ?? 'FAO', lettre: `nno-demo-${p.code}.pdf`, decide: decale(p.pub, -2),
        signatureDemandee: decale(p.pub, -8), signee: decale(p.pub, -5),
        justification: 'Projet aligné sur la Contribution Déterminée au niveau National et les priorités climat du Gabon.',
        evenements: [
          ['soumettre', null, 'soumise', auteur, soumise, null],
          ['instruire', 'soumise', 'en_instruction', 3, decale(soumise, 3), null],
          ['soumettre-signature', 'en_instruction', 'a_signer', 3, decale(p.pub, -8), null],
          ['signer', 'a_signer', 'signee', 2, decale(p.pub, -5), null],
          ['accorder', 'signee', 'accordee', 3, decale(p.pub, -2), 'Lettre signée téléversée.'],
        ],
      });
    }
    const a14 = circuitEntite[projets.find((x) => x.id === 14)!.ent].auteur;
    await demandeNno({
      pid: 14, statut: 'refusee', soumise: '2026-11-04', objet: 'Non-objection — Résilience côtière de la Nyanga',
      montant: 12_000_000, entiteAccreditee: 'PNUD', motif: 'Montant demandé incohérent avec la note conceptuelle (8,5 M USD) : corriger et déposer une nouvelle demande.',
      decide: '2026-11-12', justification: 'Proposition de financement GCF pour la résilience des communautés côtières.',
      evenements: [
        ['soumettre', null, 'soumise', a14, '2026-11-04', null],
        ['instruire', 'soumise', 'en_instruction', 3, '2026-11-06', null],
        ['refuser', 'en_instruction', 'refusee', 3, '2026-11-12', 'Montant demandé incohérent avec la note conceptuelle (8,5 M USD).'],
      ],
    });
    await demandeNno({
      pid: 14, statut: 'en_instruction', soumise: '2026-11-18', objet: 'Non-objection — Résilience côtière de la Nyanga (montant corrigé)',
      montant: 8_500_000, entiteAccreditee: 'PNUD', justification: 'Proposition de financement GCF ; montant aligné sur la note conceptuelle validée.',
      evenements: [
        ['soumettre', null, 'soumise', a14, '2026-11-18', null],
        ['instruire', 'soumise', 'en_instruction', 3, '2026-11-20', null],
      ],
    });
    const a16 = circuitEntite[projets.find((x) => x.id === 16)!.ent].auteur;
    await demandeNno({
      pid: 16, statut: 'complement_demande', soumise: '2026-12-01', objet: 'Non-objection — cofinancement GCF des systèmes alimentaires résilients',
      montant: 1_500_000, entiteAccreditee: 'FAO', motif: 'Joindre la lettre d’engagement du ministère de l’Agriculture et préciser le calendrier de décaissement.',
      justification: 'Cofinancement GCF de 30 % du projet porté par la FAO.',
      evenements: [
        ['soumettre', null, 'soumise', a16, '2026-12-01', null],
        ['instruire', 'soumise', 'en_instruction', 3, '2026-12-02', null],
        ['demander-complement', 'en_instruction', 'complement_demande', 3, '2026-12-03', 'Joindre la lettre d’engagement du ministère de l’Agriculture.'],
      ],
    });

    // Origine des NNO de démonstration : accordées par le circuit (signature du DG), sinon lettres antérieures.
    await client.query(
      `UPDATE projets p SET nno_origine = CASE
              WHEN EXISTS (SELECT 1 FROM demandes_nno d WHERE d.projet_id = p.id AND d.statut = 'accordee') THEN 'circuit'
              ELSE 'anterieure' END
        WHERE p.nno_fichier_pdf IS NOT NULL`,
    );

    // REDD+ : avancement des 4 éléments (valeurs de DÉMONSTRATION). Paiements aux résultats : non traités pour le moment.
    const elementsRedd: Array<[number, string, string, string, string, number, string | null, string]> = [
      [1, 'strategie', 'Stratégie nationale ou plan d’action REDD+', 'Stratégie ou plan d’action national REDD+.', 'en_cours', 70, '2026-06-30', 'Démonstration — consultation des parties prenantes en cours.'],
      [2, 'niveau_reference', 'Niveau de référence des émissions forestières (NERF / NRF)', 'Niveau de référence soumis à la CCNUCC.', 'soumis_ccnucc', 100, '2025-01-15', 'Démonstration — évaluation technique terminée.'],
      [3, 'surveillance', 'Système national de surveillance des forêts (SNSF)', 'Mesure, notification et vérification des émissions forestières.', 'en_cours', 60, '2026-03-31', 'Démonstration — inventaire forestier national en cours.'],
      [4, 'garanties', 'Système d’information sur les garanties (SIG)', 'Information sur le respect des garanties de Cancún.', 'en_cours', 35, '2026-09-30', 'Démonstration — résumé des garanties en préparation.'],
    ];
    for (const [id, code, libelle, desc, statut, pct, date, com] of elementsRedd) {
      await client.query(
        `INSERT INTO redd_elements (id, code, libelle, description, statut, avancement_pct, date_statut, commentaire, maj_par)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [id, code, libelle, desc, statut, pct, date, com, userById[3]],
      );
    }

    // -------------------------------------------------------------------------
    // INSTANTANÉS SEMESTRIELS — S1 2025, S2 2025, S1 2026 (même règle que l'arrêté)
    //   • projet clôturé, intégré au registre ou mis à jour (validée) dans le semestre → à jour ;
    //   • sinon à actualiser, puis dormant au 2e semestre consécutif.
    // -------------------------------------------------------------------------
    const semestres: Array<[number, 1 | 2]> = [[2025, 1], [2025, 2], [2026, 1]];
    const dernierEtatSuivi: Record<number, string> = {};
    const statutProjet: Record<number, string> = Object.fromEntries(projets.map((p) => [p.id, p.proj]));
    const pipelineProjet: Record<number, string> = Object.fromEntries(projets.map((p) => [p.id, p.pipe]));
    let nbInstantanes = 0;
    for (const [annee, sem] of semestres) {
      const debut = debutSemestre(annee, sem);
      const finS = finSemestre(annee, sem);
      for (const p of projets) {
        const pub = projetPub[p.id];
        if (!pub || pub > finS) continue; // pas encore au registre à l'arrêté
        const nb = (majValidees[p.id] ?? []).filter((d) => d >= debut && d <= finS).length;
        const integreDansSemestre = pub >= debut && pub <= finS;
        const precedent = dernierEtatSuivi[p.id];
        let etatSuivi: string;
        if (statutProjet[p.id] === 'Clôturé' || nb > 0 || integreDansSemestre) etatSuivi = 'a_jour';
        else if (precedent === 'a_actualiser' || precedent === 'dormant') etatSuivi = 'dormant';
        else etatSuivi = 'a_actualiser';
        dernierEtatSuivi[p.id] = etatSuivi;

        // Valeurs validées connues à la date d'arrêté.
        const hist = (historiqueEtat[p.id] ?? []).filter((h) => h.le <= finS);
        const v: Etat = hist.length
          ? hist[hist.length - 1].etat
          : { ...etat[p.id], montant_decaisse: 0, avancement_pct: 0, co2_evite_tco2: 0, superficie_ha: 0, beneficiaires_directs: 0, beneficiaires_femmes: 0 };
        await client.query(
          `INSERT INTO instantanes_semestriels
             (projet_id, annee, semestre, date_arrete, statut_projet, pipeline,
              montant_engage, montant_approuve, montant_decaisse, avancement_pct,
              co2_evite_tco2, superficie_ha, beneficiaires_directs, beneficiaires_femmes,
              nb_maj_validees, etat, cree_le, financements, localisations, est_national)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`,
          [
            projetId[p.id], annee, sem, finS, statutProjet[p.id], pipelineProjet[p.id],
            v.montant_engage, v.montant_approuve, v.montant_decaisse, v.avancement_pct,
            v.co2_evite_tco2, v.superficie_ha, v.beneficiaires_directs, v.beneficiaires_femmes,
            nb, etatSuivi, `${decale(finS, 1)} 02:00:00`,
            JSON.stringify(repartir(p.id, v).map(({ bailleur, ...f }) => ({ bailleur_id: bailleurById[bailleur], ...f }))),
            JSON.stringify(localisationsDe(p.id, p.prov).map(([prov, part]) => ({ localisation_id: provById[prov], part_pct: part }))),
            projetsNationaux.has(p.id),
          ],
        );
        nbInstantanes++;
      }
    }

    // -------------------------------------------------------------------------
    // JOURNAL D'AUDIT
    // -------------------------------------------------------------------------
    for (const p of projets) {
      const pid = projetId[p.id];
      const circuit = circuitEntite[p.ent];
      const r = await client.query(
        `SELECT cree_le, date_soumission, date_validation_entite, date_validation_nat, date_publication,
                date_rejet, motif_rejet, sans_validation_entite FROM projets WHERE id = $1`,
        [pid],
      );
      const x = r.rows[0];
      const ins = async (u: number, action: string, ancien: string | null, nouveau: string | null, details: Record<string, unknown>, le: Date | string) =>
        client.query(
          `INSERT INTO historique (table_concernee, enregistrement_id, action, utilisateur_id, ancien_statut, nouveau_statut, details, cree_le)
           VALUES ('projets',$1,$2,$3,$4,$5,$6,$7)`,
          [pid, action, userById[u], ancien, nouveau, JSON.stringify({ code_projet: p.code, ...details }), le],
        );
      await ins(circuit.auteur, 'CREATION', null, 'Brouillon', { nom: p.titre }, x.cree_le);
      if (x.date_soumission) {
        await ins(circuit.auteur, 'CHANGEMENT_STATUT', 'Brouillon', x.sans_validation_entite ? 'Validé tech.' : 'Brouillon',
          { action: 'soumettre', sans_validation_entite: x.sans_validation_entite }, x.date_soumission);
      }
      if (x.date_validation_entite && circuit.validateur) {
        await ins(circuit.validateur, 'VALIDATION', 'Brouillon', 'Validé tech.', { action: 'valider-tech' }, x.date_validation_entite);
      }
      if (p.id === 14) await ins(3, 'CHANGEMENT_STATUT', 'Validé tech.', 'En attente NNO', { action: 'valider-nat', nno_manquante: true }, '2026-11-20 10:00:00');
      if (x.date_validation_nat) await ins(3, 'VALIDATION', 'Validé tech.', 'Validé nat.', { action: 'valider-nat' }, x.date_validation_nat);
      if (x.date_publication) await ins(3, 'VALIDATION', 'Validé nat.', 'Actif', { action: 'publier' }, x.date_publication);
      if (x.date_rejet) await ins(4, 'REJET', 'Brouillon', 'Brouillon', { action: 'rejeter', motif: x.motif_rejet }, x.date_rejet);
    }
    for (const [majId, u, action, ancien, nouveau, details, le] of auditMaj) {
      await client.query(
        `INSERT INTO historique (table_concernee, enregistrement_id, action, utilisateur_id, ancien_statut, nouveau_statut, details, cree_le)
         VALUES ('mises_a_jour',$1,$2,$3,$4,$5,$6,$7)`,
        [majId, action, u, ancien, nouveau, JSON.stringify(details), le],
      );
    }
    // Prolongation du projet 6 : déclenche le badge « Prolongé ».
    await client.query(
      `INSERT INTO historique
         (table_concernee, enregistrement_id, action, utilisateur_id, ancien_statut, nouveau_statut, details, cree_le)
       VALUES ('projets', $1, 'MODIFICATION', $2, $3, $4, $5, $6)`,
      [
        projetId[6], userById[9], '2026-03-31', '2026-05-31',
        JSON.stringify({ motif: 'Prolongation projet', champ: 'date_fin_prevue', ancienne_date: '2026-03-31', nouvelle_date: '2026-05-31' }),
        '2026-03-15 09:30:00',
      ],
    );
    await client.query(
      `INSERT INTO historique (table_concernee, enregistrement_id, action, utilisateur_id, details, cree_le)
       VALUES ('institutions', $1, 'MODIFICATION', $2, $3, '2026-09-15 10:00:00')`,
      [entiteId[7], userById[3], JSON.stringify({ message: 'AGEOS déclarée candidate à l’accréditation' })],
    );

    await client.query('COMMIT');

    const { rows: counts } = await client.query(`
      SELECT
        (SELECT count(*) FROM institutions)            AS entites,
        (SELECT count(*) FROM utilisateurs)            AS utilisateurs,
        (SELECT count(*) FROM projets)                 AS projets,
        (SELECT count(*) FROM mises_a_jour)            AS mises_a_jour,
        (SELECT count(*) FROM indicateurs_mrv)         AS mrv,
        (SELECT count(*) FROM instantanes_semestriels) AS instantanes,
        (SELECT count(*) FROM historique)              AS historique
    `);
    console.log('[seed] Données insérées :', counts[0], `(${nbInstantanes} instantanés)`);
    console.log(`[seed] Comptes de démonstration — mot de passe commun : ${MOT_DE_PASSE_DEMO}`);
    console.log('[seed]   admin@and.ga · dg@and.ga · dso@and.ga · consultation@and.ga · bailleur@gcfund.org');
    console.log('[seed]   Déclarants : declarant@environnement.ga · suivi@agriculture.ga · referent@fao.org');
    console.log('[seed]   Validateurs : pointfocal@environnement.ga · validateur2@environnement.ga · pf@agriculture.ga');
    console.log('[seed]                 pf@energie.ga · pf@anpn.ga');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[seed] Échec — transaction annulée :', err);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}

seed();
