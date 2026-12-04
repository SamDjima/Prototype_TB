# AGADEV — Registre national déclaratif des financements climatiques

Système national de suivi du financement climatique pour l'AGADEV (Autorité Nationale Désignée, Gabon).

Application web complète : registre des projets et financements climatiques, circuit unique de
validation (entité → DSO), mises à jour datées avec indicateurs MRV, arrêté semestriel automatique
(instantanés au 30/06 et au 31/12), moteur de notifications, gestion des entités, module
d'administration et tableau de bord.

> Modèle métier de référence : `docs/FEUILLE_DE_ROUTE_BIS.md`. Suivi d'avancement :
> `docs/PLAN_IMPLEMENTATION.md`.

## Stack

- **Backend** : Node.js · Express 5 · TypeScript (ESM) · PostgreSQL 16 (pg) · JWT · Zod · multer
- **Frontend** : React 19 · Vite · TypeScript · React Router · axios · Chart.js (react-chartjs-2) · Motion

## Architecture

```
agadev-dashboard/
├── backend/                  API REST — Express + TypeScript + PostgreSQL (pg) + JWT
│   ├── db/schema.sql         Schéma des 18 tables (types, contraintes, index, vues)
│   └── src/
│       ├── config.ts         Configuration via variables d'environnement
│       ├── db.ts             Pool de connexions PostgreSQL
│       ├── rbac.ts           Matrice des 7 rôles et de leurs permissions (source de vérité)
│       ├── acces.ts          Périmètre de lecture par profil, appartenance à l'entité, masquage NNO
│       ├── workflow.ts       Machines à états (projet, mise à jour), règles NNO, semestres
│       ├── miseAJour.ts      Application d'une mise à jour (valeurs avant/après, NNO redevenue exigée)
│       ├── semestre.ts       Arrêté semestriel automatique + rattrapage
│       ├── notifications.ts  Moteur : demandes de validation, rappel J-30, alerte « dormant »
│       ├── transaction.ts    Transaction + relecture du compte (rôle, entité, actif) à chaque action
│       ├── upload.ts         Upload disque (multer) : logos (PNG/JPG ≤ 2 Mo), PDF NNO
│       ├── audit.ts          Journalisation dans l'historique
│       ├── middleware/auth.ts  JWT + gardes (requireRole / requirePermission)
│       ├── routes/           auth · projets · reference · suivi · notifications ·
│       │                     entites · admin · users · referentiels
│       ├── db-create.ts      Création de la base
│       ├── migrate.ts        Exécution du schéma
│       └── seed.ts           Données de démonstration
├── frontend/                 SPA — React + Vite + TypeScript
│   └── src/
│       ├── api/              clients axios (projets, suivi, entites, admin, notifications)
│       ├── auth/             contexte d'authentification + types (miroir de rbac.ts)
│       ├── components/       Layout, NotificationBell, FormulaireMaj, WorkflowSteps, ProtectedRoute, Toast…
│       └── pages/            Dashboard · Registre · Fiche projet · Déclarer · Mises à jour
│                             (liste + détail) · Administration (dont Entités) · Login
└── docs/                     Feuille de route BIS, plan d'implémentation
```

## Prérequis

- Node.js ≥ 20 · PostgreSQL 16 (service local en cours d'exécution)

## Installation & démarrage

### 1. Backend + base de données

```bash
cd backend
npm install
cp .env.example .env        # puis renseigner PGPASSWORD et JWT_SECRET (PowerShell : Copy-Item)
npm run db:reset            # crée la base agadev + applique le schéma + seed
npm run dev                 # API sur http://localhost:4000
```

`db:reset` enchaîne `db:create` → `migrate` → `seed`. On peut aussi les lancer séparément.
**À relancer après toute modification de `db/schema.sql` ou de `src/seed.ts`.**

### 2. Frontend

```bash
cd frontend
npm install
npm run dev                 # SPA sur http://localhost:5173 (origine CORS autorisée)
```

Variante sans Vite : `npm run build` dans `frontend/`, puis l'API sert `frontend/dist` sur
http://localhost:4000.

## Les 18 tables

**Référentiels** : `secteurs` · `bailleurs` · `localisation` (9 provinces) · `programmes` ·
`partenaires_execution`
**Entités et comptes** : `institutions` (entités) · `institution_secteurs` (lecture sectorielle) ·
`utilisateurs`
**Cœur** : `projets` · `mises_a_jour` (datées, plusieurs par semestre) · `indicateurs_mrv` ·
`instantanes_semestriels` (arrêtés au 30/06 et au 31/12, avec parts et provinces figées)
**Cofinancement et localisation** : `projet_financements` (une ligne par bailleur, un seul
principal) · `projet_localisations` (provinces et part en %, total 100 %)
**Devise** : `taux_change` (XAF par unité, daté et sourcé ; affichage seulement)
**Transverses** : `historique` (audit) · `notifications` · `correspondances_codes`
(`code_projet` ↔ code partenaire)

Vues : `v_kpi_global`, `v_kpi_nno`, `v_portefeuille_bailleur`, `v_admin_stats`,
`v_actualisations_semestre`, `v_projets_etat_suivi`.

## Les 7 profils RBAC

| Rôle | Libellé | Périmètre |
|------|---------|-----------|
| `admin` | Administrateur | Service informatique — accès total, comptes, référentiels, corrections d'instantanés (motif obligatoire, journalisé) |
| `dg` | DG AND | Lecture globale : tableau de bord, registre, KPI |
| `dso` | DSO · AND / AGADEV | Validation nationale, NNO, intégration au registre, entités, référentiels. **Ne déclare pas de projet** |
| `declarant` | Déclarant | Membre d'une entité : déclare et met à jour les projets de son entité, dépose la NNO |
| `validateur` | Validateur | Membre d'une entité : double contrôle interne ; peut aussi déclarer (envoi direct au DSO) |
| `bailleur` | Bailleur | Lecture des projets qu'il finance : registre, KPI |
| `consultation` | Consultation | Partenaires et observateurs : **registre seul, en lecture** |

- Un compte `declarant` / `validateur` est rattaché à **une entité** et porte une **qualité**
  (Point focal, Référent projet, Technique, Opérationnel) — information, pas un droit.
- Seuls `admin` et `dso` **créent** une entité ; les membres d'une entité peuvent **modifier la leur**.
- **Lecture sectorielle** (option par entité, activée par le DSO) : les membres de l'entité lisent
  aussi les projets des secteurs cochés (ex. un ministère de tutelle).

Les permissions sont définies dans `backend/src/rbac.ts` (source de vérité) et reflétées côté
frontend dans `frontend/src/auth/types.ts` — **toute modification se fait des deux côtés dans le
même commit**.

### Comptes de démonstration

Mot de passe commun : `Agadev2026!` (démonstration uniquement — à désactiver en production).

- `admin@agadev.ga` · `dg@agadev.ga` · `dso@agadev.ga` · `consultation@agadev.ga` · `bailleur@gcfund.org`
- Déclarants : `declarant@environnement.ga` · `suivi@agriculture.ga` · `referent@fao.org`
- Validateurs : `pointfocal@environnement.ga` · `validateur2@environnement.ga` (Environnement : 2
  validateurs) · `pf@agriculture.ga` · `pf@energie.ga` · `pf@anpn.ga`
- Entités d'une seule personne : FAO Gabon, Ministère de l'Énergie, ANPN.

## Workflows

### 1. Déclaration de projet — circuit unique

`Brouillon` → *Soumis à l'entité* → `Validé tech.` → *[`En attente NNO`]* → `Validé nat.` → `Actif`

- Le **`code_projet`** (unique) est saisi dès la création.
- **Soumission** par l'auteur : la demande part à **tous les validateurs actifs de l'entité**
  (envoi groupé) ; dès que l'un agit, elle disparaît chez les autres.
- **Raccourci vers le DSO** (mention « sans validation entité ») si l'auteur est lui-même
  validateur ou si l'entité n'a qu'un seul membre actif.
- **Personne ne valide sa propre saisie.**
- **Cofinancement** : un projet compte une ligne de financement par bailleur (engagé, approuvé,
  décaissé cumulé, en USD), dont un seul **principal**. Les totaux du projet et son bailleur
  principal sont **calculés** par le serveur à partir des lignes.
- **Provinces** : un projet couvre une ou plusieurs provinces avec leur part (%, total 100 %),
  ou il est **« National »** (aucune province).
- **NNO** : si le **FVC/GCF** figure parmi les bailleurs (principal ou cofinanceur), la validation nationale reste en **« En attente NNO »**
  tant que la lettre (PDF) n'est pas déposée **et** validée par le DSO. Les membres de l'entité
  déposent, remplacent ou suppriment la lettre jusqu'à la validation DSO.
- `rejeter` (motif obligatoire) renvoie en `Brouillon`, par l'entité ou par le DSO selon l'étape.

### 2. Mises à jour datées (remplacent le suivi trimestriel)

Chaque mise à jour porte une **date d'effet** ; un projet peut en recevoir **plusieurs par semestre**.

- **Champs libres** (dates, avancement, narration en 3 rubriques — avancement / difficultés /
  mesures —, intitulé, référent…) : **publiés immédiatement**, sans validation.
- **Champs soumis à validation** (lignes de financement — liste complète, avec le décaissement
  de la période par bailleur, ajouté au cumul de chaque ligne —, provinces et parts, statut,
  pipeline, drapeaux FVC/REDD+, secteur, type d'action) et **indicateurs MRV** : circuit
  entité → DSO, mêmes règles que la déclaration. **Le registre conserve l'ancienne valeur tant
  que la mise à jour n'est pas validée.**
- L'ajout du **FVC/GCF** parmi les bailleurs (principal ou cofinanceur) rend la NNO exigée : la validation DSO
  est refusée tant que la NNO n'est pas validée.
- Page de détail `/suivi/:id` : valeurs avant / après, historique, motif de rejet.

### 3. Arrêté semestriel automatique

- Au **30/06** et au **31/12**, chaque projet `Actif` est figé dans `instantanes_semestriels`
  avec ses dernières valeurs validées et son **état de suivi** :
  `a_jour` (mise à jour validée dans le semestre) · `a_actualiser` (aucune) · `dormant`
  (aucune deux semestres consécutifs). Un projet dormant **reste dans les KPI**.
- **Rattrapage** : au démarrage puis à chaque passage du planificateur, tout semestre clos non
  arrêté l'est (serveur éteint, coupure électrique). Idempotent (unicité projet/semestre +
  verrou consultatif).
- L'administrateur peut forcer un arrêté (`POST /api/admin/arrete`, semestre clos uniquement) et
  corriger un instantané (`PUT /api/admin/instantanes/:id`, **motif obligatoire**, journalisé).

## Interface

- **Navigation** : barre latérale repliable ; les entrées non autorisées sont grisées. Le profil
  Consultation est redirigé vers le registre.
- **Tableau de bord** : barre de filtres (année, **semestre**, bailleur, secteur, province,
  pipeline, recherche). Un semestre clos affiche les **valeurs figées** de l'arrêté ; le semestre
  en cours affiche les valeurs courantes. Blocs : tâches, KPI, KPI FVC (Concept notes, NNO
  délivrées / en attente / à vérifier, entités accréditées et candidates), suivi (à jour /
  à actualiser / dormants), graphiques par semestre, état, secteur, bailleur, type, province.
  **Cofinancement** : le filtre bailleur (et le profil Bailleur) ne compte que la part du
  bailleur ; le filtre province pondère les montants par la part de la province ; un projet
  multi-provinces compte dans chacune, « National » forme une catégorie à part. Les indicateurs
  physiques (CO2, superficie, bénéficiaires) ne sont pas répartis.
- **Fiche projet** : identification, financement, circuit, bloc NNO, mises à jour, instantanés.
- **Mises à jour** : onglets « À traiter » / « Toutes », formulaire par catégories de champs.
- **Montants** : **saisis et stockés en USD**. En tête de page, la **devise d'affichage**
  (XAF / USD / EUR, mémorisée dans le navigateur) convertit les montants affichés avec le taux en
  vigueur, dont la date est indiquée. EUR/XAF = 655,957 (parité fixe) ; USD/XAF est saisi par le
  DSO. Sans taux en vigueur, l'affichage reste en USD.

## Registre

Vues **Projets**, **Membres permanents AGADEV/AND**, **Entités accréditées** et **Entités**.
Filtres cumulables, tri, export CSV/Excel. Le registre affiche une **icône d'état NNO**
(non requise / attendue / fournie / validée) ; le **PDF** et ses métadonnées (dates, auteurs du
dépôt et de la validation) ne sont accessibles qu'aux membres de l'entité du projet et au
DSO / à l'administrateur.

## Module Administration

Chaque sous-onglet est gardé par sa propre permission :

- **Journal d'audit** : statistiques système (`v_admin_stats`, dont mises à jour en attente et
  entités sans membre), alertes « à actualiser » / « dormant », journal d'audit.
- **Utilisateurs** : comptes, rôle, entité, qualité, activation, réinitialisation, connexions.
  Le dernier membre actif d'une entité ne peut pas être retiré.
- **Entités** : création, validation des statuts membre / accréditée / **candidate à
  l'accréditation** (exclusifs), lecture sectorielle, badge « Aucun membre ».
- **Référentiels** et **Provinces**.
- **Taux de change** (`referentiel:manage`) : historique et saisie datée et sourcée du taux
  USD/XAF (`GET/POST /api/referentiels/taux`) ; aucun taux n'est supprimé. Le taux USD de
  démonstration (600 XAF) est signalé comme tel.

## Moteur de notifications

Un planificateur interne (au démarrage puis 1×/jour par défaut, `NOTIF_INTERVAL_MS`) exécute
d'abord le **rattrapage des arrêtés**, puis le moteur :

- **Demandes de validation** (`VALIDATION_REQUISE`) à tous les validateurs de l'entité, ou au DSO ;
  marquées lues automatiquement dès que la demande est traitée.
- **Rappel d'actualisation** (`DEMANDE_ACTUALISATION`), de **J-30 jusqu'à la date d'arrêté**, pour
  les projets actifs sans mise à jour validée dans le semestre, vers les validateurs de l'entité
  (ou ses déclarants s'il n'y a pas de validateur).
- **Alerte « projet dormant »** (`PROJET_DORMANT`) à tous les DSO.
- **Décisions** (`DECISION`) : rejet, intégration au registre.

Idempotent : contrainte unique `(destinataire_id, cle)`. La cloche 🔔 de la barre latérale ouvre
le panneau ; un clic mène à la fiche ou à la mise à jour concernée. Déclenchement manuel :
`POST /api/notifications/run` (`admin:system`). L'envoi par e-mail relève d'un lot ultérieur.

## Variables d'environnement (backend)

| Variable | Rôle |
|----------|------|
| `PGHOST` / `PGPORT` / `PGUSER` / `PGPASSWORD` / `PGDATABASE` | Connexion PostgreSQL |
| `PORT` | Port de l'API (défaut 4000) |
| `JWT_SECRET` / `JWT_EXPIRES_IN` | Authentification JWT (défaut 8 h) |
| `CORS_ORIGIN` | Origine frontend autorisée (défaut `http://localhost:5173`) |
| `NOTIF_INTERVAL_MS` | Périodicité du planificateur (défaut 24 h) |
| `NOTIF_RUN_ON_BOOT` | `false` pour désactiver le passage au démarrage |
