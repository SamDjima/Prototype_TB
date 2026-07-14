# CLAUDE.md

## 1. Projet

**AGADEV** — registre déclaratif national du financement climatique (Autorité Nationale Désignée, Gabon).
Maîtrise d'ouvrage : AGADEV. Tutelle technique / financement : **FAO — projet Readiness GCP/GAB/017/GCR**.

Monorepo en deux parties : une API REST **Express/PostgreSQL** (`backend/`) et une SPA **React/Vite** (`frontend/`).
Il n'y a **pas de `package.json` racine** — traiter `backend/` et `frontend/` comme deux paquets npm indépendants, chacun avec son propre `node_modules`.

**Langue** : l'interface, les commentaires, les messages de commit et le vocabulaire métier sont en **français**. S'y conformer. Les noms de variables et de fonctions restent en anglais (convention technique).

**Implication de fond** : ce projet traite des données institutionnelles publiques et des données de bénéficiaires, pour le compte d'un bailleur international. **Il sera audité.** Toute décision technique doit pouvoir être justifiée devant un auditeur ou un bailleur.

---

## 2. Commandes

À lancer depuis `backend/` ou `frontend/`, **jamais depuis la racine**.

### Backend (`backend/`)
- `npm run dev` — API avec rechargement à chaud (tsx watch), http://localhost:4000
- `npm run build` — `tsc` → `dist/` ; `npm start` exécute le build compilé
- `npm run db:reset` — reconstruction complète de la base : `db:create` → `migrate` (applique `db/schema.sql`) → `seed`. **À relancer après toute modification de `db/schema.sql` ou de `src/seed.ts`.**
- Les étapes existent aussi séparément : `npm run db:create` / `migrate` / `seed`
- Prérequis : **PostgreSQL 16** local en fonctionnement et un `.env` (copier `.env.example`). `PGPASSWORD` et `JWT_SECRET` sont obligatoires — `config.ts` lève une exception si une variable requise manque.

### Frontend (`frontend/`)
- `npm run dev` — serveur Vite, http://localhost:5173 (**doit rester sur 5173** : c'est l'origine CORS autorisée par l'API)
- `npm run build` — `tsc -b && vite build`
- `npm run lint` — ESLint (flat config, `typescript-eslint`)

### Tests
**Aucun test runner automatisé n'est câblé** dans l'un ou l'autre des paquets. La vérification se fait manuellement, en pilotant l'application avec Playwright (navigateurs en cache sous `~/AppData/Local/ms-playwright`). Les deux serveurs doivent tourner.

> ⚠️ **Dette identifiée.** L'absence de tests automatisés est un point qu'un audit relèvera. Voir §6.

### Environnement
Environnement de développement principal : **Windows + PowerShell**.
- Les extraits du `README.md` utilisent bash (`cp`) — sous PowerShell, utiliser `Copy-Item`.
- Dans les scripts PowerShell, `$pid` et `$host` sont des **variables automatiques réservées** — utiliser d'autres noms (ex. `$projId`) pour éviter des ruptures silencieuses.

---

## 3. Architecture

### 3.1 Backend — chemin d'une requête
`index.ts` démarre Express (ESM, Express 5), monte neuf routeurs sous `/api/*` (`auth`, `reference`, `projets`, `suivi`, `notifications`, `entites`, `admin`, `users`, `referentiels`), sert les logos d'entités statiquement depuis `/uploads/logos`, et lance l'ordonnanceur de notifications.

L'authentification est **JWT sans état (Bearer)**. Deux middlewares de garde dans `middleware/auth.ts` protègent les routes : `requireRole(...roles)` et le plus fin `requirePermission(permission)`.

**Le RBAC est la colonne vertébrale.** `src/rbac.ts` est la **source unique de vérité** : il définit les rôles, l'union atomique `Permission`, et la matrice `RBAC` rôle→permissions. Les routes filtrent sur les **permissions**, pas sur les rôles, autant que possible.

> ⚠️ **Fragilité connue.** Cette matrice est **dupliquée manuellement** dans le frontend (`frontend/src/auth/types.ts`). Les deux doivent être maintenues en cohérence à la main. **Une permission ajoutée d'un seul côté est inerte.** Toute modification de la matrice doit être appliquée des deux côtés dans le même commit.

**Accès aux données** : SQL brut via un `Pool` `pg` partagé (`db.ts`), **toujours paramétré**. Le schéma (13 tables + vues) vit dans `backend/db/schema.sql`, pas dans des fichiers de migration ni un ORM. `seed.ts` est idempotent (il fait un `TRUNCATE ... RESTART IDENTITY CASCADE` au préalable) et contient les données de démonstration à valeurs fixes.

**Piège ESM/NodeNext** : les imports locaux doivent porter l'extension `.js` alors même que la source est en `.ts` (ex. `import { pool } from './db.js'`). `tsx` exécute directement le TS en développement.

### 3.2 Logique métier — deux machines à états (`src/workflow.ts`)

**Workflow 1 — déclaration de projet** (`statut_registre`)
`Brouillon → Validé tech. → [En attente NNO] → Validé nat. → Actif`

Règle pivot — la **NNO** : si le code bailleur est `FVC`/`GCF`, la validation nationale (DSO) est **bloquée en `En attente NNO`** tant qu'une lettre de non-objection (PDF) n'est pas attachée **et** validée. `verifierTransition()` encode cette règle. `rejeter` renvoie à `Brouillon` depuis n'importe quel état intermédiaire.

**Workflow 2 — suivi trimestriel** (`statut_suivi`, 6 états)
`brouillon → soumis_point_focal → soumis_dso → valide_dso → archive`, plus `rejete`.

- `archive` est **immuable**.
- La cible de soumission dépend du rôle de l'auteur via `getNextStatus(role)` : un `referent` passe par le point focal (`soumis_point_focal`) ; `point_focal` / `dso` / `admin` vont directement en `soumis_dso`.

`calculerFenetreSuivi()` dérive les `date_ouverture` / `date_limite` de chaque rapport (fin de trimestre, ouverture = limite − 30 jours), ce qui pilote les notifications.

### 3.3 Moteur de notifications
`notifications.ts` balaie les rapports de suivi encore en `brouillon` à l'approche de leur échéance et émet des rappels in-app aux jalons **J-30 / J-25 / J-15**. Il est **idempotent** (drapeaux par jalon + contrainte d'unicité sur `(suivi_id, destinataire_id, jalon)`).

Une boucle `setInterval` auto-reprogrammée dans `index.ts` l'exécute (par défaut une fois par jour, `NOTIF_INTERVAL_MS` ; un balayage au démarrage sauf si `NOTIF_RUN_ON_BOOT=false`), avec garde-fou contre les chevauchements. `POST /api/notifications/run` déclenche un balayage manuel.

### 3.4 Frontend
SPA React 19. `App.tsx` définit toutes les routes ; chaque route protégée est enveloppée dans `<ProtectedRoute permission=...>`. `auth/AuthContext` détient l'utilisateur connecté et expose `can(permission)`. `components/Layout.tsx` affiche la barre latérale et **grise (plutôt que masque) les entrées de navigation pour lesquelles l'utilisateur n'a pas la permission**.

Les pages sous `src/pages/` (Dashboard, Registre, FicheProjet, Declarer, Suivi, Entites, Admin, Login) dialoguent avec l'API via de fins clients axios dans `src/api/`. Les tableaux de bord sont un composant adaptatif unique réagissant à une barre de filtres cumulative ; les graphiques utilisent `react-chartjs-2`.

> ⚠️ **Le grisage n'est pas un contrôle d'accès.** Masquer ou griser un élément d'interface est du confort utilisateur. **Le contrôle réel est et reste côté serveur, à chaque requête.** Ne jamais s'appuyer sur le frontend pour interdire une action.

---

## 4. Points métier non déductibles du code

- **6 rôles, pas 7** : `admin`, `dg`, `dso`, `point_focal`, `referent`, `bailleur`. L'ancien rôle `charge_suivi` a été supprimé — c'est désormais le **référent** qui initie le suivi.
- **Règle générale : où le `README.md` et le code divergent, le code fait foi.** (Le README a été resynchronisé en juillet 2026 sur les rôles, l'assistant de déclaration — désormais 3 étapes : Identification → Financement → Résumé — et le `code_projet` ; mais rester vigilant sur d'autres détails éventuellement en retard.)
- **`code_projet` est saisi à la création** (unique, requis, présent dès le brouillon). La validation nationale ne génère plus aucun identifiant — la description « ID national `GAB-CLIM-AAAA-NNN` attribué par le DSO » est **obsolète**.
- **Les PDF de NNO sont privés.** Les logos sont servis statiquement ; les lettres de non-objection **ne le sont jamais** — elles sont derrière une route protégée par permission (`nno:manage`) et **ne doivent pas apparaître dans le registre public**.
- Comptes de démonstration : mot de passe partagé `Agadev2026!` (ex. `admin@agadev.ga`, `dso@agadev.ga`, `referent@fao.org`).

> 🔴 **À traiter avant toute mise en production.** Un mot de passe de démonstration en clair dans un fichier commité est une non-conformité qu'un audit relèvera immédiatement. Voir §6.

Voir `README.md` pour l'inventaire exhaustif des tables, endpoints et fonctionnalités, ainsi que la référence des variables d'environnement.

---

## 5. Règles de sécurité — applicables dès maintenant, pas au « check final »

La sécurité n'est pas une étape de fin de projet. Ces règles s'appliquent à chaque ligne écrite.

### 5.1 Authentification et sessions
- **Ne jamais réimplémenter le login à la main.** Le hachage des mots de passe, la réinitialisation et la gestion de session ne sont pas notre code métier.
- JWT actuel : vérifier que `JWT_SECRET` est **fort et unique par environnement**, que les tokens ont une **durée de vie courte**, et prévoir un mécanisme de **révocation** (le JWT sans état ne permet pas de déconnecter un compte compromis — angle mort à documenter ou à corriger).
- **2FA obligatoire** pour les profils à privilèges (`admin`, `dso`, `dg`) avant mise en production.
- Politique de mot de passe : longueur minimale, blocage des mots de passe compromis, **aucun mot de passe partagé entre comptes**.

### 5.2 Autorisation
- **RBAC vérifié côté serveur à chaque requête**, sur la permission et non sur le rôle.
- **Principe du moindre privilège** : par défaut aucun accès ; on ouvre explicitement.
- Toute modification de la matrice RBAC est répercutée **dans le même commit** côté backend (`src/rbac.ts`) et frontend (`src/auth/types.ts`).

### 5.3 Secrets
- **Aucune clé API, token, mot de passe ou chaîne de connexion dans le code**, ni dans le frontend, ni dans un fichier commité.
- Tout secret vit côté serveur, en **variables d'environnement**. `.env` est dans `.gitignore`. `.env.example` documente les variables **sans valeurs réelles**.
- **Rotation des secrets** à chaque départ d'un intervenant du projet.
- Les comptes de démonstration doivent être **désactivés ou supprimés** en production, et leurs mots de passe **jamais réutilisés**.

### 5.4 Chiffrement
- **En transit** : HTTPS partout, TLS 1.2 minimum (1.3 recommandé), HSTS activé. Aucune page en HTTP, y compris en préproduction.
- **Au repos** : chiffrement de la base PostgreSQL et des sauvegardes (**AES-256**). Les données personnelles et les **PDF de NNO** ne doivent jamais être stockés en clair sur disque.
- Les fichiers téléversés (logos, NNO) sont stockés **hors de la racine web**, avec accès médié par l'application.

### 5.5 Journalisation et traçabilité
- **Journaliser tout accès et toute modification** portant sur des données sensibles : qui, quoi, quand, depuis quelle IP.
- Journaliser en particulier : connexions **réussies et échouées**, changements de droits, **transitions de workflow** (validation technique, validation nationale, validation NNO, rejet, archivage), exports, suppressions.
- Journaux **immuables** (append-only), horodatés, conservés **12 mois minimum**.
- **Ne jamais journaliser** de mot de passe, de token JWT, ni de donnée personnelle en clair.
- Prévoir une **piste d'audit exportable** — c'est la première chose que demandera un bailleur.

### 5.6 Entrées et données
- **Valider et assainir toute donnée entrante côté serveur**, avec un schéma explicite (Zod ou équivalent). La validation frontend est du confort, pas une garantie.
- **Requêtes paramétrées uniquement.** Jamais de concaténation SQL. (Déjà la règle en place — la maintenir sans exception.)
- Échapper systématiquement les sorties (XSS).
- **Protection CSRF** sur toute requête modifiant l'état.
- **Limitation de débit (rate limiting)** sur `/api/auth/*` et les endpoints publics.
- Téléversements : contrôler le **type MIME réel** (pas l'extension), une taille maximale, et l'analyse antivirale si possible. Particulièrement critique pour les PDF de NNO.

### 5.7 Dépendances et configuration
- `npm audit` avant chaque mise en production, dans **les deux paquets**.
- Versions verrouillées (`package-lock.json` commité).
- Pas de nouvelle dépendance sans nécessité démontrée.
- En production : en-têtes `Content-Security-Policy`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`. Pas de stack trace exposée. Retirer les en-têtes révélant la version du serveur.

### 5.8 Référentiels applicables
Le projet doit pouvoir démontrer sa conformité à : **OWASP Top 10**, **OWASP ASVS niveau 2**, **ISO/IEC 27001**, **NIST CSF**, **CIS Benchmarks**, **RGPD** (bonne pratique de référence).

---

## 6. Dette et points à traiter avant production

Liste vivante. À tenir à jour.

- [ ] **Aucun test automatisé.** Câbler au minimum une couverture sur les deux machines à états (`workflow.ts`) et sur la matrice RBAC — ce sont les deux zones où une régression est invisible et coûteuse.
- [ ] **Mots de passe de démonstration en clair** dans `CLAUDE.md` et `seed.ts`. Désactiver les comptes de démo en production.
- [ ] **JWT sans révocation.** Documenter le risque ou implémenter une liste de révocation / des tokens courts + refresh.
- [ ] **Matrice RBAC dupliquée à la main** entre backend et frontend. Envisager une génération automatique ou un test de cohérence.
- [ ] **README obsolète** (7 rôles, assistant 4 étapes, ID national). À réaligner sur le code.
- [ ] **2FA absente** sur les profils à privilèges.
- [ ] **Chiffrement au repos** à confirmer côté hébergement.
- [ ] **Journalisation d'audit** à implémenter (§5.5).

---

## 7. Contraintes du contexte gabonais

- **Coupures électriques fréquentes** : reprise automatique après incident, aucun état critique en mémoire non persisté. Onduleur (UPS) côté serveur.
- **Connectivité intermittente, bande passante limitée** : le registre et les tableaux de bord doivent rester utilisables sur connexion dégradée. Pagination des listes, images compressées, chargement différé des graphiques.
- **Sauvegardes 3-2-1** : 3 copies, 2 supports, 1 hors site. **Restauration testée**, pas seulement configurée.
- **Redondance N+1** sur les composants critiques.
- **Souveraineté** : documenter la localisation des données — un bailleur peut légitimement le demander. Domaine institutionnel en **`.ga`** (migration à instruire auprès de l'**ANINF** le cas échéant).
- **Comptabilité** : référentiel **OHADA / SYSCOHADA**. Montants en **FCFA (XAF)** — pas de décimale.
- **Accessibilité** : viser **WCAG 2.1 niveau AA**. Obligation de fait pour un service public, exigence courante des bailleurs.
- **Mobile-first** : l'accès mobile est majoritaire au Gabon.

---

## 8. Comportement attendu de Claude sur ce projet

- **En cas de doute sur un choix de sécurité ou d'architecture : poser la question plutôt que de deviner.**
- Signaler proactivement tout écart aux règles du §5, y compris dans le code existant.
- **Ne jamais introduire de secret en clair**, même « temporairement pour tester ».
- **Ne jamais désactiver un contrôle de sécurité pour faire passer un test.**
- Ne jamais modifier la matrice RBAC d'un seul côté.
- Si une consigne de ce fichier entre en conflit avec une demande ponctuelle, **le signaler explicitement avant d'exécuter**.

---

##
- **Animations** : utiliser Motion (`motion.dev`). Respecter
  `prefers-reduced-motion` (exigence WCAG). Pas d'animation
  bloquante ni de contenu qui ne s'affiche qu'après animation.