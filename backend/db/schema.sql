-- =============================================================================
-- AGADEV — Registre national déclaratif des projets et financements climatiques
-- Schéma PostgreSQL — Phase 2a → 2f — 13 tables
-- Cible : PostgreSQL 16
-- =============================================================================
-- Convention : ce script est idempotent (DROP ... CASCADE puis recréation).
--              À exécuter sur une base dédiée « agadev ».
-- =============================================================================

BEGIN;

-- Extensions ------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";   -- uuid_generate_v4()
CREATE EXTENSION IF NOT EXISTS "pgcrypto";    -- gen_random_uuid() de secours

-- Nettoyage (ordre inverse des dépendances) -----------------------------------
DROP TABLE IF EXISTS notifications        CASCADE;
DROP TABLE IF EXISTS correspondances_codes CASCADE;
DROP TABLE IF EXISTS historique           CASCADE;
DROP TABLE IF EXISTS indicateurs_mrv      CASCADE;
DROP TABLE IF EXISTS suivi_trimestriel    CASCADE;
DROP TABLE IF EXISTS projets              CASCADE;
DROP TABLE IF EXISTS utilisateurs         CASCADE;
DROP TABLE IF EXISTS institutions         CASCADE;
DROP TABLE IF EXISTS localisation         CASCADE;
DROP TABLE IF EXISTS bailleurs            CASCADE;
DROP TABLE IF EXISTS secteurs             CASCADE;
DROP TABLE IF EXISTS programmes           CASCADE;
DROP TABLE IF EXISTS partenaires_execution CASCADE;

DROP TYPE IF EXISTS role_utilisateur      CASCADE;
DROP TYPE IF EXISTS type_institution      CASCADE;
DROP TYPE IF EXISTS statut_validation     CASCADE;
DROP TYPE IF EXISTS pipeline_projet       CASCADE;
DROP TYPE IF EXISTS statut_projet         CASCADE;
DROP TYPE IF EXISTS statut_registre       CASCADE;
DROP TYPE IF EXISTS type_action           CASCADE;
DROP TYPE IF EXISTS trimestre_periode     CASCADE;
DROP TYPE IF EXISTS statut_suivi          CASCADE;
DROP TYPE IF EXISTS action_historique     CASCADE;
DROP TYPE IF EXISTS type_notification      CASCADE;
DROP TYPE IF EXISTS categorie_entite       CASCADE;

-- =============================================================================
-- TYPES ÉNUMÉRÉS
-- =============================================================================

-- Les 6 profils RBAC du système (le rôle « charge_suivi » a été supprimé :
-- c'est désormais le Référent projet qui initie le suivi).
CREATE TYPE role_utilisateur AS ENUM (
  'admin',         -- Super Admin (IT AGADEV) — accès complet
  'dg',            -- Directeur Général — lecture globale
  'dso',           -- DSO / Cellule AGADEV — validation nationale, publication, ID unique
  'point_focal',   -- Point focal (ministère) — validation niveau PF + déclaration/suivi
  'referent',      -- Référent projet — déclaration ET initiation du suivi trimestriel
  'bailleur'       -- Bailleur — lecture seule de ses projets financés
);

CREATE TYPE type_institution AS ENUM (
  'Ministère', 'Agence publique', 'ONG', 'Agence ONU', 'Secteur privé'
);

CREATE TYPE statut_validation AS ENUM (
  'En attente', 'Validée', 'Rejetée'
);

CREATE TYPE pipeline_projet AS ENUM (
  'actif_finance',      -- financé
  'amont_non_finance'   -- non financé (idée / concept / recherche)
);

CREATE TYPE statut_projet AS ENUM (
  'Idée', 'Concept note', 'En recherche', 'Approuvé', 'En cours', 'Clôturé'
);

-- Workflow 1 — Déclaration projet :
--   Brouillon → Validé tech. → [En attente NNO] → Validé nat. → Actif
--   « En attente NNO » : blocage à la validation nationale tant que la lettre de
--   non-objection (NNO) n'est pas fournie, pour les bailleurs GCF/FVC.
CREATE TYPE statut_registre AS ENUM (
  'Brouillon', 'Validé tech.', 'En attente NNO', 'Validé nat.', 'Actif'
);

CREATE TYPE type_action AS ENUM (
  'Adaptation', 'Atténuation', 'Transversal'
);

CREATE TYPE trimestre_periode AS ENUM ('T1', 'T2', 'T3', 'T4');

-- Workflow 2 — Suivi trimestriel (modèle 6 statuts, 3 pipelines de validation) :
--   brouillon → soumis_point_focal → soumis_dso → valide_dso → archive
--   Pipeline A (Chargé de suivi)  : brouillon → soumis_point_focal → soumis_dso → valide_dso → archive
--   Pipeline B (Point focal)      : brouillon → soumis_dso → valide_dso → archive
--   Pipeline C (Référent projet)  : brouillon → soumis_dso → valide_dso → archive
--   'rejete' : renvoyé à l'auteur avec commentaire ; 'archive' : immuable.
CREATE TYPE statut_suivi AS ENUM (
  'brouillon', 'soumis_point_focal', 'soumis_dso',
  'valide_dso', 'rejete', 'archive'
);

CREATE TYPE action_historique AS ENUM (
  'CREATION', 'MODIFICATION', 'CHANGEMENT_STATUT', 'VALIDATION', 'REJET',
  'SUPPRESSION', 'CONNEXION'
);

CREATE TYPE type_notification AS ENUM (
  'ECHEANCE_SUIVI',     -- rappel d'échéance de saisie trimestrielle (J-30/J-25/J-15)
  'VALIDATION_REQUISE'  -- rapport en attente de révision (Point focal) ou de validation (DSO)
);

-- Classification AGADEV des entités (évolution de type_institution).
CREATE TYPE categorie_entite AS ENUM (
  'Autorité Nationale de Coordination',
  'Ministère sectoriel',
  'Bailleur de fonds',
  'Agence d''exécution',
  'ONG',
  'Secteur privé',
  'Autre'
);

-- =============================================================================
-- 1. SECTEURS  (table de référence)
-- =============================================================================
CREATE TABLE secteurs (
  id           SERIAL PRIMARY KEY,
  code         VARCHAR(20)  NOT NULL UNIQUE,
  nom          VARCHAR(80)  NOT NULL UNIQUE,
  couleur      CHAR(7)      NOT NULL DEFAULT '#1A5276'   -- couleur graphiques (#RRGGBB)
                 CHECK (couleur ~ '^#[0-9A-Fa-f]{6}$'),
  ordre        SMALLINT     NOT NULL DEFAULT 0,
  actif        BOOLEAN      NOT NULL DEFAULT TRUE,        -- masquable des listes déroulantes
  cree_le      TIMESTAMPTZ  NOT NULL DEFAULT now()
);
COMMENT ON TABLE secteurs IS 'Secteurs d''intervention climatique (Forêt, Énergie, ...).';

-- =============================================================================
-- 2. BAILLEURS  (table de référence)
-- =============================================================================
CREATE TABLE bailleurs (
  id           SERIAL PRIMARY KEY,
  code         VARCHAR(20)  NOT NULL UNIQUE,            -- FVC, FEM, BM, PNUD, FAO, BILAT
  nom          VARCHAR(120) NOT NULL,
  type         VARCHAR(40)  NOT NULL DEFAULT 'Multilatéral'
                 CHECK (type IN ('Multilatéral','Bilatéral','Fonds vertical','Agence ONU','Privé')),
  pays_siege   VARCHAR(80),
  couleur      CHAR(7)      NOT NULL DEFAULT '#1A5276'
                 CHECK (couleur ~ '^#[0-9A-Fa-f]{6}$'),
  ordre        SMALLINT     NOT NULL DEFAULT 0,           -- ordre d'affichage dans les listes
  actif        BOOLEAN      NOT NULL DEFAULT TRUE,        -- masquable des listes déroulantes
  cree_le      TIMESTAMPTZ  NOT NULL DEFAULT now()
);
COMMENT ON TABLE bailleurs IS 'Bailleurs de fonds climatiques (FVC, FEM, BM, PNUD, FAO, bilatéraux).';

-- =============================================================================
-- 3. LOCALISATION  (9 provinces du Gabon — table de référence)
-- =============================================================================
CREATE TABLE localisation (
  id           SERIAL PRIMARY KEY,
  province     VARCHAR(60)  NOT NULL UNIQUE,
  code         VARCHAR(10)  NOT NULL UNIQUE,            -- ex : OGM, EST, OGI
  chef_lieu    VARCHAR(60)  NOT NULL,
  latitude     NUMERIC(8,5),
  longitude    NUMERIC(8,5),
  couleur      CHAR(7)      NOT NULL DEFAULT '#1A5276'
                 CHECK (couleur ~ '^#[0-9A-Fa-f]{6}$'),
  cree_le      TIMESTAMPTZ  NOT NULL DEFAULT now()
);
COMMENT ON TABLE localisation IS 'Découpage provincial du Gabon (9 provinces).';

-- =============================================================================
-- PROGRAMMES  (référentiel — Phase 2e — alimente une liste déroulante)
-- =============================================================================
CREATE TABLE programmes (
  id           SERIAL PRIMARY KEY,
  code         VARCHAR(30)  UNIQUE,
  nom          VARCHAR(160) NOT NULL UNIQUE,
  description  TEXT,
  actif        BOOLEAN      NOT NULL DEFAULT TRUE,
  ordre        SMALLINT     NOT NULL DEFAULT 0,
  cree_le      TIMESTAMPTZ  NOT NULL DEFAULT now()
);
COMMENT ON TABLE programmes IS 'Référentiel des programmes (alimente la liste déroulante « programme » des projets).';

-- =============================================================================
-- PARTENAIRES_EXECUTION  (référentiel — Phase 2e — alimente une liste déroulante)
-- =============================================================================
CREATE TABLE partenaires_execution (
  id           SERIAL PRIMARY KEY,
  code         VARCHAR(30)  UNIQUE,
  nom          VARCHAR(160) NOT NULL UNIQUE,
  type         VARCHAR(60),    -- ex : Agence d'exécution, ONG, Secteur privé
  actif        BOOLEAN      NOT NULL DEFAULT TRUE,
  ordre        SMALLINT     NOT NULL DEFAULT 0,
  cree_le      TIMESTAMPTZ  NOT NULL DEFAULT now()
);
COMMENT ON TABLE partenaires_execution IS 'Référentiel des partenaires d''exécution (alimente la liste déroulante « partenaire_execution »).';
-- NB : projets.programme et projets.partenaire_execution restent TEXT (valeur choisie
--      dans ces référentiels) ; pas de FK pour l'instant (décision « liste prédéfinie »).

-- =============================================================================
-- 4. INSTITUTIONS  (pré-requis à toute déclaration de projet)
-- =============================================================================
CREATE TABLE institutions (
  id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  nom                 VARCHAR(160) NOT NULL,
  type                type_institution NOT NULL,
  ministere_tutelle   VARCHAR(160),
  email               VARCHAR(160) NOT NULL
                         CHECK (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  telephone           VARCHAR(40),
  referent_principal  VARCHAR(160) NOT NULL,
  suppleant           VARCHAR(160),
  statut              statut_validation NOT NULL DEFAULT 'En attente',

  -- --- Enrichissement « entité » (Phase 2d) --------------------------------
  -- Une « entité » = institution porteuse / partenaire : ministère sectoriel,
  -- agence d'exécution, bailleur, ONG, secteur privé, etc.
  categorie               categorie_entite,                -- classification AGADEV (évolution de `type`)
  logo_url                TEXT,
  statut_membre_agadev    BOOLEAN NOT NULL DEFAULT FALSE,  -- membre permanent AGADEV/AND, validé par le DSO
  date_validation_membre  DATE,                            -- date de validation du statut de membre
  statut_accreditee       BOOLEAN NOT NULL DEFAULT FALSE,  -- entité accréditée (agence d'exécution / partenaire reconnu), validée par le DSO
  date_accreditation      DATE,                            -- date d'accréditation (indépendante du statut de membre)

  -- Référent technique (contact opérationnel)
  referent_technique_nom    VARCHAR(160),
  referent_technique_prenom VARCHAR(160),
  referent_technique_email  VARCHAR(160),
  referent_technique_tel    VARCHAR(40),

  -- Point focal projet (contact institutionnel)
  point_focal_nom           VARCHAR(160),
  point_focal_prenom        VARCHAR(160),
  point_focal_email         VARCHAR(160),
  point_focal_tel           VARCHAR(40),

  adresse                   TEXT,                          -- coordonnées complètes (adresse, ville, ...)
  -- -------------------------------------------------------------------------

  cree_le             TIMESTAMPTZ NOT NULL DEFAULT now(),
  modifie_le          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_institution_nom UNIQUE (nom)
);
COMMENT ON TABLE institutions IS 'Entités déclarantes / partenaires (ministères, agences d''exécution, bailleurs, ONG, secteur privé). Validées par le DSO avant de déclarer un projet.';
CREATE INDEX idx_institutions_statut    ON institutions(statut);
CREATE INDEX idx_institutions_type      ON institutions(type);
CREATE INDEX idx_institutions_categorie ON institutions(categorie);
CREATE INDEX idx_institutions_membre    ON institutions(statut_membre_agadev) WHERE statut_membre_agadev;
CREATE INDEX idx_institutions_accreditee ON institutions(statut_accreditee)    WHERE statut_accreditee;

-- =============================================================================
-- 5. UTILISATEURS  (comptes + RBAC)
-- =============================================================================
CREATE TABLE utilisateurs (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  institution_id    UUID REFERENCES institutions(id) ON DELETE SET NULL,
  bailleur_id       INTEGER REFERENCES bailleurs(id) ON DELETE SET NULL, -- pour le rôle 'bailleur'
  nom               VARCHAR(80)  NOT NULL,
  prenom            VARCHAR(80)  NOT NULL,
  email             VARCHAR(160) NOT NULL UNIQUE
                       CHECK (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  mot_de_passe_hash VARCHAR(255) NOT NULL,
  role              role_utilisateur NOT NULL,
  fonction          VARCHAR(120),
  telephone         VARCHAR(40),
  actif             BOOLEAN NOT NULL DEFAULT TRUE,
  derniere_connexion TIMESTAMPTZ,
  cree_le           TIMESTAMPTZ NOT NULL DEFAULT now(),
  modifie_le        TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Un compte « bailleur » doit être rattaché à un bailleur ; les autres non.
  CONSTRAINT chk_bailleur_lien CHECK (
    (role = 'bailleur' AND bailleur_id IS NOT NULL) OR
    (role <> 'bailleur' AND bailleur_id IS NULL)
  )
);
COMMENT ON TABLE utilisateurs IS 'Comptes utilisateurs avec rôle RBAC (6 profils).';
CREATE INDEX idx_utilisateurs_role        ON utilisateurs(role);
CREATE INDEX idx_utilisateurs_institution ON utilisateurs(institution_id);
CREATE INDEX idx_utilisateurs_email_lower ON utilisateurs(lower(email));

-- =============================================================================
-- 6. PROJETS  (registre central)
-- =============================================================================
CREATE TABLE projets (
  id                 UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  -- Code projet : identifiant unique saisi à la création (présent dès le brouillon).
  -- Remplace l'ancien « ID national » ; la validation DSO ne génère plus aucun code.
  code_projet        VARCHAR(40) NOT NULL UNIQUE,        -- ex : GAB-CLIM-2024-001
  nom                VARCHAR(200) NOT NULL,
  description        TEXT,

  pipeline           pipeline_projet NOT NULL DEFAULT 'amont_non_finance',
  statut_projet      statut_projet   NOT NULL DEFAULT 'Idée',
  statut_registre    statut_registre NOT NULL DEFAULT 'Brouillon',
  type_action        type_action,

  secteur_id         INTEGER NOT NULL REFERENCES secteurs(id)     ON DELETE RESTRICT,
  bailleur_id        INTEGER REFERENCES bailleurs(id)             ON DELETE SET NULL,
  localisation_id    INTEGER NOT NULL REFERENCES localisation(id) ON DELETE RESTRICT,
  institution_id     UUID    NOT NULL REFERENCES institutions(id) ON DELETE RESTRICT,

  -- Le Référent projet initie le suivi (le rôle « chargé de suivi » a été supprimé).
  referent_id        UUID REFERENCES utilisateurs(id) ON DELETE SET NULL,

  -- Référent projet saisi à la déclaration (bloc « Référent », contact libre).
  referent_nom       VARCHAR(160),
  referent_tel       VARCHAR(40),
  referent_email     VARCHAR(160),

  -- Bénéficiaire du projet (entité ou structure ; saisi à l'étape Identification).
  beneficiaire       VARCHAR(200),

  -- Marqueurs thématiques
  est_fvc            BOOLEAN NOT NULL DEFAULT FALSE,
  est_redd           BOOLEAN NOT NULL DEFAULT FALSE,

  -- --- Financement / partenariat (Phase 2d) --------------------------------
  bailleur_principal    TEXT,    -- liste prédéfinie (valeurs gérées côté application)
  partenaire_execution  TEXT,    -- liste prédéfinie (valeurs gérées côté application)
  programme             TEXT,    -- programme de rattachement
  code_partenaire       TEXT,    -- code interne du partenaire, saisi par le porteur à la déclaration

  -- --- NNO (No-Objection / Avis de non-objection) --------------------------
  -- ATTENTION : nno_fichier_pdf et date_nno sont RÉSERVÉS au contrôle interne DSO.
  -- Ils NE DOIVENT PAS être exposés dans le registre public.
  nno_requise        BOOLEAN NOT NULL DEFAULT FALSE,  -- true si bailleur = GCF/FVC
  nno_fichier_pdf    TEXT,                            -- chemin/URL du PDF (interne contrôle uniquement)
  date_nno           DATE,                            -- interne DSO uniquement
  nno_validee        BOOLEAN NOT NULL DEFAULT FALSE,  -- basculé à true par le DSO lors de la validation
  -- -------------------------------------------------------------------------

  -- Montants en USD
  montant_engage     NUMERIC(16,2) NOT NULL DEFAULT 0 CHECK (montant_engage   >= 0),
  montant_approuve   NUMERIC(16,2) NOT NULL DEFAULT 0 CHECK (montant_approuve >= 0),
  montant_decaisse   NUMERIC(16,2) NOT NULL DEFAULT 0 CHECK (montant_decaisse >= 0),

  date_debut         DATE,
  date_fin_prevue    DATE,
  annee_declaration  SMALLINT CHECK (annee_declaration BETWEEN 2015 AND 2100),

  -- --- Résultats & documentation (BLOC 1) ----------------------------------
  -- Saisis à la déclaration (résultats attendus obligatoire au wizard ; les deux
  -- autres facultatifs). Colonnes nullable : complétables plus tard pendant le suivi.
  resultats_attendus TEXT,   -- résultats attendus du projet
  recommandations    TEXT,   -- recommandations (facultatif)
  sources_biblio     TEXT,   -- sources / bibliographie (facultatif)

  cree_le            TIMESTAMPTZ NOT NULL DEFAULT now(),
  modifie_le         TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- Cohérence des montants : décaissé ≤ approuvé ≤ engagé (quand renseignés)
  CONSTRAINT chk_montants_coherents CHECK (
    montant_decaisse <= montant_approuve AND montant_approuve <= montant_engage
  ),
  -- Un projet « actif » (financé) doit avoir un bailleur
  CONSTRAINT chk_actif_bailleur CHECK (
    pipeline <> 'actif_finance' OR bailleur_id IS NOT NULL
  ),
  -- Cohérence calendrier
  CONSTRAINT chk_dates CHECK (
    date_fin_prevue IS NULL OR date_debut IS NULL OR date_fin_prevue >= date_debut
  )
);
COMMENT ON TABLE projets IS 'Projets et financements climatiques déclarés (pipeline actif/amont).';
CREATE INDEX idx_projets_pipeline    ON projets(pipeline);
CREATE INDEX idx_projets_statut_proj ON projets(statut_projet);
CREATE INDEX idx_projets_statut_reg  ON projets(statut_registre);
CREATE INDEX idx_projets_secteur     ON projets(secteur_id);
CREATE INDEX idx_projets_bailleur    ON projets(bailleur_id);
CREATE INDEX idx_projets_province    ON projets(localisation_id);
CREATE INDEX idx_projets_institution ON projets(institution_id);
CREATE INDEX idx_projets_fvc         ON projets(est_fvc) WHERE est_fvc;
CREATE INDEX idx_projets_redd        ON projets(est_redd) WHERE est_redd;

-- =============================================================================
-- 7. SUIVI_TRIMESTRIEL  (Workflow 2 — fenêtre glissante + notifications J-30/J-25/J-15)
-- =============================================================================
CREATE TABLE suivi_trimestriel (
  id                    UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  projet_id             UUID NOT NULL REFERENCES projets(id) ON DELETE CASCADE,
  annee                 SMALLINT NOT NULL CHECK (annee BETWEEN 2015 AND 2100),
  trimestre             trimestre_periode NOT NULL,

  decaissement_periode  NUMERIC(16,2) NOT NULL DEFAULT 0 CHECK (decaissement_periode >= 0),
  decaissement_cumule   NUMERIC(16,2) NOT NULL DEFAULT 0 CHECK (decaissement_cumule  >= 0),
  avancement_pct        NUMERIC(5,2)  NOT NULL DEFAULT 0
                          CHECK (avancement_pct BETWEEN 0 AND 100),
  difficultes           TEXT,

  statut                statut_suivi NOT NULL DEFAULT 'brouillon',

  -- Fenêtre de saisie glissante + jalons de notification
  date_ouverture        DATE,    -- ouverture de la fenêtre (J-30)
  date_limite           DATE,    -- échéance de la fenêtre (J)
  notif_j30_envoyee     BOOLEAN NOT NULL DEFAULT FALSE,
  notif_j25_envoyee     BOOLEAN NOT NULL DEFAULT FALSE,
  notif_j15_envoyee     BOOLEAN NOT NULL DEFAULT FALSE,

  -- Acteurs et jalons du workflow de validation (3 pipelines)
  saisi_par             UUID REFERENCES utilisateurs(id) ON DELETE SET NULL,  -- auteur du rapport
  valide_par            UUID REFERENCES utilisateurs(id) ON DELETE SET NULL,  -- dernier valideur (DSO)
  date_validation       TIMESTAMPTZ,
  date_soumission       TIMESTAMPTZ,   -- 1re soumission (→ soumis_point_focal ou soumis_dso)
  date_validation_pf    TIMESTAMPTZ,   -- validation niveau Point focal (pipeline A)
  date_validation_dso   TIMESTAMPTZ,   -- validation DSO (→ valide_dso)
  date_archivage        TIMESTAMPTZ,   -- archivage (→ archive, immuable)
  commentaire_retour    TEXT,          -- motif de rejet renvoyé à l'auteur

  cree_le               TIMESTAMPTZ NOT NULL DEFAULT now(),
  modifie_le            TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- Un seul rapport par projet et par période
  CONSTRAINT uq_suivi_projet_periode UNIQUE (projet_id, annee, trimestre),
  CONSTRAINT chk_fenetre CHECK (
    date_limite IS NULL OR date_ouverture IS NULL OR date_limite >= date_ouverture
  )
);
COMMENT ON TABLE suivi_trimestriel IS 'Rapports de suivi trimestriel (Workflow 2). Archivés = immuables.';
CREATE INDEX idx_suivi_projet   ON suivi_trimestriel(projet_id);
CREATE INDEX idx_suivi_periode  ON suivi_trimestriel(annee, trimestre);
CREATE INDEX idx_suivi_statut   ON suivi_trimestriel(statut);
CREATE INDEX idx_suivi_echeance ON suivi_trimestriel(date_limite)
  WHERE statut = 'brouillon';

-- =============================================================================
-- 8. INDICATEURS_MRV  (Mesure, Notification, Vérification — par rapport de suivi)
-- =============================================================================
CREATE TABLE indicateurs_mrv (
  id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  suivi_id            UUID NOT NULL REFERENCES suivi_trimestriel(id) ON DELETE CASCADE,
  projet_id           UUID NOT NULL REFERENCES projets(id) ON DELETE CASCADE, -- dénormalisé pour agrégats
  annee_mrv           SMALLINT NOT NULL CHECK (annee_mrv BETWEEN 2015 AND 2100),

  co2_evite_tco2      NUMERIC(16,2) DEFAULT 0 CHECK (co2_evite_tco2 >= 0),
  superficie_ha       NUMERIC(14,2) DEFAULT 0 CHECK (superficie_ha  >= 0),
  beneficiaires_directs INTEGER     DEFAULT 0 CHECK (beneficiaires_directs >= 0),
  beneficiaires_femmes  INTEGER     DEFAULT 0 CHECK (beneficiaires_femmes  >= 0),

  verifie             BOOLEAN NOT NULL DEFAULT FALSE,
  cree_le             TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT uq_mrv_suivi UNIQUE (suivi_id)
);
COMMENT ON TABLE indicateurs_mrv IS 'Indicateurs MRV (CO₂ évité, superficie, bénéficiaires) liés à un rapport de suivi.';
CREATE INDEX idx_mrv_projet ON indicateurs_mrv(projet_id);
CREATE INDEX idx_mrv_annee  ON indicateurs_mrv(annee_mrv);

-- =============================================================================
-- 9. HISTORIQUE  (journal d'audit immuable)
-- =============================================================================
CREATE TABLE historique (
  id               BIGSERIAL PRIMARY KEY,
  table_concernee  VARCHAR(60) NOT NULL,
  enregistrement_id VARCHAR(60),            -- UUID ou identifiant texte de la ligne concernée
  action           action_historique NOT NULL,
  utilisateur_id   UUID REFERENCES utilisateurs(id) ON DELETE SET NULL,
  ancien_statut    VARCHAR(60),
  nouveau_statut   VARCHAR(60),
  details          JSONB,
  adresse_ip       INET,
  cree_le          TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE historique IS 'Journal d''audit horodaté de toutes les actions sensibles.';
CREATE INDEX idx_hist_table   ON historique(table_concernee, enregistrement_id);
CREATE INDEX idx_hist_user    ON historique(utilisateur_id);
CREATE INDEX idx_hist_date    ON historique(cree_le DESC);
CREATE INDEX idx_hist_details ON historique USING gin (details);

-- =============================================================================
-- 10. NOTIFICATIONS  (rappels d'échéance in-app — Workflow 2, jalons J-30/J-25/J-15)
-- =============================================================================
CREATE TABLE notifications (
  id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  destinataire_id  UUID NOT NULL REFERENCES utilisateurs(id) ON DELETE CASCADE,
  type             type_notification NOT NULL DEFAULT 'ECHEANCE_SUIVI',
  jalon            SMALLINT CHECK (jalon IN (30, 25, 15)),  -- jalon J-30 / J-25 / J-15
  titre            VARCHAR(160) NOT NULL,
  message          TEXT NOT NULL,
  lien             VARCHAR(120),                            -- route frontend (ex : /suivi)

  -- Rattachements (dénormalisés pour l'affichage / le ON DELETE)
  suivi_id         UUID REFERENCES suivi_trimestriel(id) ON DELETE CASCADE,
  projet_id        UUID REFERENCES projets(id)           ON DELETE CASCADE,

  lu               BOOLEAN NOT NULL DEFAULT FALSE,
  lu_le            TIMESTAMPTZ,
  cree_le          TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- Idempotence du moteur : une seule notification par (rapport, destinataire, jalon).
  CONSTRAINT uq_notif_suivi_dest_jalon UNIQUE (suivi_id, destinataire_id, jalon)
);
COMMENT ON TABLE notifications IS 'Notifications in-app (rappels d''échéance de suivi trimestriel).';
CREATE INDEX idx_notif_destinataire ON notifications(destinataire_id, lu, cree_le DESC);
CREATE INDEX idx_notif_suivi        ON notifications(suivi_id);

-- =============================================================================
-- 11. CORRESPONDANCES_CODES  (table de correspondance code projet ↔ code bailleur)
--      Gérée par le DSO.
-- =============================================================================
CREATE TABLE correspondances_codes (
  id               SERIAL PRIMARY KEY,
  code_projet      VARCHAR(40) REFERENCES projets(code_projet) ON DELETE CASCADE,  -- ex : GAB-CLIM-2026-001
  code_partenaire  VARCHAR(60),     -- ex : GCP/GAB/017/GCR
  organisme        VARCHAR(160),    -- organisme émetteur du code (FAO, GCF, ...)
  gere_par_dso     BOOLEAN NOT NULL DEFAULT TRUE,
  cree_le          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_corresp_code_code UNIQUE (code_projet, code_partenaire)
);
COMMENT ON TABLE correspondances_codes IS 'Correspondance entre code projet AGADEV et codes partenaires/bailleurs. Gérée par le DSO.';
CREATE INDEX idx_corresp_code      ON correspondances_codes(code_projet);
CREATE INDEX idx_corresp_partenaire ON correspondances_codes(code_partenaire);

-- =============================================================================
-- Déclencheurs : mise à jour automatique de modifie_le
-- =============================================================================
CREATE OR REPLACE FUNCTION trg_set_modifie_le()
RETURNS TRIGGER AS $$
BEGIN
  NEW.modifie_le = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER set_modifie_le_institutions
  BEFORE UPDATE ON institutions
  FOR EACH ROW EXECUTE FUNCTION trg_set_modifie_le();
CREATE TRIGGER set_modifie_le_utilisateurs
  BEFORE UPDATE ON utilisateurs
  FOR EACH ROW EXECUTE FUNCTION trg_set_modifie_le();
CREATE TRIGGER set_modifie_le_projets
  BEFORE UPDATE ON projets
  FOR EACH ROW EXECUTE FUNCTION trg_set_modifie_le();
CREATE TRIGGER set_modifie_le_suivi
  BEFORE UPDATE ON suivi_trimestriel
  FOR EACH ROW EXECUTE FUNCTION trg_set_modifie_le();

-- =============================================================================
-- Vue d'agrégation pour les KPI du tableau de bord
-- =============================================================================
CREATE OR REPLACE VIEW v_kpi_global AS
SELECT
  count(*) FILTER (WHERE pipeline = 'actif_finance')                      AS projets_actifs,
  count(*) FILTER (WHERE pipeline = 'amont_non_finance')                  AS projets_amont,
  count(*) FILTER (WHERE est_fvc)                                 AS projets_fvc,
  count(*) FILTER (WHERE est_redd)                                AS projets_redd,
  COALESCE(sum(montant_engage)   FILTER (WHERE pipeline='actif_finance'), 0) AS total_mobilise,
  COALESCE(sum(montant_approuve) FILTER (WHERE pipeline='actif_finance'), 0) AS total_approuve,
  COALESCE(sum(montant_decaisse) FILTER (WHERE pipeline='actif_finance'), 0) AS total_decaisse
FROM projets;

-- =============================================================================
-- Vue PORTEFEUILLE : agrégation des projets par bailleur (montants, statuts, MRV).
-- Les agrégats « projet » et « MRV » sont calculés séparément pour éviter tout
-- double comptage dû aux multiples rapports de suivi par projet.
-- NB : la somme MRV additionne tous les rapports ; affiner si la sémantique
--      (cumulé vs période) doit changer.
-- =============================================================================
CREATE OR REPLACE VIEW v_portefeuille_bailleur AS
WITH agg_projets AS (
  SELECT
    bailleur_id,
    count(*)                                          AS nb_projets,
    count(*) FILTER (WHERE pipeline = 'actif_finance')     AS nb_projets_actifs,
    count(*) FILTER (WHERE pipeline = 'amont_non_finance') AS nb_projets_amont,
    count(*) FILTER (WHERE est_fvc)                   AS nb_projets_fvc,
    count(*) FILTER (WHERE est_redd)                  AS nb_projets_redd,
    count(*) FILTER (WHERE statut_projet = 'En cours') AS nb_en_cours,
    count(*) FILTER (WHERE statut_projet = 'Clôturé')  AS nb_clotures,
    COALESCE(sum(montant_engage),   0)                AS total_engage,
    COALESCE(sum(montant_approuve), 0)                AS total_approuve,
    COALESCE(sum(montant_decaisse), 0)                AS total_decaisse
  FROM projets
  WHERE bailleur_id IS NOT NULL
  GROUP BY bailleur_id
),
agg_mrv AS (
  SELECT
    p.bailleur_id,
    COALESCE(sum(m.co2_evite_tco2),       0) AS total_co2_evite,
    COALESCE(sum(m.superficie_ha),        0) AS total_superficie_ha,
    COALESCE(sum(m.beneficiaires_directs),0) AS total_beneficiaires
  FROM indicateurs_mrv m
  JOIN projets p ON p.id = m.projet_id
  WHERE p.bailleur_id IS NOT NULL
  GROUP BY p.bailleur_id
)
SELECT
  b.id    AS bailleur_id,
  b.code  AS bailleur_code,
  b.nom   AS bailleur_nom,
  b.type  AS bailleur_type,
  COALESCE(ap.nb_projets,        0) AS nb_projets,
  COALESCE(ap.nb_projets_actifs, 0) AS nb_projets_actifs,
  COALESCE(ap.nb_projets_amont,  0) AS nb_projets_amont,
  COALESCE(ap.nb_projets_fvc,    0) AS nb_projets_fvc,
  COALESCE(ap.nb_projets_redd,   0) AS nb_projets_redd,
  COALESCE(ap.nb_en_cours,       0) AS nb_en_cours,
  COALESCE(ap.nb_clotures,       0) AS nb_clotures,
  COALESCE(ap.total_engage,      0) AS total_engage,
  COALESCE(ap.total_approuve,    0) AS total_approuve,
  COALESCE(ap.total_decaisse,    0) AS total_decaisse,
  COALESCE(am.total_co2_evite,      0) AS total_co2_evite,
  COALESCE(am.total_superficie_ha,  0) AS total_superficie_ha,
  COALESCE(am.total_beneficiaires,  0) AS total_beneficiaires
FROM bailleurs b
LEFT JOIN agg_projets ap ON ap.bailleur_id = b.id
LEFT JOIN agg_mrv     am ON am.bailleur_id = b.id;

-- =============================================================================
-- Vues d'administration (Phase 2e) : statistiques système et alertes de suivi.
-- =============================================================================
CREATE OR REPLACE VIEW v_admin_stats AS
SELECT
  (SELECT count(*) FROM utilisateurs WHERE actif)                            AS utilisateurs_actifs,
  (SELECT count(*) FROM utilisateurs)                                        AS utilisateurs_total,
  (SELECT count(*) FROM projets
     WHERE statut_registre IN ('Brouillon','Validé tech.','En attente NNO')) AS projets_en_attente,
  (SELECT count(*) FROM projets WHERE statut_registre = 'En attente NNO')    AS projets_attente_nno,
  (SELECT count(*) FROM projets WHERE nno_requise AND NOT nno_validee)       AS nno_en_attente,
  (SELECT count(*) FROM institutions WHERE NOT statut_membre_agadev)         AS entites_non_membres,
  (SELECT count(*) FROM projets WHERE pipeline = 'actif_finance')            AS projets_actifs;

-- Alerte « saisie manquante » : projets actifs sans aucun suivi, ou dont le
-- dernier suivi date de plus de 120 jours (≈ 1 trimestre ; seuil ajustable).
CREATE OR REPLACE VIEW v_projets_sans_suivi AS
SELECT
  p.id, p.code_projet, p.nom, p.bailleur_id,
  count(s.id)    AS nb_suivis,
  max(s.cree_le) AS dernier_suivi_le
FROM projets p
LEFT JOIN suivi_trimestriel s ON s.projet_id = p.id
WHERE p.pipeline = 'actif_finance' AND p.statut_registre = 'Actif'
GROUP BY p.id, p.code_projet, p.nom, p.bailleur_id
HAVING count(s.id) = 0
    OR max(s.cree_le) < (CURRENT_DATE - INTERVAL '120 days');

COMMIT;

-- =============================================================================
-- Fin du schéma — 13 tables : secteurs, bailleurs, localisation, programmes,
-- partenaires_execution, institutions, utilisateurs, projets, suivi_trimestriel,
-- indicateurs_mrv, historique, notifications, correspondances_codes
-- Vues : v_kpi_global, v_portefeuille_bailleur, v_admin_stats, v_projets_sans_suivi
-- =============================================================================
