# CLAUDE.md

## 1. Projet

**AND** — registre déclaratif national du financement climatique (Autorité Nationale Désignée, Gabon).
Maîtrise d'ouvrage : AND. Tutelle technique / financement : **FAO — projet Readiness GCP/GAB/017/GCR**.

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
- `npm run i18n:verifier` — liste les textes de l'interface passés à `t()` sans traduction anglaise (lot D)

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
`index.ts` démarre Express (ESM, Express 5), monte quatorze routeurs sous `/api/*` (`auth`, `reference`, `projets`, `suivi`, `notifications`, `entites`, `admin`, `users`, `referentiels`, `nno`, `redd`, `exports`, `bilan`, `import`), sert les logos d'entités statiquement depuis `/uploads/logos`, et lance l'ordonnanceur de notifications.

L'authentification est **JWT sans état (Bearer)**. Deux middlewares de garde dans `middleware/auth.ts` protègent les routes : `requireRole(...roles)` et le plus fin `requirePermission(permission)`.

**Le RBAC est la colonne vertébrale.** `src/rbac.ts` est la **source unique de vérité** : il définit les rôles, l'union atomique `Permission`, et la matrice `RBAC` rôle→permissions. Les routes filtrent sur les **permissions**, pas sur les rôles, autant que possible.

> ⚠️ **Fragilité connue.** Cette matrice est **dupliquée manuellement** dans le frontend (`frontend/src/auth/types.ts`). Les deux doivent être maintenues en cohérence à la main. **Une permission ajoutée d'un seul côté est inerte.** Toute modification de la matrice doit être appliquée des deux côtés dans le même commit.

**Accès aux données** : SQL brut via un `Pool` `pg` partagé (`db.ts`), **toujours paramétré**. Le schéma (22 tables + vues) vit dans `backend/db/schema.sql`, pas dans des fichiers de migration ni un ORM. `seed.ts` est idempotent (il fait un `TRUNCATE ... RESTART IDENTITY CASCADE` au préalable) et contient les données de démonstration à valeurs fixes.

**Piège ESM/NodeNext** : les imports locaux doivent porter l'extension `.js` alors même que la source est en `.ts` (ex. `import { pool } from './db.js'`). `tsx` exécute directement le TS en développement.

### 3.2 Logique métier — machines à états (`src/workflow.ts`, `src/miseAJour.ts`, `src/semestre.ts`)

Référence : `docs/FEUILLE_DE_ROUTE_BIS.md` (Partie III). **Circuit unique** pour les projets et les mises à jour : auteur → validateurs de l'entité → DSO.

**Projet** (`statut_registre`) : `Brouillon` → *Soumis à l'entité* (`Brouillon` + `date_soumission`) → `Validé tech.` → `[En attente NNO]` → `Validé nat.` → `Actif`.
- `verifierTransitionProjet()` encode les règles : seul l'auteur soumet ; **personne ne valide sa propre saisie** ; le DSO ne déclare pas.
- **Raccourci DSO** (`raccourciDso()` dans `acces.ts`) : auteur validateur, ou entité d'un seul membre actif → `Validé tech.` directement, avec `sans_validation_entite = TRUE`.
- **NNO** : `nno_requise` si un bailleur `bailleurs.nno_requise` figure parmi les bailleurs (principal ou cofinanceur, `nnoRequisePourBailleurs` dans `miseAJour.ts`) ; la validation nationale reste en `En attente NNO` tant que `nno_validee` est faux.
- **Demande de NNO** (`routes/nno.ts`, lot C ; signature du DG : décision MOA du 6 décembre 2026) : `soumise` → `en_instruction` → `a_signer` → `signee` → `accordee` | `complement_demande` → `soumise` | renvoi du DG (motif) → `en_instruction` | `refusee`. L'entité (`nno:request`) dépose et complète ; le DSO (`nno:manage`) instruit, prépare la lettre, la soumet à la signature, puis **après la signature** téléverse la lettre scannée (`accorder`), qui valide la NNO du projet ; il peut refuser (motif) avant la signature. **Le DG seul signe** (`nno:sign`, validation d'un clic tracée) ou renvoie ; il lit tout (`nno:read`). Le motif d'un renvoi n'est pas montré à l'entité. **Dépôt direct** (`POST /api/projets/:id/nno`, DSO/Admin) réservé aux NNO **déjà obtenues** (`nno_origine` = `anterieure` ou `meme_perimetre`, motif obligatoire, refusé si une demande est en cours) ; tout nouveau projet passe par le circuit (`nno_origine` = `circuit`). Une demande ouverte par projet (index unique partiel) ; deux échéances : instruction (`nno_delai_instruction_jours`) et signature (`nno_delai_signature_jours`). La signature électronique qualifiée est reportée.

**Mise à jour** (`mises_a_jour.statut`) : `brouillon` → `en_attente_entite` → `en_attente_dso` → `validee`, ou `publiee` (champs libres seuls), ou `rejetee` (motif obligatoire, corrigeable).
- `CHAMPS_LIBRES` sont publiés immédiatement ; `CHAMPS_VALIDES` et `CHAMPS_MRV` passent par le circuit. Le registre garde l'ancienne valeur jusqu'à `appliquerMiseAJour()`, qui enregistre `valeurs_avant`.
- Règle NNO **non rétroactive** : exigée si la mise à jour AJOUTE un bailleur soumis à NNO, ou si le projet l'exigeait déjà et en garde un ; validation DSO refusée (409) tant qu'elle n'est pas accordée.
- Le champ `financements` d'une mise à jour est la **liste complète** des lignes, avec `decaissement_periode` par ligne (ajouté au cumul) ; `localisations` = `{ est_national, provinces: [{ localisation_id, part_pct }] }`.

**Arrêté semestriel** (`semestre.ts`) : au 30/06 et au 31/12, un instantané par projet `Actif` (`instantanes_semestriels`) avec son état `a_jour` / `a_actualiser` / `dormant`. Rattrapage au démarrage et à chaque passage du planificateur (verrou consultatif, `ON CONFLICT DO NOTHING`). Un projet dormant reste dans les KPI. Correction d'instantané : `instantane:correct` (admin), motif obligatoire ; montants corrigés par ligne de financement (totaux recalculés), provinces avec leurs parts.

### 3.3 Moteur de notifications (`src/notifications.ts`)
Dans une seule transaction : `synchroniserValidations` (demande `VALIDATION_REQUISE` à tous les validateurs de l'entité ou aux DSO ; marquée lue dès que la demande est traitée), `rappelerActualisations` (de J-30 à la date d'arrêté, projets sans mise à jour validée dans le semestre → validateurs, à défaut déclarants), `alerterDormants` (→ DSO), `alerterRetardsNno` (`NNO_EN_RETARD` → DSO). `synchroniserValidations` appelle aussi `synchroniserRetards` (lot F) : `RETARD` à qui doit agir au-delà du délai cible, `ESCALADE` au niveau supérieur (entité → DSO, DSO → DG, NNO → DG) au-delà du délai d'escalade ; paramètres `delai_*`, recalcul immédiat quand ils changent. `SQL_VALIDATIONS_ATTENDUES` couvre aussi les demandes de NNO (à instruire → DSO ; complément → membres de l'entité). **Idempotent** : `UNIQUE (destinataire_id, cle)`.

**E-mails** (lot F) : un déclencheur SQL met en file (`emails_sortants`) les notifications d'action et de retard uniquement ; `src/courriel.ts` les envoie via nodemailer si `SMTP_HOST` est défini, sinon les marque `non_envoye`. Une notification supprimée annule son e-mail en attente. Tout nouveau type de notification « action » doit être ajouté à `fn_email_notification` (schema.sql), à `ICONES` (NotificationBell) et aux modèles de `i18n/notifications.ts`.

La boucle de `index.ts` (1×/jour par défaut, `NOTIF_INTERVAL_MS` ; au démarrage sauf `NOTIF_RUN_ON_BOOT=false`) exécute d'abord `rattraperArretes()` puis le moteur. `POST /api/notifications/run` (`admin:system`) déclenche un passage manuel.

**Piège PostgreSQL** : ne pousser dans `params` que les paramètres effectivement référencés par la requête, et ne pas réutiliser un même `$n` à la fois comme valeur d'enum et dans une comparaison texte (« could not determine data type » / « types incohérents »).

### 3.4 Frontend
SPA React 19. `App.tsx` définit toutes les routes ; chaque route protégée est enveloppée dans `<ProtectedRoute permission=...>`. `auth/AuthContext` détient l'utilisateur connecté et expose `can(permission)`. `components/Layout.tsx` affiche la barre latérale (dont `NotificationBell`) et **grise (plutôt que masque) les entrées de navigation pour lesquelles l'utilisateur n'a pas la permission**. La file **« À traiter »** (`components/Taches.tsx`, contexte `tachesContexte.ts`) est ouverte depuis la barre latérale ou l'accueil : panneau latéral dont chaque point se déplie sur les dossiers concernés. Icônes vectorielles maison (`components/Icones.tsx`, pas d'emoji dans l'interface) ; styles du gabarit, de l'accueil et de la connexion dans `src/styles/`. **Thème commun** : `styles/theme.ts` (jetons `C` et fragments `ui` : cartes, tableaux, champs, boutons-pilules, onglets, bandeaux) — chaque page compose son objet `S` à partir de `ui` plutôt que de redéfinir couleurs et rayons. Chaque page s'ouvre par `<EnTetePage>` (bandeau sombre dégradé : pictogramme, titre, actions, lien de retour) dans un conteneur `.page`. Sans `dashboard:read` (Consultation), l'accueil redirige vers `/registre`.

**Interface bilingue FR / EN** (lot D, `src/i18n/`) : tout texte visible passe par `t('texte français', { variables })` ; le français est la clé, `i18n/en.ts` porte la traduction (absente → le français s'affiche). Les **données** (noms, secteurs, provinces, commentaires) ne sont pas traduites ; les **codes système** stockés en français (statuts, types d'action, catégories) sont traduits à l'affichage seulement (`t(valeur)`), jamais dans ce qui est envoyé à l'API. Messages du serveur traduits dans l'intercepteur axios ; notifications traduites à l'affichage (`i18n/notifications.ts`, modèles à aligner sur le backend). La lettre NNO reste en français (`tFr`). **Tout nouveau texte d'interface doit passer par `t()` et être ajouté à `en.ts`** ; `npm run i18n:verifier` le contrôle.

Les pages sous `src/pages/` (Dashboard, Registre, FicheProjet, DeclarerProjet, Suivi, SuiviDetail, Entites, Admin, Login) dialoguent avec l'API via de fins clients axios dans `src/api/`. Le tableau de bord est un composant adaptatif unique réagissant à une barre de filtres (dont le **semestre** : valeurs figées des instantanés pour un semestre clos) ; les graphiques utilisent `react-chartjs-2`.

> ⚠️ **Le grisage n'est pas un contrôle d'accès.** Masquer ou griser un élément d'interface est du confort utilisateur. **Le contrôle réel est et reste côté serveur, à chaque requête.** Ne jamais s'appuyer sur le frontend pour interdire une action.

---

## 4. Points métier non déductibles du code

- **7 rôles** : `admin`, `dg`, `dso`, `declarant`, `validateur`, `bailleur`, `consultation`. Les anciens rôles `point_focal`, `referent` et `charge_suivi` n'existent plus : « point focal » et « référent projet » sont désormais des **qualités** (`utilisateurs.qualite`) d'un compte déclarant ou validateur, sans effet sur les droits.
- **Le DSO ne déclare pas de projet** et ne modifie pas les données d'un projet hors circuit (sauf dates).
- **Règle générale : où le `README.md` et le code divergent, le code fait foi.** README et manuel ont été réalignés sur la Feuille de route BIS (lot 1, décembre 2026).
- **`code_projet` est saisi à la création** (unique, requis, présent dès le brouillon). La validation nationale ne génère aucun identifiant.
- **NNO** (décisions MOA du 5 décembre 2026, lot C ; **signature par le DG** depuis le 6 décembre 2026, voir §3.2) : l'entité **demande** la NNO, le DSO l'instruit, le DG la signe, puis le DSO **téléverse la lettre signée** (modèle imprimable pré-rempli, sans dépendance) ; les membres de l'entité ne téléversent plus la lettre mais peuvent l'ouvrir. Liste des bailleurs à NNO paramétrable (`bailleurs.nno_requise`, non rétroactive). Le **registre affiche une icône d'état** (requise / fournie / validée) à tous les profils qui le lisent. Le PDF et ses métadonnées (dates, auteurs) ne sont jamais servis statiquement ni hors entité / DSO / admin / DG (`masquerNnoInterne` dans `acces.ts`).
- **REDD+** (lot C) : 4 éléments (`redd_elements`, statut cohérent avec le %), saisis par DSO / Admin (`redd:manage`), lus par le tableau de bord (`/api/redd`). **Paiements aux résultats non traités pour le moment** (décision MOA du 5 décembre 2026) : `redd_paiements` et ses routes existent sans écran ni données de démonstration.
- **USD, seule devise de la plateforme** (décision MOA du 5 décembre 2026) : saisie, stockage, affichage et exports en USD. La devise d'affichage multiple (XAF / EUR) a été retirée pour ne pas complexifier la plateforme.
- **Libellés** (décision MOA du 5 décembre 2026) : « **AND** » (Autorité Nationale Désignée) remplace « AGADEV » dans tout texte visible ; « **GCF** » remplace « FVC » et « FVC/GCF » (code du bailleur : `GCF`). Les noms techniques ont été renommés le même jour : base `and_registre`, `statut_membre_and`, `est_gcf`, clés `and_*` du navigateur (seul le dossier `agadev-dashboard` est inchangé).
- **Cofinancement et multi-provinces** (lot B) : `projet_financements` (une ligne par bailleur, un seul principal) et `projet_localisations` (parts en %, total 100 %, ou `projets.est_national`). **`projets.bailleur_id`, `localisation_id` et `montant_*` sont des valeurs calculées** (`ecrireFinancements` / `ecrireLocalisations` dans `financement.ts`, même transaction) : ne jamais les écrire directement. Les instantanés figent `financements` / `localisations` en JSONB.
- **Semestres, pas trimestres** : les arrêtés sont au 30/06 et au 31/12 ; la table `suivi_trimestriel` et le type `trimestre_periode` ont été supprimés. Libellé S1/S2 en français, **H1/H2 en anglais** : toujours passer par `libSemestre()` (`frontend/src/lib/format.ts`, `backend/src/exports/libelles.ts`).
- **Exports** (lot E, décisions MOA du 6 décembre 2026) : **Admin, DG, DSO et membres d'entité** (`registre:export`) ; pas le Bailleur ni la Consultation. Générés **côté serveur** (`src/exports/`, `POST /api/exports`) avec réapplication du périmètre RBAC : un membre n'exporte que les projets de **son** entité (jamais la lecture sectorielle, `perimetreExport`) et le bilan de son entité, jamais la liste des entités. **Journal d'audit exportable par l'Administrateur seul** (`audit:export`). Tout export est **journalisé** (`EXPORT`, y compris l'impression PDF). Bouton unique `BoutonExporter` dans l'en-tête de chaque page, qui reprend les filtres affichés. Un nouvel écran de liste doit l'intégrer (jeu de données dans `exports/jeux.ts`).
- **Bilan semestriel** (lot E) : `/bilan`, `bilan:read` (Admin, DG, DSO : toutes entités ou une entité choisie) et `bilan:read:own` (membres d'entité : leur entité seulement, imposée côté serveur par `entiteDuBilan`), calculé sur les instantanés d'un arrêté et comparé au précédent ; PDF par impression du navigateur, export Excel.
- **QR code des lettres de NNO** (lot F, décision MOA du 6 décembre 2026) : `demandes_nno.code_verification` (32 hex aléatoires) imprimé en QR sur la lettre ; page **publique** `/verifier/:code` et `GET /api/verification/nno/:code` (sans authentification, plafonnée) au contenu volontairement réduit (authenticité, statut, n°, date et signataire, projet, entité — jamais montant, pièce ni PDF). Ne pas y ajouter de donnée sans décision MOA. Le code n'est transmis qu'au DSO, à l'Admin et au DG.
- **Import Excel** (lot E, `projet:import`) : déclarant / validateur → brouillons non soumis de **son** entité ; Administrateur → **reprise initiale** en « Actif », toutes entités, **motif obligatoire**. Analyse à blanc puis exécution qui refait l'analyse, en une transaction (tout ou rien) ; `.xlsx` en mémoire, 2 Mo, 500 projets. Toutes les erreurs d'un projet sont signalées en une analyse (`incoherencesProjet`, `incoherences*` de `financement.ts`) ; la saisie à l'écran garde la première (`controler*`).
- Comptes de démonstration : mot de passe partagé `And2026!` (ex. `admin@and.ga`, `dso@and.ga`, `declarant@environnement.ga`, `pointfocal@environnement.ga`).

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
- [x] **README obsolète** — réaligné sur le modèle BIS (lot 1, décembre 2026). `MANUEL_UTILISATION.docx` (non versionné) reste à régénérer depuis le `.md`.
- [ ] **2FA absente** sur les profils à privilèges.
- [ ] **Chiffrement au repos** à confirmer côté hébergement.
- [ ] **Vérification publique des NNO** (`/api/verification`, lot F) : plafond de requêtes en mémoire (perdu au redémarrage, non partagé entre instances) ; prévoir une limitation côté Nginx en production.
- [ ] **E-mails** : SMTP de production, SPF/DKIM du domaine expéditeur, et purge de `emails_sortants` (contient des adresses) à définir.
- [ ] **Journalisation d'audit** à compléter (§5.5) : transitions de workflow, corrections, exports et imports sont journalisés et le journal est exportable (lot E) ; restent les connexions échouées, l'adresse IP et l'immuabilité (append-only) du journal.

---

## 7. Contraintes du contexte gabonais

- **Coupures électriques fréquentes** : reprise automatique après incident, aucun état critique en mémoire non persisté. Onduleur (UPS) côté serveur.
- **Connectivité intermittente, bande passante limitée** : le registre et les tableaux de bord doivent rester utilisables sur connexion dégradée. Pagination des listes, images compressées, chargement différé des graphiques.
- **Sauvegardes 3-2-1** : 3 copies, 2 supports, 1 hors site. **Restauration testée**, pas seulement configurée.
- **Redondance N+1** sur les composants critiques.
- **Souveraineté** : documenter la localisation des données — un bailleur peut légitimement le demander. Domaine institutionnel en **`.ga`** (migration à instruire auprès de l'**ANINF** le cas échéant).
- **Comptabilité** : référentiel **OHADA / SYSCOHADA**. Montants de la plateforme en **USD** (décision MOA du 5 décembre 2026).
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