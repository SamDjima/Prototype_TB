# Feuille de route BIS — Tableau de bord de suivi du financement climatique (AND)

> **Statut** : version BIS, **révision du 7 décembre 2026**. Document de référence du prototype.
> Elle intègre les arbitrages du 3 décembre 2026 (moins de profils, circuit de validation unique, suivi libre au fil de l'eau, bilan semestriel automatique) et toutes les décisions de la maîtrise d'ouvrage prises du 4 au 7 décembre 2026 (§16).
> **État** : les lots A à F sont réalisés, validés et publiés le 7 décembre 2026 sur l'environnement de test (https://tb.eclat-laverie.com).
> La Feuille de route initiale est conservée telle quelle ; les deux versions s'appliquent séparément.
> **Rappel** : il s'agit d'un prototype de démonstration aligné sur les TDR, pas d'un système de production.

---

## 0. Instructions pour l'implémentation (Claude Code)

### Règles de travail
1. La branche `feat/feuille-de-route-bis` a été **fusionnée dans `main` le 7 décembre 2026**, avec l'accord de la maîtrise d'ouvrage. Toute nouvelle évolution part de `main`, sur une nouvelle branche ; aucune publication sans validation.
2. **Schéma d'abord** : finaliser toutes les évolutions de `backend/db/schema.sql`, puis propager **en une seule passe** à `seed.ts`, aux routes, au RBAC et au frontend.
3. C'est un prototype : on peut réécrire `schema.sql` et le seed puis relancer `npm run db:reset`, sans écrire de migrations incrémentales. La base de démonstration en ligne est réinitialisée à chaque publication.
4. Un commit par étape, avec un message clair, en français.
5. `backend/src/rbac.ts` reste la source de vérité des permissions, reflétée dans `frontend/src/auth/types.ts` dans le même commit.
6. Garder la stack actuelle (Express 5, TypeScript, PostgreSQL 16, React 19, Vite, Chart.js) ; pas de nouvelle dépendance sans nécessité démontrée.
7. Tout texte d'interface passe par `t()` et reçoit sa traduction anglaise.
8. À la fin de chaque lot : `npm run build` (backend et frontend), `npm run lint`, recette, mise à jour de `README.md`, du manuel et de `docs/PLAN_IMPLEMENTATION.md` (journal détaillé des lots).

### Périmètre
- **Réalisé** : tout le modèle cible (Parties I à IV) et les lots A à F (section 13).
- **Hors périmètre actuel** : hébergement de production, MRV paramétrable, portail public, interopérabilité, signature électronique qualifiée des NNO, double authentification, paiements REDD+ basés sur les résultats (section 15).

### Fichiers principalement concernés
- `backend/db/schema.sql` (23 tables et vues), `backend/src/seed.ts`
- `backend/src/rbac.ts`, `workflow.ts`, `miseAJour.ts`, `semestre.ts`, `financement.ts`, `notifications.ts`, `courriel.ts`, `acces.ts`
- `backend/src/routes/` (projets, suivi, nno, verification, exports, bilan, import, admin, referentiels…)
- `frontend/src/auth/types.ts`, `frontend/src/i18n/`, `frontend/src/components/`, `frontend/src/pages/`

---

## Partie I — Ce qui change

### 1. Version initiale et version BIS

| Dimension | Feuille de route initiale | Feuille de route BIS (au 7 décembre 2026) |
| --- | --- | --- |
| Profils | 6 profils : Super Admin, DG, DSO, Point focal, Référent, Bailleur | 7 profils : 3 métier (Déclarant, Validateur, DSO) et 4 transverses (DG AND, Bailleur, Consultation, Administrateur) |
| Point focal / Référent | Deux profils distincts ; le point focal valide les saisies du référent | Même rôle, un seul profil : Déclarant. La validation de l'entité passe au Validateur. « Point focal » et « référent » sont des qualités affichées |
| Circuits de validation | 3 circuits (A via référent, B direct point focal, C admin/DSO) | Un circuit unique : Déclarant → Validateur de l'entité → DSO ; raccourci vers le DSO si l'auteur est validateur ou si l'entité n'a qu'une personne |
| Rythme du suivi | Rapport trimestriel obligatoire (T1 à T4) | Mise à jour libre, à tout moment, avec date d'effet |
| Validation du suivi | Tout rapport est validé | Validation seulement des champs qui alimentent les KPI (montants, MRV, statut, bailleurs, classification) ; les autres champs sont publiés directement |
| Bilan | Archivage de chaque rapport trimestriel | Arrêté semestriel automatique (30/06, 31/12) : instantané figé des dernières valeurs validées ; bilan imprimable et exportable |
| Relances | J-30 / J-25 au référent, J-15 au point focal et au DSO | Rappel à J-30 avant l'arrêté, aux validateurs de l'entité, si aucune mise à jour validée dans le semestre ; relance à l'échéance de chaque étape puis escalade |
| Filtres et reporting | Par trimestre | Par semestre ; comparaison S1 / S2 ; projets dormants (2 semestres sans mise à jour validée) |
| Ministère sectoriel | Validation technique des projets de son entité | Valide seulement ses propres projets ; lecture sectorielle en option, sans validation |
| Consultation | Pas de profil dédié | Profil Consultation : registre en lecture seule |
| Financement et localisation | Un bailleur et une province par projet | Cofinancement : montants par bailleur, un bailleur principal ; plusieurs provinces avec une part (%) chacune, ou « National » |
| Devise | USD | USD, seule devise de la plateforme (saisie, stockage, affichage, exports) |
| NNO | Téléversement du PDF par le DSO | Circuit complet : demande de l'entité → instruction et lettre par le DSO → **signature du DG** → intégration par le DSO ; lettre vérifiable par **QR code** |
| Langue | Français | Interface bilingue français / anglais ; les données restent dans leur langue de saisie |
| Données existantes | Saisie manuelle | Import Excel contrôlé (entités et reprise initiale par l'Administrateur) |
| Diffusion | Export CSV | Exports Excel / CSV / PDF depuis chaque page, journalisés ; bilan semestriel ; e-mails d'action et de retard |

### 2. Principes inchangés
- Déclaratif dans la collecte, validé avant publication, permanent dans la mémoire, gouverné par des droits et un journal d'audit.
- Deux pipelines : amont (Idée · Concept note · En recherche) et actif (Approuvé · En cours · Clôturé).
- Code projet unique saisi dès la création ; pas d'identifiant national supplémentaire.
- NNO requise pour les projets financés par un bailleur soumis à NNO : le GCF par défaut, liste paramétrable par le DSO, non rétroactive.
- Le PDF de la NNO n'est jamais public : il s'ouvre seulement pour l'entité du projet, le DSO, le DG et l'Administrateur. Une icône d'état (requise / fournie / validée) est visible de tous au registre.
- Tous les montants sont exprimés en USD.
- Rien n'est supprimé en base : les anciennes données passent en archives (filtre « Archives »). Le journal d'audit n'est jamais purgé.

---

## Partie II — Architecture et indicateurs

### 3. Architecture
| Couche | Fonction | Technologie du prototype |
| --- | --- | --- |
| 1 — Collecte | Déclaration guidée en 3 étapes ; mises à jour libres ; brouillons enregistrés automatiquement ; import Excel | React 19 / Vite ; exceljs côté serveur |
| 2 — Intégration | Contrôles de cohérence, tri entre champs soumis à validation et champs libres | Validation en ligne, Zod côté serveur |
| 3 — Base de données | Registre, mises à jour datées, instantanés semestriels, circuit NNO, historique, journal d'audit | PostgreSQL 16 ; environnement de test sur VPS (Docker) ; hébergement de production à décider |
| 4 — Analytique | KPI, taux de décaissement, agrégats semestriels, projets dormants, délais NNO | SQL (vues) + API Express 5 |
| 5 — Visualisation | Tableau de bord par profil, filtres cumulatifs, interface FR / EN | React + Chart.js |
| 6 — Diffusion | Exports, bilan semestriel, notifications et e-mails, vérification publique des lettres de NNO | Excel / CSV / PDF générés côté serveur ; nodemailer (SMTP) ; QR code |

### 4. Indicateurs du tableau de bord
Les 4 blocs des TDR sont conservés et complétés.

| Bloc | Indicateur | Source ou calcul | État |
| --- | --- | --- | --- |
| Financement | Montant mobilisé, approuvé, décaissé (USD) ; taux de décaissement | Somme des parts validées de chaque bailleur des projets actifs ; décaissé / approuvé × 100 | Réalisé |
| Portefeuille | Nombre de projets ; par secteur, bailleur, province | Un projet cofinancé compte pour chacun de ses bailleurs (sa part) ; un projet multi-provinces compte dans chacune, montants pondérés par la part ; « National » à part | Réalisé |
| GCF | Nombre de projets GCF | Projets dont un bailleur est le GCF | Réalisé |
| GCF | Notes conceptuelles | Projets GCF au statut « Concept note » | Réalisé |
| GCF | Demandes de NNO | Délivrées / en cours / délai moyen d'instruction | Réalisé |
| GCF | Entités candidates à l'accréditation | Statut « candidate », distinct de « accréditée » | Réalisé |
| REDD+ | Nombre d'initiatives REDD+ | Projets marqués REDD+ | Réalisé |
| REDD+ | Avancement des 4 exigences REDD+ | Référentiel des 4 éléments (statut, % d'avancement, date) saisi par le DSO | Réalisé |
| REDD+ | Paiements basés sur les résultats | Registre des paiements (source, période, tCO₂, montant) | **Non traité pour le moment** (décision du 5 décembre 2026) |
| Suivi | Actualisations par semestre ; projets à jour ; à actualiser ; dormants | Mises à jour validées par semestre ; instantanés semestriels | Réalisé |

**Filtres cumulatifs** : Année · Semestre (S1, S2 ; H1, H2 en anglais) · Bailleur · Secteur · Province · Pipeline · Statut · Recherche libre. Tous les KPI se recalculent instantanément. Un semestre clos affiche les valeurs figées de l'instantané. Les indicateurs physiques (CO₂, superficie, bénéficiaires) ne sont pas répartis par bailleur ni par province.

---

## Partie III — Acteurs, workflows et droits

### 5. Les 7 profils
| Profil | Qui | Périmètre | Rôle dans le circuit |
| --- | --- | --- | --- |
| Déclarant | Point focal ou référent projet de l'entité demandeuse (même rôle, appellation au choix de l'entité). Plusieurs déclarants possibles par entité. | Projets de son entité | Enregistre les projets et les met à jour ; demande la NNO ; importe ses projets depuis Excel |
| Validateur | Validateur technique ou opérationnel de la même entité (interchangeables). Plusieurs validateurs possibles. | Projets de son entité | Double contrôle interne. Peut aussi déclarer et mettre à jour : envoi direct au DSO |
| DSO | AND | Tous les projets | Validation nationale obligatoire ; instruit les demandes de NNO, prépare la lettre, la soumet au DG, intègre la lettre signée ; intégration au registre |
| DG AND | Direction AND | Vue globale, filtres, KPI, bilans | **Signe les lettres de NNO** (validation d'un clic, tracée) ou les renvoie au DSO avec un motif |
| Bailleur | GCF, FEM, BM… | Projets qu'il finance ou cofinance ; KPI limités à sa part | — |
| Consultation | Partenaires, observateurs | Registre en lecture seule | — |
| Administrateur | Service informatique AND | Accès total | Corrections exceptionnelles documentées ; reprise initiale par import ; boîte d'envoi des e-mails |

#### 5.1 Règles d'appartenance
- Déclarants et validateurs appartiennent à une entité enregistrée. Une entité est créée uniquement par le DSO ou l'Administrateur.
- Toute entité doit avoir au moins un déclarant ou un validateur. Binôme recommandé : un déclarant et un validateur. Retirer le dernier membre d'une entité qui a des projets est bloqué ; sinon un avertissement s'affiche.
- Une entité peut avoir plusieurs déclarants et plusieurs validateurs ; ils se relaient sans règle particulière.
- « Point focal » / « référent » et « technique » / « opérationnel » sont des **qualités affichées**, sans effet sur les droits.
- Un ministère sectoriel est une entité comme une autre. Option : lecture de tous les projets de son secteur, sans validation.
- Le Bailleur ne voit que les projets qu'il finance, avec les coordonnées du déclarant ; le profil Consultation ne voit que le registre, en lecture seule, sans ces coordonnées.
- Le DSO ne déclare pas de projet (séparation des tâches) ; l'AND déclare ses propres projets par ses déclarants, comme toute autre entité.

### 6. Workflow d'un nouveau projet
Tout nouveau projet est validé en entier. Les statuts de `statut_registre` sont conservés.

| Statut | Acteur | Règle |
| --- | --- | --- |
| Brouillon | Déclarant (ou validateur) | Saisie en 3 étapes : Identification → Financement → Résumé. Code projet unique obligatoire. |
| Validé tech. | Validateurs de l'entité | Tous sont notifiés, le premier qui agit traite ; la désignation nominative est un simple affichage. Étape sautée si l'auteur est validateur ou si l'entité n'a qu'une personne (mention « sans validation entité »). |
| En attente NNO | Entité, DSO, DG | Uniquement si un bailleur soumis à NNO figure parmi les bailleurs. Blocage jusqu'à l'intégration de la lettre signée (§ 6.2). |
| Validé nat. | DSO | Validation nationale obligatoire, faite uniquement par le DSO. |
| Actif | Registre | Projet intégré au registre et dans les KPI. |
| Rejet | Validateur ou DSO | Retour en brouillon chez l'auteur, motif obligatoire (3 caractères minimum). |

#### 6.1 Financement et localisation
- Tous les montants sont saisis en USD, dès la déclaration ; la conversion éventuelle est faite par le déclarant.
- Un projet peut avoir plusieurs bailleurs : pour chacun, montants engagé, approuvé et décaissé ; un seul est désigné bailleur principal.
- Les montants du projet sont la somme des parts de ses bailleurs, recalculée par le serveur ; la règle décaissé ≤ approuvé ≤ engagé s'applique à chaque part.
- Si un bailleur soumis à NNO figure parmi les bailleurs, principal ou cofinanceur, la NNO est exigée. La liste des bailleurs soumis à NNO est paramétrable et **non rétroactive** : elle vaut pour les déclarations et les mises à jour qui ajoutent ce bailleur.
- Un bailleur voit tous les projets qu'il finance ou cofinance ; ses KPI ne reprennent que sa part.
- Un projet peut couvrir plusieurs provinces, chacune avec une **part en %** (total 100 %), ou être marqué « National » (catégorie à part). Les montants par province sont répartis selon la part. *Écart assumé avec la version du 3 décembre, qui ne répartissait pas les montants.*
- Assistant de déclaration : choix des provinces et de leurs parts (étape Identification) et tableau des bailleurs avec leurs montants (étape Financement).

#### 6.2 Circuit de la lettre de non-objection (NNO)
| Étape | Acteur | Règle |
| --- | --- | --- |
| Demande | Entité (déclarant ou validateur) | Demande en ligne liée au projet : objet, montant demandé, entité accréditée porteuse, justification, dossier PDF facultatif. Une seule demande ouverte par projet. |
| Instruction | DSO | Délai cible paramétrable (15 jours par défaut). Peut demander un complément (motif ; l'entité complète et resoumet) ou refuser (motif). |
| Rédaction | DSO | Lettre pré-remplie à partir d'un modèle imprimable, en français, portant un QR code de vérification. Soumission à la signature du DG. |
| Signature | **DG seul** | Validation d'un clic, tracée au journal, puis signature du papier ; délai cible 7 jours. Ou renvoi au DSO avec un motif, que l'entité ne voit pas. |
| Intégration | DSO | Téléversement de la lettre signée et scannée : la NNO du projet est validée et la lettre devient visible de l'entité. |
| Vérification | Public | Le QR code ouvre une page publique, sans connexion, qui indique seulement : authenticité, statut (valide, révoquée, non encore signée, refusée), n° de la demande, date de signature, signataire, projet et entité. Ni montant, ni pièce, ni PDF. |

- **Dépôt direct** par le DSO (ou l'Administrateur) : réservé aux NNO **déjà obtenues** (lettre antérieure à la plateforme, ou NNO d'un projet du même périmètre réutilisée), avec un motif obligatoire ; refusé si une demande est en cours. Tout nouveau projet passe par le circuit avec signature du DG.
- La lettre reste en français, quelle que soit la langue de l'interface. Le modèle officiel de l'AND reste à fournir.

### 7. Suivi des projets et bilan semestriel

#### 7.1 Mise à jour libre
| Contenu de la mise à jour | Validation | Circuit |
| --- | --- | --- |
| Champs libres seuls : texte, dates, avancement (%), contacts… | Non | Publié dès la soumission |
| Au moins un champ soumis à validation (voir § 11) | Oui, en entier | Déclarant → Validateurs de l'entité → DSO |
| Mise à jour faite par un validateur, ou entité d'une seule personne | Oui | Direct au DSO |

Chaque mise à jour porte une **date d'effet** ; leur nombre n'est pas limité. Tant qu'une mise à jour est en attente, le registre et les KPI affichent **les dernières valeurs validées**. Les indicateurs MRV saisis sont des **cumuls à date**. La liste des mises à jour affiche par défaut les 12 derniers mois ; les plus anciennes restent consultables par le filtre « Archives ».

#### 7.2 Statuts d'une mise à jour
| Statut | Qui agit | Signification | Suite |
| --- | --- | --- | --- |
| brouillon | Auteur (déclarant ou validateur) | Mise à jour en cours de saisie, enregistrée automatiquement. | Soumettre |
| publiee | Système | Texte descriptif seul : publié dès la soumission, sans validation. | État final |
| en_attente_entite | Validateurs de l'entité | Champs soumis à validation, saisie par un déclarant. Tous les validateurs sont notifiés ; le premier qui agit la traite. | Valider (→ en_attente_dso) ou rejeter |
| en_attente_dso | DSO | Après validation de l'entité, ou directement si l'auteur est validateur ou si l'entité n'a qu'une seule personne (mention « sans validation entité »). | Valider (→ validee) ou rejeter |
| validee | Système | Valeurs appliquées au projet : registre et KPI à jour. Prise en compte dans l'instantané du semestre. | État final |
| rejetee | Auteur | Retour à l'auteur avec motif obligatoire ; il corrige puis soumet de nouveau. | Corriger (→ brouillon) |

#### 7.3 Contenu d'une mise à jour
| Catégorie | Champs |
| --- | --- |
| Financier (validé) | Par bailleur, en USD : décaissement de la période (ajouté au cumul) · montants engagé / approuvé si modifiés |
| MRV (validé) | CO₂ évité (tCO₂) · superficie (ha) · bénéficiaires directs, dont femmes — cumuls à date |
| Statut et classification (validé) | Statut du projet (Idée → Clôturé) · bailleurs (ajout ou retrait d'un cofinanceur, bailleur principal) · secteur, provinces et parts, type d'action si modifiés |
| Avancement et dates (libre) | Avancement global (%) · dates de début et de fin |
| Narration (libre) | Avancement descriptif · difficultés rencontrées · mesures correctives |

#### 7.4 Bilan semestriel
| Moment | Action | Destinataire |
| --- | --- | --- |
| J-30 avant le 30/06 et le 31/12 | Rappel, uniquement pour les projets sans mise à jour validée dans le semestre | Validateurs de l'entité (à défaut, déclarants) |
| Arrêté (30/06, 31/12) | Instantané figé automatiquement à partir des dernières valeurs validées ; rien à saisir ; rattrapage automatique après une coupure | Système |
| Après l'arrêté | Bilan semestriel : KPI, comparaison avec le semestre précédent, actualisations, projets dormants ; impression PDF par le navigateur et export Excel | Administrateur, DG, DSO (toutes entités ou une au choix) ; membres d'entité (leur entité) |

#### 7.5 Projets à actualiser et dormants
| Situation | Effet | Destinataire |
| --- | --- | --- |
| 1 semestre sans mise à jour validée | Rappel J-30 avant l'arrêté ; projet marqué « à actualiser » | Validateurs de l'entité |
| 2 semestres consécutifs | Projet déclaré « dormant » ; alerte au DSO ; liste des dormants visible du DSO et du DG. Le projet reste au registre et dans les KPI avec ses dernières valeurs validées | DSO, DG AND |
| Mise à jour validée | Le projet sort de l'état « à actualiser » ou « dormant » | Système |

Le statut « dormant » est un **simple signalement** : il n'exclut pas le projet des KPI.

#### 7.6 Délais, relances et escalade
| Étape | Délai cible (par défaut) | À l'échéance : relance à | Après le délai d'escalade (7 jours) : escalade à |
| --- | --- | --- | --- |
| Validation par l'entité | 15 jours | Validateurs de l'entité | DSO |
| Validation par le DSO | 15 jours | DSO | DG |
| Instruction d'une demande de NNO | 15 jours | DSO | DG |
| Signature d'une lettre de NNO | 7 jours | DG | — |

Tous les délais sont paramétrables par le DSO ou l'Administrateur ; un changement est pris en compte immédiatement.

#### 7.7 Notifications et e-mails
- Les notifications s'affichent dans l'application (cloche) ; la file « À traiter » reste séparée et regroupe les dossiers qui attendent une action.
- Un e-mail part seulement pour une **action attendue** (validation, complément, signature) et pour une **relance ou une escalade** ; pas pour une simple information.
- Les e-mails passent par une boîte d'envoi consultable par l'Administrateur (renvoi possible). Sur l'environnement de test, **aucun e-mail n'est réellement envoyé** ; le serveur de messagerie (SMTP) de l'AND sera configuré au déploiement.

### 8. Matrice des droits par action

**Entités**

| Action | Déclarant | Validateur | DSO | DG AND | Bailleur | Consultation | Admin |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Créer une entité | ❌ | ❌ | ✅ | ❌ | ❌ | ❌ | ✅ |
| Modifier son entité (→ revalidation DSO) | Son entité | Son entité | Toutes | ❌ | ❌ | ❌ | Toutes |
| Valider une entité, statuts membre / accréditée / candidate | ❌ | ❌ | ✅ | ❌ | ❌ | ❌ | ✅ |
| Supprimer une entité | ❌ | ❌ | ✅ | ❌ | ❌ | ❌ | ✅ |

**Projets — nouveau**

| Action | Déclarant | Validateur | DSO | DG AND | Bailleur | Consultation | Admin |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Déclarer un nouveau projet | Son entité | Son entité → DSO | ❌ | ❌ | ❌ | ❌ | ❌ |
| Importer des projets depuis Excel | Son entité (brouillons) | Son entité (brouillons) | ❌ | ❌ | ❌ | ❌ | Reprise initiale, motif obligatoire |
| Valider au niveau entité | ❌ | Son entité, sauf sa saisie | ❌ | ❌ | ❌ | ❌ | ❌ |
| Demander une NNO | Son entité | Son entité | ❌ | ❌ | ❌ | ❌ | ❌ |
| Instruire la NNO, préparer et intégrer la lettre | ❌ | ❌ | ✅ | ❌ | ❌ | ❌ | ✅ |
| Signer la lettre de NNO | ❌ | ❌ | ❌ | **Seul** | ❌ | ❌ | ❌ |
| Validation nationale et intégration au registre | ❌ | ❌ | Seul | ❌ | ❌ | ❌ | ❌ |
| Gérer les correspondances de codes | ❌ | ❌ | ✅ | ❌ | ❌ | ❌ | ✅ |

**Projets — suivi**

| Action | Déclarant | Validateur | DSO | DG AND | Bailleur | Consultation | Admin |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Mettre à jour un projet | Son entité | Son entité → DSO | ❌ | ❌ | ❌ | ❌ | ❌ |
| Valider une mise à jour (niveau entité) | ❌ | Son entité, sauf sa saisie | ❌ | ❌ | ❌ | ❌ | ❌ |
| Valider une mise à jour (niveau national) | ❌ | ❌ | ✅ | ❌ | ❌ | ❌ | ❌ |
| Rejeter avec motif | ❌ | Niveau entité | Niveau national | ❌ | ❌ | ❌ | ❌ |
| Modifier les dates hors circuit | Son entité | Son entité | ✅ | ❌ | ❌ | ❌ | ✅ |
| Corriger un instantané figé | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | Sur erreur documentée |

**Consultation et restitution**

| Action | Déclarant | Validateur | DSO | DG AND | Bailleur | Consultation | Admin |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Voir le registre | Son entité* | Son entité* | Tous | Tous | Ses projets | Lecture seule | Tous |
| Tableau de bord, KPI, filtres | Son périmètre | Son périmètre | Global | Global | Ses projets (sa part) | ❌ | Global |
| Bilan semestriel | Son entité | Son entité | Global | Global | ❌ | ❌ | Global |
| Exporter (Excel, CSV, PDF) | Projets et bilan de son entité | Projets et bilan de son entité | ✅ | ✅ | ❌ | ❌ | ✅ |
| Voir le PDF de la NNO | Son entité | Son entité | ✅ | ✅ | ❌ | ❌ | ✅ |
| Voir l'état de la NNO (icône) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |

**Administration**

| Action | Déclarant | Validateur | DSO | DG AND | Bailleur | Consultation | Admin |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Gérer les utilisateurs | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ |
| Gérer référentiels, provinces, bailleurs soumis à NNO, délais, REDD+ | ❌ | ❌ | ✅ | ❌ | ❌ | ❌ | ✅ |
| Consulter le journal d'audit | ❌ | ❌ | Lecture | ❌ | ❌ | ❌ | ✅ |
| Exporter le journal d'audit | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ |
| Boîte d'envoi des e-mails | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ |

\* Plus, en option, lecture de tous les projets de son secteur pour un ministère sectoriel (sans droit de validation ni d'export). Le DSO ne déclare pas de projet lui-même : séparation des tâches ; l'AND déclare ses propres projets par ses déclarants.

### 9. Règles métier critiques
- Le code projet est l'identifiant unique, saisi à la création et visible partout ; il ne peut plus être modifié ensuite, sauf par l'Administrateur sur erreur documentée.
- Tout nouveau projet est validé en entier ; la validation nationale est faite uniquement par le DSO.
- La NNO ne concerne que les projets financés par un bailleur soumis à NNO (GCF par défaut). S'il figure parmi les bailleurs, principal ou cofinanceur, la NNO est exigée ; son arrivée en cours de projet la rend de nouveau exigée.
- Seul le DG signe une lettre de NNO. Le DSO n'accorde jamais seul une NNO, sauf dépôt d'une NNO déjà obtenue, avec motif.
- Tous les montants sont saisis en USD ; les montants du projet sont la somme des parts de ses bailleurs.
- Personne ne valide sa propre saisie. Un validateur auteur envoie directement au DSO.
- Une entité d'une seule personne envoie directement au DSO avec la mention « sans validation entité ».
- Une mise à jour contenant un champ soumis à validation est validée en entier.
- Le registre et les KPI n'affichent que des valeurs validées.
- Un instantané semestriel est définitif : seul l'Administrateur le corrige, sur erreur documentée, avec motif.
- Un projet sans mise à jour validée pendant 2 semestres consécutifs est déclaré dormant (signalement seulement).
- Tout rejet, renvoi ou refus exige un motif écrit (3 caractères minimum).
- Un référentiel utilisé ne se supprime pas : il se désactive.
- La modification d'une entité par ses membres la repasse « En attente » jusqu'à revalidation par le DSO.
- Tout export, import, correction et transition de workflow est inscrit au journal d'audit.

---

## Partie IV — Évolutions du modèle de données

### 10. Changements du schéma
La base compte **23 tables** et des vues de calcul.

| Élément | Existant | Version BIS |
| --- | --- | --- |
| Type role_utilisateur | admin, dg, dso, point_focal, referent, bailleur | admin, dg, dso, declarant, validateur, bailleur, consultation. Correspondance : referent → declarant ; point_focal → validateur |
| utilisateurs | — | Ajout de `qualite` (Point focal, Référent projet, Technique, Opérationnel) : libellé sans effet sur les droits |
| institutions | — | Lecture sectorielle (option) ; statut « candidate à l'accréditation » distinct de « accréditée » ; `statut_membre_and` |
| projets | Valeurs courantes, saisies directement | Ne contient que les dernières valeurs validées. Ajout de `sans_validation_entite`, du validateur désigné, de `est_national` et de `nno_origine` (circuit, antérieure, même périmètre). Bailleur principal et montants totaux = valeurs **calculées** à partir des lignes de financement |
| suivi_trimestriel | Un rapport unique par projet, année et trimestre | **Supprimée**, remplacée par `mises_a_jour` : plusieurs par projet, `date_effet`, semestre calculé, statut (§ 7.2), auteur, validateurs et dates, motif de rejet, narration, valeurs proposées et valeurs avant |
| indicateurs_mrv | Rattachés au rapport trimestriel | Rattachés à la mise à jour |
| projet_financements (nouvelle) | — | Une ligne par bailleur et par projet : montants engagé / approuvé / décaissé en USD, indicateur « principal » (un seul par projet) |
| projet_localisations (nouvelle) | — | Une ligne par province couverte, avec sa part (%) ; total 100 % |
| instantanes_semestriels (nouvelle) | — | Projet, année, semestre, date d'arrêté, valeurs figées (montants par bailleur, provinces, avancement, MRV, statut), nombre de mises à jour validées, état (à jour / à actualiser / dormant) |
| bailleurs | — | Ajout de `nno_requise` (liste paramétrable, non rétroactive) et `est_gcf` |
| demandes_nno (nouvelle) | — | Circuit de la NNO (§ 6.2), historique des événements, échéances, `code_verification` (32 caractères aléatoires, imprimé en QR) |
| redd_elements, redd_paiements (nouvelles) | — | 4 éléments REDD+ avec statut et % ; paiements basés sur les résultats (table conservée, sans écran) |
| parametres (nouvelle) | — | Délais cibles (validation entité et DSO, escalade, instruction et signature NNO) |
| emails_sortants (nouvelle) | — | Boîte d'envoi des e-mails : destinataire, sujet, statut (en attente, envoyé, non envoyé, échec, annulé), tentatives |
| notifications | Jalons J-30 / J-25 / J-15 | Types : validation requise, demande d'actualisation (J-30 semestriel), projet dormant, NNO en retard, retard, escalade |
| Vues | v_kpi_global, v_projets_sans_suivi… | Ajout : actualisations par semestre, projets à actualiser / dormants, KPI NNO ; agrégats par semestre |

### 11. Champs soumis à validation
Critère : on valide un champ quand il modifie un KPI ou une obligation réglementaire.

| Catégorie | Champs | Raison |
| --- | --- | --- |
| Soumis à validation (entité puis DSO) | Montants en USD engagé / approuvé / décaissé par bailleur, décaissement de la période · indicateurs MRV (CO₂, superficie, bénéficiaires dont femmes) · statut du projet et pipeline · bailleurs (ajout ou retrait d'un cofinanceur, bailleur principal ; l'arrivée d'un bailleur soumis à NNO rend la NNO exigée) · indicateurs GCF et REDD+ du projet · secteur, provinces et parts (ou « National »), type d'action | Ces champs alimentent les KPI ou une obligation réglementaire. |
| Libres, tracés au journal d'audit | Dates de début et de fin (retard ou prolongation signalés en couleur) · avancement (%) · nom, description, bénéficiaire, contacts · partenaire d'exécution, programme · résultats attendus, recommandations, bibliographie · narration (avancement, difficultés, mesures correctives) | Publiés dès la soumission ; chaque modification reste dans l'historique. |
| Non modifiables par l'entité | Code projet (Administrateur seul, sur erreur documentée) · code partenaire et correspondances (DSO) · lettre de NNO (DSO) | Identifiants et pièces de contrôle. |

---

## Partie V — Plan de mise à jour du prototype

### 12. Ordre de développement (lot A, réalisé)
1. Finaliser le schéma : rôles, mises à jour datées, instantanés, champs soumis à validation, drapeaux.
2. Mettre à jour les données de démonstration (comptes Déclarant, Validateur, Consultation ; une entité d'une seule personne ; un projet dormant ; des mises à jour en attente).
3. Réécrire le moteur de workflow : circuit unique, raccourcis vers le DSO, envoi groupé aux validateurs, interdiction de valider sa propre saisie, NNO de nouveau exigée si un bailleur soumis à NNO arrive.
4. Adapter la matrice RBAC et les menus ; créer le profil Consultation ; lecture sectorielle en option.
5. Construire l'écran de mise à jour, la page de détail d'une mise à jour et l'arrêté semestriel automatique.
6. Adapter le tableau de bord : filtre semestre, KPI GCF complets, indicateurs de suivi, projets dormants.
7. Adapter les notifications : panneau cliquable avec redirection, rappel J-30 semestriel, alerte « dormant » au DSO.
8. Mettre à jour le README et le manuel d'utilisation ; dérouler les critères de recette.

Le détail des étapes, des commits et des recettes de tous les lots figure dans `docs/PLAN_IMPLEMENTATION.md`.

### 13. Lots de développement
| Lot | Contenu | État au 7 décembre 2026 |
| --- | --- | --- |
| **A** — Alignement sur le modèle cible | L1 modèle cible · L2 panneau de notifications et rappels semestriels · L9 narration en 3 rubriques · L10 vue détail d'une mise à jour · L5 KPI GCF · L15 cohérence documentaire | Validé le 4 décembre |
| **B** — Cofinancement et multi-provinces | L6 ; devise unique USD (L11) | Validé le 5 décembre |
| **C** — Circuit NNO et REDD+ | L7 demande de NNO, liste paramétrable des bailleurs soumis à NNO ; L4 référentiel REDD+ | Validé ; paiements REDD+ non traités |
| **D** — Interface FR / EN | Dictionnaire interne, sélecteur de langue | Validé le 6 décembre |
| **E** — Exports, bilan, import | L8 import Excel · L13 bilan semestriel · exports par page · journal d'audit exportable · signature de la NNO par le DG | Validé le 6 décembre |
| **F** — E-mails, délais, QR | L2 e-mails · L14 délais, relances et escalade · QR code de vérification des lettres de NNO | Validé le 7 décembre |
| Publication | Fusion dans `main`, environnement de test réinitialisé | Faite le 7 décembre |
| Suite (non planifiée) | L3 hébergement de production et sécurité · L12 MRV paramétrable · portail public · interopérabilité | À décider |

Détail des lacunes de référence :

| N° | Lacune | Priorité | État au 7 décembre 2026 |
| --- | --- | --- | --- |
| L1 | Prototype non aligné sur le modèle cible | Critique | **Traitée** (lot A) : profils Déclarant, Validateur et Consultation ; mises à jour datées ; instantanés semestriels ; champs soumis à validation ; mention « sans validation entité ». |
| L2 | Notifications inachevées | Critique | **Traitée** (lots A et F) : panneau cliquable, file « À traiter », demandes à tous les validateurs, rappel J-30, e-mails d'action et de retard. |
| L3 | Hébergement local et sécurité minimale | Critique | **Partielle** : environnement de test en ligne (VPS, HTTPS, accès protégé). Restent l'hébergement de production, les sauvegardes, la politique de mots de passe et la double authentification. |
| L4 | Indicateurs REDD+ incomplets | Haute | **Traitée en partie** (lot C) : 4 éléments REDD+ avec statut et %. Paiements basés sur les résultats non traités pour le moment. |
| L5 | Indicateurs GCF incomplets | Haute | **Traitée** (lot A) : notes conceptuelles, demandes de NNO, statut « candidate à l'accréditation ». |
| L6 | Cofinancements et projets multi-provinces non gérés | Haute | **Traitée** (lot B) : financements par bailleur, provinces avec parts, option « National ». |
| L7 | Pas de circuit de demande de NNO | Haute | **Traitée** (lots C, E, F) : demande, instruction, signature du DG, intégration, QR code ; liste paramétrable des bailleurs soumis à NNO. |
| L8 | Pas d'import en masse | Haute | **Traitée** (lot E) : modèle Excel, analyse à blanc, toutes les erreurs en une fois, import tout ou rien. |
| L9 | Narration du suivi incomplète | Haute | **Traitée** (lot A). |
| L10 | Pas de vue détaillée d'une mise à jour | Haute | **Traitée** (lot A) : historique, valeurs avant / après, motif de rejet. |
| L11 | Devise unique (USD) | Moyenne | **Décidé** : USD seule devise de la plateforme (5 décembre). |
| L12 | Indicateurs MRV figés | Moyenne | Ouverte. |
| L13 | Reporting non normalisé | Moyenne | **Traitée** (lot E) : bilan semestriel imprimable et exportable, exports par page. |
| L14 | Aucun délai de traitement défini | Moyenne | **Traitée** (lot F) : délais paramétrables, relance, escalade. |
| L15 | Incohérences entre documents et code | Moyenne | **Traitée** : Feuille de route, Harnais, Recueil, README et manuel (version Markdown) alignés au 7 décembre. Le manuel Word des livrables reste à régénérer. |

### 14. Critères de recette du lot 1 (lot A)
Tous les critères ont été vérifiés le 4 décembre 2026 et revérifiés à chaque lot suivant.

- [x] Un déclarant déclare un projet non GCF : il passe par l'entité puis le DSO, sans étape NNO.
- [x] Un projet GCF reste « En attente NNO » tant que la lettre signée n'est pas intégrée.
- [x] Un validateur déclare un projet : le dossier arrive directement au DSO.
- [x] Une entité d'une seule personne : le dossier arrive au DSO avec la mention « sans validation entité ».
- [x] Un validateur ne peut pas valider sa propre saisie.
- [x] Le DSO ne peut pas déclarer de projet.
- [x] Une demande de validation est visible par tous les validateurs de l'entité ; dès que l'un agit, elle disparaît chez les autres.
- [x] Une mise à jour de champs libres seuls est publiée sans validation ; une mise à jour de montants attend la validation, et le registre affiche l'ancienne valeur entre-temps.
- [x] Une modification de dates ou d'avancement est publiée sans validation ; l'ajout du GCF comme bailleur repasse par le DSO et la NNO.
- [x] Plusieurs mises à jour d'un même projet dans un semestre sont acceptées.
- [x] L'arrêté semestriel produit un instantané par projet ; un projet sans mise à jour validée est « à actualiser », puis « dormant » au 2e semestre consécutif, sans sortir des KPI.
- [x] Le rappel J-30 ne part que pour les projets sans mise à jour validée, vers tous les validateurs de l'entité.
- [x] Le filtre semestre remplace le trimestre dans le tableau de bord.
- [x] Le profil Consultation ne voit que le registre, en lecture seule ; le PDF de la NNO n'est visible que de l'entité, du DSO, du DG et de l'Administrateur.
- [x] Un projet cofinancé par deux bailleurs est visible par chacun ; les KPI par bailleur reprennent les parts et le total du projet est leur somme.
- [x] Ajouter le GCF comme cofinanceur fait passer le projet par l'étape « En attente NNO ».
- [x] Un projet sur deux provinces apparaît dans les deux ; un projet « National » apparaît dans sa propre catégorie.
- [x] Tous les montants sont saisis et affichés en USD.
- [x] `npm run build` passe côté backend et frontend ; `npm run db:reset` fonctionne.

### 15. Points encore ouverts
- Modèle officiel de la lettre de NNO de l'AND (un modèle générique est en place).
- Signature électronique qualifiée des NNO ; intérim en cas d'absence du DG.
- Durée et conditions de validité d'une NNO (renouvellement, changement substantiel du projet).
- Paiements REDD+ basés sur les résultats (table prête, sans écran).
- Ouverture éventuelle des exports au Bailleur.
- Désignation des 3 ministères pilotes ; budget d'hébergement et de maintenance.
- Hébergement de production : serveur de messagerie (SMTP) de l'AND, sauvegardes, chiffrement au repos, double authentification des profils à privilèges, désactivation des comptes de démonstration.
- Calendrier d'extension de la NNO aux autres bailleurs.
- MRV paramétrable, portail public, interopérabilité (GCF Portal, IATI).

### 16. Décisions de la maîtrise d'ouvrage (4 au 7 décembre 2026)
| Date | Sujet | Décision |
| --- | --- | --- |
| 4 déc. | Cofinancement, multi-provinces | Retenus. Montants par bailleur ; provinces avec une part en % (total 100 %), « National » à part. Le bailleur voit tous ses projets, ses KPI ne comptent que sa part. |
| 4 déc. | Validateur désigné | Tous les validateurs sont notifiés ; le premier qui agit traite. |
| 4 déc. | MRV | Valeurs cumulées à date. |
| 5 déc. | Devise | USD, seule devise de la plateforme. |
| 5 déc. | Libellés | « AND » (Autorité Nationale Désignée) remplace « AGADEV » ; « GCF » remplace « FVC ». |
| 5 déc. | NNO | Demande par l'entité, instruction par le DSO ; liste paramétrable des bailleurs soumis à NNO, non rétroactive ; icône d'état visible de tous, PDF réservé. |
| 5 déc. | REDD+ | 4 éléments suivis ; paiements basés sur les résultats non traités pour le moment. |
| 6 déc. | Interface | Bilingue français / anglais ; données non traduites ; lettre de NNO en français. |
| 6 déc. | Registre et fiche | Onglets Projets et Entités ; coordonnées du déclarant visibles du Bailleur, masquées pour la Consultation ; « À traiter » et « Notifications » séparés. |
| 6 déc. | Conservation | Rien n'est supprimé ; filtre « Archives » au-delà de 12 mois ; journal d'audit jamais purgé. |
| 6 déc. | Exports | Administrateur, DG, DSO et membres d'entité (projets et bilan de leur entité) ; pas le Bailleur ni la Consultation. Journal d'audit exportable par l'Administrateur seul. |
| 6 déc. | Import Excel | Membres d'entité : brouillons de leur entité, circuit normal. Administrateur : reprise initiale en « Actif », motif obligatoire. |
| 6 déc. | Bilan semestriel | Page imprimable et export Excel ; Administrateur, DG, DSO (toutes entités ou une) ; membres d'entité (leur entité). |
| 6 déc. | Signature de la NNO | Le DG seul signe (validation d'un clic tracée) ; le DSO intègre la lettre signée. Dépôt direct réservé aux NNO déjà obtenues. |
| 6 déc. | QR code | Page publique de vérification au contenu essentiel : authenticité, statut, n°, date, signataire, projet, entité. |
| 6 déc. | E-mails, délais | E-mails pour les actions et les retards seulement ; relance à l'échéance puis escalade (entité → DSO, DSO → DG) ; défauts 15 / 15 / 7 jours ; pas d'envoi réel en test. |
| 7 déc. | Publication | Lots A à F validés ; fusion dans `main` ; publication sur l'environnement de test, base réinitialisée. |
