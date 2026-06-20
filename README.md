# AGADEV — Registre national déclaratif des financements climatiques

Système national de suivi du financement climatique pour l'AGADEV (Autorité Nationale Désignée, Gabon).

**Phase 2a** — Initialisation React/Vite, schéma PostgreSQL (9 tables), seeder de démonstration, authentification RBAC (7 profils).

## Architecture

```
agadev-dashboard/
├── backend/                  API REST — Express + TypeScript + PostgreSQL (pg) + JWT
│   ├── db/schema.sql         Schéma des 9 tables (types, contraintes, index, vues)
│   └── src/
│       ├── config.ts         Configuration via variables d'environnement
│       ├── db.ts             Pool de connexions PostgreSQL
│       ├── rbac.ts           Matrice des 7 rôles et de leurs permissions
│       ├── middleware/auth.ts  JWT + gardes (requireRole / requirePermission)
│       ├── routes/           auth (login/me), projets (registre + KPI)
│       ├── db-create.ts      Création de la base
│       ├── migrate.ts        Exécution du schéma
│       └── seed.ts           Données de démonstration
├── frontend/                 SPA — React + Vite + TypeScript (auth, dashboard)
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

## Les 9 tables

`secteurs` · `bailleurs` · `localisation` (9 provinces) · `institutions` ·
`utilisateurs` · `projets` · `suivi_trimestriel` · `indicateurs_mrv` · `historique`

## Les 7 profils RBAC

| Rôle | Périmètre |
|------|-----------|
| `admin` | Super Admin — accès complet |
| `dg` | Directeur Général — lecture globale |
| `dso` | DSO/Cellule AGADEV — validation nationale, ID unique |
| `minist` | Point focal — enregistrement + validation technique |
| `referent` | Référent projet — enregistrement institution + déclaration |
| `suivi` | Chargé de suivi — saisie trimestrielle |
| `bailleur` | Bailleur — lecture seule de ses projets |

### Comptes de démonstration

Mot de passe commun : `Agadev2026!`

`admin@agadev.ga` · `dg@agadev.ga` · `dso@agadev.ga` · `pointfocal@environnement.ga` ·
`referent@fao.org` · `suivi@agriculture.ga` · `bailleur@gcfund.org`

## Workflows

1. **Déclaration projet** : Brouillon → Validé tech. → Validé nat. → Actif
2. **Suivi trimestriel** : Saisie → Validé tech. → Validé DSO → Archivé
   (notifications automatiques J-30 / J-25 / J-15)
