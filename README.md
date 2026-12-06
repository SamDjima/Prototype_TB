# AND — Registre national déclaratif des financements climatiques

Système national de suivi du financement climatique pour l'AND (Autorité Nationale Désignée, Gabon).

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
│   ├── db/schema.sql         Schéma des 22 tables (types, contraintes, index, vues)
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
│       ├── bilan.ts          Bilan semestriel calculé sur les instantanés (lot E)
│       ├── exports/          Exports Excel / CSV côté serveur : jeux de données, libellés FR/EN (lot E)
│       ├── import/           Import Excel : modèle, analyse ligne par ligne (lot E)
│       ├── routes/           auth · projets · reference · suivi · notifications ·
│       │                     entites · admin · users · referentiels · nno · redd ·
│       │                     exports · bilan · import
│       ├── db-create.ts      Création de la base
│       ├── migrate.ts        Exécution du schéma
│       └── seed.ts           Données de démonstration
├── frontend/                 SPA — React + Vite + TypeScript
│   └── src/
│       ├── api/              clients axios (projets, suivi, entites, admin, notifications)
│       ├── auth/             contexte d'authentification + types (miroir de rbac.ts)
│       ├── components/       Layout, NotificationBell, FormulaireMaj, WorkflowSteps, ProtectedRoute, Toast…
│       └── pages/            Dashboard · Registre · Fiche projet · Déclarer · Mises à jour
│                             (liste + détail) · NNO · Bilan · Import · Administration
│                             (dont Entités) · Login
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
npm run db:reset            # crée la base and_registre + applique le schéma + seed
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

## Les 23 tables

**Référentiels** : `secteurs` · `bailleurs` · `localisation` (9 provinces) · `programmes` ·
`partenaires_execution`
**Entités et comptes** : `institutions` (entités) · `institution_secteurs` (lecture sectorielle) ·
`utilisateurs`
**Cœur** : `projets` · `mises_a_jour` (datées, plusieurs par semestre) · `indicateurs_mrv` ·
`instantanes_semestriels` (arrêtés au 30/06 et au 31/12, avec parts et provinces figées)
**Cofinancement et localisation** : `projet_financements` (une ligne par bailleur, un seul
principal) · `projet_localisations` (provinces et part en %, total 100 %)
**NNO et REDD+ (lot C)** : `demandes_nno` (une demande ouverte par projet) ·
`demandes_nno_evenements` (historique du circuit) · `redd_elements` (4 éléments) ·
`redd_paiements` (paiements basés sur les résultats) · `parametres` (délais NNO, de validation et
d'escalade)
**Transverses** : `historique` (audit) · `notifications` · `emails_sortants` (boîte d'envoi, lot F) ·
`correspondances_codes`
(`code_projet` ↔ code partenaire)

Vues : `v_kpi_global`, `v_kpi_nno`, `v_portefeuille_bailleur`, `v_admin_stats`,
`v_actualisations_semestre`, `v_projets_etat_suivi`.

## Les 7 profils RBAC

| Rôle | Libellé | Périmètre |
|------|---------|-----------|
| `admin` | Administrateur | Service informatique — accès total, comptes, référentiels, corrections d'instantanés (motif obligatoire, journalisé) |
| `dg` | DG AND | Lecture globale : tableau de bord, registre, KPI, bilan ; lit toutes les demandes de NNO et **signe les lettres de non-objection** (seul signataire) |
| `dso` | DSO · AND | Validation nationale, instruction des demandes de NNO, REDD+, intégration au registre, entités, référentiels. **Ne déclare pas de projet** |
| `declarant` | Déclarant | Membre d'une entité : déclare et met à jour les projets de son entité, demande la NNO |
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

Mot de passe commun : `And2026!` (démonstration uniquement — à désactiver en production).

- `admin@and.ga` · `dg@and.ga` · `dso@and.ga` · `consultation@and.ga` · `bailleur@gcfund.org`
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
- **NNO** : si un bailleur **soumis à NNO** (liste paramétrable du référentiel ; GCF par défaut)
  figure parmi les bailleurs (principal ou cofinanceur), la validation nationale reste en
  **« En attente NNO »** tant que la NNO n'est pas accordée (voir § 4).
- `rejeter` (motif obligatoire) renvoie en `Brouillon`, par l'entité ou par le DSO selon l'étape.

### 2. Mises à jour datées (remplacent le suivi trimestriel)

Chaque mise à jour porte une **date d'effet** ; un projet peut en recevoir **plusieurs par semestre**.

- **Champs libres** (dates, avancement, narration en 3 rubriques — avancement / difficultés /
  mesures —, intitulé, référent…) : **publiés immédiatement**, sans validation.
- **Champs soumis à validation** (lignes de financement — liste complète, avec le décaissement
  de la période par bailleur, ajouté au cumul de chaque ligne —, provinces et parts, statut,
  pipeline, drapeaux GCF/REDD+, secteur, type d'action) et **indicateurs MRV** : circuit
  entité → DSO, mêmes règles que la déclaration. **Le registre conserve l'ancienne valeur tant
  que la mise à jour n'est pas validée.**
- Règle **non rétroactive** : la NNO est exigée si la mise à jour **ajoute** un bailleur soumis à NNO,
  ou si le projet l'exigeait déjà et garde un tel bailleur ; la validation DSO est alors refusée
  tant que la NNO n'est pas accordée. Inscrire un bailleur sur la liste ne bloque pas les projets
  qui le comptaient déjà.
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
  corriger un instantané (`PUT /api/admin/instantanes/:id`, **motif obligatoire**, journalisé) :
  les montants se corrigent **par ligne de financement** (totaux recalculés), les provinces avec
  leurs parts ; avancement, MRV et état restent corrigeables directement.

### 4. Demandes de NNO (lot C)

`soumise` → `en_instruction` → `a_signer` (signature du DG) → `signee` → `accordee`, avec
`complement_demande` (motif) → retour en `soumise`, renvoi du DG au DSO (motif) → retour en
`en_instruction`, et `refusee` (motif, par le DSO) depuis `soumise`, `en_instruction` ou
`complement_demande`. Signature du DG : décision MOA du 6 décembre 2026.

- L'entité (déclarant ou validateur du projet) **dépose la demande** depuis la fiche projet :
  objet, montant (USD), entité accréditée, justification, dossier PDF facultatif. Une seule
  demande ouverte par projet ; numérotation `NNO-AAAA-NNN`.
- Le DSO **instruit**, demande un **complément** ou **refuse** (motif obligatoire), prépare la
  **lettre pré-remplie** (`/nno/:id/lettre`, bloc de signature au nom du DG) et la **soumet à la
  signature du DG**.
- Le **DG signe** d'un clic dans la plateforme (validation tracée au journal, à son nom) et signe
  l'exemplaire papier ; ou il **renvoie** la lettre au DSO avec un motif (non visible de l'entité).
- Après la signature, le DSO **téléverse la lettre signée et scannée** : la demande est accordée,
  la NNO du projet validée, et la lettre devient visible de l'entité. Le DSO ne peut pas accorder
  avant la signature du DG ; ni le DSO ni l'Administrateur ne peuvent signer.
- **Deux échéances**, pour que chaque retard soit imputable : instruction = (re)soumission +
  `nno_delai_instruction_jours` (15 j par défaut, DSO) ; signature = soumission au DG +
  `nno_delai_signature_jours` (7 j par défaut, DG). Réglables dans Administration → Paramètres.
  Retards signalés au DSO (instruction) et au DG et au DSO (signature).
- « À traiter » et notifications : lettres à signer → DG ; lettres signées à intégrer → DSO.
- **Dépôt direct** (fiche projet, DSO et Administrateur) réservé aux **NNO déjà obtenues** :
  lettre signée avant la plateforme (PDF, date, référence facultative) ou NNO validée d'un projet
  du **même périmètre** (lettre reprise). Motif obligatoire, journalisé ; impossible si une
  demande est en cours. **Tout nouveau projet sans NNO suit le circuit avec signature du DG.**
  La fiche indique l'origine de la NNO (circuit, lettre antérieure, reprise).
- PDF contrôlés (signature `%PDF-`, 10 Mo), jamais servis statiquement : DSO, administrateur, DG
  et membres de l'entité du projet uniquement.
- **QR code de vérification** (lot F) imprimé sur la lettre : il ouvre la page **publique**
  `/verifier/<code>` (sans connexion), qui indique si la lettre est authentique et son statut
  (en vigueur, révoquée, signée en cours d'intégration, refusée, non encore signée), avec le n° de
  la demande, la date de signature, le signataire, le projet et l'entité — **ni montant, ni pièce,
  ni PDF**. Code de 32 caractères aléatoires, impossible à deviner ; 30 vérifications par minute
  et par adresse au plus (`GET /api/verification/nno/:code`).

### 5. REDD+ (lot C)

Le DSO et l'administrateur tiennent l'avancement des **4 éléments** (stratégie, niveau de
référence, SNSF, SIG : statut + %, cohérents). Restitution au tableau de bord.
Les **paiements basés sur les résultats** ne sont pas traités pour le moment (décision MOA du
05/12/2026) : la table `redd_paiements` et son API existent mais ne sont exposées par aucun écran.

### 6. Import Excel (lot E)

Écran **« Importer depuis Excel »** (`/import`, permission `projet:import`), accessible depuis
« Déclarer un projet » et, pour l'Administrateur, depuis l'Administration (« Reprise Excel »).

1. Télécharger le **modèle** (`GET /api/import/modele`) : feuilles Projets, Financements et
   Provinces reliées par le code projet, listes de valeurs autorisées, mode d'emploi (FR / EN).
2. **Analyse à blanc** (`POST /api/import/analyser`) : erreurs par feuille, ligne et colonne ;
   rien n'est enregistré.
3. **Import** (`POST /api/import/executer`) : le serveur refait l'analyse et crée tous les projets
   en une transaction (tout ou rien).

- Déclarant / validateur : projets de **son entité**, créés en **brouillon non soumis** (circuit
  habituel ensuite).
- Administrateur : **reprise initiale**, toutes entités, projets intégrés « Actif », **motif
  obligatoire**.
- Fichier `.xlsx` (signature contrôlée), 2 Mo, 500 projets au plus, traité en mémoire. Chaque
  projet (`CREATION`) et l'import (`IMPORT`) sont journalisés.

## Interface

- **Navigation** : barre latérale repliable ; les entrées non autorisées sont grisées. Le profil
  Consultation est redirigé vers le registre.
- **Tableau de bord** : barre de filtres (année, **semestre**, bailleur, secteur, province,
  pipeline, recherche). Un semestre clos affiche les **valeurs figées** de l'arrêté ; le semestre
  en cours affiche les valeurs courantes. Blocs : tâches, KPI, KPI GCF et NNO (Concept notes, NNO
  délivrées / en attente, demandes à instruire / en complément / en retard, délai moyen
  d'instruction, entités accréditées et candidates), REDD+ (avancement des 4 éléments), suivi (à jour /
  à actualiser / dormants), graphiques par semestre, état, secteur, bailleur, type, province.
  **Cofinancement** : le filtre bailleur (et le profil Bailleur) ne compte que la part du
  bailleur ; le filtre province pondère les montants par la part de la province ; un projet
  multi-provinces compte dans chacune, « National » forme une catégorie à part. Les indicateurs
  physiques (CO2, superficie, bénéficiaires) ne sont pas répartis.
- **Fiche projet** : identification, financement, circuit, bloc NNO (demandes du projet, bouton
  « Demander la NNO »), mises à jour, instantanés.
- **Demandes NNO** (`/nno`, `/nno/:id`) : liste avec indicateurs, détail, historique, actions.
- **Mises à jour** : onglets « À traiter » / « Toutes », formulaire par catégories de champs.
- **Montants** : l'**USD** est la seule devise de la plateforme (saisie, stockage, affichage,
  exports).

## Registre

Vues **Projets**, **Membres permanents AND**, **Entités accréditées** et **Entités**.
Filtres cumulables, tri, export (voir ci-dessous). Le registre affiche une **icône d'état NNO**
(non requise / attendue / fournie / validée) ; le **PDF** et ses métadonnées (dates, auteurs du
dépôt et de la validation) ne sont accessibles qu'aux membres de l'entité du projet et au
DSO / à l'administrateur.

## Exports et bilan semestriel (lot E)

- **Bouton « Exporter »** dans l'en-tête du registre (projets, entités), de la fiche projet, du
  tableau de bord, des mises à jour, des demandes de NNO, de l'administration (journal d'audit,
  entités) et du bilan : **Excel, CSV ou PDF** (impression), avec **les filtres affichés**.
- Ouvert à **Admin, DG, DSO et aux membres d'entité** (déclarants, validateurs) ; ni Bailleur ni
  Consultation (`registre:export`). Les fichiers sont produits côté serveur (`POST /api/exports`),
  qui réapplique le périmètre de chaque profil :
  - membres d'entité : **projets de leur seule entité** (lecture sectorielle exclue, rappelé dans
    la feuille « Informations »), leurs mises à jour, leur tableau de bord, leurs demandes de NNO ;
    le bilan de leur entité ; pas de liste des entités ;
  - **journal d'audit : Administrateur seul** (`audit:export`) ;
  - demandes de NNO : toutes pour DSO, Admin et DG ; entités : lecture globale, sans coordonnées
    de contact hors gestionnaires.
- Chaque export, y compris l'impression PDF (`POST /api/exports/journal`), est **journalisé**
  (`EXPORT`). Feuille « Informations » (jeu, filtres, auteur, date) ; CSV protégé contre
  l'injection de formules.
- **Bilan semestriel** (`/bilan`, `GET /api/bilan?annee=&semestre=&entite=`) : Admin, DG, DSO
  (`bilan:read`) pour toutes les entités ou une entité choisie ; déclarants et validateurs
  (`bilan:read:own`) pour **leur entité seulement**. Synthèse d'un arrêté comparée à l'arrêté précédent, par secteur, province
  (montants pondérés par la part), bailleur (part propre) et projet. Page imprimable A4 paysage
  et export Excel.
- En anglais, les semestres s'affichent **H1 / H2** (S1 / S2 en français).

## Module Administration

Chaque sous-onglet est gardé par sa propre permission :

- **Journal d'audit** : statistiques système (`v_admin_stats`, dont mises à jour en attente et
  entités sans membre), alertes « à actualiser » / « dormant », journal d'audit.
- **Utilisateurs** : comptes, rôle, entité, qualité, activation, réinitialisation, connexions.
  Le dernier membre actif d'une entité ne peut pas être retiré.
- **Entités** : création, validation des statuts membre / accréditée / **candidate à
  l'accréditation** (exclusifs), lecture sectorielle, badge « Aucun membre ».
- **Référentiels** (dont la case « soumis à NNO » des bailleurs, journalisée) et **Provinces**.
- **Paramètres** : délais d'instruction (DSO) et de signature (DG) des demandes de NNO (1 à 180
  jours, journalisés).
- **REDD+** : avancement des 4 éléments (journalisé).

## Moteur de notifications

Un planificateur interne (au démarrage puis 1×/jour par défaut, `NOTIF_INTERVAL_MS`) exécute
d'abord le **rattrapage des arrêtés**, puis le moteur :

- **Demandes de validation** (`VALIDATION_REQUISE`) à tous les validateurs de l'entité, ou au DSO ;
  marquées lues automatiquement dès que la demande est traitée.
- **Rappel d'actualisation** (`DEMANDE_ACTUALISATION`), de **J-30 jusqu'à la date d'arrêté**, pour
  les projets actifs sans mise à jour validée dans le semestre, vers les validateurs de l'entité
  (ou ses déclarants s'il n'y a pas de validateur).
- **Alerte « projet dormant »** (`PROJET_DORMANT`) à tous les DSO.
- **Décisions** (`DECISION`) : rejet, intégration au registre, NNO accordée ou refusée.
- **Demandes de NNO** : à instruire → DSO ; complément demandé → membres de l'entité ;
  **`NNO_EN_RETARD`** → DSO quand l'échéance d'instruction est dépassée.

Idempotent : contrainte unique `(destinataire_id, cle)`. La cloche 🔔 de la barre latérale ouvre
le panneau ; un clic mène à la fiche ou à la mise à jour concernée. Déclenchement manuel :
`POST /api/notifications/run` (`admin:system`).

### Délais et escalade (lot F)

Chaque validation en attente a un **délai cible** : 15 j pour l'entité
(`delai_validation_entite_jours`), 15 j pour le DSO (`delai_validation_dso_jours`). Au-delà,
**relance** (`RETARD`) de qui doit agir (validateurs de l'entité, ou DSO). Toujours en attente
après le **délai d'escalade** (`delai_escalade_jours`, 7 j), **escalade** (`ESCALADE`) au niveau
supérieur : entité → DSO, DSO → DG ; instruction de NNO en retard → DG. Les alertes disparaissent
dès que le dossier avance et sont recalculées dès qu'un délai change (Administration → Paramètres).

### E-mails (lot F)

Seules les notifications qui demandent une **action** ou signalent un **retard** partent par
e-mail (validations, actualisation, NNO, retards, escalades) ; les simples informations restent
dans la plateforme. Les e-mails passent par une **boîte d'envoi** en base, traitée chaque minute :

- avec un SMTP configuré (`SMTP_HOST`…, dans `.env` uniquement), envoi réel ; 3 tentatives puis
  « échec » ;
- sans SMTP (**environnement de test**), rien ne part : les e-mails sont conservés « non envoyé ».

Administration → **Boîte d'envoi** (Administrateur) : état SMTP, filtres, détail, renvoi.
Un e-mail dont le dossier est traité avant l'envoi est annulé.

## Variables d'environnement (backend)

| Variable | Rôle |
|----------|------|
| `PGHOST` / `PGPORT` / `PGUSER` / `PGPASSWORD` / `PGDATABASE` | Connexion PostgreSQL |
| `PORT` | Port de l'API (défaut 4000) |
| `JWT_SECRET` / `JWT_EXPIRES_IN` | Authentification JWT (défaut 8 h) |
| `CORS_ORIGIN` | Origine frontend autorisée (défaut `http://localhost:5173`) |
| `NOTIF_INTERVAL_MS` | Périodicité du planificateur (défaut 24 h) |
| `NOTIF_RUN_ON_BOOT` | `false` pour désactiver le passage au démarrage |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` / `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM` | Envoi réel des e-mails (lot F) ; sans `SMTP_HOST`, aucun envoi |
| `APP_URL` | Adresse publique de la plateforme, pour les liens des e-mails |
| `EMAIL_INTERVAL_MS` | Périodicité de la boîte d'envoi (défaut 1 min) |
