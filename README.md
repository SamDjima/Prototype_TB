# AGADEV — Registre national déclaratif des financements climatiques

Système national de suivi du financement climatique pour l'AGADEV (Autorité Nationale Désignée, Gabon).

Application web complète : registre des projets et financements climatiques, deux workflows
de validation, suivi trimestriel avec indicateurs MRV, moteur de notifications, gestion des
entités, module d'administration et tableau de bord avec visualisations.

## Stack

- **Backend** : Node.js · Express 5 · TypeScript (ESM) · PostgreSQL 16 (pg) · JWT · Zod · multer
- **Frontend** : React 19 · Vite · TypeScript · React Router · axios · Chart.js (react-chartjs-2)

## Architecture

```
agadev-dashboard/
├── backend/                  API REST — Express + TypeScript + PostgreSQL (pg) + JWT
│   ├── db/schema.sql         Schéma des 13 tables (types, contraintes, index, vues)
│   └── src/
│       ├── config.ts         Configuration via variables d'environnement
│       ├── db.ts             Pool de connexions PostgreSQL
│       ├── rbac.ts           Matrice des 7 rôles et de leurs permissions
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
│       ├── components/       Layout, NotificationBell, WorkflowSteps, ProtectedRoute
│       └── pages/            Dashboard · Registre · Déclarer · Suivi · Entités · Administration · Login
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
(ID national ↔ code partenaire)

Vues : `v_kpi_global`, `v_portefeuille_bailleur`, `v_admin_stats`, `v_projets_sans_suivi`.

## Les 7 profils RBAC

| Rôle | Périmètre |
|------|-----------|
| `admin` | Super Admin — accès complet (dont module Administration) |
| `dg` | Directeur Général — lecture globale |
| `dso` | DSO/Cellule AGADEV — validation nationale, NNO, correspondances, validation des entités |
| `minist` | Point focal — enregistrement entité + déclaration + validation technique |
| `referent` | Référent projet — enregistrement entité + déclaration |
| `suivi` | Chargé de suivi — saisie trimestrielle |
| `bailleur` | Bailleur — lecture seule de ses projets |

Les permissions sont définies dans `backend/src/rbac.ts` (source de vérité) et reflétées côté
frontend dans `frontend/src/auth/types.ts`.

### Comptes de démonstration

Mot de passe commun : `Agadev2026!`

`admin@agadev.ga` · `dg@agadev.ga` · `dso@agadev.ga` · `pointfocal@environnement.ga` ·
`referent@fao.org` · `suivi@agriculture.ga` · `bailleur@gcfund.org`

## Workflows

1. **Déclaration projet** : Brouillon → Validé tech. → *[En attente NNO]* → Validé nat. → Actif
   - Le porteur saisit programme, code partenaire, partenaire d'exécution, bailleur principal,
     et les rôles d'entités (qui exécute / supervise / reçoit les fonds / porte les risques).
   - À la validation nationale (DSO) : si le bailleur est **GCF/FVC**, une **lettre de
     non-objection (NNO)** est requise ; sans elle, le projet est bloqué en **« En attente NNO »**.
     Sinon, attribution de l'**ID national** (`GAB-CLIM-AAAA-NNN`) + création de la correspondance
     de codes.
2. **Suivi trimestriel** : Saisie → Validé tech. → Validé DSO → Archivé (immuable)
   avec indicateurs MRV et notifications automatiques J-30 / J-25 / J-15.

## Registre

Trois vues : **Projets** (registre enrichi : bailleur principal, partenaire, programme, code
partenaire, icône NNO), **Membres permanents AGADEV/AND** et **Entités accréditées**.
Les champs internes (PDF NNO, date de délivrance) ne sont **jamais** exposés dans le registre
public (réservés aux profils `nno:manage`).

## Module Administration

Réservé aux profils habilités (`admin`, et `dso` pour le tableau de bord) :

- **Tableau de bord** : statistiques système (`v_admin_stats`), alertes de saisie manquante
  (`v_projets_sans_suivi`), journal d'audit.
- **Utilisateurs** : CRUD comptes, attribution de rôle, activation/désactivation,
  réinitialisation de mot de passe, historique de connexion.
- **Référentiels** : CRUD bailleurs / secteurs / programmes / partenaires d'exécution
  (ordre d'affichage, activation) ; provinces en lecture seule.
- **Registre & NNO** : édition (Super Admin) et suppression tracée de projets, upload/validation
  des lettres NNO (PDF, usage interne), gestion des correspondances de codes.

## Tableau de bord

KPI (montants mobilisé/approuvé/décaissé, projets actifs/FVC/REDD+) + 5 graphiques Chart.js :
financement par année, répartition par secteur, par bailleur, par type d'action, projets par
province (`GET /api/projets/graphiques`).

## Gestion des entités & upload

Les entités (ministères, agences d'exécution, ONG, secteur privé…) se déclarent avec catégorie,
référent technique, point focal et logo. Le DSO valide les statuts **« membre permanent AGADEV/AND »**
et **« accréditée »**. Les fichiers sont stockés sur disque (`backend/uploads/`) : les logos sont
servis en statique (`/uploads/logos`), les **PDF NNO restent privés** (route protégée).

## Moteur de notifications

Un planificateur interne (par défaut 1×/jour, configurable via `NOTIF_INTERVAL_MS`)
scanne les rapports au statut **Saisie** et génère des rappels in-app aux jalons
**J-30 / J-25 / J-15** avant `date_limite`, à destination du chargé de suivi et du
référent. Les rappels apparaissent dans la cloche 🔔 de l'en-tête.

- Idempotent : un jalon n'est émis qu'une fois (drapeaux `notif_jXX_envoyee` +
  contrainte unique `(suivi_id, destinataire_id, jalon)`).
- Déclenchement manuel (admin) : `POST /api/notifications/run` ou le bouton
  « Lancer le scan » de la cloche.

## Variables d'environnement (backend)

| Variable | Rôle |
|----------|------|
| `PGHOST` / `PGPORT` / `PGUSER` / `PGPASSWORD` / `PGDATABASE` | Connexion PostgreSQL |
| `PORT` | Port de l'API (défaut 4000) |
| `JWT_SECRET` / `JWT_EXPIRES_IN` | Authentification JWT |
| `CORS_ORIGIN` | Origine frontend autorisée (défaut `http://localhost:5173`) |
| `NOTIF_INTERVAL_MS` | Périodicité du scan de notifications (défaut 24 h) |
| `NOTIF_RUN_ON_BOOT` | `false` pour désactiver le scan au démarrage |
