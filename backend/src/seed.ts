// =============================================================================
// Seeder — données de démonstration réalistes (Gabon, financement climatique).
// Usage : npm run seed   (exécute schema.sql au préalable via npm run migrate)
// Idempotent : TRUNCATE de toutes les tables avant insertion.
// =============================================================================
import bcrypt from 'bcryptjs';
import { pool } from './db.js';

const MOT_DE_PASSE_DEMO = 'Agadev2026!'; // commun à tous les comptes de démonstration

async function seed(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Réinitialisation (ordre inverse des dépendances, RESTART IDENTITY)
    await client.query(`
      TRUNCATE historique, indicateurs_mrv, suivi_trimestriel, projets,
               utilisateurs, institutions, localisation, bailleurs, secteurs,
               programmes, partenaires_execution
      RESTART IDENTITY CASCADE;
    `);

    // -------------------------------------------------------------------------
    // SECTEURS
    // -------------------------------------------------------------------------
    const secteurs = [
      ['FORET', 'Forêt', '#1A5276', 1],
      ['ENERGIE', 'Énergie', '#1E8449', 2],
      ['AGRI', 'Agriculture', '#D4AC0D', 3],
      ['EAU', 'Eau', '#2471A3', 4],
      ['TRANSPORT', 'Transport', '#5D6D7E', 5],
      ['TRANSVERSAL', 'Transversal', '#922B21', 6],
    ];
    const secteurId: Record<string, number> = {};
    for (const [code, nom, couleur, ordre] of secteurs) {
      const { rows } = await client.query(
        `INSERT INTO secteurs (code, nom, couleur, ordre) VALUES ($1,$2,$3,$4) RETURNING id`,
        [code, nom, couleur, ordre],
      );
      secteurId[code as string] = rows[0].id;
    }

    // -------------------------------------------------------------------------
    // BAILLEURS
    // -------------------------------------------------------------------------
    const bailleurs = [
      ['FVC', 'Fonds Vert pour le Climat', 'Fonds vertical', 'Corée du Sud', '#1A5276'],
      ['FEM', 'Fonds pour l’Environnement Mondial', 'Fonds vertical', 'États-Unis', '#1E8449'],
      ['BM', 'Banque Mondiale', 'Multilatéral', 'États-Unis', '#2471A3'],
      ['PNUD', 'Programme des Nations Unies pour le Développement', 'Agence ONU', 'États-Unis', '#D4AC0D'],
      ['FAO', 'Organisation des Nations Unies pour l’alimentation et l’agriculture', 'Agence ONU', 'Italie', '#5D6D7E'],
      ['BILAT', 'Coopération bilatérale (AFD)', 'Bilatéral', 'France', '#922B21'],
    ];
    const bailleurId: Record<string, number> = {};
    for (const [code, nom, type, pays, couleur] of bailleurs) {
      const { rows } = await client.query(
        `INSERT INTO bailleurs (code, nom, type, pays_siege, couleur)
         VALUES ($1,$2,$3,$4,$5) RETURNING id`,
        [code, nom, type, pays, couleur],
      );
      bailleurId[code as string] = rows[0].id;
    }

    // -------------------------------------------------------------------------
    // LOCALISATION — 9 provinces du Gabon
    // -------------------------------------------------------------------------
    const provinces = [
      ['Estuaire', 'EST', 'Libreville', 0.4162, 9.4673, '#215F8A'],
      ['Haut-Ogooué', 'HOG', 'Franceville', -1.6333, 13.5833, '#55AED3'],
      ['Moyen-Ogooué', 'MOG', 'Lambaréné', -0.7000, 10.2333, '#72C0DE'],
      ['Ngounié', 'NGO', 'Mouila', -1.8667, 11.0556, '#92D2E9'],
      ['Nyanga', 'NYA', 'Tchibanga', -2.9333, 11.0167, '#CEEEFA'],
      ['Ogooué-Ivindo', 'OGI', 'Makokou', 0.5667, 12.8667, '#2E7DA8'],
      ['Ogooué-Lolo', 'OGL', 'Koulamoutou', -1.1333, 12.4667, '#B0E0F2'],
      ['Ogooué-Maritime', 'OGM', 'Port-Gentil', -0.7193, 8.7815, '#1A5276'],
      ['Woleu-Ntem', 'WLN', 'Oyem', 1.5993, 11.5793, '#3B9BC6'],
    ];
    const provId: Record<string, number> = {};
    for (const [province, code, chef, lat, lng, couleur] of provinces) {
      const { rows } = await client.query(
        `INSERT INTO localisation (province, code, chef_lieu, latitude, longitude, couleur)
         VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
        [province, code, chef, lat, lng, couleur],
      );
      provId[code as string] = rows[0].id;
    }

    // -------------------------------------------------------------------------
    // RÉFÉRENTIELS — programmes et partenaires d'exécution (listes déroulantes)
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
    // INSTITUTIONS
    // -------------------------------------------------------------------------
    const institutions = [
      ['AGADEV — Autorité Nationale Désignée', 'Agence publique', 'Min. Économie', 'contact@agadev.ga', 'Dr. Diane Moussavou · Directrice Générale', 'Jean-Pierre Moukala · DSO', 'Validée'],
      ['Ministère de l’Environnement et du Climat', 'Ministère', 'Min. Environnement', 'pointfocal@environnement.ga', 'Marie Obame · Point focal climat', 'Sylvie Ndong · Suppléante', 'Validée'],
      ['Ministère de l’Agriculture', 'Ministère', 'Min. Agriculture', 'suivi@agriculture.ga', 'Lucie Ondo · Chargée de suivi', 'André Mba · Suppléant', 'Validée'],
      ['FAO Gabon', 'Agence ONU', 'Min. Agriculture', 'gabon@fao.org', 'Paul Nguema · Référent projet', 'Clarisse Bouanga · Suppléante', 'Validée'],
      ['Représentation FVC Gabon', 'Secteur privé', 'Min. Économie', 'gabon@gcfund.org', 'Ahmed Diallo · Représentant FVC', '—', 'Validée'],
    ];
    const instId: Record<string, string> = {};
    for (const [nom, type, tutelle, email, ref, sup, statut] of institutions) {
      const { rows } = await client.query(
        `INSERT INTO institutions (nom, type, ministere_tutelle, email, referent_principal, suppleant, statut)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
        [nom, type, tutelle, email, ref, sup, statut],
      );
      instId[nom] = rows[0].id;
    }
    const I_AGADEV = instId['AGADEV — Autorité Nationale Désignée'];
    const I_ENV = instId['Ministère de l’Environnement et du Climat'];
    const I_AGRI = instId['Ministère de l’Agriculture'];
    const I_FAO = instId['FAO Gabon'];
    const I_FVC = instId['Représentation FVC Gabon'];

    // -------------------------------------------------------------------------
    // UTILISATEURS — un compte par rôle RBAC (7)
    // -------------------------------------------------------------------------
    const hash = await bcrypt.hash(MOT_DE_PASSE_DEMO, 10);
    const utilisateurs: Array<[string, string, string, string, string, string, number | null]> = [
      // nom, prenom, email, role, fonction, institution_id, bailleur_id
      ['Système', 'Admin', 'admin@agadev.ga', 'admin', 'Super Admin · IT AGADEV', I_AGADEV, null],
      ['Moussavou', 'Diane', 'dg@agadev.ga', 'dg', 'Directrice Générale', I_AGADEV, null],
      ['Moukala', 'Jean-Pierre', 'dso@agadev.ga', 'dso', 'DSO · Cellule AGADEV', I_AGADEV, null],
      ['Obame', 'Marie', 'pointfocal@environnement.ga', 'minist', 'Point focal climat', I_ENV, null],
      ['Nguema', 'Paul', 'referent@fao.org', 'referent', 'Référent projet · FAO', I_FAO, null],
      ['Ondo', 'Lucie', 'suivi@agriculture.ga', 'suivi', 'Chargée de suivi', I_AGRI, null],
      ['Diallo', 'Ahmed', 'bailleur@gcfund.org', 'bailleur', 'Représentant FVC', I_FVC, bailleurId['FVC']],
    ];
    const userId: Record<string, string> = {};
    for (const [nom, prenom, email, role, fonction, institution_id, bailleur_id] of utilisateurs) {
      const { rows } = await client.query(
        `INSERT INTO utilisateurs (nom, prenom, email, mot_de_passe_hash, role, fonction, institution_id, bailleur_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [nom, prenom, email, hash, role, fonction, institution_id, bailleur_id],
      );
      userId[role] = rows[0].id;
    }

    // -------------------------------------------------------------------------
    // PROJETS — portefeuille gabonais réaliste
    // -------------------------------------------------------------------------
    type ProjetSeed = {
      idn: string | null; nom: string; desc: string;
      pipeline: 'actif' | 'amont'; statutP: string; statutR: string; action: string | null;
      secteur: string; bailleur: string | null; prov: string; inst: string;
      fvc: boolean; redd: boolean;
      engage: number; approuve: number; decaisse: number;
      debut: string | null; fin: string | null; annee: number;
    };
    const projets: ProjetSeed[] = [
      { idn: 'GAB-CLIM-2024-001', nom: 'REDD+ Ogooué-Maritime', desc: 'Réduction des émissions liées à la déforestation dans le bassin côtier ; appui aux communautés forestières.', pipeline: 'actif', statutP: 'En cours', statutR: 'Actif', action: 'Mitigation', secteur: 'FORET', bailleur: 'FVC', prov: 'OGM', inst: I_ENV, fvc: true, redd: true, engage: 18_000_000, approuve: 18_000_000, decaisse: 11_500_000, debut: '2024-03-01', fin: '2028-02-28', annee: 2024 },
      { idn: 'GAB-CLIM-2023-008', nom: 'Électrification rurale Haut-Ogooué', desc: 'Mini-réseaux solaires pour 40 localités rurales du Haut-Ogooué.', pipeline: 'actif', statutP: 'En cours', statutR: 'Actif', action: 'Mitigation', secteur: 'ENERGIE', bailleur: 'FEM', prov: 'HOG', inst: I_ENV, fvc: false, redd: false, engage: 12_000_000, approuve: 12_000_000, decaisse: 8_200_000, debut: '2023-06-01', fin: '2026-12-31', annee: 2023 },
      { idn: 'GAB-CLIM-2024-015', nom: 'Adaptation agricole Woleu-Ntem', desc: 'Systèmes agroforestiers résilients et semences améliorées pour 3 200 producteurs.', pipeline: 'actif', statutP: 'Approuvé', statutR: 'Validé nat.', action: 'Adaptation', secteur: 'AGRI', bailleur: 'PNUD', prov: 'WLN', inst: I_AGRI, fvc: false, redd: false, engage: 8_000_000, approuve: 8_000_000, decaisse: 5_200_000, debut: '2024-09-01', fin: '2027-08-31', annee: 2024 },
      { idn: 'GAB-CLIM-2025-003', nom: 'Reboisement périurbain Estuaire', desc: 'Restauration de 4 500 ha de couvert forestier autour de Libreville.', pipeline: 'actif', statutP: 'En cours', statutR: 'Actif', action: 'Mixte', secteur: 'FORET', bailleur: 'BM', prov: 'EST', inst: I_ENV, fvc: false, redd: true, engage: 22_000_000, approuve: 20_000_000, decaisse: 14_000_000, debut: '2025-01-15', fin: '2029-01-14', annee: 2025 },
      { idn: 'GAB-CLIM-2025-011', nom: 'Gestion intégrée du bassin de l’Ogooué', desc: 'Surveillance hydrologique et gestion intégrée de la ressource en eau.', pipeline: 'actif', statutP: 'Approuvé', statutR: 'Validé tech.', action: 'Adaptation', secteur: 'EAU', bailleur: 'FAO', prov: 'MOG', inst: I_FAO, fvc: false, redd: false, engage: 9_500_000, approuve: 8_000_000, decaisse: 3_100_000, debut: '2025-04-01', fin: '2028-03-31', annee: 2025 },
      { idn: 'GAB-CLIM-2026-002', nom: 'Restauration des mangroves de la Nyanga', desc: 'Protection et restauration des écosystèmes de mangrove du littoral sud.', pipeline: 'actif', statutP: 'En cours', statutR: 'Actif', action: 'Mixte', secteur: 'FORET', bailleur: 'FVC', prov: 'NYA', inst: I_ENV, fvc: true, redd: true, engage: 15_000_000, approuve: 15_000_000, decaisse: 4_500_000, debut: '2026-02-01', fin: '2030-01-31', annee: 2026 },
      { idn: 'GAB-CLIM-2026-007', nom: 'Centrale solaire de Franceville', desc: 'Centrale photovoltaïque de 30 MW pour le réseau du Haut-Ogooué.', pipeline: 'actif', statutP: 'Approuvé', statutR: 'Actif', action: 'Mitigation', secteur: 'ENERGIE', bailleur: 'FVC', prov: 'HOG', inst: I_ENV, fvc: true, redd: false, engage: 28_000_000, approuve: 26_000_000, decaisse: 6_000_000, debut: '2026-05-01', fin: '2029-12-31', annee: 2026 },
      { idn: 'GAB-CLIM-2024-022', nom: 'Conservation Ogooué-Ivindo (parc national)', desc: 'Appui à la conservation et au monitoring du carbone forestier.', pipeline: 'actif', statutP: 'En cours', statutR: 'Actif', action: 'Mitigation', secteur: 'FORET', bailleur: 'FAO', prov: 'OGI', inst: I_FAO, fvc: false, redd: true, engage: 6_500_000, approuve: 6_500_000, decaisse: 4_800_000, debut: '2024-07-01', fin: '2027-06-30', annee: 2024 },
      // Pipeline amont (non financé) — pas d'ID national tant que non validé
      { idn: null, nom: 'Résilience côtière de l’Estuaire', desc: 'Note conceptuelle : protection du littoral contre l’érosion et la montée des eaux.', pipeline: 'amont', statutP: 'En recherche', statutR: 'Validé tech.', action: 'Adaptation', secteur: 'EAU', bailleur: null, prov: 'EST', inst: I_ENV, fvc: false, redd: false, engage: 0, approuve: 0, decaisse: 0, debut: null, fin: null, annee: 2026 },
      { idn: null, nom: 'Agriculture durable de la Ngounié', desc: 'Idée de projet : intensification agroécologique dans la province de la Ngounié.', pipeline: 'amont', statutP: 'Idée', statutR: 'Brouillon', action: 'Adaptation', secteur: 'AGRI', bailleur: null, prov: 'NGO', inst: I_AGRI, fvc: false, redd: false, engage: 0, approuve: 0, decaisse: 0, debut: null, fin: null, annee: 2026 },
      { idn: null, nom: 'Transport propre de Libreville', desc: 'Concept note : flotte de bus électriques et bornes de recharge pour la capitale.', pipeline: 'amont', statutP: 'Concept note', statutR: 'Brouillon', action: 'Mitigation', secteur: 'TRANSPORT', bailleur: null, prov: 'EST', inst: I_ENV, fvc: false, redd: false, engage: 0, approuve: 0, decaisse: 0, debut: null, fin: null, annee: 2026 },
      { idn: null, nom: 'Hydroélectricité Ogooué-Lolo', desc: 'Idée : micro-centrale hydroélectrique au fil de l’eau à Koulamoutou.', pipeline: 'amont', statutP: 'Idée', statutR: 'Brouillon', action: 'Mitigation', secteur: 'ENERGIE', bailleur: null, prov: 'OGL', inst: I_ENV, fvc: false, redd: false, engage: 0, approuve: 0, decaisse: 0, debut: null, fin: null, annee: 2026 },
    ];

    const projetId: Record<string, string> = {};
    for (const p of projets) {
      const referent = p.inst === I_FAO ? userId['referent'] : null;
      const chargeSuivi = p.secteur === 'AGRI' ? userId['suivi'] : null;
      const { rows } = await client.query(
        `INSERT INTO projets
          (id_national, nom, description, pipeline, statut_projet, statut_registre, type_action,
           secteur_id, bailleur_id, localisation_id, institution_id, referent_id, charge_suivi_id,
           est_fvc, est_redd, montant_engage, montant_approuve, montant_decaisse,
           date_debut, date_fin_prevue, annee_declaration)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)
         RETURNING id`,
        [
          p.idn, p.nom, p.desc, p.pipeline, p.statutP, p.statutR, p.action,
          secteurId[p.secteur], p.bailleur ? bailleurId[p.bailleur] : null, provId[p.prov], p.inst,
          referent, chargeSuivi,
          p.fvc, p.redd, p.engage, p.approuve, p.decaisse,
          p.debut, p.fin, p.annee,
        ],
      );
      projetId[p.nom] = rows[0].id;
    }

    // -------------------------------------------------------------------------
    // SUIVI_TRIMESTRIEL + INDICATEURS_MRV (pour 2 projets phares)
    // -------------------------------------------------------------------------
    const suivis: Array<{
      projet: string; annee: number; trimestre: string;
      periode: number; cumule: number; avancement: number;
      statut: string; co2: number; ha: number; benef: number; femmes: number;
      ouverture: string; limite: string; diff: string | null;
    }> = [
      { projet: 'REDD+ Ogooué-Maritime', annee: 2025, trimestre: 'T4', periode: 1_800_000, cumule: 9_000_000, avancement: 48, statut: 'Archivé', co2: 320_000, ha: 12_500, benef: 4_200, femmes: 1_900, ouverture: '2025-12-01', limite: '2025-12-31', diff: 'Accès difficile à certaines zones en saison des pluies.' },
      { projet: 'REDD+ Ogooué-Maritime', annee: 2026, trimestre: 'T1', periode: 2_500_000, cumule: 11_500_000, avancement: 56, statut: 'Validé DSO', co2: 410_000, ha: 14_300, benef: 5_100, femmes: 2_400, ouverture: '2026-03-01', limite: '2026-03-31', diff: null },
      { projet: 'Électrification rurale Haut-Ogooué', annee: 2026, trimestre: 'T1', periode: 1_200_000, cumule: 8_200_000, avancement: 68, statut: 'Saisie', co2: 45_000, ha: 0, benef: 3_200, femmes: 1_500, ouverture: '2026-03-01', limite: '2026-03-31', diff: 'Retard de livraison des onduleurs (chaîne d’approvisionnement).' },
    ];
    for (const s of suivis) {
      const { rows } = await client.query(
        `INSERT INTO suivi_trimestriel
          (projet_id, annee, trimestre, decaissement_periode, decaissement_cumule, avancement_pct,
           difficultes, statut, date_ouverture, date_limite,
           notif_j30_envoyee, notif_j25_envoyee, notif_j15_envoyee, saisi_par, valide_par, date_validation)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`,
        [
          projetId[s.projet], s.annee, s.trimestre, s.periode, s.cumule, s.avancement,
          s.diff, s.statut, s.ouverture, s.limite,
          true, s.statut !== 'Saisie', s.statut === 'Saisie', userId['suivi'],
          s.statut === 'Archivé' || s.statut === 'Validé DSO' ? userId['dso'] : null,
          s.statut === 'Archivé' || s.statut === 'Validé DSO' ? new Date(s.limite) : null,
        ],
      );
      const suiviId = rows[0].id;
      await client.query(
        `INSERT INTO indicateurs_mrv
          (suivi_id, projet_id, annee_mrv, co2_evite_tco2, superficie_ha,
           beneficiaires_directs, beneficiaires_femmes, verifie)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [suiviId, projetId[s.projet], s.annee, s.co2, s.ha, s.benef, s.femmes, s.statut === 'Archivé'],
      );
    }

    // -------------------------------------------------------------------------
    // HISTORIQUE — quelques entrées d'audit illustratives
    // -------------------------------------------------------------------------
    await client.query(
      `INSERT INTO historique (table_concernee, enregistrement_id, action, utilisateur_id, ancien_statut, nouveau_statut, details)
       VALUES
        ('projets', $1, 'VALIDATION', $2, 'Validé nat.', 'Actif', '{"commentaire":"Publication au registre national"}'),
        ('projets', $3, 'CHANGEMENT_STATUT', $4, 'Brouillon', 'Validé tech.', '{"commentaire":"Validation technique du point focal"}')`,
      [
        projetId['REDD+ Ogooué-Maritime'], userId['dso'],
        projetId['Résilience côtière de l’Estuaire'], userId['minist'],
      ],
    );

    await client.query('COMMIT');

    // Résumé
    const { rows: counts } = await client.query(`
      SELECT
        (SELECT count(*) FROM secteurs)           AS secteurs,
        (SELECT count(*) FROM bailleurs)          AS bailleurs,
        (SELECT count(*) FROM localisation)       AS provinces,
        (SELECT count(*) FROM institutions)       AS institutions,
        (SELECT count(*) FROM utilisateurs)       AS utilisateurs,
        (SELECT count(*) FROM projets)            AS projets,
        (SELECT count(*) FROM suivi_trimestriel)  AS suivis,
        (SELECT count(*) FROM indicateurs_mrv)    AS mrv,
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
