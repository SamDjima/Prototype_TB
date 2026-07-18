# AGADEV — Registre national déclaratif des financements climatiques

Système national de suivi du financement climatique pour l'AGADEV (Autorité Nationale Désignée, Gabon).

Application web complète : registre des projets et financements climatiques, deux workflows
de validation, suivi trimestriel avec indicateurs MRV, moteur de notifications, gestion des
entités, module d'administration et tableau de bord avec visualisations.

## Stack

- **Backend** : Node.js · Express 5 · TypeScript (ESM) · PostgreSQL 16 (pg) · JWT · Zod · multer
- **Frontend** : React 19 · Vite · TypeScript · React Router · axios · Chart.js (react-chartjs-2) · Motion

## Architecture

```
agadev-dashboard/
├── backend/                  API REST — Express + TypeScript + PostgreSQL (pg) + JWT
│   ├── db/schema.sql         Schéma des 13 tables (types, contraintes, index, vues)
│   └── src/
│       ├── config.ts         Configuration via variables d'environnement
│       ├── db.ts             Pool de connexions PostgreSQL
│       ├── rbac.ts           Matrice des 6 rôles et de leurs permissions
│       ├── workflow.ts       Machines à états (déclaration + suivi), logique NNO, fenêtres d'échéance
│       ├── notifications.ts  Moteur de rappels d'échéance J-30/J-25/J-15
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
│       ├── auth/             contexte d'authentification + types
│       ├── components/       Layout, WorkflowSteps, ProtectedRoute, Toast, Jauge, ActionsIcones
│       └── pages/            Dashboard · Registre · Fiche projet · Déclarer · Suivi · Administration (dont Entités) · Login
└── AGADEV_Dashboard_Prototype_v2.html   Prototype visuel Phase 1 (référence)
```

## Prérequis

- Node.js ≥ 20 · PostgreSQL 16 (service local en cours d'exécution)

## Installation & démarrage

### 1. Backend + base de données

```bash
cd backend
npm install
cp .env.example .env        # puis renseigner PGPASSWORD et JWT_SECRET
npm run db:reset            # crée la base agadev + applique le schéma + seed
npm run dev                 # API sur http://localhost:4000
```

`db:reset` enchaîne `db:create` → `migrate` → `seed`. On peut aussi les lancer séparément.

### 2. Frontend

```bash
cd frontend
npm install
npm run dev                 # SPA sur http://localhost:5173
```

## Les 13 tables

**Référentiels** : `secteurs` · `bailleurs` · `localisation` (9 provinces) · `programmes` ·
`partenaires_execution`
**Cœur** : `institutions` (entités) · `utilisateurs` · `projets` · `suivi_trimestriel` ·
`indicateurs_mrv`
**Transverses** : `historique` (audit) · `notifications` · `correspondances_codes`
(`code_projet` ↔ code partenaire)

Vues : `v_kpi_global`, `v_portefeuille_bailleur`, `v_admin_stats`, `v_projets_sans_suivi`.

## Les 6 profils RBAC

| Rôle | Périmètre |
|------|-----------|
| `admin` | Super Administrateur — accès complet (dont module Administration) |
| `dg` | Directeur Général — lecture globale |
| `dso` | DSO/Cellule AGADEV — validation nationale, NNO, correspondances, création/validation des entités, référentiels |
| `point_focal` | Point Focal Climat — déclaration, suivi et validation niveau PF pour son entité |
| `referent` | Référent projet — déclaration des projets de son entité et **initiation** du suivi trimestriel (→ point focal → DSO) |
| `bailleur` | Bailleur FVC — lecture seule de ses projets financés |

> Le rôle `charge_suivi` a été **supprimé** : c'est désormais le **référent** qui initie le suivi.
>
> Règles d'entités : seuls `admin` et `dso` **créent** une entité ; `point_focal` et `referent`
> peuvent **modifier la leur** (`entite:edit:own`). La **gestion des entités** est accessible via
> **Administration → Entités**, ouverte par la permission `admin:entites` (`admin`, `dso`,
> `point_focal`) — le point focal n'y voit que sa propre entité et ne peut ni créer ni supprimer.

Les permissions sont définies dans `backend/src/rbac.ts` (source de vérité) et reflétées côté
frontend dans `frontend/src/auth/types.ts`.

### Comptes de démonstration

Mot de passe commun : `Agadev2026!`

`admin@agadev.ga` · `dg@agadev.ga` · `dso@agadev.ga` · `pointfocal@environnement.ga`
(point focal) · `referent@fao.org` (référent FAO) · `suivi@agriculture.ga` (référent Agriculture) ·
`bailleur@gcfund.org` · plus `pf@agriculture.ga`, `pf@energie.ga`, `pf@anpn.ga` (autres points focaux).

## Workflows

1. **Déclaration projet** : Brouillon → Validé tech. → *[En attente NNO]* → Validé nat. → Actif
   - Le **`code_projet`** (unique) est **saisi dès la création** (présent dès le brouillon), avec
     programme, code partenaire, partenaire d'exécution, bailleur, bénéficiaire et référent.
   - À la validation nationale (DSO) : si le bailleur est **GCF/FVC**, une **lettre de
     non-objection (NNO)** est requise ; sans elle, le projet est bloqué en **« En attente NNO »**.
     La validation DSO **ne génère aucun identifiant** (le code projet existe déjà) ; la
     correspondance de codes (`code_projet` ↔ code partenaire) reste gérée par le DSO.
2. **Suivi trimestriel** (modèle 6 statuts, 3 pipelines de validation) :
   `brouillon` → `soumis_point_focal` → `soumis_dso` → `valide_dso` → `archive` (immuable).
   - Initié par le **référent** : passe par le point focal (`soumis_point_focal`) puis le DSO.
   - Initié par le **point focal** (ou `dso`/`admin`) : soumission directe au DSO (`soumis_dso`).
   - `rejete` renvoie le rapport à l'auteur avec commentaire. Indicateurs MRV +
     notifications automatiques J-30 / J-25 / J-15.

## Interface (Phase 2 v3.0)

- **Navigation** : sidebar verticale repliable ; les items non autorisés sont masqués. Entrées :
  Accueil · Registre · Déclarer · Suivi · Administration (selon les droits du profil).
- **Tableaux de bord par profil** : chaque rôle voit ses sections dédiées (tâches/alertes →
  KPIs → graphiques/listes), sur un moteur de **filtres réactifs** (année, trimestre, secteur,
  bailleur, province, pipeline, recherche) — recalcul instantané + bandeau « Filtres actifs ».
- **Fiches projet** : chaque ligne du registre est cliquable (`/projets/:id`) — identification,
  financement (taux + barre), workflow visuel, historique du suivi trimestriel.
- **Déclaration en wizard** 3 étapes (Identification → Financement → Résumé) avec
  validation inline et sauvegarde automatique du brouillon.
- **Dates projet** : sélection au calendrier de `date_debut` / `date_fin_prevue`, indicateur de
  **retard / prolongation**, édition possible **hors workflow** par les profils habilités
  (`projet:edit:dates` : `admin`, `dso`, `point_focal`, `referent`). Au registre, une colonne
  **Dates** fusionne début et fin (coloration selon retard/prolongation).
- **Feedback** : toasts succès/erreur et modales de confirmation pour les actions destructives.
- **Animations** : bibliothèque **Motion** (`motion.dev`), respectant `prefers-reduced-motion`
  (aucun contenu conditionné à une animation — exigence WCAG).
- **Format unique des montants** (`formatMontant`) et libellés de rôles centralisés (`ROLE_LABELS`).

## Registre

Quatre vues : **Projets** (registre enrichi : bailleur principal, partenaire, programme, code
partenaire, icône NNO), **Membres permanents AGADEV/AND**, **Entités accréditées** et **Entités**
(liste en **lecture seule pour tous les profils** : nom, catégorie, ministère de tutelle, statuts
membre/accréditée, avec filtres catégorie/membre/accréditée — aucune action, la gestion se fait
depuis Administration → Entités).
Filtres cumulables (recherche, secteur, province, bailleur, type d'action, année, statut,
pipeline), tri par colonne et export CSV/Excel (`admin`/`dso`). Les champs internes
(PDF NNO, date de délivrance) ne sont **jamais** exposés dans le registre public (réservés à `nno:manage`).

## Module Administration

Chaque sous-onglet est gardé par sa propre permission ; un profil ne voit que les onglets
auxquels il a droit (`admin` : tous ; `dso` : journal, référentiels, provinces, entités ;
`point_focal` : uniquement Entités) :

- **Journal d'audit** : statistiques système (`v_admin_stats`), alertes de saisie manquante
  (`v_projets_sans_suivi`), journal d'audit (`admin:dashboard`).
- **Utilisateurs** : CRUD comptes, attribution de rôle, activation/désactivation,
  réinitialisation de mot de passe, historique de connexion (`admin:users`).
- **Entités** : gestion complète des entités (`admin:entites`). `admin`/`dso` voient et gèrent
  toutes les entités (créer, modifier, valider les statuts membre/accréditée, supprimer, **valider
  le statut** pour publication au registre) ; le `point_focal` ne voit **que sa propre entité** et
  peut seulement la modifier (sans créer ni supprimer).
- **Référentiels** : CRUD bailleurs / secteurs / programmes / partenaires d'exécution
  (ordre d'affichage, activation) (`referentiel:manage`).
- **Zones géographiques / Provinces** : CRUD des provinces (`referentiel:manage`).
- **Registre & NNO** : édition (Super Admin) et suppression tracée de projets, upload/validation
  des lettres NNO (PDF, usage interne), gestion des correspondances de codes.

## Tableau de bord

KPI (montants mobilisé/approuvé/décaissé, projets actifs/FVC/REDD+) + 5 graphiques Chart.js :
financement par année, répartition par secteur, par bailleur, par type d'action, projets par
province (`GET /api/projets/graphiques`).

## Gestion des entités & upload

La gestion des entités se fait depuis **Administration → Entités** (permission `admin:entites`).
Les entités (ministères, agences d'exécution, ONG, secteur privé…) se déclarent avec catégorie,
référent technique, point focal et logo. Le DSO valide les statuts **« membre permanent AGADEV/AND »**
et **« accréditée »**.

**Cycle de validation** : une entité modifiée par un `point_focal` ou un `referent` repasse
automatiquement au statut **« En attente »** et **disparaît du registre** (les vues ne montrent que
les entités `Validée`). Le DSO (ou l'admin) la **revalide** depuis Administration → Entités
(bouton « Valider l'entité », permission `entite:validate`) pour la remettre en ligne ; la
transition est journalisée. Côté serveur, la liste des entités est **scopée** : un profil sans
`entite:manage` ne reçoit que sa propre entité.

Les fichiers sont stockés sur disque (`backend/uploads/`) : les logos sont
servis en statique (`/uploads/logos`), les **PDF NNO restent privés** (route protégée).

## Moteur de notifications

Un planificateur interne (au démarrage puis par défaut 1×/jour, configurable via
`NOTIF_INTERVAL_MS`) scanne les rapports au statut **brouillon** et génère des rappels
in-app aux jalons **J-30 / J-25 / J-15** avant `date_limite`, à destination du référent (auteur
du rapport) et du point focal. La cloche 🔔 de la sidebar affiche un **badge statique** (indicateur
de présence de rappels) ; l'ouverture du panneau de notifications et la redirection vers la page
concernée sont **prévues en Phase 2c** et non encore câblées. Le calcul est automatique, sans
bouton de déclenchement manuel.

- Idempotent : un jalon n'est émis qu'une fois (drapeaux `notif_jXX_envoyee` +
  contrainte unique `(suivi_id, destinataire_id, jalon)`).
- Endpoint d'administration conservé : `POST /api/notifications/run`.

## Variables d'environnement (backend)

| Variable | Rôle |
|----------|------|
| `PGHOST` / `PGPORT` / `PGUSER` / `PGPASSWORD` / `PGDATABASE` | Connexion PostgreSQL |
| `PORT` | Port de l'API (défaut 4000) |
| `JWT_SECRET` / `JWT_EXPIRES_IN` | Authentification JWT |
| `CORS_ORIGIN` | Origine frontend autorisée (défaut `http://localhost:5173`) |
| `NOTIF_INTERVAL_MS` | Périodicité du scan de notifications (défaut 24 h) |
| `NOTIF_RUN_ON_BOOT` | `false` pour désactiver le scan au démarrage |
