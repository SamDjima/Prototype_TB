-- =============================================================================
-- AND — Registre national déclaratif des projets et financements climatiques
-- Schéma PostgreSQL — modèle cible « Feuille de route BIS » (lot A)
-- Cible : PostgreSQL 16
-- =============================================================================
-- Convention : ce script est idempotent (DROP ... CASCADE puis recréation).
--              À exécuter sur une base dédiée « and_registre ». Prototype : pas de
--              migration incrémentale, on relance `npm run db:reset`.
-- =============================================================================

BEGIN;

-- Extensions ------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";   -- uuid_generate_v4()
CREATE EXTENSION IF NOT EXISTS "pgcrypto";    -- gen_random_uuid() de secours

-- Nettoyage (ordre inverse des dépendances) -----------------------------------
DROP TABLE IF EXISTS emails_sortants         CASCADE;
DROP TABLE IF EXISTS demandes_nno_evenements CASCADE;
DROP TABLE IF EXISTS demandes_nno            CASCADE;
DROP TABLE IF EXISTS redd_paiements          CASCADE;
DROP TABLE IF EXISTS redd_elements           CASCADE;
DROP TABLE IF EXISTS parametres              CASCADE;
DROP TABLE IF EXISTS notifications           CASCADE;
DROP TABLE IF EXISTS correspondances_codes   CASCADE;
DROP TABLE IF EXISTS historique              CASCADE;
DROP TABLE IF EXISTS instantanes_semestriels CASCADE;
DROP TABLE IF EXISTS indicateurs_mrv         CASCADE;
DROP TABLE IF EXISTS mises_a_jour            CASCADE;
DROP TABLE IF EXISTS projet_financements     CASCADE;
DROP TABLE IF EXISTS projet_localisations    CASCADE;
DROP TABLE IF EXISTS suivi_trimestriel       CASCADE;  -- ancien modèle (supprimé)
DROP TABLE IF EXISTS projets                 CASCADE;
DROP TABLE IF EXISTS utilisateurs            CASCADE;
DROP TABLE IF EXISTS institution_secteurs    CASCADE;
DROP TABLE IF EXISTS institutions            CASCADE;
DROP TABLE IF EXISTS localisation            CASCADE;
DROP TABLE IF EXISTS bailleurs               CASCADE;
DROP TABLE IF EXISTS secteurs                CASCADE;
DROP TABLE IF EXISTS programmes              CASCADE;
DROP TABLE IF EXISTS partenaires_execution   CASCADE;

DROP TYPE IF EXISTS role_utilisateur      CASCADE;
DROP TYPE IF EXISTS type_institution      CASCADE;
DROP TYPE IF EXISTS statut_validation     CASCADE;
DROP TYPE IF EXISTS pipeline_projet       CASCADE;
DROP TYPE IF EXISTS statut_projet         CASCADE;
DROP TYPE IF EXISTS statut_registre       CASCADE;
DROP TYPE IF EXISTS type_action           CASCADE;
DROP TYPE IF EXISTS trimestre_periode     CASCADE;  -- ancien modèle (supprimé)
DROP TYPE IF EXISTS statut_suivi          CASCADE;  -- ancien modèle (supprimé)
DROP TYPE IF EXISTS statut_mise_a_jour    CASCADE;
DROP TYPE IF EXISTS type_mise_a_jour      CASCADE;
DROP TYPE IF EXISTS etat_suivi            CASCADE;
DROP TYPE IF EXISTS action_historique     CASCADE;
DROP TYPE IF EXISTS type_notification     CASCADE;
DROP TYPE IF EXISTS statut_email          CASCADE;
DROP TYPE IF EXISTS statut_demande_nno    CASCADE;
DROP TYPE IF EXISTS statut_element_redd   CASCADE;
DROP TYPE IF EXISTS categorie_entite      CASCADE;

-- =============================================================================
-- TYPES ÉNUMÉRÉS
-- =============================================================================

-- Les 7 profils (Feuille de route BIS §5) :
--   3 métier (declarant, validateur, dso) + 4 transverses (dg, bailleur, consultation, admin).
--   Correspondance avec l'ancien modèle : referent → declarant ; point_focal → validateur.
CREATE TYPE role_utilisateur AS ENUM (
  'admin',         -- Administrateur (service informatique AND) — accès total, corrections documentées
  'dg',            -- DG AND — vue globale, KPI, lecture seule
  'dso',           -- DSO / AND — NNO, validation nationale, intégration au registre
  'declarant',     -- Déclarant (point focal ou référent projet de l'entité) — déclare et met à jour
  'validateur',    -- Validateur (technique ou opérationnel de l'entité) — double contrôle interne
  'bailleur',      -- Bailleur — lecture de ses projets financés
  'consultation'   -- Consultation (partenaires, observateurs) — registre en lecture seule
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

-- Workflow 1 — Nouveau projet (statuts conservés, §6) :
--   Brouillon → Validé tech. → [En attente NNO] → Validé nat. → Actif
--   « Brouillon » + date_soumission renseignée = soumis, en attente des validateurs de l'entité.
--   Raccourci vers le DSO (Validé tech. direct, « sans validation entité ») si l'auteur
--   est validateur ou si l'entité ne compte qu'une seule personne.
CREATE TYPE statut_registre AS ENUM (
  'Brouillon', 'Validé tech.', 'En attente NNO', 'Validé nat.', 'Actif'
);

CREATE TYPE type_action AS ENUM (
  'Adaptation', 'Atténuation', 'Transversal'
);

-- Workflow 2 — Mise à jour libre d'un projet (§7.2).
CREATE TYPE statut_mise_a_jour AS ENUM (
  'brouillon',          -- en cours de saisie par l'auteur
  'publiee',            -- champs libres seuls : publiée dès la soumission (état final)
  'en_attente_entite',  -- champs soumis à validation, saisie d'un déclarant : validateurs de l'entité
  'en_attente_dso',     -- après validation entité, ou directement (« sans validation entité »)
  'validee',            -- valeurs appliquées au projet (état final)
  'rejetee'             -- retour à l'auteur avec motif ; il corrige puis soumet de nouveau
);

-- Nature d'une mise à jour, déterminée à la soumission selon les champs modifiés (§11).
CREATE TYPE type_mise_a_jour AS ENUM ('libre', 'soumise');

-- État de suivi d'un projet au regard des arrêtés semestriels (§7.5).
CREATE TYPE etat_suivi AS ENUM ('a_jour', 'a_actualiser', 'dormant');

CREATE TYPE action_historique AS ENUM (
  'CREATION', 'MODIFICATION', 'CHANGEMENT_STATUT', 'VALIDATION', 'REJET',
  'SUPPRESSION', 'CONNEXION', 'PUBLICATION', 'CORRECTION', 'ARRETE',
  'EXPORT', 'IMPORT'   -- lot E : exports (registre, bilan…) et imports Excel journalisés
);

CREATE TYPE type_notification AS ENUM (
  'VALIDATION_REQUISE',     -- dossier à traiter (tous les validateurs de l'entité, ou le DSO)
  'DEMANDE_ACTUALISATION',  -- rappel J-30 avant l'arrêté semestriel (validateurs de l'entité)
  'PROJET_DORMANT',         -- projet dormant (au DSO)
  'DECISION',               -- information de l'auteur : validation, rejet, publication
  'NNO_EN_RETARD',          -- demande de NNO non traitée à l'échéance (instruction : DSO ; signature : DG et DSO)
  'RETARD',                 -- lot F, L14 : dossier non traité dans le délai cible → relance de qui doit agir
  'ESCALADE'                -- lot F, L14 : toujours non traité après le délai d'escalade → niveau supérieur
);

-- Demande de NNO (lot C, L7 ; signature du DG : décision MOA du 06/12/2026) : l'entité demande,
-- le DSO instruit et rédige la lettre, le DG la signe, le DSO intègre la lettre signée.
CREATE TYPE statut_demande_nno AS ENUM (
  'soumise',             -- déposée par l'entité, en attente de prise en charge par le DSO
  'en_instruction',      -- prise en charge par le DSO (ou renvoyée par le DG, motif)
  'complement_demande',  -- le DSO attend des précisions de l'entité (motif obligatoire)
  'a_signer',            -- lettre préparée par le DSO, soumise à la signature du DG
  'signee',              -- signée par le DG (validation tracée) : le DSO doit intégrer la lettre scannée
  'accordee',            -- lettre signée téléversée par le DSO : NNO validée sur le projet
  'refusee'              -- refus motivé ; une nouvelle demande reste possible
);

-- Avancement des 4 éléments REDD+ du cadre de Varsovie (lot C, L4).
CREATE TYPE statut_element_redd AS ENUM ('non_demarre', 'en_cours', 'finalise', 'soumis_ccnucc');

-- Classification AND des entités (évolution de type_institution).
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
  code         VARCHAR(20)  NOT NULL UNIQUE,            -- GCF, FEM, BM, PNUD, FAO, BILAT
  nom          VARCHAR(120) NOT NULL,
  type         VARCHAR(40)  NOT NULL DEFAULT 'Multilatéral'
                 CHECK (type IN ('Multilatéral','Bilatéral','Fonds vertical','Agence ONU','Privé')),
  pays_siege   VARCHAR(80),
  couleur      CHAR(7)      NOT NULL DEFAULT '#1A5276'
                 CHECK (couleur ~ '^#[0-9A-Fa-f]{6}$'),
  ordre        SMALLINT     NOT NULL DEFAULT 0,           -- ordre d'affichage dans les listes
  actif        BOOLEAN      NOT NULL DEFAULT TRUE,        -- masquable des listes déroulantes
  -- Liste paramétrable des bailleurs dont le financement exige une NNO (lot C, L7).
  -- Non rétroactif : la règle s'applique aux déclarations et aux mises à jour qui ajoutent ce
  -- bailleur ; les projets déjà au registre gardent leur statut NNO.
  nno_requise  BOOLEAN      NOT NULL DEFAULT FALSE,
  cree_le      TIMESTAMPTZ  NOT NULL DEFAULT now()
);
COMMENT ON TABLE bailleurs IS 'Bailleurs de fonds climatiques (GCF, FEM, BM, PNUD, FAO, bilatéraux).';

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
-- 4. INSTITUTIONS  (entités : pré-requis à toute déclaration de projet)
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

  -- --- Enrichissement « entité » --------------------------------------------
  categorie               categorie_entite,
  logo_url                TEXT,
  statut_membre_and    BOOLEAN NOT NULL DEFAULT FALSE,  -- membre permanent AND, validé par le DSO
  date_validation_membre  DATE,
  -- Accréditation (§4, KPI GCF) : « candidate » et « accréditée » sont deux statuts distincts.
  candidate_accreditation BOOLEAN NOT NULL DEFAULT FALSE,  -- entité candidate à l'accréditation
  date_candidature        DATE,
  statut_accreditee       BOOLEAN NOT NULL DEFAULT FALSE,  -- entité accréditée, validée par le DSO
  date_accreditation      DATE,

  -- Lecture sectorielle (option §5.1) : un ministère sectoriel peut lire tous les
  -- projets de ses secteurs (table institution_secteurs), sans aucun droit de validation.
  lecture_sectorielle     BOOLEAN NOT NULL DEFAULT FALSE,

  -- Contacts affichés (sans effet sur les droits)
  referent_technique_nom    VARCHAR(160),
  referent_technique_prenom VARCHAR(160),
  referent_technique_email  VARCHAR(160),
  referent_technique_tel    VARCHAR(40),
  point_focal_nom           VARCHAR(160),
  point_focal_prenom        VARCHAR(160),
  point_focal_email         VARCHAR(160),
  point_focal_tel           VARCHAR(40),
  adresse                   TEXT,

  cree_le             TIMESTAMPTZ NOT NULL DEFAULT now(),
  modifie_le          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_institution_nom UNIQUE (nom),
  -- Une entité ne peut pas être à la fois candidate et accréditée.
  CONSTRAINT chk_accreditation CHECK (NOT (candidate_accreditation AND statut_accreditee))
);
COMMENT ON TABLE institutions IS 'Entités déclarantes / partenaires. Créées par le DSO ou l''Administrateur, validées par le DSO.';
CREATE INDEX idx_institutions_statut     ON institutions(statut);
CREATE INDEX idx_institutions_type       ON institutions(type);
CREATE INDEX idx_institutions_categorie  ON institutions(categorie);
CREATE INDEX idx_institutions_membre     ON institutions(statut_membre_and) WHERE statut_membre_and;
CREATE INDEX idx_institutions_accreditee ON institutions(statut_accreditee)    WHERE statut_accreditee;
CREATE INDEX idx_institutions_candidate  ON institutions(candidate_accreditation) WHERE candidate_accreditation;

-- Secteurs couverts par la lecture sectorielle d'une entité (option).
CREATE TABLE institution_secteurs (
  institution_id  UUID    NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  secteur_id      INTEGER NOT NULL REFERENCES secteurs(id)     ON DELETE CASCADE,
  PRIMARY KEY (institution_id, secteur_id)
);
COMMENT ON TABLE institution_secteurs IS 'Lecture sectorielle (option) : secteurs dont l''entité peut lire tous les projets, sans validation.';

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
  -- Qualité affichée (§5.1) : libellé SANS effet sur les droits.
  qualite           VARCHAR(40)
                       CHECK (qualite IN ('Point focal', 'Référent projet', 'Technique', 'Opérationnel')),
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
  ),
  -- Déclarants et validateurs appartiennent à une entité enregistrée (§5.1).
  CONSTRAINT chk_membre_entite CHECK (
    role NOT IN ('declarant', 'validateur') OR institution_id IS NOT NULL
  )
);
COMMENT ON TABLE utilisateurs IS 'Comptes utilisateurs avec rôle RBAC (7 profils).';
CREATE INDEX idx_utilisateurs_role        ON utilisateurs(role);
CREATE INDEX idx_utilisateurs_institution ON utilisateurs(institution_id);
CREATE INDEX idx_utilisateurs_email_lower ON utilisateurs(lower(email));

-- =============================================================================
-- 6. PROJETS  (registre central — ne contient que les dernières valeurs VALIDÉES)
-- =============================================================================
-- Les valeurs proposées par une mise à jour vivent dans mises_a_jour.valeurs_proposees
-- jusqu'à leur validation (ou publication pour les champs libres).
CREATE TABLE projets (
  id                 UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  -- Code projet : identifiant unique saisi à la création ; modifiable uniquement par
  -- l'Administrateur, sur erreur documentée (§9).
  code_projet        VARCHAR(40) NOT NULL UNIQUE,
  nom                VARCHAR(200) NOT NULL,
  description        TEXT,

  pipeline           pipeline_projet NOT NULL DEFAULT 'amont_non_finance',
  statut_projet      statut_projet   NOT NULL DEFAULT 'Idée',
  statut_registre    statut_registre NOT NULL DEFAULT 'Brouillon',
  type_action        type_action,

  secteur_id         INTEGER NOT NULL REFERENCES secteurs(id)     ON DELETE RESTRICT,
  -- Valeurs CALCULÉES à partir des tables filles (lot B, décision du 04/12/2026) :
  --   bailleur_id     = bailleur de la ligne « principal » de projet_financements ;
  --   localisation_id = province de plus forte part dans projet_localisations (NULL si « National »).
  -- Jamais saisies directement : recalculées par le serveur dans la même transaction.
  bailleur_id        INTEGER REFERENCES bailleurs(id)             ON DELETE SET NULL,
  localisation_id    INTEGER REFERENCES localisation(id)          ON DELETE RESTRICT,
  est_national       BOOLEAN NOT NULL DEFAULT FALSE,  -- projet « National » : catégorie à part, sans province
  institution_id     UUID    NOT NULL REFERENCES institutions(id) ON DELETE RESTRICT,

  -- --- Circuit de validation du nouveau projet (§6) -------------------------
  cree_par               UUID REFERENCES utilisateurs(id) ON DELETE SET NULL,  -- auteur (déclarant ou validateur)
  date_soumission        TIMESTAMPTZ,      -- NULL = brouillon en saisie ; renseigné = soumis
  sans_validation_entite BOOLEAN NOT NULL DEFAULT FALSE,  -- raccourci vers le DSO (§6, §9)
  validateur_designe_id  UUID REFERENCES utilisateurs(id) ON DELETE SET NULL,  -- affichage seul
  valide_entite_par      UUID REFERENCES utilisateurs(id) ON DELETE SET NULL,
  date_validation_entite TIMESTAMPTZ,
  valide_nat_par         UUID REFERENCES utilisateurs(id) ON DELETE SET NULL,
  date_validation_nat    TIMESTAMPTZ,
  date_publication       TIMESTAMPTZ,      -- intégration au registre (→ Actif)
  rejete_par             UUID REFERENCES utilisateurs(id) ON DELETE SET NULL,
  date_rejet             TIMESTAMPTZ,
  motif_rejet            TEXT,             -- dernier motif de rejet (≥ 3 caractères)

  -- Contact « référent projet » saisi à la déclaration (champ libre)
  referent_nom       VARCHAR(160),
  referent_tel       VARCHAR(40),
  referent_email     VARCHAR(160),

  beneficiaire       VARCHAR(200),

  -- Marqueurs thématiques (soumis à validation)
  est_gcf            BOOLEAN NOT NULL DEFAULT FALSE,
  est_redd           BOOLEAN NOT NULL DEFAULT FALSE,

  -- --- Financement / partenariat -------------------------------------------
  partenaire_execution  TEXT,
  programme             TEXT,
  code_partenaire       TEXT,

  -- --- NNO (décisions du 04/12/2026) ----------------------------------------
  -- L'état NNO (requise / fournie / validée) est visible de tous ; le PDF n'est
  -- ouvrable que par le DSO, l'Administrateur et les membres de l'entité du projet.
  nno_requise        BOOLEAN NOT NULL DEFAULT FALSE,  -- bailleur soumis à NNO (GCF)
  nno_fichier_pdf    TEXT,                            -- nom du fichier (jamais servi statiquement)
  date_nno           DATE,
  nno_depose_par     UUID REFERENCES utilisateurs(id) ON DELETE SET NULL,
  nno_depose_le      TIMESTAMPTZ,
  nno_validee        BOOLEAN NOT NULL DEFAULT FALSE,  -- validée par le DSO (dépôt verrouillé ensuite)
  nno_validee_par    UUID REFERENCES utilisateurs(id) ON DELETE SET NULL,
  nno_validee_le     TIMESTAMPTZ,
  -- Origine de la lettre (décision MOA du 06/12/2026) : « circuit » = demande signée par le DG ;
  -- dépôt direct par le DSO réservé aux NNO déjà obtenues : « anterieure » (lettre signée avant la
  -- plateforme) ou « meme_perimetre » (NNO d'un autre projet du même périmètre, réutilisée).
  nno_origine        VARCHAR(20) CHECK (nno_origine IN ('circuit', 'anterieure', 'meme_perimetre')),
  nno_reference      VARCHAR(120),                    -- référence de la lettre antérieure
  nno_source_projet_id UUID REFERENCES projets(id) ON DELETE SET NULL,  -- projet dont la NNO est reprise

  -- --- Montants en USD : TOTAUX CALCULÉS = somme des lignes de projet_financements -
  montant_engage     NUMERIC(16,2) NOT NULL DEFAULT 0 CHECK (montant_engage   >= 0),
  montant_approuve   NUMERIC(16,2) NOT NULL DEFAULT 0 CHECK (montant_approuve >= 0),
  montant_decaisse   NUMERIC(16,2) NOT NULL DEFAULT 0 CHECK (montant_decaisse >= 0),  -- cumul décaissé

  -- --- Indicateurs MRV courants (cumuls à date, dernières valeurs validées) -
  co2_evite_tco2        NUMERIC(16,2) NOT NULL DEFAULT 0 CHECK (co2_evite_tco2 >= 0),
  superficie_ha         NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (superficie_ha  >= 0),
  beneficiaires_directs INTEGER       NOT NULL DEFAULT 0 CHECK (beneficiaires_directs >= 0),
  beneficiaires_femmes  INTEGER       NOT NULL DEFAULT 0 CHECK (beneficiaires_femmes  >= 0),

  -- --- Avancement et dates (champs libres) ----------------------------------
  avancement_pct     NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (avancement_pct BETWEEN 0 AND 100),
  date_debut         DATE,
  date_fin_prevue    DATE,
  annee_declaration  SMALLINT CHECK (annee_declaration BETWEEN 2015 AND 2100),

  -- --- Résultats & documentation (champs libres) ----------------------------
  resultats_attendus TEXT,
  recommandations    TEXT,
  sources_biblio     TEXT,

  cree_le            TIMESTAMPTZ NOT NULL DEFAULT now(),
  modifie_le         TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT chk_montants_coherents CHECK (
    montant_decaisse <= montant_approuve AND montant_approuve <= montant_engage
  ),
  CONSTRAINT chk_beneficiaires CHECK (beneficiaires_femmes <= beneficiaires_directs),
  CONSTRAINT chk_actif_bailleur CHECK (
    pipeline <> 'actif_finance' OR bailleur_id IS NOT NULL
  ),
  CONSTRAINT chk_dates CHECK (
    date_fin_prevue IS NULL OR date_debut IS NULL OR date_fin_prevue >= date_debut
  ),
  CONSTRAINT chk_motif_rejet CHECK (motif_rejet IS NULL OR length(trim(motif_rejet)) >= 3)
);
COMMENT ON TABLE projets IS 'Registre des projets climatiques : dernières valeurs validées uniquement.';
CREATE INDEX idx_projets_pipeline    ON projets(pipeline);
CREATE INDEX idx_projets_statut_proj ON projets(statut_projet);
CREATE INDEX idx_projets_statut_reg  ON projets(statut_registre);
CREATE INDEX idx_projets_secteur     ON projets(secteur_id);
CREATE INDEX idx_projets_bailleur    ON projets(bailleur_id);
CREATE INDEX idx_projets_province    ON projets(localisation_id);
CREATE INDEX idx_projets_institution ON projets(institution_id);
CREATE INDEX idx_projets_cree_par    ON projets(cree_par);
CREATE INDEX idx_projets_gcf         ON projets(est_gcf) WHERE est_gcf;
CREATE INDEX idx_projets_redd        ON projets(est_redd) WHERE est_redd;

-- =============================================================================
-- 6 bis. PROJET_FINANCEMENTS  (cofinancement — une ligne par bailleur et par projet)
-- =============================================================================
-- Les montants du projet sont la somme des parts de ses bailleurs (§9). Un seul bailleur
-- « principal » par projet. Seules les valeurs validées figurent ici : une mise à jour
-- propose la liste complète des lignes, appliquée à la validation DSO.
CREATE TABLE projet_financements (
  id                 SERIAL PRIMARY KEY,
  projet_id          UUID    NOT NULL REFERENCES projets(id)   ON DELETE CASCADE,
  bailleur_id        INTEGER NOT NULL REFERENCES bailleurs(id) ON DELETE RESTRICT,
  principal          BOOLEAN NOT NULL DEFAULT FALSE,
  montant_engage     NUMERIC(16,2) NOT NULL DEFAULT 0 CHECK (montant_engage   >= 0),
  montant_approuve   NUMERIC(16,2) NOT NULL DEFAULT 0 CHECK (montant_approuve >= 0),
  montant_decaisse   NUMERIC(16,2) NOT NULL DEFAULT 0 CHECK (montant_decaisse >= 0),
  CONSTRAINT uq_financement UNIQUE (projet_id, bailleur_id),
  CONSTRAINT chk_financement_coherent CHECK (
    montant_decaisse <= montant_approuve AND montant_approuve <= montant_engage
  )
);
COMMENT ON TABLE projet_financements IS 'Cofinancement : part de chaque bailleur dans un projet (USD, valeurs validées).';
CREATE UNIQUE INDEX uq_financement_principal ON projet_financements(projet_id) WHERE principal;
CREATE INDEX idx_financements_bailleur ON projet_financements(bailleur_id);

-- =============================================================================
-- 6 ter. PROJET_LOCALISATIONS  (projet multi-provinces)
-- =============================================================================
-- Une ligne par province couverte, avec la part du projet (%) qui lui revient : les KPI
-- financiers par province reprennent cette part (décision du 04/12/2026, écart assumé avec
-- §9 qui ne répartit pas les montants). Total des parts = 100 %. Un projet « National »
-- (projets.est_national) n'a aucune ligne.
CREATE TABLE projet_localisations (
  projet_id          UUID    NOT NULL REFERENCES projets(id)      ON DELETE CASCADE,
  localisation_id    INTEGER NOT NULL REFERENCES localisation(id) ON DELETE RESTRICT,
  part_pct           NUMERIC(5,2) NOT NULL CHECK (part_pct > 0 AND part_pct <= 100),
  PRIMARY KEY (projet_id, localisation_id)
);
COMMENT ON TABLE projet_localisations IS 'Provinces couvertes par un projet et part (%) de chacune ; total 100 %.';
CREATE INDEX idx_localisations_province ON projet_localisations(localisation_id);

-- =============================================================================
-- 6 quater. DEMANDES_NNO  (circuit de demande de lettre de non-objection — lot C, L7)
-- =============================================================================
-- L'entité dépose une demande liée au projet ; le DSO l'instruit dans un délai cible
-- (parametres.nno_delai_instruction_jours), prépare la lettre et la soumet à la signature du DG
-- (délai cible parametres.nno_delai_signature_jours). Le DG signe (validation tracée dans la
-- plateforme) ou renvoie au DSO (motif) ; le DSO téléverse ensuite la lettre signée et scannée,
-- ce qui valide la NNO du projet. Refus motivé par le DSO. Une seule demande ouverte par projet.
-- Les PDF (pièce jointe, lettre) ne sont jamais servis statiquement.
CREATE TABLE demandes_nno (
  id                 UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  numero             VARCHAR(20) NOT NULL UNIQUE,             -- NNO-2026-001
  -- Code de vérification imprimé en QR code sur la lettre (lot F) : 32 caractères hexadécimaux
  -- aléatoires (UUID v4, 122 bits aléatoires), impossible à deviner. Page publique /verifier/<code>.
  -- Court pour un QR peu dense, donc lisible une fois imprimé.
  code_verification  CHAR(32) NOT NULL UNIQUE DEFAULT replace(uuid_generate_v4()::text, '-', ''),
  projet_id          UUID NOT NULL REFERENCES projets(id) ON DELETE CASCADE,
  statut             statut_demande_nno NOT NULL DEFAULT 'soumise',
  objet              VARCHAR(300) NOT NULL,
  montant_demande    NUMERIC(15,2) NOT NULL CHECK (montant_demande >= 0),   -- USD
  entite_accreditee  VARCHAR(200),                            -- entité accréditée porteuse
  justification      TEXT NOT NULL,
  piece_jointe_pdf   TEXT,                                    -- dossier joint (facultatif)
  demandeur_id       UUID REFERENCES utilisateurs(id) ON DELETE SET NULL,
  soumise_le         TIMESTAMPTZ NOT NULL DEFAULT now(),      -- dernière (re)soumission
  echeance           DATE NOT NULL,                           -- délai cible d'instruction
  instruit_par       UUID REFERENCES utilisateurs(id) ON DELETE SET NULL,
  motif              TEXT,                                    -- complément demandé, refus ou renvoi du DG
  signature_demandee_le TIMESTAMPTZ,                          -- dernière soumission à la signature du DG
  echeance_signature DATE,                                    -- délai cible de signature
  signe_par          UUID REFERENCES utilisateurs(id) ON DELETE SET NULL,  -- DG signataire
  signe_le           TIMESTAMPTZ,
  lettre_pdf         TEXT,                                    -- lettre signée (accordée)
  decide_le          TIMESTAMPTZ,
  cree_le            TIMESTAMPTZ NOT NULL DEFAULT now(),
  maj_le             TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_nno_motif   CHECK (statut NOT IN ('complement_demande', 'refusee') OR motif IS NOT NULL),
  CONSTRAINT chk_nno_lettre  CHECK (statut <> 'accordee' OR lettre_pdf IS NOT NULL),
  CONSTRAINT chk_nno_decision CHECK (statut NOT IN ('accordee', 'refusee') OR decide_le IS NOT NULL),
  CONSTRAINT chk_nno_signature CHECK (statut NOT IN ('signee', 'accordee') OR (signe_par IS NOT NULL AND signe_le IS NOT NULL)),
  CONSTRAINT chk_nno_a_signer CHECK (statut <> 'a_signer' OR echeance_signature IS NOT NULL)
);
COMMENT ON TABLE demandes_nno IS 'Demandes de lettre de non-objection : entité → instruction DSO → signature DG → intégration DSO (accordée) / refusée.';
CREATE UNIQUE INDEX uq_demande_nno_ouverte ON demandes_nno(projet_id)
  WHERE statut IN ('soumise', 'en_instruction', 'complement_demande', 'a_signer', 'signee');
CREATE INDEX idx_demandes_nno_statut ON demandes_nno(statut, echeance);

-- Historique d'une demande (affiché sur la demande ; l'audit reste dans « historique »).
CREATE TABLE demandes_nno_evenements (
  id                 SERIAL PRIMARY KEY,
  demande_id         UUID NOT NULL REFERENCES demandes_nno(id) ON DELETE CASCADE,
  action             VARCHAR(30) NOT NULL,                    -- soumettre, instruire, completer…
  de_statut          statut_demande_nno,
  vers_statut        statut_demande_nno NOT NULL,
  acteur_id          UUID REFERENCES utilisateurs(id) ON DELETE SET NULL,
  commentaire        TEXT,
  le                 TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_demandes_nno_evt ON demandes_nno_evenements(demande_id, le);

-- =============================================================================
-- 6 quinquies. REDD+  (4 éléments du cadre de Varsovie et paiements aux résultats — lot C, L4)
-- =============================================================================
-- Référentiel national (et non par projet), tenu par le DSO. Lignes posées ici ; le seed les
-- rétablit avec des valeurs de démonstration.
CREATE TABLE redd_elements (
  id                 SMALLINT PRIMARY KEY CHECK (id BETWEEN 1 AND 4),
  code               VARCHAR(30)  NOT NULL UNIQUE,
  libelle            VARCHAR(160) NOT NULL,
  description        TEXT,
  statut             statut_element_redd NOT NULL DEFAULT 'non_demarre',
  avancement_pct     NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (avancement_pct BETWEEN 0 AND 100),
  date_statut        DATE,
  commentaire        TEXT,
  maj_par            UUID REFERENCES utilisateurs(id) ON DELETE SET NULL,
  maj_le             TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_redd_non_demarre CHECK (statut <> 'non_demarre' OR avancement_pct = 0),
  CONSTRAINT chk_redd_finalise    CHECK (statut NOT IN ('finalise', 'soumis_ccnucc') OR avancement_pct = 100)
);
COMMENT ON TABLE redd_elements IS 'Les 4 éléments REDD+ (stratégie, niveau de référence, surveillance des forêts, SIG) et leur avancement.';
INSERT INTO redd_elements (id, code, libelle, description) VALUES
  (1, 'strategie',        'Stratégie nationale ou plan d''action REDD+', 'Stratégie ou plan d''action national REDD+.'),
  (2, 'niveau_reference', 'Niveau de référence des émissions forestières (NERF / NRF)', 'Niveau de référence soumis à la CCNUCC.'),
  (3, 'surveillance',     'Système national de surveillance des forêts (SNSF)', 'Mesure, notification et vérification des émissions forestières.'),
  (4, 'garanties',        'Système d''information sur les garanties (SIG)', 'Information sur le respect des garanties de Cancún.');

-- Registre des paiements basés sur les résultats.
CREATE TABLE redd_paiements (
  id                 SERIAL PRIMARY KEY,
  source             VARCHAR(160) NOT NULL,                   -- programme ou fonds payeur
  bailleur_id        INTEGER REFERENCES bailleurs(id) ON DELETE SET NULL,
  periode_debut      DATE NOT NULL,                           -- période des résultats
  periode_fin        DATE NOT NULL,
  tco2               NUMERIC(14,2) NOT NULL CHECK (tco2 > 0),  -- réductions rémunérées
  montant_usd        NUMERIC(15,2) NOT NULL CHECK (montant_usd >= 0),
  date_paiement      DATE,
  reference          VARCHAR(120),
  projet_id          UUID REFERENCES projets(id) ON DELETE SET NULL,
  commentaire        TEXT,
  saisi_par          UUID REFERENCES utilisateurs(id) ON DELETE SET NULL,
  cree_le            TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_redd_periode CHECK (periode_fin >= periode_debut)
);
COMMENT ON TABLE redd_paiements IS 'Paiements REDD+ basés sur les résultats : source, période, tCO2, montant (USD).';

-- =============================================================================
-- 6 sexies. PARAMETRES  (réglages simples modifiables sans déploiement)
-- =============================================================================
-- Valeurs par défaut posées ici ; le seed (qui vide la table) les rétablit.
CREATE TABLE parametres (
  cle                VARCHAR(60) PRIMARY KEY,
  valeur             TEXT NOT NULL,
  libelle            VARCHAR(200) NOT NULL,
  maj_par            UUID REFERENCES utilisateurs(id) ON DELETE SET NULL,
  maj_le             TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO parametres (cle, valeur, libelle) VALUES
  ('nno_delai_instruction_jours', '15', 'Délai cible d''instruction d''une demande de NNO par le DSO (jours)'),
  ('nno_delai_signature_jours', '7', 'Délai cible de signature d''une lettre de NNO par le DG (jours)'),
  -- Lot F (L14) : délais cibles des validations, puis escalade au niveau supérieur.
  ('delai_validation_entite_jours', '15', 'Délai cible de validation par l''entité (jours)'),
  ('delai_validation_dso_jours', '15', 'Délai cible de validation par le DSO (jours)'),
  ('delai_escalade_jours', '7', 'Délai supplémentaire avant escalade au niveau supérieur (jours)');

-- =============================================================================
-- 7. MISES_A_JOUR  (Workflow 2 — mise à jour libre, datée, sans limite de nombre)
-- =============================================================================
-- Plus de contrainte d'unicité par période : plusieurs mises à jour par semestre.
-- valeurs_proposees : champs du projet proposés (clés de la liste blanche backend
--   CHAMPS_LIBRES / CHAMPS_VALIDES, workflow.ts) ; MRV dans indicateurs_mrv.
-- valeurs_avant : valeurs remplacées, figées au moment de l'application (vue avant / après).
CREATE TABLE mises_a_jour (
  id                     UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  projet_id              UUID NOT NULL REFERENCES projets(id) ON DELETE CASCADE,
  date_effet             DATE NOT NULL,
  annee                  SMALLINT GENERATED ALWAYS AS (date_part('year', date_effet)::smallint) STORED,
  semestre               SMALLINT GENERATED ALWAYS AS
                           (CASE WHEN date_part('month', date_effet) <= 6 THEN 1 ELSE 2 END) STORED,

  type                   type_mise_a_jour,   -- calculé à la soumission (NULL tant que brouillon)
  statut                 statut_mise_a_jour NOT NULL DEFAULT 'brouillon',

  valeurs_proposees      JSONB NOT NULL DEFAULT '{}'::jsonb,
  valeurs_avant          JSONB,

  -- Narration (§7.3 — champs libres, 3 rubriques)
  narration_avancement   TEXT,
  narration_difficultes  TEXT,
  narration_mesures      TEXT,

  -- Acteurs et jalons
  auteur_id              UUID REFERENCES utilisateurs(id) ON DELETE SET NULL,
  sans_validation_entite BOOLEAN NOT NULL DEFAULT FALSE,
  date_soumission        TIMESTAMPTZ,
  valide_entite_par      UUID REFERENCES utilisateurs(id) ON DELETE SET NULL,
  date_validation_entite TIMESTAMPTZ,
  valide_dso_par         UUID REFERENCES utilisateurs(id) ON DELETE SET NULL,
  date_validation_dso    TIMESTAMPTZ,
  date_application       TIMESTAMPTZ,       -- valeurs appliquées au projet (publiee / validee)
  rejete_par             UUID REFERENCES utilisateurs(id) ON DELETE SET NULL,
  date_rejet             TIMESTAMPTZ,
  motif_rejet            TEXT,

  cree_le                TIMESTAMPTZ NOT NULL DEFAULT now(),
  modifie_le             TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT chk_maj_motif CHECK (motif_rejet IS NULL OR length(trim(motif_rejet)) >= 3),
  CONSTRAINT chk_maj_type CHECK (statut = 'brouillon' OR statut = 'rejetee' OR type IS NOT NULL)
);
COMMENT ON TABLE mises_a_jour IS 'Mises à jour datées des projets (§7) : libres (publiées) ou soumises à validation.';
CREATE INDEX idx_maj_projet   ON mises_a_jour(projet_id);
CREATE INDEX idx_maj_statut   ON mises_a_jour(statut);
CREATE INDEX idx_maj_periode  ON mises_a_jour(annee, semestre);
CREATE INDEX idx_maj_auteur   ON mises_a_jour(auteur_id);
CREATE INDEX idx_maj_validees ON mises_a_jour(projet_id, date_validation_dso) WHERE statut = 'validee';

-- =============================================================================
-- 8. INDICATEURS_MRV  (cumuls à date proposés par une mise à jour)
-- =============================================================================
CREATE TABLE indicateurs_mrv (
  id                    UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  mise_a_jour_id        UUID NOT NULL REFERENCES mises_a_jour(id) ON DELETE CASCADE,
  projet_id             UUID NOT NULL REFERENCES projets(id) ON DELETE CASCADE, -- dénormalisé
  co2_evite_tco2        NUMERIC(16,2) CHECK (co2_evite_tco2 >= 0),
  superficie_ha         NUMERIC(14,2) CHECK (superficie_ha  >= 0),
  beneficiaires_directs INTEGER       CHECK (beneficiaires_directs >= 0),
  beneficiaires_femmes  INTEGER       CHECK (beneficiaires_femmes  >= 0),
  verifie               BOOLEAN NOT NULL DEFAULT FALSE,   -- TRUE une fois la mise à jour validée
  cree_le               TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_mrv_maj UNIQUE (mise_a_jour_id)
);
COMMENT ON TABLE indicateurs_mrv IS 'Indicateurs MRV (cumuls à date) proposés par une mise à jour ; appliqués au projet à la validation.';
CREATE INDEX idx_mrv_projet ON indicateurs_mrv(projet_id);

-- =============================================================================
-- 9. INSTANTANES_SEMESTRIELS  (arrêtés du 30/06 et du 31/12 — définitifs)
-- =============================================================================
CREATE TABLE instantanes_semestriels (
  id                    UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  projet_id             UUID NOT NULL REFERENCES projets(id) ON DELETE CASCADE,
  annee                 SMALLINT NOT NULL CHECK (annee BETWEEN 2015 AND 2100),
  semestre              SMALLINT NOT NULL CHECK (semestre IN (1, 2)),
  date_arrete           DATE NOT NULL,

  -- Valeurs figées (dernières valeurs validées à l'arrêté)
  statut_projet         statut_projet NOT NULL,
  pipeline              pipeline_projet NOT NULL,
  montant_engage        NUMERIC(16,2) NOT NULL,
  montant_approuve      NUMERIC(16,2) NOT NULL,
  montant_decaisse      NUMERIC(16,2) NOT NULL,
  avancement_pct        NUMERIC(5,2)  NOT NULL,
  co2_evite_tco2        NUMERIC(16,2) NOT NULL,
  superficie_ha         NUMERIC(14,2) NOT NULL,
  beneficiaires_directs INTEGER       NOT NULL,
  beneficiaires_femmes  INTEGER       NOT NULL,

  -- Cofinancement et provinces figés : [{bailleur_id, principal, montant_engage, montant_approuve,
  -- montant_decaisse}] et [{localisation_id, part_pct}] ; est_national à part.
  financements          JSONB   NOT NULL DEFAULT '[]'::jsonb,
  localisations         JSONB   NOT NULL DEFAULT '[]'::jsonb,
  est_national          BOOLEAN NOT NULL DEFAULT FALSE,

  nb_maj_validees       INTEGER NOT NULL DEFAULT 0,  -- mises à jour validées dans le semestre
  etat                  etat_suivi NOT NULL,

  -- Correction exceptionnelle (Administrateur, sur erreur documentée — §9)
  corrige_par           UUID REFERENCES utilisateurs(id) ON DELETE SET NULL,
  corrige_le            TIMESTAMPTZ,
  motif_correction      TEXT,

  cree_le               TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_instantane UNIQUE (projet_id, annee, semestre),
  CONSTRAINT chk_correction CHECK (corrige_le IS NULL OR length(trim(coalesce(motif_correction, ''))) >= 3)
);
COMMENT ON TABLE instantanes_semestriels IS 'Bilans semestriels figés automatiquement (30/06, 31/12). Corrigibles par l''Administrateur seulement.';
CREATE INDEX idx_inst_periode ON instantanes_semestriels(annee, semestre);
CREATE INDEX idx_inst_etat    ON instantanes_semestriels(etat);

-- =============================================================================
-- 10. HISTORIQUE  (journal d'audit immuable)
-- =============================================================================
CREATE TABLE historique (
  id               BIGSERIAL PRIMARY KEY,
  table_concernee  VARCHAR(60) NOT NULL,
  enregistrement_id VARCHAR(60),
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

-- Journal append-only : aucune modification ni suppression d'une entrée.
CREATE OR REPLACE FUNCTION trg_historique_immuable()
RETURNS TRIGGER AS $$
BEGIN
  -- Seule exception : l'anonymisation de l'auteur imposée par ON DELETE SET NULL.
  IF TG_OP = 'UPDATE' AND NEW.utilisateur_id IS NULL
     AND (to_jsonb(NEW) - 'utilisateur_id') = (to_jsonb(OLD) - 'utilisateur_id') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Le journal d''audit est immuable.';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER historique_immuable
  BEFORE UPDATE OR DELETE ON historique
  FOR EACH ROW EXECUTE FUNCTION trg_historique_immuable();

-- =============================================================================
-- 11. NOTIFICATIONS  (in-app ; l'e-mail viendra au lot F)
-- =============================================================================
CREATE TABLE notifications (
  id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  destinataire_id  UUID NOT NULL REFERENCES utilisateurs(id) ON DELETE CASCADE,
  type             type_notification NOT NULL,
  -- Clé d'idempotence (ex. « valid:maj:<id>:entite », « rappel:<projet>:2026-S2 »).
  cle              VARCHAR(160) NOT NULL,
  titre            VARCHAR(160) NOT NULL,
  message          TEXT NOT NULL,
  lien             VARCHAR(160),                 -- route frontend cible (ex. /suivi/<id>)
  projet_id        UUID REFERENCES projets(id)      ON DELETE CASCADE,
  mise_a_jour_id   UUID REFERENCES mises_a_jour(id) ON DELETE CASCADE,
  lu               BOOLEAN NOT NULL DEFAULT FALSE,
  lu_le            TIMESTAMPTZ,
  cree_le          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_notif_dest_cle UNIQUE (destinataire_id, cle)
);
COMMENT ON TABLE notifications IS 'Notifications in-app : validations requises, rappels semestriels, projets dormants, décisions.';
CREATE INDEX idx_notif_destinataire ON notifications(destinataire_id, lu, cree_le DESC);
CREATE INDEX idx_notif_cle          ON notifications(cle);

-- =============================================================================
-- Boîte d'envoi des e-mails (lot F, L2 ; décisions MOA du 06/12/2026).
-- Seules les notifications qui demandent une ACTION ou signalent un RETARD partent aussi
-- par e-mail ; les simples informations restent dans la plateforme. Chaque e-mail est mis en
-- file par déclencheur à la création de la notification, puis traité par le planificateur
-- (src/courriel.ts) : envoi réel via SMTP s'il est configuré (.env), sinon conservé ici
-- (« non envoyé ») et consultable par l'Administrateur. Une notification retirée avant l'envoi
-- (dossier traité entre-temps) annule son e-mail.
-- =============================================================================
CREATE TYPE statut_email AS ENUM (
  'en_attente',   -- à envoyer au prochain passage
  'envoye',       -- remis au serveur SMTP
  'non_envoye',   -- aucun SMTP configuré : conservé dans la boîte d'envoi
  'echec',        -- refusé par le serveur SMTP après 3 tentatives
  'annule'        -- notification retirée avant l'envoi (dossier déjà traité)
);

CREATE TABLE emails_sortants (
  id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  notification_id  UUID REFERENCES notifications(id) ON DELETE SET NULL,
  destinataire_id  UUID REFERENCES utilisateurs(id)  ON DELETE SET NULL,
  adresse          VARCHAR(160) NOT NULL,
  sujet            VARCHAR(200) NOT NULL,
  message          TEXT NOT NULL,
  lien             VARCHAR(160),                     -- route de la plateforme (ajoutée à APP_URL)
  statut           statut_email NOT NULL DEFAULT 'en_attente',
  tentatives       SMALLINT NOT NULL DEFAULT 0,
  erreur           TEXT,
  cree_le          TIMESTAMPTZ NOT NULL DEFAULT now(),
  traite_le        TIMESTAMPTZ
);
COMMENT ON TABLE emails_sortants IS 'Boîte d''envoi : e-mails des notifications d''action et de retard (SMTP facultatif).';
CREATE INDEX idx_emails_statut ON emails_sortants(statut, cree_le);
CREATE INDEX idx_emails_notification ON emails_sortants(notification_id);

-- Types de notification envoyés par e-mail : actions attendues et retards.
CREATE OR REPLACE FUNCTION fn_email_notification() RETURNS trigger AS $$
BEGIN
  IF NEW.type IN ('VALIDATION_REQUISE', 'DEMANDE_ACTUALISATION', 'NNO_EN_RETARD', 'RETARD', 'ESCALADE') THEN
    INSERT INTO emails_sortants (notification_id, destinataire_id, adresse, sujet, message, lien)
    SELECT NEW.id, u.id, u.email, left('[AND] ' || NEW.titre, 200), NEW.message, NEW.lien
      FROM utilisateurs u
     WHERE u.id = NEW.destinataire_id AND u.actif;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER trg_email_notification AFTER INSERT ON notifications
  FOR EACH ROW EXECUTE FUNCTION fn_email_notification();

CREATE OR REPLACE FUNCTION fn_email_annulation() RETURNS trigger AS $$
BEGIN
  UPDATE emails_sortants SET statut = 'annule', traite_le = now()
   WHERE notification_id = OLD.id AND statut = 'en_attente';
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER trg_email_annulation BEFORE DELETE ON notifications
  FOR EACH ROW EXECUTE FUNCTION fn_email_annulation();

-- =============================================================================
-- 12. CORRESPONDANCES_CODES  (code projet ↔ codes partenaires — gérée par le DSO)
-- =============================================================================
CREATE TABLE correspondances_codes (
  id               SERIAL PRIMARY KEY,
  -- ON UPDATE CASCADE : suit la correction exceptionnelle du code projet par l'Administrateur.
  code_projet      VARCHAR(40) REFERENCES projets(code_projet) ON DELETE CASCADE ON UPDATE CASCADE,
  code_partenaire  VARCHAR(60),
  organisme        VARCHAR(160),
  gere_par_dso     BOOLEAN NOT NULL DEFAULT TRUE,
  cree_le          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_corresp_code_code UNIQUE (code_projet, code_partenaire)
);
COMMENT ON TABLE correspondances_codes IS 'Correspondance entre code projet AND et codes partenaires/bailleurs. Gérée par le DSO.';
CREATE INDEX idx_corresp_code       ON correspondances_codes(code_projet);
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
CREATE TRIGGER set_modifie_le_mises_a_jour
  BEFORE UPDATE ON mises_a_jour
  FOR EACH ROW EXECUTE FUNCTION trg_set_modifie_le();

-- =============================================================================
-- VUES
-- Règle §9 : le registre et les KPI n'affichent que des valeurs validées →
-- seuls les projets « Actif » sont comptés.
-- =============================================================================

-- KPI globaux (4 blocs des TDR + KPI GCF du lot 1).
CREATE OR REPLACE VIEW v_kpi_global AS
SELECT
  count(*) FILTER (WHERE p.pipeline = 'actif_finance')                         AS projets_actifs,
  count(*) FILTER (WHERE p.pipeline = 'amont_non_finance')                     AS projets_amont,
  count(*) FILTER (WHERE gcf.present OR p.est_gcf)                             AS projets_gcf,
  count(*) FILTER (WHERE (gcf.present OR p.est_gcf)
                     AND p.statut_projet = 'Concept note')                     AS gcf_notes_conceptuelles,
  count(*) FILTER (WHERE p.est_redd)                                           AS projets_redd,
  COALESCE(sum(p.montant_engage)   FILTER (WHERE p.pipeline = 'actif_finance'), 0) AS total_mobilise,
  COALESCE(sum(p.montant_approuve) FILTER (WHERE p.pipeline = 'actif_finance'), 0) AS total_approuve,
  COALESCE(sum(p.montant_decaisse) FILTER (WHERE p.pipeline = 'actif_finance'), 0) AS total_decaisse
FROM projets p
CROSS JOIN LATERAL (
  SELECT EXISTS (
    SELECT 1 FROM projet_financements f JOIN bailleurs b ON b.id = f.bailleur_id
     WHERE f.projet_id = p.id AND b.code = 'GCF'
  ) AS present
) gcf
WHERE p.statut_registre = 'Actif';

-- Demandes de NNO (KPI GCF) : projets soumis à NNO hors brouillons en saisie, et état des
-- demandes ouvertes (instruction, complément, échéance dépassée).
CREATE OR REPLACE VIEW v_kpi_nno AS
SELECT
  count(*) FILTER (WHERE p.nno_validee)                                 AS nno_delivrees,
  count(*) FILTER (WHERE NOT p.nno_validee)                             AS nno_en_attente,
  count(*) FILTER (WHERE NOT p.nno_validee AND d.id IS NULL)            AS nno_sans_demande,
  count(d.id) FILTER (WHERE d.statut IN ('soumise', 'en_instruction'))  AS demandes_a_instruire,
  count(d.id) FILTER (WHERE d.statut = 'complement_demande')            AS demandes_complement,
  count(d.id) FILTER (WHERE d.statut = 'a_signer')                      AS demandes_a_signer,
  count(d.id) FILTER (WHERE d.statut = 'signee')                        AS demandes_signees,
  count(d.id) FILTER (WHERE (d.statut IN ('soumise', 'en_instruction') AND d.echeance < CURRENT_DATE)
                         OR (d.statut = 'a_signer' AND d.echeance_signature < CURRENT_DATE))
                                                                        AS demandes_en_retard,
  -- Délai moyen (jours) entre le dernier dépôt et la décision, demandes accordées ou refusées.
  (SELECT round(avg(EXTRACT(EPOCH FROM (x.decide_le - x.soumise_le)) / 86400))::int
     FROM demandes_nno x WHERE x.statut IN ('accordee', 'refusee'))    AS delai_moyen_instruction_jours
FROM projets p
LEFT JOIN demandes_nno d
       ON d.projet_id = p.id AND d.statut IN ('soumise', 'en_instruction', 'complement_demande', 'a_signer', 'signee')
WHERE p.nno_requise
  AND NOT (p.statut_registre = 'Brouillon' AND p.date_soumission IS NULL);

-- Portefeuille par bailleur (projets actifs) : un projet cofinancé compte pour chacun de ses
-- bailleurs ; les montants sont la PART du bailleur (§9). MRV = cumuls du projet entier.
CREATE OR REPLACE VIEW v_portefeuille_bailleur AS
WITH agg AS (
  SELECT
    f.bailleur_id,
    count(*)                                                 AS nb_projets,
    count(*) FILTER (WHERE p.pipeline = 'actif_finance')     AS nb_projets_actifs,
    count(*) FILTER (WHERE p.pipeline = 'amont_non_finance') AS nb_projets_amont,
    count(*) FILTER (WHERE p.est_gcf)                        AS nb_projets_gcf,
    count(*) FILTER (WHERE p.est_redd)                       AS nb_projets_redd,
    count(*) FILTER (WHERE p.statut_projet = 'En cours')     AS nb_en_cours,
    count(*) FILTER (WHERE p.statut_projet = 'Clôturé')      AS nb_clotures,
    COALESCE(sum(f.montant_engage),   0)                     AS total_engage,
    COALESCE(sum(f.montant_approuve), 0)                     AS total_approuve,
    COALESCE(sum(f.montant_decaisse), 0)                     AS total_decaisse,
    COALESCE(sum(p.co2_evite_tco2),   0)                     AS total_co2_evite,
    COALESCE(sum(p.superficie_ha),    0)                     AS total_superficie_ha,
    COALESCE(sum(p.beneficiaires_directs), 0)                AS total_beneficiaires
  FROM projet_financements f
  JOIN projets p ON p.id = f.projet_id
  WHERE p.statut_registre = 'Actif'
  GROUP BY f.bailleur_id
)
SELECT
  b.id AS bailleur_id, b.code AS bailleur_code, b.nom AS bailleur_nom, b.type AS bailleur_type,
  COALESCE(a.nb_projets, 0)          AS nb_projets,
  COALESCE(a.nb_projets_actifs, 0)   AS nb_projets_actifs,
  COALESCE(a.nb_projets_amont, 0)    AS nb_projets_amont,
  COALESCE(a.nb_projets_gcf, 0)      AS nb_projets_gcf,
  COALESCE(a.nb_projets_redd, 0)     AS nb_projets_redd,
  COALESCE(a.nb_en_cours, 0)         AS nb_en_cours,
  COALESCE(a.nb_clotures, 0)         AS nb_clotures,
  COALESCE(a.total_engage, 0)        AS total_engage,
  COALESCE(a.total_approuve, 0)      AS total_approuve,
  COALESCE(a.total_decaisse, 0)      AS total_decaisse,
  COALESCE(a.total_co2_evite, 0)     AS total_co2_evite,
  COALESCE(a.total_superficie_ha, 0) AS total_superficie_ha,
  COALESCE(a.total_beneficiaires, 0) AS total_beneficiaires
FROM bailleurs b
LEFT JOIN agg a ON a.bailleur_id = b.id;

-- Statistiques d'administration.
CREATE OR REPLACE VIEW v_admin_stats AS
SELECT
  (SELECT count(*) FROM utilisateurs WHERE actif)                             AS utilisateurs_actifs,
  (SELECT count(*) FROM utilisateurs)                                         AS utilisateurs_total,
  (SELECT count(*) FROM projets
     WHERE statut_registre IN ('Validé tech.', 'En attente NNO', 'Validé nat.')
        OR (statut_registre = 'Brouillon' AND date_soumission IS NOT NULL))   AS projets_en_attente,
  (SELECT count(*) FROM projets WHERE statut_registre = 'En attente NNO')     AS projets_attente_nno,
  (SELECT count(*) FROM projets WHERE nno_requise AND NOT nno_validee)        AS nno_en_attente,
  (SELECT count(*) FROM mises_a_jour
     WHERE statut IN ('en_attente_entite', 'en_attente_dso'))                 AS maj_en_attente,
  (SELECT count(*) FROM institutions WHERE NOT statut_membre_and)          AS entites_non_membres,
  (SELECT count(*) FROM institutions i
     WHERE NOT EXISTS (SELECT 1 FROM utilisateurs u
                        WHERE u.institution_id = i.id AND u.actif
                          AND u.role IN ('declarant', 'validateur')))         AS entites_sans_membre,
  (SELECT count(*) FROM projets WHERE statut_registre = 'Actif')              AS projets_actifs;

-- Actualisations par semestre (mises à jour validées, datées par leur validation DSO).
CREATE OR REPLACE VIEW v_actualisations_semestre AS
SELECT
  m.projet_id,
  date_part('year', m.date_validation_dso)::smallint                                    AS annee,
  (CASE WHEN date_part('month', m.date_validation_dso) <= 6 THEN 1 ELSE 2 END)::smallint AS semestre,
  count(*)                                                                               AS nb_validees
FROM mises_a_jour m
WHERE m.statut = 'validee' AND m.date_validation_dso IS NOT NULL
GROUP BY 1, 2, 3;

-- État de suivi courant de chaque projet actif (§7.5) :
--   • une mise à jour validée depuis le dernier arrêté → « à jour » (le projet sort de l'état) ;
--   • sinon → état du dernier instantané (à jour par défaut s'il n'y en a pas encore).
CREATE OR REPLACE VIEW v_projets_etat_suivi AS
WITH dernier AS (
  SELECT DISTINCT ON (projet_id) projet_id, annee, semestre, date_arrete, etat
    FROM instantanes_semestriels
   ORDER BY projet_id, annee DESC, semestre DESC
),
derniere_maj AS (
  SELECT projet_id, max(date_validation_dso) AS derniere_validation
    FROM mises_a_jour
   WHERE statut = 'validee'
   GROUP BY projet_id
)
SELECT
  p.id AS projet_id, p.code_projet, p.nom, p.institution_id, p.bailleur_id,
  d.annee AS dernier_arrete_annee, d.semestre AS dernier_arrete_semestre,
  dm.derniere_validation,
  CASE
    WHEN dm.derniere_validation IS NOT NULL
         AND (d.date_arrete IS NULL OR dm.derniere_validation::date > d.date_arrete) THEN 'a_jour'::etat_suivi
    ELSE COALESCE(d.etat, 'a_jour'::etat_suivi)
  END AS etat
FROM projets p
LEFT JOIN dernier d       ON d.projet_id = p.id
LEFT JOIN derniere_maj dm ON dm.projet_id = p.id
WHERE p.statut_registre = 'Actif';

COMMIT;

-- =============================================================================
-- Fin du schéma — 22 tables : secteurs, bailleurs, localisation, programmes,
-- partenaires_execution, institutions, institution_secteurs, utilisateurs, projets,
-- projet_financements, projet_localisations, demandes_nno, demandes_nno_evenements,
-- redd_elements, redd_paiements, parametres,
-- mises_a_jour, indicateurs_mrv, instantanes_semestriels, historique, notifications,
-- correspondances_codes
-- Vues : v_kpi_global, v_kpi_nno, v_portefeuille_bailleur, v_admin_stats,
--        v_actualisations_semestre, v_projets_etat_suivi
-- =============================================================================
