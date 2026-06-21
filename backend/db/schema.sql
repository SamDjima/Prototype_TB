-- =============================================================================
-- AGADEV — Registre national déclaratif des projets et financements climatiques
-- Schéma PostgreSQL — Phase 2a/2c — 10 tables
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
DROP TABLE IF EXISTS historique           CASCADE;
DROP TABLE IF EXISTS indicateurs_mrv      CASCADE;
DROP TABLE IF EXISTS suivi_trimestriel    CASCADE;
DROP TABLE IF EXISTS projets              CASCADE;
DROP TABLE IF EXISTS utilisateurs         CASCADE;
DROP TABLE IF EXISTS institutions         CASCADE;
DROP TABLE IF EXISTS localisation         CASCADE;
DROP TABLE IF EXISTS bailleurs            CASCADE;
DROP TABLE IF EXISTS secteurs             CASCADE;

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

-- =============================================================================
-- TYPES ÉNUMÉRÉS
-- =============================================================================

-- Les 7 profils RBAC du système
CREATE TYPE role_utilisateur AS ENUM (
  'admin',      -- Super Admin (IT AGADEV) — accès complet
  'dg',         -- Directeur Général — lecture globale
  'dso',        -- DSO / Cellule AGADEV — validation nationale, publication, ID unique
  'minist',     -- Ministère / Point focal — enregistrement + validation technique
  'referent',   -- Référent projet — enregistrement institution + déclaration projet
  'suivi',      -- Chargé de suivi — saisie trimestrielle
  'bailleur'    -- Bailleur — lecture seule de ses projets financés
);

CREATE TYPE type_institution AS ENUM (
  'Ministère', 'Agence publique', 'ONG', 'Agence ONU', 'Secteur privé'
);

CREATE TYPE statut_validation AS ENUM (
  'En attente', 'Validée', 'Rejetée'
);

CREATE TYPE pipeline_projet AS ENUM (
  'actif',   -- financé
  'amont'    -- non financé (idée / concept / recherche)
);

CREATE TYPE statut_projet AS ENUM (
  'Idée', 'Concept note', 'En recherche', 'Approuvé', 'En cours', 'Clôturé'
);

-- Workflow 1 — Déclaration projet : Brouillon → Validé tech. → Validé nat. → Actif
CREATE TYPE statut_registre AS ENUM (
  'Brouillon', 'Validé tech.', 'Validé nat.', 'Actif'
);

CREATE TYPE type_action AS ENUM (
  'Adaptation', 'Mitigation', 'Mixte'
);

CREATE TYPE trimestre_periode AS ENUM ('T1', 'T2', 'T3', 'T4');

-- Workflow 2 — Suivi trimestriel : Saisie → Validé tech. → Validé DSO → Archivé
CREATE TYPE statut_suivi AS ENUM (
  'Saisie', 'Validé tech.', 'Validé DSO', 'Archivé'
);

CREATE TYPE action_historique AS ENUM (
  'CREATION', 'MODIFICATION', 'CHANGEMENT_STATUT', 'VALIDATION', 'REJET',
  'SUPPRESSION', 'CONNEXION'
);

CREATE TYPE type_notification AS ENUM (
  'ECHEANCE_SUIVI'   -- rappel d'échéance de saisie trimestrielle (J-30/J-25/J-15)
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
  cree_le             TIMESTAMPTZ NOT NULL DEFAULT now(),
  modifie_le          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_institution_nom UNIQUE (nom)
);
COMMENT ON TABLE institutions IS 'Institutions déclarantes — doivent être validées avant de déclarer un projet.';
CREATE INDEX idx_institutions_statut ON institutions(statut);
CREATE INDEX idx_institutions_type   ON institutions(type);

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
COMMENT ON TABLE utilisateurs IS 'Comptes utilisateurs avec rôle RBAC (7 profils).';
CREATE INDEX idx_utilisateurs_role        ON utilisateurs(role);
CREATE INDEX idx_utilisateurs_institution ON utilisateurs(institution_id);
CREATE INDEX idx_utilisateurs_email_lower ON utilisateurs(lower(email));

-- =============================================================================
-- 6. PROJETS  (registre central)
-- =============================================================================
CREATE TABLE projets (
  id                 UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  -- ID national attribué par le DSO à la validation nationale (NULL tant qu'amont/brouillon)
  id_national        VARCHAR(30) UNIQUE,                -- ex : GAB-CLIM-2024-001
  nom                VARCHAR(200) NOT NULL,
  description        TEXT,

  pipeline           pipeline_projet NOT NULL DEFAULT 'amont',
  statut_projet      statut_projet   NOT NULL DEFAULT 'Idée',
  statut_registre    statut_registre NOT NULL DEFAULT 'Brouillon',
  type_action        type_action,

  secteur_id         INTEGER NOT NULL REFERENCES secteurs(id)     ON DELETE RESTRICT,
  bailleur_id        INTEGER REFERENCES bailleurs(id)             ON DELETE SET NULL,
  localisation_id    INTEGER NOT NULL REFERENCES localisation(id) ON DELETE RESTRICT,
  institution_id     UUID    NOT NULL REFERENCES institutions(id) ON DELETE RESTRICT,

  referent_id        UUID REFERENCES utilisateurs(id) ON DELETE SET NULL,
  charge_suivi_id    UUID REFERENCES utilisateurs(id) ON DELETE SET NULL,

  -- Marqueurs thématiques
  est_fvc            BOOLEAN NOT NULL DEFAULT FALSE,
  est_redd           BOOLEAN NOT NULL DEFAULT FALSE,

  -- Montants en USD
  montant_engage     NUMERIC(16,2) NOT NULL DEFAULT 0 CHECK (montant_engage   >= 0),
  montant_approuve   NUMERIC(16,2) NOT NULL DEFAULT 0 CHECK (montant_approuve >= 0),
  montant_decaisse   NUMERIC(16,2) NOT NULL DEFAULT 0 CHECK (montant_decaisse >= 0),

  date_debut         DATE,
  date_fin_prevue    DATE,
  annee_declaration  SMALLINT CHECK (annee_declaration BETWEEN 2015 AND 2100),

  cree_le            TIMESTAMPTZ NOT NULL DEFAULT now(),
  modifie_le         TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- Cohérence des montants : décaissé ≤ approuvé ≤ engagé (quand renseignés)
  CONSTRAINT chk_montants_coherents CHECK (
    montant_decaisse <= montant_approuve AND montant_approuve <= montant_engage
  ),
  -- Un projet « actif » (financé) doit avoir un bailleur
  CONSTRAINT chk_actif_bailleur CHECK (
    pipeline <> 'actif' OR bailleur_id IS NOT NULL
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

  statut                statut_suivi NOT NULL DEFAULT 'Saisie',

  -- Fenêtre de saisie glissante + jalons de notification
  date_ouverture        DATE,    -- ouverture de la fenêtre (J-30)
  date_limite           DATE,    -- échéance de la fenêtre (J)
  notif_j30_envoyee     BOOLEAN NOT NULL DEFAULT FALSE,
  notif_j25_envoyee     BOOLEAN NOT NULL DEFAULT FALSE,
  notif_j15_envoyee     BOOLEAN NOT NULL DEFAULT FALSE,

  saisi_par             UUID REFERENCES utilisateurs(id) ON DELETE SET NULL,
  valide_par            UUID REFERENCES utilisateurs(id) ON DELETE SET NULL,
  date_validation       TIMESTAMPTZ,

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
  WHERE statut = 'Saisie';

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
  count(*) FILTER (WHERE pipeline = 'actif')                      AS projets_actifs,
  count(*) FILTER (WHERE pipeline = 'amont')                      AS projets_amont,
  count(*) FILTER (WHERE est_fvc)                                 AS projets_fvc,
  count(*) FILTER (WHERE est_redd)                                AS projets_redd,
  COALESCE(sum(montant_engage)   FILTER (WHERE pipeline='actif'), 0) AS total_mobilise,
  COALESCE(sum(montant_approuve) FILTER (WHERE pipeline='actif'), 0) AS total_approuve,
  COALESCE(sum(montant_decaisse) FILTER (WHERE pipeline='actif'), 0) AS total_decaisse
FROM projets;

COMMIT;

-- =============================================================================
-- Fin du schéma — 10 tables : secteurs, bailleurs, localisation, institutions,
-- utilisateurs, projets, suivi_trimestriel, indicateurs_mrv, historique,
-- notifications
-- =============================================================================
