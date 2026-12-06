# Plan d'implémentation — Feuille de route BIS

> Document de reprise : toute session de travail (humaine ou Claude Code) repart d'ici.
> Référence fonctionnelle : [FEUILLE_DE_ROUTE_BIS.md](FEUILLE_DE_ROUTE_BIS.md).
> Branche : `feat/feuille-de-route-bis`, **fusionnée dans `main` le 7 décembre 2026** avec l'accord de la MOA. Les évolutions suivantes partent de `main`.

## 1. Règles

- Travail **par lots**, un à la fois ; aucun lot n'est démarré sans validation du lot précédent.
- Dans chaque lot : **schéma d'abord**, puis propagation en une passe (seed, routes, RBAC, frontend).
- Prototype : `schema.sql` et `seed.ts` sont réécrits ; `npm run db:reset` reconstruit la base. Pas de migration.
- La base de démonstration en ligne est **réinitialisée à chaque publication**.
- `backend/src/rbac.ts` reste la source de vérité, reflétée dans `frontend/src/auth/types.ts` **dans le même commit**.
- Chaque lot se termine par : `npm run build` (backend + frontend), `npm run db:reset`, recette du lot, résumé.

## 2. Décisions prises le 04/12/2026 (complètent ou modifient la Feuille de route BIS)

| Sujet | Décision |
| --- | --- |
| MRV saisis dans une mise à jour | Valeurs **cumulées à date** ; le projet affiche la dernière valeur validée. |
| NNO — dépôt | Le déclarant ou le validateur peut joindre la NNO dès la déclaration (facultatif) ; il peut la retélécharger, la supprimer et en déposer une autre tant que le DSO ne l'a pas validée. Sinon, le DSO la téléverse. Le DSO vérifie et valide. |
| NNO — visibilité | Une **icône de signalement** (NNO requise / fournie / validée) est visible de tous les profils au registre et sur la fiche. Le PDF n'est ouvrable que par le DSO, l'Administrateur et les membres de l'entité du projet. **Écart assumé** avec les §2, §8 et §14 de la Feuille de route BIS. |
| Validateur désigné | Tous les validateurs de l'entité sont notifiés ; le premier qui agit traite, les autres ne peuvent plus agir. La désignation nominative est un simple affichage. |
| Membre minimum par entité | Blocage si l'on retire le dernier déclarant ou validateur d'une entité qui a des projets ; sinon avertissement dans la liste des entités. |
| Devises | ~~Affichage au choix XAF, USD, EUR~~ — **remplacé le 05/12/2026 : USD seule devise de la plateforme.** |
| Cofinancement | Le bailleur voit tous les projets qu'il finance (principal ou cofinanceur) ; ses KPI ne comptent que sa part. |
| Multi-provinces | Le projet compte dans chaque province ; les montants sont répartis selon la part (%). |
| E-mail | Boîte d'envoi en base ; envoi réel via `nodemailer` si un SMTP est configuré, sinon journalisation. |
| Import Excel | `exceljs` côté backend. |
| Délais et escalade | Paramétrables ; défaut 15 jours (entité) et 15 jours (DSO). |
| Langue | FR / EN par dictionnaire interne ; les données restent dans leur langue de saisie. |

## 3. Choix techniques du lot A

- **Statuts du registre conservés.** Un projet « Brouillon » porte `date_soumission` : nul = en saisie chez l'auteur ; renseigné = soumis, en attente de la validation de l'entité.
- **Raccourci vers le DSO** : auteur validateur, ou entité ne comptant qu'un seul membre actif (déclarant ou validateur) → passage direct à « Validé tech. » avec `sans_validation_entite = true`.
- **Mise à jour** : table `mises_a_jour` ; les valeurs proposées sont en JSONB (`valeurs_proposees`), les valeurs remplacées sont figées à l'application (`valeurs_avant`) pour la vue avant / après ; les MRV sont dans `indicateurs_mrv` (une ligne par mise à jour).
- **Mise à jour validée** au sens du suivi semestriel = statut `validee`, datée par sa validation DSO. Une mise à jour `publiee` (champs libres seuls) ne fait pas sortir un projet de l'état « à actualiser ».
- **Changement de bailleur vers un bailleur à NNO** : le DSO ne peut valider la mise à jour qu'une fois la NNO du projet validée.
- **Arrêté semestriel** : planificateur interne ; il rattrape tout semestre clos sans instantané (résilience aux coupures). Les valeurs figées sont celles du projet au moment de l'exécution.
- **KPI** : seuls les projets « Actif » sont comptés.

## 3 bis. Choix du lot B (décisions MOA du 04/12/2026)

- **Cofinancement** : table `projet_financements`, une ligne par bailleur (engagé, approuvé, décaissé cumulé, en USD) ; un seul bailleur principal (index unique partiel).
- **Totaux calculés** (écart assumé au §IV) : `projets.bailleur_id` (= principal) et `projets.montant_*` (= somme des lignes) sont conservés mais **recalculés côté serveur dans la même transaction** que l'écriture des lignes ; jamais saisis directement.
- **Multi-provinces** (écart assumé au §136) : table `projet_localisations` avec une part (%) par province, total 100 % ; `projets.est_national` pour un projet « National » (aucune province), catégorie à part au tableau de bord. `projets.localisation_id` = province de plus grande part (NULL si National).
- **Mise à jour** : la proposition contient la **liste complète** des lignes de financement ; le décaissement saisi est celui de la **période**, ajouté au cumul de chaque ligne. GCF parmi les bailleurs (principal ou cofinanceur) → NNO exigée ; validation DSO refusée (409) tant qu'elle n'est pas validée.
- **Instantanés** : parts (`financements`) et provinces (`localisations`, `est_national`) figées en JSONB à l'arrêté.
- **Tableau de bord** : filtre bailleur → part de ce bailleur ; profil Bailleur → sa propre part ; filtre province → montants pondérés par la part ; un projet multi-provinces compte dans chacune. Les indicateurs physiques (CO2, superficie, bénéficiaires) ne sont **pas** répartis.
- **Devise** : ~~affichage XAF / USD / EUR et table `taux_change`~~ — retiré le 05/12/2026 : USD seule devise (§7).

## 3 ter. Choix du lot C (décisions MOA du 05/12/2026)

- **Circuit de demande de NNO** : l'entité (déclarant ou validateur) dépose une **demande** liée au projet (objet, montant demandé en USD, entité accréditée porteuse, justification, dossier PDF facultatif). Le DSO l'**instruit** : `soumise` → `en_instruction` → `complement_demande` (motif ; l'entité complète et resoumet) → `accordee` ou `refusee` (motif). Une seule demande ouverte par projet. **L'entité ne dépose plus la lettre elle-même** : à l'accord, le DSO téléverse la lettre signée, ce qui valide la NNO du projet.
- **Modèle de lettre** : page imprimable pré-remplie (projet, entité, bailleurs, montant, date) ; le DSO l'imprime, la signe et téléverse le PDF signé. Aucune nouvelle dépendance.
- **Délai d'instruction** : paramètre `nno_delai_instruction_jours` (15 jours par défaut, table `parametres`) ; échéance recalculée à chaque (re)soumission ; alerte au DSO à l'échéance dépassée.
- **Liste paramétrable des bailleurs à NNO** : `bailleurs.nno_requise`. **Non rétroactive** : la règle s'applique aux déclarations et aux mises à jour qui ajoutent ce bailleur ; les projets déjà au registre gardent leur statut NNO.
- **REDD+** : référentiel national des 4 éléments (stratégie, niveau de référence, SNSF, SIG) avec **statut** (non démarré / en cours / finalisé / soumis à la CCNUCC) **et % d'avancement**, date, commentaire ; registre des **paiements basés sur les résultats** (source, période, tCO2, montant USD). Saisie par le DSO ; affichage au tableau de bord.

## 4. Lots

| Lot | Contenu | État |
| --- | --- | --- |
| **A** | Lot 1 de la Feuille de route BIS (L1, L2 sans e-mail, L5, L9, L10, L15) | terminé — validé le 04/12/2026 |
| **B** | Cofinancement et multi-provinces (L6) ; devise d'affichage (L11) retirée le 05/12/2026 | validé le 05/12/2026 |
| **C** | Circuit de demande de NNO et liste paramétrable des bailleurs à NNO (L7), REDD+ détaillé (L4) | validé (paiements REDD+ non traités) |
| **D** | Interface FR / EN | validé le 06/12/2026 (§10) |
| **E** | Import Excel (L8), bilan semestriel PDF (L13) | validé le 06/12/2026 (§11) |
| **F** | E-mail (L2), délais et escalade (L14), QR code de vérification des lettres NNO | validé le 07/12/2026 (§12) ; publié sur l'environnement de test |

### Lot A — étapes (un commit par étape, §12 de la Feuille de route BIS)

- [x] 1. Schéma : rôles, mises à jour datées, instantanés, champs soumis à validation, drapeaux — 90c3bff
- [x] 2. Données de démonstration — 46c451f
- [x] 3. Moteur de workflow (circuit unique, raccourcis, envoi groupé, auto-validation interdite, NNO) — b6b149a (+ routes projets/suivi, acces.ts, transaction.ts)
- [x] 4. RBAC et menus, profil Consultation, lecture sectorielle — 69ba0b0
- [x] 5. Écran de mise à jour, détail d'une mise à jour, arrêté semestriel automatique — 8c2e2cd
- [x] 6. Tableau de bord : filtre semestre, KPI GCF, indicateurs de suivi, dormants — 0d78ab3
- [x] 7. Notifications : panneau cliquable, rappel J-30, alerte dormant (5120abf)
- [x] 8. README, manuel, recette (§14) — 9f885f0

### Lot B — étapes

- [x] B1. Schéma : `projet_financements`, `projet_localisations`, `taux_change`, instantanés enrichis, vues — 0889db1
- [x] B2. Données de démonstration (3 projets cofinancés, 1 projet sur deux provinces, 1 projet National, taux) — 6f7c579
- [x] B3. API : contrôles, écriture des lignes et totaux, mise à jour par ligne, NNO cofinanceur, périmètre bailleur, taux — 355f28c
- [x] B4. Écrans : déclaration, mise à jour, fiche, registre, détail de mise à jour — aa83c13
- [x] B5. Tableau de bord : parts par bailleur, provinces pondérées, « National » — 795c607 (+ 0cd5872)
- [x] B6. Sélecteur de devise et gestion des taux — c79fba5 (**retiré** le 05/12/2026 — 01adf1d)
- [x] B7. Documentation et recette

### Lot C — étapes

- [x] C1. Schéma : `bailleurs.nno_requise`, `demandes_nno` (+ événements), `redd_elements`, `redd_paiements`, `parametres`, vue `v_kpi_nno` — c78d809
- [x] C2. Données de démonstration — 4a05009
- [x] C3. API : règle NNO paramétrable, circuit de demande, REDD+, paramètres, RBAC, notifications — 3b91c54
- [x] C4. Écrans : demande et instruction NNO, modèle de lettre, référentiel bailleurs, REDD+, paramètres — dd2281d
- [x] C5. Tableau de bord : délais NNO, bloc REDD+ — 5430a58
- [x] C6. Documentation et recette (§8)

## 5. Recette du lot A (§14 de la Feuille de route BIS) — 4 décembre 2026

Déroulée sur une base de démonstration fraîche (`npm run db:reset`) : script API pour les règles
métier, Playwright pour les écrans des 7 profils (aucune erreur console ou de page).

| Critère §14 | Résultat |
| --- | --- |
| Projet non GCF : entité puis DSO, sans étape NNO | ✅ |
| Projet GCF « En attente NNO » tant que la NNO n'est pas validée par le DSO | ✅ |
| Validateur déclarant : dossier directement au DSO | ✅ |
| Entité d'une seule personne : DSO avec « sans validation entité » | ✅ |
| Un validateur ne valide pas sa propre saisie | ✅ (projet : raccourci DSO, aucune étape entité ; mise à jour : refus 403) |
| Le DSO ne peut pas déclarer de projet | ✅ (403) |
| Demande visible par tous les validateurs, disparaît dès que l'un agit | ✅ (liste « à traiter » et notifications) |
| Champs libres publiés ; montants en attente, registre à l'ancienne valeur | ✅ |
| Dates / avancement publiés ; bailleur → GCF repasse par le DSO et la NNO | ✅ (validation DSO refusée, 409, sans NNO validée) |
| Plusieurs mises à jour dans un semestre | ✅ |
| Arrêté : instantané par projet, à actualiser puis dormant, sans sortir des KPI | ✅ (arrêté rejoué : 0 doublon) |
| Rappel J-30 vers tous les validateurs, projets sans mise à jour validée | ✅ |
| Filtre semestre au tableau de bord | ✅ (Playwright) |
| Consultation : registre seul, lecture ; NNO hors DSO / admin | ✅ avec l'écart décidé : icône d'état NNO visible, PDF et métadonnées réservés à l'entité et au DSO / admin |
| Cofinancement par deux bailleurs ; GCF cofinanceur → NNO | ⏭ lot B |
| Projet sur deux provinces ; catégorie « National » | ⏭ lot B |
| Montants saisis et affichés en USD | ✅ |
| `npm run build` (backend, frontend) ; `npm run db:reset` | ✅ |

Anomalie détectée et corrigée pendant la recette : validation nationale DSO en erreur 500
(paramètre SQL au type ambigu) — commit 1cbc84c.

## 6. Recette du lot B — 4 décembre 2026

Base fraîche (`npm run db:reset`), builds backend et frontend, API et frontend compilé servis sur :4000.
Script API (10 contrôles) et Playwright (12 contrôles, aucune erreur console ou de page).

| Critère | Résultat |
| --- | --- |
| Contrôles de saisie : deux principaux, parts ≠ 100 %, approuvé > engagé, projet actif sans bailleur | ✅ (400) |
| Cofinancement par deux bailleurs : totaux = somme des lignes, principal et province principale déduits | ✅ |
| GCF cofinanceur à la déclaration → NNO exigée | ✅ |
| Projet « National » : aucune province ; catégorie « National » au tableau de bord une fois actif | ✅ |
| Mise à jour ajoutant le GCF en cofinanceur → validation DSO refusée sans NNO | ✅ (409) |
| Mise à jour validée : décaissement de la période ajouté au cumul de chaque ligne | ✅ |
| Le bailleur voit les projets qu'il cofinance ; ses KPI = sa part (91,9 M USD engagés = somme des lignes GCF) | ✅ |
| Fiche : tableau de cofinancement, provinces avec leur part | ✅ (Playwright) |
| Devise d'affichage XAF / USD / EUR, taux et date affichés, choix mémorisé | ✅ (Playwright) |
| Taux : saisie DSO (USD), EUR refusé, déclarant refusé, taux le plus récent appliqué | ✅ (201 / 400 / 403) |
| Arrêté rejoué avec parts et provinces figées | ✅ |
| `npm run build` (backend, frontend) ; `npm run db:reset` ; `npm run lint` | ✅ (lint : 7 erreurs préexistantes sur `main`, aucune nouvelle) |

Anomalie corrigée pendant la recette : l'évolution aux arrêtés ignorait la part du bailleur — 0cd5872.

Limites relevées à cette recette, traitées le 05/12/2026 (§7) : correction d'instantané sans les
parts figées, colonne héritée `bailleur_principal`, projet « National » de démonstration en brouillon.
Les indicateurs physiques (CO2, superficie, bénéficiaires) restent ceux du projet entier (choix validé).

## 7. Ajustements du 05/12/2026 (avant le lot C)

Décisions MOA :

| Sujet | Décision | Commit |
| --- | --- | --- |
| Devise | Retrait de la devise d'affichage (XAF / EUR, taux de change) : **USD seule devise** | 01adf1d |
| `projets.bailleur_principal` | Colonne héritée supprimée (bailleurs = lignes `projet_financements`) | 1ac571a |
| Projet « National » de démo | 2026-011 intégré au registre (Actif, amont non financé) | 6f43b33 |
| Correction d'instantané | Montants corrigés **par ligne** de financement, totaux recalculés ; provinces avec parts | a6a32d5 |
| GCF | « GCF » remplace « FVC » et « FVC/GCF » partout (code bailleur `GCF`) | 85f861e |
| AND | « AND » (Autorité Nationale Désignée) remplace « AGADEV » ; comptes de démo en `@and.ga` | 65ab1e7 |

Noms techniques d'abord conservés, puis renommés le 05/12/2026 à la demande de la MOA (voir §9).

Recette (base fraîche, API et frontend compilé sur :4000) :

| Contrôle | Résultat |
| --- | --- |
| Recette du lot A (circuits, NNO, mises à jour, arrêtés, notifications, consultation) | ✅ 20/20 |
| Recette API du lot B (cofinancement, provinces, National, NNO GCF cofinanceur, périmètre bailleur) | ✅ 9/9 |
| Correction d'instantané par ligne : refus des totaux directs (400), parts ≠ 100 % (400), DSO (403) ; totaux recalculés | ✅ 4/4 |
| Écrans (Playwright) : USD seul, plus d'onglet Taux de change, libellés AND / GCF, catégorie National, projet 2026-011 au registre, aucune erreur console | ✅ 12/12 |
| `npm run build` (backend, frontend) ; `npm run db:reset` ; `npm run lint` | ✅ (lint : 7 erreurs préexistantes sur `main`) |

## 8. Recette du lot C — 5 décembre 2026

Base fraîche (`npm run db:reset`) avant chaque script, builds backend et frontend, API et frontend
compilé servis sur :4000. Aucune erreur console ou de page dans les visites Playwright.

| Contrôle | Résultat |
| --- | --- |
| Lecture et cloisonnement : DSO voit tout, entité ses seules demandes (404 sinon), bailleur refusé (403), aucun nom de fichier exposé | ✅ |
| Complément : l'entité complète (dossier PDF), échéance recalculée ; le DSO ne complète pas (403) | ✅ |
| Instruction puis accord : lettre obligatoire, faux PDF refusé (400), double instruction refusée (409), NNO du projet validée | ✅ |
| Lettre signée lisible par l'entité du projet seulement ; l'entité ne téléverse plus la lettre (403) | ✅ |
| Une seule demande ouverte par projet (409) ; refus avec motif obligatoire (400 sinon) ; nouvelle demande après refus | ✅ |
| Projet sans bailleur à NNO ou NNO déjà accordée : demande refusée (409) ; autre entité (403) | ✅ |
| Notifications : demande à instruire et `NNO_EN_RETARD` (DSO), complément (entité), décision (demandeur) | ✅ |
| Paramètre de délai : borne (400), clé inconnue (404), déclarant (403), nouvelle échéance à 20 jours | ✅ |
| Liste des bailleurs à NNO : GCF seul par défaut, inscription / retrait journalisés | ✅ |
| REDD+ : lecture tableau de bord ; incohérence statut / % (400) ; déclarant (403) ; paiements créés, modifiés, supprimés | ✅ |
| **Recette API lot C** | ✅ 49/49 |
| Écrans : fiche (bloc NNO), liste et détail, complément, instruction, lettre imprimable, accord, référentiel, paramètres, REDD+ | ✅ 22/22 |
| Tableau de bord : tâches NNO (DSO, entité), bloc délais NNO (lecture globale), bloc REDD+ (dont bailleur) | ✅ 10/10 |
| Non-régression : lot A 20/20 (dépôt de lettre de secours par le DSO), lot B API 9/9 et écrans 12/12, corrections d'instantané 4/4 | ✅ |
| `npm run build` (backend, frontend) ; `npm run db:reset` ; `npm run lint` | ✅ (lint : 7 erreurs préexistantes) |

Suites décidées par la MOA (05/12/2026) :
- Modèle de lettre : texte générique, à aligner sur le modèle officiel de l'AND.
- **Paiements REDD+ non traités pour le moment** : retirés des écrans, du tableau de bord et des
  données de démonstration (table et API conservées, sans écran).
- Case « soumis à NNO » d'un bailleur et trace d'audit : désormais dans **une seule transaction**.
- Noms techniques renommés (AND → AND, GCF → GCF), voir §9.

## 9. Renommage des noms techniques — 5 décembre 2026

Décision MOA : « AND » et « GCF » partout, y compris dans les noms techniques et les archives.

| Avant | Après |
| --- | --- |
| Base et utilisateur PostgreSQL `agadev` (Docker, `.env.example`, `config.ts`) | `and_registre` (« and » seul est un mot réservé SQL) |
| `institutions.statut_membre_agadev` | `statut_membre_and` |
| `projets.est_fvc`, index, vues (`nb_projets_fvc`…), code (`estFvcProjet`, `BlocFvc`…) | `est_gcf`, `nb_projets_gcf`, `estGcfProjet`, `BlocGcf`… |
| Clés du navigateur `agadev_token`, `agadev:brouillon…` | `and_token`, `and:brouillon…` (reconnexion nécessaire une fois) |
| Recueil : clés `agadev_recueil_*` | `and_recueil_*`, avec reprise automatique des retours déjà saisis |
| Prototype `AGADEV_Dashboard_Prototype_v2.html`, dossier `recueil/agadev-dashboard/` | `AND_Dashboard_Prototype_v2.html`, `recueil/and-dashboard/` |
| Mot de passe de démonstration `Agadev2026!` | `And2026!` |
| Libellés « AGADEV » et « FVC » des documents (y compris la Feuille de route) | « AND » et « GCF » |

Seul le nom du dossier du dépôt (`agadev-dashboard`) est inchangé : il est utilisé par le poste
de travail et le déploiement (`/var/www/tb`). Publication sur l'environnement de test : la base
Docker existante (`agadev`) devra être recréée en `and_registre` (réinitialisation prévue).

## 10. Lot D — interface FR / EN (6 décembre 2026)

Décision du 04/12/2026 : dictionnaire interne, sans dépendance ; les données restent dans leur
langue de saisie.

| Élément | Choix |
| --- | --- |
| Socle | `frontend/src/i18n/index.ts` : `t('texte français', { variables })`. Le français est la langue source et la clé ; en anglais, `t()` cherche dans `i18n/en.ts` et, à défaut, affiche le français (jamais de clé brute). |
| Changement de langue | Sélecteur FR / EN sur le portail de connexion et dans la barre latérale (bouton unique quand elle est repliée). Choix mémorisé dans le navigateur (`and_langue`), attribut `lang` du document mis à jour. Le changement **recharge la page** : les libellés définis au niveau des modules sont recalculés sans état global réactif. |
| Données non traduites | Noms de projets, entités, secteurs, provinces, bailleurs, programmes, commentaires, motifs, journal d'audit (actions). |
| Codes système traduits à l'affichage | Statuts du registre et des projets, types d'action, pipeline, catégories d'entité, qualités, étapes, éléments REDD+ (référentiel fixe) : la valeur stockée reste en français, seul l'affichage passe par `t(valeur)`. Les valeurs envoyées à l'API ne changent pas. |
| Messages du serveur | Traduits en un point unique, l'intercepteur axios (`api/client.ts`) ; un message non répertorié (avec données variables) s'affiche en français. |
| Notifications | Enregistrées en français (trace de ce qui a été notifié, jamais modifiée) ; traduites à l'affichage : titre « Libellé — CODE » par le dictionnaire, message par une table de modèles (`i18n/notifications.ts`, à tenir alignée sur `backend/src/notifications.ts` et les routes). |
| Nombres et dates | Séparateurs selon la langue (`locale()` : fr-FR / en-GB) ; dates au format JJ/MM/AAAA dans les deux langues ; montants toujours en USD. |
| Lettre de non-objection | Document officiel : **toujours en français**, quelle que soit la langue de l'interface (`tFr`). |
| Terminologie anglaise | « NNO » conservé comme sigle (*no-objection letter (NNO)*) pour rester cohérent avec les codes affichés ; « AND » reste le nom de l'Autorité ; « semestre » → *half-year* (S1/S2 → H1/H2). |
| Contrôle | `npm run i18n:verifier` (frontend) : liste les textes passés à `t()` sans traduction anglaise ; code de sortie 1 s'il en manque. |

Recette du 06/12/2026 :

| Contrôle | Résultat |
| --- | --- |
| Conversion des textes de l'interface (809 textes, 24 fichiers) et dictionnaire (≈ 970 entrées, dont messages du serveur et codes système) | ✅ `i18n:verifier` : toutes traduites |
| Écrans en anglais (portail, accueil, registre, fiche, déclaration, mises à jour, NNO, entités, administration, panneaux À traiter et Notifications) — DSO, déclarant, validateur | ✅ sans erreur JavaScript |
| Non-régression en français (mêmes écrans) | ✅ libellés et formats inchangés |
| `npm run build` (frontend) ; `npm run lint` | ✅ (lint : 7 erreurs préexistantes) |

Limites connues : les messages du serveur contenant une donnée variable (ex. « Soumission
impossible : le projet est « … » ») restent en français ; les champs de date natifs suivent la
langue du navigateur ; le manuel utilisateur reste en français.


## 11. Lot E — exports, bilan semestriel, import Excel (6 décembre 2026)

Décisions MOA du 06/12/2026 : exports réservés à l'Administrateur, au DG et au DSO ; bilan en
page imprimable (PDF par le navigateur) avec export Excel ; import par les entités (brouillons)
et reprise initiale par l'Administrateur.

| Élément | Choix |
| --- | --- |
| Exports (L14) | Générés **côté serveur** (`exceljs`, `backend/src/exports/`) : `POST /api/exports` (`registre:export`), formats Excel et CSV, langue de l'interface. Chaque fichier porte une feuille « Informations » (jeu, filtres, auteur, date). CSV protégé contre l'injection de formules. **Chaque export est journalisé** (`EXPORT`, jeu, filtres, nombre de lignes). |
| Bouton « Exporter » | Composant unique `BoutonExporter` dans l'en-tête de chaque page : registre (projets, entités), fiche projet, tableau de bord, mises à jour, demandes de NNO, administration (journal d'audit, entités), bilan. Il reprend **les filtres affichés** ; PDF = impression du navigateur, journalisée (`POST /api/exports/journal`). Masqué sans `registre:export`. |
| Périmètre | Le serveur réapplique le périmètre RBAC : demandes de NNO avec `nno:manage`, journal d'audit avec `admin:dashboard`, entités sans coordonnées de contact et limitées aux entités validées sans `entite:manage`. |
| Tableau de bord exporté | Recalculé côté serveur selon les mêmes règles que l'écran : valeurs figées d'un semestre clos, part du bailleur filtré, pondération par la part de la province. |
| Bilan semestriel (L13) | `/bilan` (`bilan:read` : Admin, DG, DSO ; par entité pour les membres depuis le §11.2). Calculé sur les **instantanés** d'un arrêté, comparé à l'arrêté précédent : synthèse, secteurs, provinces (pondérées), bailleurs (part propre), projets. Page A4 paysage imprimable et export Excel (6 feuilles). |
| Import Excel (L8) | `/import` (`projet:import`). Modèle téléchargeable (feuilles Projets, Financements, Provinces reliées par le code projet, listes autorisées du profil, mode d'emploi FR/EN). **Analyse à blanc** avec erreurs par feuille, ligne et colonne ; à l'exécution le serveur **refait l'analyse** et crée tout en **une transaction** (tout ou rien). Mêmes contrôles que la saisie (`creationSchema`, `controlerProjet`, NNO). |
| Modes d'import | Déclarant / validateur : projets de **son entité** (validée), en **brouillon non soumis**, circuit habituel ensuite. Administrateur : **reprise initiale**, toutes entités, projets « Actif », **motif obligatoire**. Journal : une entrée `CREATION` par projet et une entrée `IMPORT`. |
| Limites de fichier | `.xlsx` seulement (signature ZIP contrôlée, pas seulement l'extension), 2 Mo, 500 projets ; fichier traité **en mémoire**, jamais écrit sur disque. |
| Semestres en anglais | S1/S2 → **H1/H2** partout (interface et exports) : `libSemestre()` dans `lib/format.ts` et `exports/libelles.ts`. |

Recette du 06/12/2026 :

| Contrôle | Résultat |
| --- | --- |
| Exports API par profil : Admin / DG / DSO autorisés ; DG refusé sur journal d'audit et NNO (403) ; déclarant et bailleur refusés (403) ; demande invalide (400), projet inconnu (404) | ✅ |
| Exports depuis l'interface : registre filtré (2 lignes = écran), tableau de bord filtré Estuaire (9 M USD = écran), semestre clos S2 2025 filtré GCF (91,9 M USD = valeurs figées), entrée `EXPORT` au journal | ✅ |
| Bilan : totaux provinces et bailleurs = 129,2 M USD (= synthèse), accès limité à Admin / DG / DSO, aperçu d'impression A4 | ✅ |
| Import API et interface : erreurs par ligne (doublon, code existant, secteur inconnu, date impossible 31/02, parts ≠ 100 %, bailleur inconnu), rien d'enregistré en cas d'erreur, brouillons d'entité, reprise Admin avec motif obligatoire, messages traduits en anglais, refus d'un faux fichier et des profils sans droit | ✅ |
| Non-régression : parcours de bout en bout (lots A–D) après `npm run db:reset` ; `npm run i18n:verifier` | ✅ |
| `npm run build` (backend, frontend) ; `npm run lint` | ✅ (lint : 7 erreurs préexistantes) |

Dépendances : `exceljs` ajouté ; `npm audit fix` appliqué ; `uuid` forcé en 11.1.1 (`overrides`,
version corrigée, compatible avec `exceljs`). Restent **6 alertes modérées**, toutes issues de
`glob` (via `archiver` et `unzipper`, dépendances d'`exceljs`) : aucune version corrigée n'est
compatible, et le code concerné (archivage de dossiers, effacement de fichiers sur disque) n'est
jamais exécuté par la plateforme, qui produit et lit les classeurs en mémoire. À lever avec une
prochaine version d'`exceljs`.

### 11.1 Ajustements du 6 décembre 2026 (retours MOA sur le lot E)

| Décision MOA | Réalisation |
| --- | --- |
| Journal d'audit exportable par l'**Administrateur seul** | Permission `audit:export` (Admin) ; bouton masqué pour le DSO ; 403 côté serveur. |
| **DG en lecture** sur les demandes de NNO (liste, détail, export), sans action | Permission `nno:read` ; entrée « Demandes NNO » ; pièces et lettres lisibles. |
| **Signature des lettres de NNO par le DG** (seul habilité), en commençant par une validation d'un clic tracée ; la signature électronique viendra plus tard | Permission `nno:sign` (DG seul, ni DSO ni Admin). Nouveaux états `a_signer` et `signee`. Le DSO prépare la lettre (bloc de signature au nom du DG) et la soumet ; le DG signe (journal : `VALIDATION`, à son nom) ou renvoie au DSO avec un motif ; le DSO téléverse ensuite la lettre signée et scannée (impossible avant la signature). L'entité suit l'étape, ne voit pas le motif d'un renvoi et ne lit la lettre qu'après l'intégration. Délai de signature paramétrable (`nno_delai_signature_jours`, 7 j par défaut), distinct du délai d'instruction ; retards signalés au DG et au DSO. « À traiter », notifications, tableau de bord (lettres à la signature / à intégrer) et export à jour. |
| **Exports ouverts aux membres d'entité** (déclarants et validateurs), limités aux **projets de leur entité** | `registre:export` ajouté aux membres ; `perimetreExport` exclut la lecture sectorielle ; rappel « Périmètre : projets de votre entité uniquement » dans la feuille « Informations ». Pas d'export des entités ni du bilan ; bouton masqué en conséquence (onglet Entités, fiche d'un projet d'une autre entité). |
| Messages de l'import précis ; toutes les erreurs en une analyse | Messages avec la limite en cause (« 3 caractère(s) au moins », « doit être supérieur ou égal à 0 »…), ligne et colonne exactes, FR/EN. Toutes les incohérences d'un projet (financements, provinces, dates) sont listées ensemble, même si un champ est aussi en erreur. |

Recette des ajustements (06/12/2026) :

| Contrôle | Résultat |
| --- | --- |
| Circuit complet par l'API : refus d'accorder avant signature (409), DSO et Admin ne signent pas (403), renvoi sans motif refusé (400), renvoi puis nouvelle soumission, signature, intégration ; lettre invisible de l'entité avant intégration (404) puis visible ; motif du renvoi masqué à l'entité ; signature tracée au journal | ✅ 20/20 |
| Écrans : DSO (soumission, « À traiter », intégration), DG (bloc Signature, lettre à son nom, signature), entité (étape visible, pas de lettre), anglais | ✅ sans erreur JavaScript |
| Exports : journal (Admin 200 ; DSO, DG, déclarant 403) ; NNO (DG 10 lignes, entité 2) ; déclarant 6 projets exportés pour 8 visibles (lecture sectorielle exclue) ; entités et bilan refusés aux membres ; fiche d'une autre entité 404 ; bailleur 403 | ✅ |
| Import : 6 erreurs d'un même projet signalées ensemble (FR et EN) ; non-régression de l'import | ✅ |
| Non-régression : parcours de bout en bout ; `i18n:verifier` ; `npm run build` ; `npm run lint` | ✅ (lint : 7 erreurs préexistantes) |

### 11.2 Dépôt direct d'une NNO déjà obtenue et bilan par entité (6 décembre 2026)

| Décision MOA | Réalisation |
| --- | --- |
| **Dépôt de secours conservé, restreint aux NNO déjà obtenues** : lettre signée avant la plateforme, ou NNO d'un projet du **même périmètre** réutilisée. **Tout nouveau projet sans NNO suit le circuit de demande avec signature du DG.** | `POST /api/projets/:id/nno` (DSO, Admin) exige une **origine** (`anterieure` : PDF, date de signature non future, référence facultative ; `meme_perimetre` : projet source à NNO validée, PDF facultatif — à défaut, la lettre source est **copiée** sous un nom propre) et un **motif**. Refus (409) si une demande de NNO est en cours sur le projet. Nouvelles colonnes `projets.nno_origine` (`circuit`, `anterieure`, `meme_perimetre`), `nno_reference`, `nno_source_projet_id` ; l'accord par le circuit pose `circuit`. La validation par le DSO reste une étape distincte. Journal : `depot_direct` / `remplacement_direct` avec origine, motif, référence, date et projet source. Fiche projet : formulaire guidé (rappel du circuit DG), lignes « Origine », « Date de la lettre », « Référence » ; libellé « Accordée — lettre signée du DSO » corrigé. Référence et projet source masqués hors entité / DSO / Admin / DG. Liste des NNO réutilisables : `GET /api/projets/nno-sources` (`nno:manage`). |
| **Bilan semestriel par entité** | Permission `bilan:read:own` pour les membres d'entité (déclarants et validateurs) : bilan et export de **leur seule entité** (paramètre ignoré s'ils en demandent une autre). Admin, DG, DSO : toutes entités ou une entité choisie (sélecteur, `?entite=`) ; nom de l'entité dans le sous-titre, l'impression et le titre de l'export. Entrée « Bilan semestriel » ajoutée au menu des membres. |

Recette (06/12/2026) :

| Contrôle | Résultat |
| --- | --- |
| Dépôt direct par l'API : déclarant refusé (403) ; sans motif, sans date, date future, sans PDF, faux PDF, sans source, source sans NNO validée (400) ; demande en cours (409) ; lettre antérieure et reprise même périmètre (fichier copié, lettre source intacte) ; masquage pour le bailleur ; journal ; retrait remettant l'origine à zéro | ✅ 21/21 |
| Bilan par l'API : DG global et par entité ; déclarant et validateur limités à leur entité (paramètre ignoré) ; bailleur 403 ; somme des bilans par entité = bilan global ; exports (membre : son entité ; DG : entité choisie ; bailleur 403) | ✅ 10/10 |
| Écrans : formulaire de dépôt (bouton inactif tant qu'il est incomplet, absent si une demande est en cours), origines affichées, validation ; sélecteur d'entité du DG ; bilan titré à l'entité pour le déclarant ; validateur en anglais ; pas de bilan pour le bailleur | ✅ 20/20, sans erreur JavaScript |
| Non-régression : circuit NNO/DG (API et écrans), parcours de bout en bout, import ; `i18n:verifier` ; `npm run build` ; `npm run lint` | ✅ (lint : 7 erreurs préexistantes) |

## 12. Lot F — e-mails, délais et escalade, QR code des lettres NNO (6 décembre 2026)

Décisions MOA du 06/12/2026 :

| Sujet | Décision | Réalisation |
| --- | --- | --- |
| QR code sur la lettre de NNO (modernité, vérification de l'authenticité) | Page de vérification **publique** par lien non devinable ; contenu « essentiel » | `demandes_nno.code_verification` (32 hex, 122 bits aléatoires). QR stylisé (modules arrondis, repères d'angle, logo AND, correction H, lien en majuscules pour un QR peu dense) dans un encart « Authenticité vérifiable ». `/verifier/:code` bilingue : authentique ou non, statut (en vigueur, révoquée, signée en cours d'intégration, refusée, non encore signée), n°, date de signature, signataire, projet, entité ; ni montant, ni pièce, ni PDF. 30 vérifications/min/adresse ; `trust proxy` limité aux proxys locaux et privés. Code transmis au DSO, à l'Admin et au DG seulement. |
| E-mails (L2) | Seulement les **actions attendues** et les **retards / escalades** | Déclencheur SQL → `emails_sortants` ; `src/courriel.ts` (nodemailer 10) toutes les minutes ; 3 tentatives puis échec ; e-mail annulé si le dossier est traité avant l'envoi. Texte + HTML en français, lien `APP_URL`. |
| SMTP en test | **Pas d'envoi réel** ; boîte d'envoi consultable par l'Admin ; SMTP activable plus tard via `.env` | Administration → Boîte d'envoi (`admin:system`) : état SMTP, filtres, détail, renvoi journalisé. Variables `SMTP_*`, `APP_URL`, `EMAIL_INTERVAL_MS`. |
| Délais et escalade (L14) | Relance à l'échéance puis **escalade** après un second délai : entité → DSO, DSO → DG ; 15 j / 15 j | Paramètres `delai_validation_entite_jours` (15), `delai_validation_dso_jours` (15), `delai_escalade_jours` (7). `RETARD` à qui doit agir, `ESCALADE` au niveau supérieur ; instruction NNO en retard → DG. Alertes retirées dès que le dossier avance, recalculées dès qu'un délai change. |

Aussi : `npm audit fix` du frontend (22 alertes, dont axios, react-router, vite → 0). Backend : 6 alertes modérées `glob` (via exceljs) toujours acceptées.

Recette (06/12/2026) :

| Contrôle | Résultat |
| --- | --- |
| QR : code réservé au DSO, à l'Admin et au DG (pas à l'entité), codes distincts ; vérification publique (valide, non signée, refusée, révoquée après invalidation, code inconnu ou mal formé) ; ni montant, ni pièce ; lettre avec QR ; page publique FR/EN | ✅ 18/18 |
| QR **réellement décodé** (jsQR) depuis la lettre à l'écran (113 px, ×2, ×3) ; l'URL décodée ouvre « Lettre authentique et en vigueur » | ✅ |
| Boîte d'envoi : Admin seul (DSO, DG 403) ; sans SMTP aucun e-mail en attente ; pas d'e-mail pour les décisions ni les dormants ; e-mails d'action, de retard et d'escalade ; renvoi | ✅ |
| Envoi réel vers un SMTP de capture local : 33 e-mails envoyés = 33 reçus, expéditeur, sujet `[AND]`, HTML, lien ; SMTP coupé : échec après 3 tentatives, erreur enregistrée, renvoi possible | ✅ |
| Délais : relances au bon destinataire, escalades au bon niveau ; délai d'escalade 180 j → seules restent les escalades des dossiers en attente depuis plus de 195 j ; retour à 7 j → recréées ; délai entité 180 j → relances retirées ; valeur hors bornes 400 | ✅ |
| Écrans : boîte d'envoi (bandeau SMTP, détail), paramètres de délai, onglet absent pour le DSO, escalade dans la cloche du DG, en anglais | ✅ sans erreur JavaScript |
| Non-régression : circuit NNO/DG (API, écrans), dépôt direct et bilan par entité, parcours complet, import ; `i18n:verifier` ; `npm run build` ; `npm run lint` | ✅ (lint : 7 erreurs préexistantes) |

À la publication sur le VPS de test : renseigner `APP_URL=https://tb.eclat-laverie.com` dans le `.env` du serveur, laisser `SMTP_HOST` vide (pas d'envoi réel).

## 13. Nettoyage du code avant publication (7 décembre 2026)

Avant la fusion sur `main` et la publication sur le VPS de test :
- **ESLint à zéro** (les 7 erreurs préexistantes sont corrigées) : contexte des toasts et constantes du circuit sortis des fichiers de composants (`components/toastContexte.ts`, `lib/etapes.ts`), `tauxDecaissement` déplacé dans `lib/format.ts`, état de chargement initial de `AuthContext` calculé sans effet.
- **Code mort retiré** : `ERROR_MESSAGES` (frontend) et ses traductions orphelines, `ROLE_LABELS` (backend), types `ChampLibre` / `ChampValide`, garde `requireRole` (inutilisée).
- **Fichiers inutilisés retirés** : restes du gabarit Vite (`hero.png`, `react.svg`, `vite.svg`, `public/icons.svg`, `frontend/README.md`) et copie racine du prototype (l'original reste dans `recueil/and-dashboard/`).
- Libellé d'accessibilité des étapes du circuit traduit.

| Contrôle | Résultat |
| --- | --- |
| `tsc` (aussi avec `--noUnusedLocals`), `npm run lint`, `i18n:verifier`, `npm run build` | ✅ 0 erreur |
| Non-régression : QR (18/18), circuit NNO/DG, dépôt direct et bilan par entité, lot F (API et écrans), parcours complet, import | ✅ sans erreur JavaScript |

## 14. Documents alignés sur la version du 7 décembre 2026

- `docs/FEUILLE_DE_ROUTE_BIS.md` : révision du 7 décembre (état des lots, circuit NNO avec signature du DG et QR code, délais et escalade, e-mails, exports, import, bilan, matrice des droits, schéma à 23 tables, décisions MOA au §16, points ouverts). Copie et version Word dans le dossier `Livrables` (hors dépôt).
- Harnais de cadrage : version 1.2 (Word, hors dépôt) ; « Modèle proposé » aligné sur le prototype, décisions marquées « Décidé », points ouverts E13 / E14.
- Recueil des améliorations (`recueil/index.html`, servi sous `/recueil/`) : lien vers l'application en ligne, comptes de démonstration, scénarios par profil, questions du Harnais v1.2, état des lacunes L1 à L15.
- `MANUEL_UTILISATION.md` : lots D, E et F (langue, À traiter, exports, import, bilan, signature du DG, QR code, délais, boîte d'envoi). Le manuel Word des livrables reste à régénérer.
- Maquette statique V2 déplacée dans `archives/OFF/` (bandeau « OFF », plus servie). Hors dépôt, les autres sites statiques (maquette V1, ancienne copie du Recueil, ancien paquet zip) sont rangés dans `OFF_sites_statiques_archives/`.
