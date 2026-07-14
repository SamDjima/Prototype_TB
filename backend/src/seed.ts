// =============================================================================
// Seeder — données de démonstration AGADEV sur 3 ans (2024–2026).
// Source : briefing Phase 2 v3.0, §9 (9A → 9I). Valeurs FIXES (aucun Math.random).
// Usage : npm run seed   (exécute schema.sql au préalable via npm run migrate)
// Idempotent : TRUNCATE de toutes les tables avant insertion.
//
// Mapping vers le schéma existant (hybride) :
//   • « entités » du briefing  → table institutions (UUID).
//   • « financements » (§8E)   → fusionnés dans suivi_trimestriel (décaissement période/cumul).
//   • « indicateurs » (§8F)    → indicateurs_mrv (1 ligne par rapport de suivi).
//   • Les ID entiers du briefing servent de clés logiques ; les PK réelles restent en UUID.
// =============================================================================
import bcrypt from 'bcryptjs';
import { pool } from './db.js';
import { calculerFenetreSuivi } from './workflow.js';

const MOT_DE_PASSE_DEMO = 'Agadev2026!'; // commun à tous les comptes de démonstration

type Trim = 'T1' | 'T2' | 'T3' | 'T4';

async function seed(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    await client.query(`
      TRUNCATE historique, notifications, correspondances_codes, indicateurs_mrv,
               suivi_trimestriel, projets, utilisateurs, institutions, localisation,
               bailleurs, secteurs, programmes, partenaires_execution
      RESTART IDENTITY CASCADE;
    `);

    // -------------------------------------------------------------------------
    // SECTEURS (§8A)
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

    // -------------------------------------------------------------------------
    // BAILLEURS (§8A)
    // -------------------------------------------------------------------------
    const bailleurs: Array<[number, string, string, string, string, string]> = [
      [1, 'FVC', 'Fonds Vert pour le Climat (GCF)', 'Fonds vertical', 'Corée du Sud', '#1A5276'],
      [2, 'FEM', 'Fonds pour l’Environnement Mondial (GEF)', 'Fonds vertical', 'États-Unis', '#1E8449'],
      [3, 'BM', 'Banque Mondiale', 'Multilatéral', 'États-Unis', '#2471A3'],
      [4, 'FAO', 'Organisation des Nations Unies pour l’alimentation et l’agriculture', 'Agence ONU', 'Italie', '#D4AC0D'],
      [5, 'AFD', 'Agence Française de Développement', 'Bilatéral', 'France', '#922B21'],
      [6, 'BAfD', 'Banque Africaine de Développement', 'Multilatéral', "Côte d'Ivoire", '#6C3483'],
      [7, 'PNUD', 'Programme des Nations Unies pour le Développement (UNDP)', 'Agence ONU', 'États-Unis', '#5D6D7E'],
    ];
    const bailleurById: Record<number, number> = {};
    for (const [bid, code, nom, type, pays, couleur] of bailleurs) {
      const { rows } = await client.query(
        `INSERT INTO bailleurs (code, nom, type, pays_siege, couleur, ordre)
         VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
        [code, nom, type, pays, couleur, bid],
      );
      bailleurById[bid] = rows[0].id;
    }

    // -------------------------------------------------------------------------
    // LOCALISATION — 9 provinces (§8A, codes alignés)
    // -------------------------------------------------------------------------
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

    // -------------------------------------------------------------------------
    // RÉFÉRENTIELS — programmes et partenaires d'exécution
    // -------------------------------------------------------------------------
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
    // INSTITUTIONS / ENTITÉS (§8B)
    // -------------------------------------------------------------------------
    // [id, nom, type_institution, categorie, email, pointFocal, chargeSuivi, membre, accreditee]
    const entites: Array<
      [number, string, string, string, string, string | null, string | null, boolean, boolean]
    > = [
      [1, 'Ministère de l’Environnement et du Climat', 'Ministère', 'Ministère sectoriel', 'contact@environnement.ga', 'Marie Obame', 'Lucie Ondo', true, false],
      [2, 'Ministère de l’Agriculture et de l’Élevage', 'Ministère', 'Ministère sectoriel', 'contact@agriculture.ga', 'Henri Nzamba', 'Claire Moussavou', true, false],
      [3, 'Ministère de l’Énergie et des Ressources', 'Ministère', 'Ministère sectoriel', 'contact@energie.ga', 'Georges Bouanga', 'Patrick Ella', true, false],
      [4, 'FAO Gabon', 'Agence ONU', "Agence d'exécution", 'gabon@fao.org', null, null, true, true],
      [5, 'PNUD Gabon', 'Agence ONU', "Agence d'exécution", 'gabon@undp.org', null, null, true, true],
      [6, 'Agence Nationale des Parcs Nationaux (ANPN)', 'Agence publique', "Agence d'exécution", 'contact@anpn.ga', 'Serge Mboumba', 'Adèle Koumba', true, false],
      [7, 'Agence Gabonaise d’Études et d’Observations Spatiales (AGEOS)', 'Agence publique', "Agence d'exécution", 'contact@ageos.ga', 'Thierry Nkoghe', 'Rose Mintsa', true, false],
      [8, 'Gabon Oil Company (GOC)', 'Secteur privé', 'Secteur privé', 'contact@goc.ga', null, null, false, false],
      [9, 'Fonds Vert pour le Climat (GCF)', 'Secteur privé', 'Bailleur de fonds', 'contact@gcfund.org', null, null, false, false],
      [10, 'Banque Mondiale', 'Secteur privé', 'Bailleur de fonds', 'contact@worldbank.org', null, null, false, false],
    ];
    const splitNom = (full: string): [string, string] => {
      const parts = full.trim().split(/\s+/);
      return [parts[0], parts.slice(1).join(' ') || parts[0]]; // [prenom, nom]
    };
    const entiteId: Record<number, string> = {};
    for (const [bid, nom, type, categorie, email, pf, cs, membre, accreditee] of entites) {
      const [pfPrenom, pfNom] = pf ? splitNom(pf) : ['', ''];
      const [csPrenom, csNom] = cs ? splitNom(cs) : ['', ''];
      const { rows } = await client.query(
        `INSERT INTO institutions
          (nom, type, categorie, email, referent_principal, statut,
           statut_membre_agadev, date_validation_membre, statut_accreditee, date_accreditation,
           point_focal_nom, point_focal_prenom, point_focal_email,
           referent_technique_nom, referent_technique_prenom)
         VALUES ($1,$2,$3,$4,$5,'Validée',$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
        [
          nom, type, categorie, email, pf ?? 'À désigner',
          membre, membre ? '2024-01-10' : null,
          accreditee, accreditee ? '2024-01-10' : null,
          pf ? pfNom : null, pf ? pfPrenom : null, pf ? email : null,
          cs ? csNom : null, cs ? csPrenom : null,
        ],
      );
      entiteId[bid] = rows[0].id;
    }

    // -------------------------------------------------------------------------
    // UTILISATEURS (§8C)
    // -------------------------------------------------------------------------
    const hash = await bcrypt.hash(MOT_DE_PASSE_DEMO, 10);
    // [id, nom, prenom, email, role, fonction, entiteId|null, bailleurId|null]
    const utilisateurs: Array<
      [number, string, string, string, string, string, number | null, number | null]
    > = [
      [1, 'Système', 'Admin', 'admin@agadev.ga', 'admin', 'Super Administrateur', null, null],
      [2, 'Moussavou', 'Diane', 'dg@agadev.ga', 'dg', 'Directrice Générale', null, null],
      [3, 'Moukala', 'Jean-Pierre', 'dso@agadev.ga', 'dso', 'DSO · Cellule AGADEV', null, null],
      [4, 'Obame', 'Marie', 'pointfocal@environnement.ga', 'point_focal', 'Point Focal Climat', 1, null],
      [5, 'Ondo', 'Lucie', 'suivi@agriculture.ga', 'referent', 'Référent projet · Agriculture', 2, null],
      [6, 'Nguema', 'Paul', 'referent@fao.org', 'referent', 'Référent projet · FAO', 4, null],
      [7, 'Diallo', 'Ahmed', 'bailleur@gcfund.org', 'bailleur', 'Représentant FVC', 9, 1],
      [8, 'Nzamba', 'Henri', 'pf@agriculture.ga', 'point_focal', 'Point Focal · Agriculture', 2, null],
      [9, 'Bouanga', 'Georges', 'pf@energie.ga', 'point_focal', 'Point Focal · Énergie', 3, null],
      [10, 'Mboumba', 'Serge', 'pf@anpn.ga', 'point_focal', 'Point Focal · ANPN', 6, null],
    ];
    const userById: Record<number, string> = {};
    for (const [bid, nom, prenom, email, role, fonction, ent, bail] of utilisateurs) {
      const { rows } = await client.query(
        `INSERT INTO utilisateurs (nom, prenom, email, mot_de_passe_hash, role, fonction, institution_id, bailleur_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [nom, prenom, email, hash, role, fonction, ent ? entiteId[ent] : null, bail ? bailleurById[bail] : null],
      );
      userById[bid] = rows[0].id;
    }

    // -------------------------------------------------------------------------
    // PROJETS (§8D) — statut_workflow du briefing mappé sur (pipeline, statut_registre)
    // -------------------------------------------------------------------------
    // [id, code, titre, secteur, prov, bailleur|null, entite, referent|null, chargeSuivi|null,
    //  pipeline, statutRegistre, statutProjet, typeAction, fvc, redd,
    //  engage, approuve, decaisse, debut|null, fin|null, annee, desc]
    type ProjetSeed = {
      id: number; code: string; titre: string;
      sect: number; prov: number; bail: number | null; ent: number; ref: number | null;
      pipe: 'actif_finance' | 'amont_non_finance'; reg: string; proj: string; act: string;
      fvc: boolean; redd: boolean;
      engage: number; approuve: number; decaisse: number;
      debut: string | null; fin: string | null; annee: number; desc: string;
      // Données fictives Mod 4/7/12 : programme, partenaire, code partenaire, bénéficiaire, référent (contact libre).
      prog: string; part: string; codeP: string; benef: string;
      refNom: string; refTel: string; refEmail: string;
    };
    const projets: ProjetSeed[] = [
      { id: 1, code: 'GAB-CLIM-2024-001', titre: 'REDD+ Ogooué-Maritime — Conservation forêts côtières', sect: 2, prov: 8, bail: 1, ent: 1, ref: null, pipe: 'actif_finance', reg: 'Actif', proj: 'En cours', act: 'Atténuation', fvc: true, redd: true, engage: 25_000_000, approuve: 25_000_000, decaisse: 17_600_000, debut: '2024-03-01', fin: '2028-02-28', annee: 2024, desc: 'Conservation et gestion durable des forêts côtières de l’Ogooué-Maritime via mécanisme REDD+.', prog: 'Programme National REDD+', part: 'WWF Gabon', codeP: 'GCP/GAB/017/GCR', benef: 'Communautés forestières de l’Ogooué-Maritime', refNom: 'Marie Obame', refTel: '+241 06 10 20 01', refEmail: 'm.obame@environnement.ga' },
      { id: 2, code: 'GAB-CLIM-2024-002', titre: 'Électrification rurale solaire — Haut-Ogooué', sect: 1, prov: 2, bail: 2, ent: 3, ref: null, pipe: 'actif_finance', reg: 'Actif', proj: 'En cours', act: 'Atténuation', fvc: false, redd: false, engage: 12_000_000, approuve: 12_000_000, decaisse: 8_400_000, debut: '2024-05-01', fin: '2027-04-30', annee: 2024, desc: 'Déploiement de mini-réseaux solaires dans 3 districts ruraux du Haut-Ogooué.', prog: 'Plan Stratégique Gabon Émergent — volet climat', part: 'PNUD Gabon', codeP: 'GEF-GAB-002', benef: 'Populations rurales du Haut-Ogooué', refNom: 'Georges Bouanga', refTel: '+241 06 10 20 02', refEmail: 'g.bouanga@energie.ga' },
      { id: 3, code: 'GAB-CLIM-2024-003', titre: 'Adaptation agricole — Woleu-Ntem', sect: 3, prov: 9, bail: 1, ent: 2, ref: 5, pipe: 'actif_finance', reg: 'Actif', proj: 'Clôturé', act: 'Adaptation', fvc: true, redd: false, engage: 8_500_000, approuve: 8_500_000, decaisse: 5_000_000, debut: '2024-07-01', fin: '2026-06-30', annee: 2024, desc: 'Renforcement de la résilience climatique des exploitations agricoles du Woleu-Ntem.', prog: 'Plan National d’Adaptation', part: 'FAO Gabon', codeP: 'GCP/GAB/021/GFA', benef: 'Exploitations agricoles du Woleu-Ntem', refNom: 'Lucie Ondo', refTel: '+241 06 10 20 03', refEmail: 'l.ondo@agriculture.ga' },
      { id: 4, code: 'GAB-CLIM-2024-004', titre: 'Conservation Ogooué-Ivindo — Biodiversité', sect: 2, prov: 6, bail: 4, ent: 4, ref: 6, pipe: 'actif_finance', reg: 'Actif', proj: 'En cours', act: 'Atténuation', fvc: false, redd: true, engage: 18_500_000, approuve: 18_500_000, decaisse: 8_700_000, debut: '2024-09-01', fin: '2028-08-31', annee: 2024, desc: 'Protection de la biodiversité forestière de l’Ogooué-Ivindo, corridor écologique.', prog: 'Programme National REDD+', part: 'Wildlife Conservation Society', codeP: 'GCP/GAB/004/GCF', benef: 'Populations riveraines de l’Ogooué-Ivindo', refNom: 'Paul Nguema', refTel: '+241 06 10 20 04', refEmail: 'p.nguema@fao.org' },
      { id: 5, code: 'GAB-CLIM-2025-005', titre: 'Restauration mangroves — Estuaire et Ogooué-Maritime', sect: 5, prov: 1, bail: 1, ent: 1, ref: null, pipe: 'actif_finance', reg: 'Actif', proj: 'En cours', act: 'Adaptation', fvc: true, redd: false, engage: 15_000_000, approuve: 15_000_000, decaisse: 3_800_000, debut: '2025-04-01', fin: '2029-03-31', annee: 2025, desc: 'Restauration de 3 200 ha de mangroves dégradées le long du littoral gabonais.', prog: 'Plan National d’Adaptation', part: 'WWF Gabon', codeP: 'GCP/GAB/005/GCR', benef: 'Communautés littorales de l’Estuaire', refNom: 'Marie Obame', refTel: '+241 06 10 20 05', refEmail: 'm.obame@environnement.ga' },
      { id: 6, code: 'GAB-CLIM-2025-006', titre: 'Centrale solaire Franceville — Haut-Ogooué', sect: 1, prov: 2, bail: 1, ent: 3, ref: null, pipe: 'actif_finance', reg: 'Actif', proj: 'En cours', act: 'Atténuation', fvc: true, redd: false, engage: 22_000_000, approuve: 22_000_000, decaisse: 3_500_000, debut: '2025-06-01', fin: '2026-05-31', annee: 2025, desc: 'Construction d’une centrale solaire photovoltaïque de 15 MW à Franceville.', prog: 'Plan Stratégique Gabon Émergent — volet climat', part: 'PNUD Gabon', codeP: 'GCF-GAB-006', benef: 'Réseau électrique du Haut-Ogooué', refNom: 'Georges Bouanga', refTel: '+241 06 10 20 06', refEmail: 'g.bouanga@energie.ga' },
      { id: 7, code: 'GAB-CLIM-2025-007', titre: 'Eau potable et assainissement — Ngounié', sect: 4, prov: 4, bail: 3, ent: 2, ref: 5, pipe: 'actif_finance', reg: 'Actif', proj: 'En cours', act: 'Adaptation', fvc: false, redd: false, engage: 9_200_000, approuve: 9_200_000, decaisse: 1_130_000, debut: '2025-08-01', fin: '2026-04-30', annee: 2025, desc: 'Extension du réseau d’eau potable et construction de latrines dans 12 villages.', prog: 'Plan National d’Adaptation', part: 'PNUD Gabon', codeP: 'WB-GAB-007', benef: '12 villages de la Ngounié', refNom: 'Lucie Ondo', refTel: '+241 06 10 20 07', refEmail: 'l.ondo@agriculture.ga' },
      { id: 8, code: 'GAB-CLIM-2025-008', titre: 'REDD+ Ogooué-Lolo — Gestion communautaire', sect: 2, prov: 7, bail: 1, ent: 6, ref: null, pipe: 'actif_finance', reg: 'Actif', proj: 'En cours', act: 'Atténuation', fvc: true, redd: true, engage: 19_000_000, approuve: 19_000_000, decaisse: 700_000, debut: '2025-11-01', fin: '2029-10-31', annee: 2025, desc: 'Mise en place de concessions forestières communautaires avec paiements REDD+.', prog: 'Programme National REDD+', part: 'Agence Nationale des Parcs Nationaux', codeP: 'GCP/GAB/008/GCR', benef: 'Concessions communautaires de l’Ogooué-Lolo', refNom: 'Serge Mboumba', refTel: '+241 06 10 20 08', refEmail: 's.mboumba@anpn.ga' },
      { id: 9, code: 'GAB-CLIM-2026-009', titre: 'Agriculture durable — Ngounié (en instruction)', sect: 3, prov: 4, bail: null, ent: 2, ref: 5, pipe: 'amont_non_finance', reg: 'Validé tech.', proj: 'En recherche', act: 'Adaptation', fvc: false, redd: false, engage: 0, approuve: 0, decaisse: 0, debut: null, fin: null, annee: 2026, desc: 'Projet d’agriculture climato-intelligente dans la vallée de la Ngounié.', prog: 'Plan National d’Adaptation', part: 'FAO Gabon', codeP: 'GCP/GAB/009/AGR', benef: 'Producteurs de la Ngounié', refNom: 'Lucie Ondo', refTel: '+241 06 10 20 09', refEmail: 'l.ondo@agriculture.ga' },
      { id: 10, code: 'GAB-CLIM-2026-010', titre: 'Énergie hydraulique — Moyen-Ogooué', sect: 1, prov: 3, bail: null, ent: 3, ref: null, pipe: 'amont_non_finance', reg: 'Brouillon', proj: 'Concept note', act: 'Atténuation', fvc: false, redd: false, engage: 0, approuve: 0, decaisse: 0, debut: null, fin: null, annee: 2026, desc: 'Étude de faisabilité pour une micro-centrale hydroélectrique sur l’Ogooué.', prog: 'Plan Stratégique Gabon Émergent — volet climat', part: 'PNUD Gabon', codeP: 'PSGE-HYD-010', benef: 'Localités du Moyen-Ogooué', refNom: 'Georges Bouanga', refTel: '+241 06 10 20 10', refEmail: 'g.bouanga@energie.ga' },
      { id: 11, code: 'GAB-CLIM-2026-011', titre: 'Renforcement capacités MRV — National', sect: 6, prov: 1, bail: null, ent: 1, ref: null, pipe: 'amont_non_finance', reg: 'Brouillon', proj: 'Idée', act: 'Transversal', fvc: false, redd: false, engage: 0, approuve: 0, decaisse: 0, debut: null, fin: null, annee: 2026, desc: 'Programme national de renforcement des capacités de mesure, rapport et vérification.', prog: 'Contribution Déterminée au niveau National (CDN)', part: 'PNUD Gabon', codeP: 'CDN-MRV-011', benef: 'Administrations nationales (MRV)', refNom: 'Équipe MRV nationale', refTel: '+241 06 10 20 11', refEmail: 'mrv@agadev.ga' },
      { id: 12, code: 'GAB-CLIM-2026-012', titre: 'Zones côtières Port-Gentil — Résilience', sect: 5, prov: 8, bail: null, ent: 1, ref: null, pipe: 'amont_non_finance', reg: 'Brouillon', proj: 'Idée', act: 'Adaptation', fvc: false, redd: false, engage: 0, approuve: 0, decaisse: 0, debut: null, fin: null, annee: 2026, desc: 'Protection des zones côtières de Port-Gentil face à la montée des eaux.', prog: 'Plan National d’Adaptation', part: 'WWF Gabon', codeP: 'PANA-COT-012', benef: 'Population de Port-Gentil', refNom: 'Cellule littoral', refTel: '+241 06 10 20 12', refEmail: 'littoral@environnement.ga' },
    ];
    // Documentation par projet (BLOC 1) : résultats attendus / recommandations / sources.
    // Les projets 10-12 (idée/concept) n'en ont pas → démonstration du bloc « masqué si vide ».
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

    const projetId: Record<number, string> = {};
    for (const p of projets) {
      const { rows } = await client.query(
        `INSERT INTO projets
          (code_projet, nom, description, pipeline, statut_projet, statut_registre, type_action,
           secteur_id, bailleur_id, localisation_id, institution_id, referent_id,
           referent_nom, referent_tel, referent_email, beneficiaire,
           programme, partenaire_execution, code_partenaire,
           est_fvc, est_redd, montant_engage, montant_approuve, montant_decaisse,
           date_debut, date_fin_prevue, annee_declaration, nno_requise, nno_validee,
           resultats_attendus, recommandations, sources_biblio)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32)
         RETURNING id`,
        [
          p.code, p.titre, p.desc, p.pipe, p.proj, p.reg, p.act,
          secteurById[p.sect], p.bail ? bailleurById[p.bail] : null, provById[p.prov], entiteId[p.ent],
          p.ref ? userById[p.ref] : null,
          p.refNom, p.refTel, p.refEmail, p.benef,
          p.prog, p.part, p.codeP,
          p.fvc, p.redd, p.engage, p.approuve, p.decaisse,
          p.debut, p.fin, p.annee,
          p.fvc, p.fvc && p.reg === 'Actif', // nno_requise si FVC ; nno_validee si projet actif financé FVC
          docsProjet[p.id]?.res ?? null, docsProjet[p.id]?.reco ?? null, docsProjet[p.id]?.src ?? null,
        ],
      );
      projetId[p.id] = rows[0].id;
    }

    // Correspondances de codes (DSO) — quelques exemples pour les projets FAO/FVC.
    await client.query(
      `INSERT INTO correspondances_codes (code_projet, code_partenaire, organisme) VALUES
        ('GAB-CLIM-2024-001', 'GCF-GAB-001', 'GCF'),
        ('GAB-CLIM-2024-004', 'GCP/GAB/017/GCR', 'FAO'),
        ('GAB-CLIM-2025-005', 'GCF-GAB-005', 'GCF')`,
    );

    // -------------------------------------------------------------------------
    // FINANCEMENTS (§8E) + INDICATEURS (§8F) — indexés par "projet|annee|trim"
    // -------------------------------------------------------------------------
    // fin[key] = [decaissement_periode, decaissement_cumule, avancement_pct]
    const fin: Record<string, [number, number, number]> = {};
    const F = (p: number, a: number, t: Trim, d: number, c: number, av: number) => { fin[`${p}|${a}|${t}`] = [d, c, av]; };
    F(1,2024,'T2',1_200_000,1_200_000,5); F(1,2024,'T3',1_800_000,3_000_000,12); F(1,2024,'T4',2_200_000,5_200_000,21);
    F(1,2025,'T1',2_500_000,7_700_000,31); F(1,2025,'T2',2_800_000,10_500_000,42); F(1,2025,'T3',2_600_000,13_100_000,52);
    F(1,2025,'T4',2_400_000,15_500_000,62); F(1,2026,'T1',2_100_000,17_600_000,70);
    F(2,2024,'T3',800_000,800_000,7); F(2,2024,'T4',1_100_000,1_900_000,16); F(2,2025,'T1',1_300_000,3_200_000,27);
    F(2,2025,'T2',1_500_000,4_700_000,39); F(2,2025,'T3',1_400_000,6_100_000,51); F(2,2025,'T4',1_200_000,7_300_000,61);
    F(2,2026,'T1',1_100_000,8_400_000,70);
    F(3,2024,'T3',400_000,400_000,5); F(3,2024,'T4',600_000,1_000_000,12); F(3,2025,'T1',700_000,1_700_000,20);
    F(3,2025,'T2',850_000,2_550_000,30); F(3,2025,'T3',900_000,3_450_000,41); F(3,2025,'T4',800_000,4_250_000,50);
    F(3,2026,'T1',750_000,5_000_000,59);
    F(4,2024,'T4',900_000,900_000,5); F(4,2025,'T1',1_200_000,2_100_000,11); F(4,2025,'T2',1_500_000,3_600_000,19);
    F(4,2025,'T3',1_800_000,5_400_000,29); F(4,2025,'T4',1_700_000,7_100_000,38); F(4,2026,'T1',1_600_000,8_700_000,47);
    F(5,2025,'T2',600_000,600_000,4); F(5,2025,'T3',900_000,1_500_000,10); F(5,2025,'T4',1_100_000,2_600_000,17);
    F(5,2026,'T1',1_200_000,3_800_000,25);
    F(6,2025,'T3',800_000,800_000,4); F(6,2025,'T4',1_200_000,2_000_000,9); F(6,2026,'T1',1_500_000,3_500_000,16);
    F(7,2025,'T4',450_000,450_000,5); F(7,2026,'T1',680_000,1_130_000,12);
    F(8,2026,'T1',700_000,700_000,4);

    // ind[key] = [co2_evite_t, superficie_ha, beneficiaires]
    const ind: Record<string, [number, number, number]> = {};
    const I = (p: number, a: number, t: Trim, co2: number, ha: number, b: number) => { ind[`${p}|${a}|${t}`] = [co2, ha, b]; };
    I(1,2024,'T2',15_000,1_200,3_500); I(1,2024,'T3',28_000,2_100,5_200); I(1,2024,'T4',45_000,3_000,7_800);
    I(1,2025,'T1',68_000,4_200,10_200); I(1,2025,'T2',94_000,5_600,13_500); I(1,2025,'T3',124_000,7_100,17_200);
    I(1,2025,'T4',158_000,8_800,21_000); I(1,2026,'T1',195_000,10_200,24_500);
    I(2,2024,'T3',2_000,0,1_800); I(2,2024,'T4',5_500,0,4_200); I(2,2025,'T1',10_200,0,7_500);
    I(2,2025,'T2',16_800,0,12_000); I(2,2025,'T3',24_500,0,17_200); I(2,2025,'T4',33_000,0,22_800);
    I(2,2026,'T1',42_000,0,28_500);
    I(3,2024,'T3',1_200,180,600); I(3,2024,'T4',3_800,320,1_400); I(3,2025,'T1',7_500,520,2_200);
    I(3,2025,'T2',12_000,750,3_100); I(3,2025,'T3',17_200,1_020,4_200); I(3,2025,'T4',22_800,1_320,5_500);
    I(3,2026,'T1',28_500,1_580,6_800);
    I(4,2024,'T4',12_000,8_500,1_200); I(4,2025,'T1',28_000,15_200,2_400); I(4,2025,'T2',48_000,22_000,3_800);
    I(4,2025,'T3',72_000,30_000,5_200); I(4,2025,'T4',100_000,38_500,6_800); I(4,2026,'T1',132_000,47_000,8_500);
    I(5,2025,'T2',8_000,320,1_500); I(5,2025,'T3',18_500,680,3_200); I(5,2025,'T4',31_000,1_050,5_100);
    I(5,2026,'T1',46_000,1_420,7_200);

    // -------------------------------------------------------------------------
    // SUIVI_TRIMESTRIEL (§8H) — 41 rapports (le doublon rejeté #39 est fusionné dans #40)
    // -------------------------------------------------------------------------
    type SuiviSeed = {
      id: number; p: number; an: number; tr: Trim; au: number; st: string;
      ds?: string; vpf?: string; vdso?: string; arch?: string; com?: string;
    };
    const D = (id: number, p: number, an: number, tr: Trim, au: number, st: string,
               ds?: string, vpf?: string, vdso?: string, arch?: string, com?: string): SuiviSeed =>
      ({ id, p, an, tr, au, st, ds, vpf, vdso, arch, com });
    const suivis: SuiviSeed[] = [
      D(1,1,2024,'T2',4,'archive','2024-07-05','2024-07-08','2024-07-12','2024-07-15'),
      D(2,1,2024,'T3',4,'archive','2024-10-04','2024-10-07','2024-10-11','2024-10-14'),
      D(3,1,2024,'T4',4,'archive','2025-01-06','2025-01-09','2025-01-13','2025-01-16'),
      D(4,1,2025,'T1',4,'archive','2025-04-05','2025-04-08','2025-04-12','2025-04-15'),
      D(5,1,2025,'T2',4,'archive','2025-07-04','2025-07-07','2025-07-11','2025-07-14'),
      D(6,1,2025,'T3',4,'archive','2025-10-03','2025-10-06','2025-10-10','2025-10-13'),
      D(7,1,2025,'T4',4,'archive','2026-01-08','2026-01-11','2026-01-15','2026-01-18'),
      D(8,1,2026,'T1',4,'archive','2026-04-04','2026-04-07','2026-04-11','2026-04-14'),
      D(9,2,2024,'T3',5,'archive','2024-10-06','2024-10-09','2024-10-13','2024-10-16'),
      D(10,2,2024,'T4',5,'archive','2025-01-07','2025-01-10','2025-01-14','2025-01-17'),
      D(11,2,2025,'T1',5,'archive','2025-04-06','2025-04-09','2025-04-13','2025-04-16'),
      D(12,2,2025,'T2',5,'archive','2025-07-05','2025-07-08','2025-07-12','2025-07-15'),
      D(13,2,2025,'T3',5,'archive','2025-10-05','2025-10-08','2025-10-12','2025-10-15'),
      D(14,2,2025,'T4',5,'archive','2026-01-09','2026-01-12','2026-01-16','2026-01-19'),
      D(15,2,2026,'T1',5,'archive','2026-04-05','2026-04-08','2026-04-12','2026-04-15'),
      D(16,2,2026,'T2',5,'brouillon'),
      D(17,3,2024,'T3',5,'archive','2024-10-07','2024-10-10','2024-10-14','2024-10-17'),
      D(18,3,2024,'T4',5,'archive','2025-01-08','2025-01-11','2025-01-15','2025-01-18'),
      D(19,3,2025,'T1',5,'archive','2025-04-07','2025-04-10','2025-04-14','2025-04-17'),
      D(20,3,2025,'T2',5,'archive','2025-07-06','2025-07-09','2025-07-13','2025-07-16'),
      D(21,3,2025,'T3',5,'archive','2025-10-06','2025-10-09','2025-10-13','2025-10-16'),
      D(22,3,2025,'T4',5,'archive','2026-01-10','2026-01-13','2026-01-17','2026-01-20'),
      D(23,3,2026,'T1',5,'archive','2026-04-06','2026-04-09','2026-04-13','2026-04-16'),
      D(24,3,2026,'T2',5,'soumis_point_focal','2026-06-18'),
      D(25,4,2024,'T4',6,'archive','2025-01-09',undefined,'2025-01-16','2025-01-20'),
      D(26,4,2025,'T1',6,'archive','2025-04-08',undefined,'2025-04-15','2025-04-18'),
      D(27,4,2025,'T2',6,'archive','2025-07-07',undefined,'2025-07-14','2025-07-17'),
      D(28,4,2025,'T3',6,'archive','2025-10-07',undefined,'2025-10-14','2025-10-17'),
      D(29,4,2025,'T4',6,'archive','2026-01-11',undefined,'2026-01-18','2026-01-21'),
      D(30,4,2026,'T1',6,'valide_dso','2026-04-07',undefined,'2026-04-14'),
      D(31,5,2025,'T2',4,'archive','2025-07-08','2025-07-11','2025-07-15','2025-07-18'),
      D(32,5,2025,'T3',4,'archive','2025-10-08','2025-10-11','2025-10-15','2025-10-18'),
      D(33,5,2025,'T4',4,'archive','2026-01-12','2026-01-15','2026-01-19','2026-01-22'),
      D(34,5,2026,'T1',4,'soumis_dso','2026-04-08','2026-04-11'),
      D(35,6,2025,'T3',9,'archive','2025-10-09',undefined,'2025-10-17','2025-10-21'),
      D(36,6,2025,'T4',9,'archive','2026-01-13',undefined,'2026-01-20','2026-01-24'),
      D(37,6,2026,'T1',9,'soumis_dso','2026-04-09'),
      D(38,7,2025,'T4',8,'archive','2026-01-14','2026-01-17','2026-01-21','2026-01-25'),
      // #39 (rejeté) fusionné : on conserve la resoumission #40, en mémorisant le motif de rejet.
      D(40,7,2026,'T1',8,'soumis_point_focal','2026-05-02',undefined,undefined,undefined,
        'Rapport précédent rejeté : données de bénéficiaires incohérentes avec le rapport annuel 2025. Corrigé et resoumis.'),
      D(41,8,2026,'T1',10,'soumis_dso','2026-04-11'),
    ];

    // Dernier cumul/avancement connu par projet (pour les rapports sans ligne de financement).
    const dernierCumul: Record<number, [number, number]> = { 2: [8_400_000, 70], 3: [5_000_000, 59], 7: [1_130_000, 12] };
    const suiviId: Record<number, string> = {};
    for (const s of suivis) {
      const f = fin[`${s.p}|${s.an}|${s.tr}`];
      const [periode, cumule, avancement] = f ?? [0, dernierCumul[s.p]?.[0] ?? 0, dernierCumul[s.p]?.[1] ?? 0];
      const { date_ouverture, date_limite } = calculerFenetreSuivi(s.an, s.tr);
      const passe = s.st !== 'brouillon';
      const { rows } = await client.query(
        `INSERT INTO suivi_trimestriel
          (projet_id, annee, trimestre, decaissement_periode, decaissement_cumule, avancement_pct,
           difficultes, statut, date_ouverture, date_limite,
           notif_j30_envoyee, notif_j25_envoyee, notif_j15_envoyee,
           saisi_par, valide_par, date_validation,
           date_soumission, date_validation_pf, date_validation_dso, date_archivage, commentaire_retour)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21) RETURNING id`,
        [
          projetId[s.p], s.an, s.tr, periode, cumule, avancement,
          null, s.st, date_ouverture, date_limite,
          passe, passe, passe,
          userById[s.au],
          s.vdso ? userById[3] : null, s.vdso ?? null,
          s.ds ?? null, s.vpf ?? null, s.vdso ?? null, s.arch ?? null, s.com ?? null,
        ],
      );
      suiviId[s.id] = rows[0].id;
      // Indicateurs MRV (1 ligne par rapport ; zéros si non renseignés dans le briefing).
      const m = ind[`${s.p}|${s.an}|${s.tr}`];
      const [co2, ha, benef] = m ?? [0, 0, 0];
      await client.query(
        `INSERT INTO indicateurs_mrv
          (suivi_id, projet_id, annee_mrv, co2_evite_tco2, superficie_ha,
           beneficiaires_directs, beneficiaires_femmes, verifie)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [rows[0].id, projetId[s.p], s.an, co2, ha, benef, Math.round(benef * 0.45), s.st === 'archive'],
      );
    }
    suiviId[39] = suiviId[40]; // l'entrée d'audit du rejet pointe vers la resoumission.

    // -------------------------------------------------------------------------
    // HISTORIQUE / JOURNAL D'AUDIT (§8I)
    // -------------------------------------------------------------------------
    const ACTION: Record<string, string> = {
      CREATION_ENTITE: 'CREATION', CREATION_PROJET: 'CREATION', VALIDATION_DSO: 'VALIDATION',
      VALIDATION_PF: 'VALIDATION', SOUMISSION_PF: 'CHANGEMENT_STATUT', SOUMISSION_CS: 'CHANGEMENT_STATUT',
      ARCHIVAGE: 'CHANGEMENT_STATUT', REJET: 'REJET', MODIFICATION_ENTITE: 'MODIFICATION', CONNEXION: 'CONNEXION',
    };
    // [user, action, table, type+id, date, détail]
    const audit: Array<[number, string, string, 'entite' | 'projet' | 'suivi' | 'user', number, string, string]> = [
      [3, 'CREATION_ENTITE', 'institutions', 'entite', 6, '2024-01-10 09:15:00', 'Création entité ANPN'],
      [3, 'CREATION_PROJET', 'projets', 'projet', 1, '2024-01-15 10:30:00', 'Création GAB-CLIM-2024-001'],
      [3, 'CREATION_PROJET', 'projets', 'projet', 2, '2024-02-20 11:00:00', 'Création GAB-CLIM-2024-002'],
      [3, 'VALIDATION_DSO', 'suivi_trimestriel', 'suivi', 1, '2024-07-12 14:20:00', 'Validation T2 2024 - Projet 1'],
      [4, 'SOUMISSION_PF', 'suivi_trimestriel', 'suivi', 9, '2024-10-06 09:45:00', 'Soumission T3 2024 - Projet 2'],
      [3, 'ARCHIVAGE', 'suivi_trimestriel', 'suivi', 1, '2024-07-15 16:00:00', 'Archivage T2 2024 - Projet 1'],
      [3, 'CREATION_PROJET', 'projets', 'projet', 5, '2025-01-20 10:00:00', 'Création GAB-CLIM-2025-005'],
      [8, 'SOUMISSION_PF', 'suivi_trimestriel', 'suivi', 38, '2026-01-14 09:30:00', 'Soumission T4 2025 - Projet 7'],
      [3, 'VALIDATION_DSO', 'suivi_trimestriel', 'suivi', 38, '2026-01-21 15:10:00', 'Validation T4 2025 - Projet 7'],
      [3, 'ARCHIVAGE', 'suivi_trimestriel', 'suivi', 38, '2026-01-25 16:30:00', 'Archivage T4 2025 - Projet 7'],
      [5, 'SOUMISSION_CS', 'suivi_trimestriel', 'suivi', 15, '2026-04-05 08:50:00', 'Soumission T1 2026 - Projet 2'],
      [4, 'VALIDATION_PF', 'suivi_trimestriel', 'suivi', 15, '2026-04-08 10:20:00', 'Validation PF T1 2026 - Projet 2'],
      [3, 'VALIDATION_DSO', 'suivi_trimestriel', 'suivi', 15, '2026-04-12 14:45:00', 'Validation DSO T1 2026 - Projet 2'],
      [3, 'ARCHIVAGE', 'suivi_trimestriel', 'suivi', 15, '2026-04-15 17:00:00', 'Archivage T1 2026 - Projet 2'],
      [3, 'REJET', 'suivi_trimestriel', 'suivi', 39, '2026-04-12 11:30:00', 'Rejet T1 2026 - Projet 7 (données incohérentes)'],
      [8, 'SOUMISSION_PF', 'suivi_trimestriel', 'suivi', 40, '2026-05-02 09:15:00', 'Nouvelle soumission T1 2026 - Projet 7'],
      [5, 'SOUMISSION_CS', 'suivi_trimestriel', 'suivi', 24, '2026-06-18 10:00:00', 'Soumission T2 2026 - Projet 3'],
      [3, 'MODIFICATION_ENTITE', 'institutions', 'entite', 4, '2026-06-19 14:30:00', 'Mise à jour contacts FAO Gabon'],
      [4, 'CONNEXION', 'utilisateurs', 'user', 4, '2026-06-22 08:30:00', 'Connexion Point focal'],
      [3, 'CONNEXION', 'utilisateurs', 'user', 3, '2026-06-22 08:45:00', 'Connexion DSO'],
    ];
    const cibleId = (type: string, id: number): string | null => {
      if (type === 'entite') return entiteId[id] ?? null;
      if (type === 'projet') return projetId[id] ?? null;
      if (type === 'suivi') return suiviId[id] ?? null;
      if (type === 'user') return userById[id] ?? null;
      return null;
    };
    for (const [u, act, table, type, id, date, detail] of audit) {
      await client.query(
        `INSERT INTO historique (table_concernee, enregistrement_id, action, utilisateur_id, details, cree_le)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [table, cibleId(type, id), ACTION[act], userById[u], JSON.stringify({ message: detail }), date],
      );
    }

    // Prolongation enregistrée pour le projet 6 (BLOC 3/4) — déclenche le badge orange
    // « Prolongé » : la date de fin a été repoussée via le PATCH dédié, mais la nouvelle
    // date (2026-05-31) est elle aussi dépassée. Le flag `prolonge` se déduit de cette entrée.
    await client.query(
      `INSERT INTO historique
         (table_concernee, enregistrement_id, action, utilisateur_id, ancien_statut, nouveau_statut, details, cree_le)
       VALUES ('projets', $1, 'MODIFICATION', $2, $3, $4, $5, $6)`,
      [
        projetId[6], userById[6], '2026-03-31', '2026-05-31',
        JSON.stringify({
          motif: 'Prolongation projet',
          champ: 'date_fin_prevue',
          ancienne_date: '2026-03-31',
          nouvelle_date: '2026-05-31',
        }),
        '2026-03-15 09:30:00',
      ],
    );

    await client.query('COMMIT');

    const { rows: counts } = await client.query(`
      SELECT
        (SELECT count(*) FROM secteurs)           AS secteurs,
        (SELECT count(*) FROM bailleurs)          AS bailleurs,
        (SELECT count(*) FROM localisation)       AS provinces,
        (SELECT count(*) FROM institutions)       AS entites,
        (SELECT count(*) FROM utilisateurs)       AS utilisateurs,
        (SELECT count(*) FROM projets)            AS projets,
        (SELECT count(*) FROM suivi_trimestriel)  AS suivis,
        (SELECT count(*) FROM indicateurs_mrv)    AS mrv,
        (SELECT count(*) FROM correspondances_codes) AS correspondances,
        (SELECT count(*) FROM historique)         AS historique
    `);
    console.log('[seed] Données insérées :', counts[0]);
    console.log(`[seed] Comptes de démonstration — mot de passe commun : ${MOT_DE_PASSE_DEMO}`);
    console.log('[seed]   admin@agadev.ga · dg@agadev.ga · dso@agadev.ga · pointfocal@environnement.ga');
    console.log('[seed]   referent@fao.org · suivi@agriculture.ga · bailleur@gcfund.org');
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
