# Feuille de route BIS — Tableau de bord de suivi du financement climatique (AGADEV / AND)

> **Statut** : version BIS, décembre 2026. Document de référence pour faire évoluer le prototype.
> Elle intègre les arbitrages du 3 décembre 2026 : moins de profils, un circuit de validation unique, un suivi libre au fil de l'eau et un bilan semestriel automatique.
> La Feuille de route initiale est conservée telle quelle ; les deux versions s'appliquent séparément.
> **Rappel** : il s'agit d'un prototype de démonstration aligné sur les TDR, pas d'un système de production.

---

## 0. Instructions pour l'implémentation (Claude Code)

### Règles de travail
1. **Travailler sur une nouvelle branche** `feat/feuille-de-route-bis`, créée depuis `main`. Ne rien fusionner dans `main` et ne rien pousser sur `main` : la fusion sera décidée après validation.
2. **Schéma d'abord** : finaliser toutes les évolutions de `backend/db/schema.sql` (Partie IV), puis propager **en une seule passe** à `seed.ts`, aux routes, au RBAC et au frontend. Pas de propagation morceau par morceau.
3. C'est un prototype : on peut réécrire `schema.sql` et le seed puis relancer `npm run db:reset`, sans écrire de migrations incrémentales.
4. Faire un commit par étape de la section 12, avec un message clair.
5. `backend/src/rbac.ts` reste la source de vérité des permissions, reflétée dans `frontend/src/auth/types.ts`.
6. Garder la stack actuelle (Express 5, TypeScript, PostgreSQL 16, React 19, Vite, Chart.js) ; pas de nouvelle dépendance lourde.
7. À la fin : mettre à jour `README.md` et `MANUEL_UTILISATION.md`, vérifier que `npm run build` passe côté backend et frontend, et dérouler les critères de recette (section 14). Me donner un résumé des changements et des points non traités.

### Périmètre
- **Dans le périmètre** : tout le modèle cible (Parties I à IV) et le **Lot 1** (section 13).
- **Hors périmètre de cette branche** : Lots 2 et 3 (hébergement, import Excel, e-mail, circuit de demande NNO, REDD+ détaillé…). **Devise** : pas d'évolution, tous les montants restent en USD.

### Fichiers principalement concernés
- `backend/db/schema.sql`, `backend/src/seed.ts`
- `backend/src/rbac.ts`, `backend/src/workflow.ts`, `backend/src/notifications.ts`, `backend/src/types.ts`
- `backend/src/routes/projets.ts`, `backend/src/routes/suivi.ts`, `backend/src/routes/notifications.ts`, `backend/src/routes/users.ts`, `backend/src/routes/entites.ts`
- `frontend/src/auth/types.ts`, `frontend/src/components/Layout.tsx`, `frontend/src/components/WorkflowSteps.tsx`, `frontend/src/components/NotificationBell.tsx`
- `frontend/src/pages/SuiviPage.tsx`, `DashboardPage.tsx`, `RegistrePage.tsx`, `FicheProjetPage.tsx`, `DeclarerProjetPage.tsx`, `AdminPage.tsx`
- `frontend/src/api/suivi.ts`, `frontend/src/api/projets.ts`

---

## Partie I — Ce qui change

### 1. Version initiale et version BIS

| Dimension | Feuille de route initiale | Feuille de route BIS |
| --- | --- | --- |
| Profils | 6 profils : Super Admin, DG, DSO, Point focal, Référent, Bailleur | 7 profils : 3 métier (Déclarant, Validateur, DSO) et 4 transverses (DG AND, Bailleur, Consultation, Administrateur) |
| Point focal / Référent | Deux profils distincts ; le point focal valide les saisies du référent | Même rôle, un seul profil : Déclarant. La validation de l'entité passe au Validateur |
| Circuits de validation | 3 circuits (A via référent, B direct point focal, C admin/DSO) | Un circuit unique : Déclarant → Validateur de l'entité → DSO ; raccourci vers le DSO si l'auteur est validateur ou si l'entité n'a qu'une personne |
| Rythme du suivi | Rapport trimestriel obligatoire (T1 à T4) | Mise à jour libre, à tout moment, avec date d'effet |
| Validation du suivi | Tout rapport est validé | Validation seulement des champs qui alimentent les KPI (montants, MRV, statut, bailleur, classification) ; les autres champs sont publiés directement |
| Bilan | Archivage de chaque rapport trimestriel | Arrêté semestriel automatique (30/06, 31/12) : instantané figé des dernières valeurs validées |
| Relances | J-30 / J-25 au référent, J-15 au point focal et au DSO | Un rappel à J-30 avant l'arrêté, aux validateurs de l'entité, seulement s'il n'y a eu aucune mise à jour validée dans le semestre |
| Filtres et reporting | Par trimestre | Par semestre ; comparaison S1 / S2 ; projets dormants (2 semestres sans mise à jour validée) |
| Ministère sectoriel | Validation technique des projets de son entité | Valide seulement ses propres projets ; lecture sectorielle en option, sans validation |
| Consultation | Pas de profil dédié | Profil Consultation : registre en lecture seule |
| Financement et localisation | Un bailleur et une province par projet | Cofinancement : montants par bailleur, un bailleur principal ; plusieurs provinces ou « National » |
| Devise | USD | USD, confirmé : tous les montants sont saisis en USD dès la déclaration |

### 2. Principes inchangés
- Déclaratif dans la collecte, validé avant publication, permanent dans la mémoire, gouverné par des droits et un journal d'audit.
- Deux pipelines : amont (Idée · Concept note · En recherche) et actif (Approuvé · En cours · Clôturé).
- Code projet unique saisi dès la création ; pas d'identifiant national supplémentaire.
- NNO requise uniquement pour les projets financés par le FVC/GCF.
- Les pièces NNO restent internes au DSO et n'apparaissent jamais au registre.
- Tous les montants sont exprimés en USD.

---

## Partie II — Architecture et indicateurs

### 3. Architecture
| Couche | Fonction | Technologie du prototype |
| --- | --- | --- |
| 1 — Collecte | Déclaration guidée en 3 étapes ; mises à jour libres ; brouillons enregistrés automatiquement | React 19 / Vite |
| 2 — Intégration | Contrôles de cohérence, tri entre champs soumis à validation et champs libres | Validation en ligne, Zod |
| 3 — Base de données | Registre, mises à jour datées, instantanés semestriels, historique | PostgreSQL 16 (local) → Supabase ou VPS en Phase 2c |
| 4 — Analytique | KPI, taux de décaissement, agrégats semestriels, projets dormants | SQL (vues) + API Express 5 |
| 5 — Visualisation | Tableau de bord par profil, filtres cumulatifs | React + Chart.js |
| 6 — Diffusion | Exports, bilan semestriel | Export CSV/Excel, impression PDF |

### 4. Indicateurs du tableau de bord
Les 4 blocs des TDR sont conservés. Les ajouts BIS sont signalés « BIS ».

| Bloc | Indicateur | Source ou calcul |
| --- | --- | --- |
| Financement | Montant mobilisé, approuvé, décaissé (USD) ; taux de décaissement | Somme des parts validées de chaque bailleur des projets actifs ; décaissé / approuvé × 100 |
| Portefeuille | Nombre de projets ; par secteur, bailleur, province | Registre (tous pipelines) ; un projet cofinancé compte pour chacun de ses bailleurs, un projet multi-provinces pour chacune de ses provinces, « National » à part |
| FVC | Nombre de projets FVC | Projets dont le bailleur est le FVC/GCF |
| FVC | Notes conceptuelles (BIS, lot 1) | Projets FVC au statut « Concept note » |
| FVC | Demandes de NNO (BIS, lot 1) | Projets avec NNO requise : délivrées / en attente |
| FVC | Entités candidates à l'accréditation (BIS, lot 1) | Nouveau statut « candidate », distinct de « accréditée » |
| REDD+ | Nombre d'initiatives REDD+ | Projets marqués REDD+ |
| REDD+ | Avancement des exigences REDD+ (lot 2) | Référentiel des 4 éléments REDD+ |
| REDD+ | Paiements basés sur les résultats (lot 2) | Registre des paiements : source, période, tCO₂, montant |
| Suivi (BIS, lot 1) | Actualisations par semestre ; projets à jour ; à actualiser ; dormants | Mises à jour validées par semestre ; instantanés semestriels |

**Filtres cumulatifs** : Année · Semestre (S1, S2 — remplace le trimestre) · Bailleur · Secteur · Province · Pipeline · Statut · Recherche libre. Tous les KPI se recalculent instantanément.

---

## Partie III — Acteurs, workflows et droits

### 5. Les 7 profils
| Profil | Qui | Périmètre | Rôle dans le circuit |
| --- | --- | --- | --- |
| Déclarant | Point focal ou référent projet de l'entité demandeuse (même rôle, appellation au choix de l'entité). Plusieurs déclarants possibles par entité. | Projets de son entité | Enregistre les projets et les met à jour |
| Validateur | Validateur technique ou opérationnel de la même entité (interchangeables). Plusieurs validateurs possibles. | Projets de son entité | Double contrôle interne. Peut aussi déclarer et mettre à jour : envoi direct au DSO |
| DSO | AND / AGADEV | Tous les projets | NNO (FVC/GCF), validation nationale obligatoire, intégration au registre |
| DG AND | Direction AGADEV | Vue globale, filtres, KPI | — |
| Bailleur | FVC, FEM, BM… | Projets qu'il finance ou cofinance, filtres, KPI | — |
| Consultation | Partenaires, observateurs | Registre en lecture seule | — |
| Administrateur | Service informatique AGADEV | Accès total | Corrections exceptionnelles documentées |

#### 5.1 Règles d'appartenance
- Déclarants et validateurs appartiennent à une entité enregistrée. Une entité est créée uniquement par le DSO ou l'Administrateur.
- Toute entité doit avoir au moins un déclarant ou un validateur. Binôme recommandé : un déclarant et un validateur.
- Une entité peut avoir plusieurs déclarants et plusieurs validateurs ; ils se relaient sans règle particulière.
- « Point focal » / « référent » et « technique » / « opérationnel » sont des **qualités affichées**, sans effet sur les droits.
- Un ministère sectoriel est une entité comme une autre. Option : lecture de tous les projets de son secteur, sans validation.
- Le Bailleur ne voit que les projets qu'il finance ; le profil Consultation ne voit que le registre, en lecture seule.
- Le DSO ne déclare pas de projet (séparation des tâches) ; l'AGADEV déclare ses propres projets par ses déclarants, comme toute autre entité.

### 6. Workflow d'un nouveau projet
Tout nouveau projet est validé en entier. Les statuts actuels de `statut_registre` sont **conservés**.

| Statut | Acteur | Règle |
| --- | --- | --- |
| Brouillon | Déclarant (ou validateur) | Saisie en 3 étapes : Identification → Financement → Résumé. Code projet unique obligatoire. |
| Validé tech. | Validateurs de l'entité | Tous sont notifiés, le premier qui agit traite ; désignation nominative possible. Étape sautée si l'auteur est validateur ou si l'entité n'a qu'une personne (mention « sans validation entité »). |
| En attente NNO | DSO | Uniquement pour les projets financés par le FVC/GCF. Blocage jusqu'au téléversement et à la validation de la NNO. |
| Validé nat. | DSO | Validation nationale obligatoire, faite uniquement par le DSO. |
| Actif | Registre | Projet intégré au registre et dans les KPI. |
| Rejet | Validateur ou DSO | Retour en brouillon chez l'auteur, motif obligatoire (3 caractères minimum). |

#### 6.1 Financement et localisation
- Tous les montants sont saisis en USD, dès la déclaration ; la conversion éventuelle est faite par le déclarant.
- Un projet peut avoir plusieurs bailleurs : pour chacun, montants engagé, approuvé et décaissé ; un seul est désigné bailleur principal.
- Les montants du projet sont la somme des parts de ses bailleurs ; la règle décaissé ≤ approuvé ≤ engagé s'applique à chaque part.
- Si le FVC/GCF figure parmi les bailleurs, principal ou cofinanceur, la NNO est exigée.
- Un bailleur voit tous les projets qu'il finance ou cofinance ; les KPI par bailleur reprennent sa part.
- Un projet peut couvrir plusieurs provinces, ou être marqué « National ». Il est compté dans chacune de ses provinces ; « National » forme une catégorie à part. Les montants ne sont pas répartis entre provinces.
- Assistant de déclaration : choix multiple des provinces (étape Identification) et tableau des bailleurs avec leurs montants (étape Financement).

### 7. Suivi des projets et bilan semestriel

#### 7.1 Mise à jour libre
| Contenu de la mise à jour | Validation | Circuit |
| --- | --- | --- |
| Champs libres seuls : texte, dates, avancement (%), contacts… | Non | Publié dès la soumission |
| Au moins un champ soumis à validation (voir § 11) | Oui, en entier | Déclarant → Validateurs de l'entité → DSO |
| Mise à jour faite par un validateur, ou entité d'une seule personne | Oui | Direct au DSO |

Chaque mise à jour porte une **date d'effet** ; leur nombre n'est pas limité. Tant qu'une mise à jour est en attente, le registre et les KPI affichent **les dernières valeurs validées**.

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
| Financier (validé) | Par bailleur, en USD : décaissement de la période · cumul décaissé · montants engagé / approuvé si modifiés |
| MRV (validé) | CO₂ évité (tCO₂) · superficie (ha) · bénéficiaires directs, dont femmes |
| Statut et classification (validé) | Statut du projet (Idée → Clôturé) · bailleurs (ajout ou retrait d'un cofinanceur, bailleur principal) · secteur, provinces, type d'action si modifiés |
| Avancement et dates (libre) | Avancement global (%) · dates de début et de fin |
| Narration (libre) | Avancement descriptif · difficultés rencontrées · mesures correctives |

#### 7.4 Bilan semestriel
| Moment | Action | Destinataire |
| --- | --- | --- |
| J-30 avant le 30/06 et le 31/12 | Rappel, uniquement pour les projets sans mise à jour validée dans le semestre | Validateurs de l'entité |
| Arrêté (30/06, 31/12) | Instantané figé automatiquement à partir des dernières valeurs validées ; rien à saisir | Système |
| Après l'arrêté | Comparaison S1 / S2, nombre d'actualisations, liste des projets dormants | DSO, DG AND |

#### 7.5 Projets à actualiser et dormants
| Situation | Effet | Destinataire |
| --- | --- | --- |
| 1 semestre sans mise à jour validée | Rappel J-30 avant l'arrêté ; projet marqué « à actualiser » | Validateurs de l'entité |
| 2 semestres consécutifs | Projet déclaré « dormant » ; alerte au DSO ; liste des dormants visible du DSO et du DG. Le projet reste au registre et dans les KPI avec ses dernières valeurs validées | DSO, DG AND |
| Mise à jour validée | Le projet sort de l'état « à actualiser » ou « dormant » | Système |

Le statut « dormant » est un **simple signalement** : il n'exclut pas le projet des KPI.

### 8. Matrice des droits par action

**Entités**

| Action | Déclarant | Validateur | DSO | DG AND | Bailleur | Consultation | Admin |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Créer une entité | ❌ | ❌ | ✅ | ❌ | ❌ | ❌ | ✅ |
| Modifier son entité (→ revalidation DSO) | Son entité | Son entité | Toutes | ❌ | ❌ | ❌ | Toutes |
| Valider une entité, statuts membre / accréditée | ❌ | ❌ | ✅ | ❌ | ❌ | ❌ | ✅ |
| Supprimer une entité | ❌ | ❌ | ✅ | ❌ | ❌ | ❌ | ✅ |

**Projets — nouveau**

| Action | Déclarant | Validateur | DSO | DG AND | Bailleur | Consultation | Admin |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Déclarer un nouveau projet | Son entité | Son entité → DSO | ❌ | ❌ | ❌ | ❌ | ❌ |
| Valider au niveau entité | ❌ | Son entité, sauf sa saisie | ❌ | ❌ | ❌ | ❌ | ❌ |
| Gérer la NNO (FVC/GCF) | ❌ | ❌ | ✅ | ❌ | ❌ | ❌ | ✅ |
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
| Tableau de bord, KPI, filtres | Son périmètre | Son périmètre | Global | Global | Ses projets | ❌ | Global |
| Bilans semestriels, projets dormants | Son entité | Son entité | Global | Global | Ses projets | ❌ | Global |
| Exporter (CSV, Excel, PDF) | Son périmètre | Son périmètre | ✅ | ✅ | Ses projets | ❌ | ✅ |
| Voir les pièces NNO (PDF, date) | ❌ | ❌ | ✅ | ❌ | ❌ | ❌ | ✅ |

**Administration**

| Action | Déclarant | Validateur | DSO | DG AND | Bailleur | Consultation | Admin |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Gérer les utilisateurs | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ |
| Gérer référentiels et provinces | ❌ | ❌ | ✅ | ❌ | ❌ | ❌ | ✅ |
| Consulter le journal d'audit | ❌ | ❌ | Lecture | ❌ | ❌ | ❌ | ✅ |

* Plus, en option, lecture de tous les projets de son secteur pour un ministère sectoriel (sans droit de validation). Le DSO ne déclare pas de projet lui-même : séparation des tâches ; l'AGADEV déclare ses propres projets par ses déclarants.

### 9. Règles métier critiques
- Le code projet est l'identifiant unique, saisi à la création et visible partout ; il ne peut plus être modifié ensuite, sauf par l'Administrateur sur erreur documentée.
- Tout nouveau projet est validé en entier ; la validation nationale est faite uniquement par le DSO.
- La NNO ne concerne que les projets financés par le FVC/GCF. Si le FVC/GCF figure parmi les bailleurs, principal ou cofinanceur, la NNO est exigée ; son arrivée en cours de projet la rend de nouveau exigée.
- Tous les montants sont saisis en USD ; les montants du projet sont la somme des parts de ses bailleurs.
- Personne ne valide sa propre saisie. Un validateur auteur envoie directement au DSO.
- Une entité d'une seule personne envoie directement au DSO avec la mention « sans validation entité ».
- Une mise à jour contenant un champ soumis à validation est validée en entier.
- Le registre et les KPI n'affichent que des valeurs validées.
- Un instantané semestriel est définitif : seul l'Administrateur le corrige, sur erreur documentée.
- Un projet sans mise à jour validée pendant 2 semestres consécutifs est déclaré dormant (signalement seulement).
- Tout rejet exige un motif écrit (3 caractères minimum).
- Un référentiel utilisé ne se supprime pas : il se désactive.
- La modification d'une entité par ses membres la repasse « En attente » jusqu'à revalidation par le DSO.

---

## Partie IV — Évolutions du modèle de données

### 10. Changements du schéma
| Élément | Existant | Version BIS |
| --- | --- | --- |
| Type role_utilisateur | admin, dg, dso, point_focal, referent, bailleur | admin, dg, dso, declarant, validateur, bailleur, consultation. Correspondance : referent → declarant ; point_focal → validateur |
| utilisateurs | — | Ajout de `qualite` (Point focal, Référent projet, Technique, Opérationnel) : libellé sans effet sur les droits |
| institutions | — | Lecture sectorielle : table de liaison institution ↔ secteurs (option) ; statut « candidate à l'accréditation » distinct de « accréditée » |
| projets | Valeurs courantes, saisies directement | Ne contient que les dernières valeurs validées. Ajout de `sans_validation_entite` (booléen) et du validateur désigné (facultatif) |
| suivi_trimestriel | Un rapport unique par projet, année et trimestre | Remplacée par `mises_a_jour` : plusieurs par projet, `date_effet`, `annee` et `semestre` calculés, type (libre / soumise à validation), statut (§ 7.2), auteur, validateurs et dates, motif de rejet, 3 champs de narration, valeurs proposées. **Plus de contrainte d'unicité par période** |
| indicateurs_mrv | Rattachés au rapport trimestriel | Rattachés à la mise à jour |
| projet_financements (nouvelle) | — | Une ligne par bailleur et par projet : bailleur, montants engagé / approuvé / décaissé en USD, indicateur « principal » (un seul par projet). Remplace bailleur_id et les montants saisis sur projets ; les mises à jour proposent des valeurs par ligne |
| projet_localisations (nouvelle) | — | Une ligne par province couverte, plus un indicateur « national » sur le projet. Remplace localisation_id |
| Nouvelle table | — | `instantanes_semestriels` : projet, année, semestre, date d'arrêté, valeurs figées (montants, cumul décaissé, avancement, MRV, statut), nombre de mises à jour validées, état (à jour / à actualiser / dormant). Unique par projet, année et semestre |
| notifications | Jalons J-30 / J-25 / J-15 | Types : validation requise (envoi à tous les validateurs de l'entité, ou au DSO), demande d'actualisation (J-30 semestriel), projet dormant (au DSO) |
| Vues | v_kpi_global, v_projets_sans_suivi… | Ajout : actualisations par semestre, projets à actualiser / dormants ; agrégats par semestre |

### 11. Champs soumis à validation
Critère : on valide un champ quand il modifie un KPI ou une obligation réglementaire.

| Catégorie | Champs | Raison |
| --- | --- | --- |
| Soumis à validation (entité puis DSO) | Montants en USD engagé / approuvé / décaissé par bailleur, décaissement de la période et cumul · indicateurs MRV (CO₂, superficie, bénéficiaires dont femmes) · statut du projet et pipeline · bailleurs (ajout ou retrait d'un cofinanceur, bailleur principal ; l'arrivée du FVC/GCF rend la NNO exigée) · indicateurs FVC et REDD+ du projet · secteur, provinces (ou « National »), type d'action | Ces champs alimentent les KPI ou une obligation réglementaire. |
| Libres, tracés au journal d'audit | Dates de début et de fin (retard ou prolongation signalés en couleur) · avancement (%) · nom, description, bénéficiaire, contacts · partenaire d'exécution, programme · résultats attendus, recommandations, bibliographie · narration (avancement, difficultés, mesures correctives) | Publiés dès la soumission ; chaque modification reste dans l'historique. |
| Non modifiables par l'entité | Code projet (Administrateur seul, sur erreur documentée) · code partenaire et correspondances (DSO) · pièces NNO (DSO) | Identifiants et pièces de contrôle. |

---

## Partie V — Plan de mise à jour du prototype

### 12. Ordre de développement
1. Finaliser le schéma : rôles, mises à jour datées, instantanés, champs soumis à validation, drapeaux.
2. Mettre à jour les données de démonstration (comptes Déclarant, Validateur, Consultation ; une entité d'une seule personne ; un projet dormant ; des mises à jour en attente).
3. Réécrire le moteur de workflow : circuit unique, raccourcis vers le DSO, envoi groupé aux validateurs, interdiction de valider sa propre saisie, NNO de nouveau exigée si le bailleur devient FVC/GCF.
4. Adapter la matrice RBAC et les menus ; créer le profil Consultation ; lecture sectorielle en option.
5. Construire l'écran de mise à jour, la page de détail d'une mise à jour et l'arrêté semestriel automatique (planificateur interne, comme le moteur de notifications actuel).
6. Adapter le tableau de bord : filtre semestre, KPI FVC complets, indicateurs de suivi, projets dormants.
7. Adapter les notifications : panneau cliquable avec redirection, rappel J-30 semestriel, alerte « dormant » au DSO (e-mail : lot 2).
8. Mettre à jour le README et le manuel d'utilisation ; dérouler les critères de recette.

### 13. Lots de développement
| Lot | Contenu | Objectif |
| --- | --- | --- |
| **Lot 1 — Alignement sur le modèle cible (cette branche)** | L1 modèle cible · L2 panneau de notifications et rappels semestriels · L9 narration en 3 rubriques · L10 vue détail d'une mise à jour · L5 KPI FVC · L6 cofinancement et multi-provinces · L15 cohérence documentaire | Version conforme à la Feuille de route BIS, présentable aux pilotes |
| Lot 2 — Pilote et mise en ligne (hors branche) | L3 hébergement et sécurité · L8 import Excel · L2 e-mail · L7 circuit de demande NNO · L4 KPI REDD+ | Prototype accessible, alimenté par les projets réels des ministères pilotes |
| Lot 3 — Extension (hors branche) | L12 MRV paramétrable · L13 bilan semestriel PDF · L14 délais et escalade · portail public · interopérabilité | Évolution vers un système de production |

Détail des lacunes de référence :

| N° | Lacune | Priorité | Piste |
| --- | --- | --- | --- |
| L1 | Prototype non aligné sur le modèle cible | Critique | Finaliser d'abord le schéma : profils Déclarant, Validateur et Consultation ; table des mises à jour datées (plus d'unicité projet/période) ; instantanés semestriels ; liste des champs soumis à validation ; mention « sans validation entité ». Puis propager en une seule passe (données de démo, routes, interface). |
| L2 | Notifications inachevées | Critique | Panneau cliquable, envoi par e-mail, demandes de validation adressées à tous les validateurs de l'entité, rappel J-30 avant chaque arrêté semestriel. |
| L3 | Hébergement local et sécurité minimale | Critique | Mise en ligne (Supabase ou VPS), sauvegardes automatiques, politique de mots de passe, double authentification pour les profils Admin et DSO. |
| L4 | Indicateurs REDD+ incomplets | Haute | Référentiel des 4 éléments REDD+ (stratégie nationale, niveau de référence, système de surveillance des forêts, système d'information sur les garanties) avec leur statut, et un registre des paiements basés sur les résultats (source, période, tCO₂, montant). |
| L5 | Indicateurs FVC incomplets | Haute | Calcul de ces KPI à partir des données existantes (statut « Concept note », drapeaux NNO) et ajout d'un statut « candidate à l'accréditation », distinct de « accréditée ». |
| L6 | Cofinancements et projets multi-provinces non gérés | Haute | Décision du 4 décembre 2026 : retenu pour le lot 1. Ventilation des financements par bailleur et des localisations par projet, avec une option « National ». |
| L7 | Pas de circuit de demande de NNO | Haute | Formulaire de demande lié au code projet, instruction par le DSO, délais, modèle de lettre ; liste paramétrable des bailleurs soumis à NNO. |
| L8 | Pas d'import en masse | Haute | Modèle Excel standard et import contrôlé (pré-validation, détection des doublons, rapport d'erreurs). |
| L9 | Narration du suivi incomplète | Haute | Ajout des deux champs manquants (gain rapide). |
| L10 | Pas de vue détaillée d'une mise à jour | Haute | Page de détail de chaque mise à jour, avec historique, valeurs avant / après et motif de rejet. |
| L11 | Devise unique (USD) — conservée | Décidé | Décision du 4 décembre 2026 : tous les montants restent saisis en USD ; la conversion est faite par le déclarant. Aucune évolution. |
| L12 | Indicateurs MRV figés | Moyenne | Référentiel d'indicateurs paramétrable (code, unité, secteur, lien CDN). |
| L13 | Reporting non normalisé | Moyenne | Bilan semestriel PDF généré à partir de l'instantané, avec comparaison S1 / S2, et export bailleur standard. |
| L14 | Aucun délai de traitement défini | Moyenne | Délai cible par étape, relance automatique et escalade. |
| L15 | Incohérences entre documents et code | Moyenne | Aligner Feuille de route, manuel et code sur le modèle cible avant diffusion du cahier des charges. |

### 14. Critères de recette du lot 1
- [ ] Un déclarant déclare un projet non FVC : il passe par l'entité puis le DSO, sans étape NNO.
- [ ] Un projet FVC reste « En attente NNO » tant que le DSO n'a pas validé la NNO.
- [ ] Un validateur déclare un projet : le dossier arrive directement au DSO.
- [ ] Une entité d'une seule personne : le dossier arrive au DSO avec la mention « sans validation entité ».
- [ ] Un validateur ne peut pas valider sa propre saisie.
- [ ] Le DSO ne peut pas déclarer de projet.
- [ ] Une demande de validation est visible par tous les validateurs de l'entité ; dès que l'un agit, elle disparaît chez les autres.
- [ ] Une mise à jour de champs libres seuls est publiée sans validation ; une mise à jour de montants attend la validation, et le registre affiche l'ancienne valeur entre-temps.
- [ ] Une modification de dates ou d'avancement est publiée sans validation ; une modification du bailleur vers le FVC/GCF repasse par le DSO et la NNO.
- [ ] Plusieurs mises à jour d'un même projet dans un semestre sont acceptées.
- [ ] L'arrêté semestriel produit un instantané par projet ; un projet sans mise à jour validée est « à actualiser », puis « dormant » au 2e semestre consécutif, sans sortir des KPI.
- [ ] Le rappel J-30 ne part que pour les projets sans mise à jour validée, vers tous les validateurs de l'entité.
- [ ] Le filtre semestre remplace le trimestre dans le tableau de bord.
- [ ] Le profil Consultation ne voit que le registre, en lecture seule ; aucune information NNO n'est visible hors DSO et Administrateur.
- [ ] Un projet cofinancé par deux bailleurs est visible par chacun ; les KPI par bailleur reprennent les parts et le total du projet est leur somme.
- [ ] Ajouter le FVC/GCF comme cofinanceur fait passer le projet par l'étape « En attente NNO ».
- [ ] Un projet sur deux provinces apparaît dans les deux ; un projet « National » apparaît dans sa propre catégorie.
- [ ] Tous les montants sont saisis et affichés en USD.
- [ ] `npm run build` passe côté backend et frontend ; `npm run db:reset` fonctionne.

### 15. Points encore ouverts (ne pas trancher dans le code, prévoir un paramétrage simple)
- Délais maximum de validation (entité, DSO) et escalade.
- Désignation des 3 ministères pilotes ; budget d'hébergement et de maintenance.
- Calendrier d'extension de la NNO aux autres bailleurs.
