# Plan d'implémentation — Feuille de route BIS

> Document de reprise : toute session de travail (humaine ou Claude Code) repart d'ici.
> Référence fonctionnelle : [FEUILLE_DE_ROUTE_BIS.md](FEUILLE_DE_ROUTE_BIS.md).
> Branche : `feat/feuille-de-route-bis` (créée depuis `main`). Aucune fusion ni poussée sur `main` sans accord.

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
| Devises | Affichage au choix **XAF, USD, EUR**. **Toute saisie se fait en USD** ; la conversion n'intervient qu'à l'affichage (table de taux gérée par le DSO ; EUR/XAF = 655,957). |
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
- **Mise à jour** : la proposition contient la **liste complète** des lignes de financement ; le décaissement saisi est celui de la **période**, ajouté au cumul de chaque ligne. FVC/GCF parmi les bailleurs (principal ou cofinanceur) → NNO exigée ; validation DSO refusée (409) tant qu'elle n'est pas validée.
- **Instantanés** : parts (`financements`) et provinces (`localisations`, `est_national`) figées en JSONB à l'arrêté.
- **Tableau de bord** : filtre bailleur → part de ce bailleur ; profil Bailleur → sa propre part ; filtre province → montants pondérés par la part ; un projet multi-provinces compte dans chacune. Les indicateurs physiques (CO2, superficie, bénéficiaires) ne sont **pas** répartis.
- **Devise** : saisie et stockage en USD ; affichage XAF / USD / EUR au choix (mémorisé dans le navigateur). Table `taux_change` (XAF par unité, datée, sourcée) : USD/XAF saisi par le DSO (onglet Administration → Taux de change ; historique conservé), EUR/XAF = 655,957 fixe. Taux USD de démonstration : 600, signalé comme tel. Sans taux en vigueur, l'affichage reste en USD.

## 4. Lots

| Lot | Contenu | État |
| --- | --- | --- |
| **A** | Lot 1 de la Feuille de route BIS (L1, L2 sans e-mail, L5, L9, L10, L15) | terminé — validé le 04/12/2026 |
| **B** | Cofinancement et multi-provinces (L6), devise d'affichage XAF / USD / EUR (L11) | terminé — en attente de validation |
| C | Circuit de demande de NNO et liste paramétrable des bailleurs à NNO (L7), REDD+ détaillé (L4) | à faire |
| D | Interface FR / EN | à faire |
| E | Import Excel (L8), bilan semestriel PDF (L13) | à faire |
| F | E-mail (L2), délais et escalade (L14) | à faire |

### Lot A — étapes (un commit par étape, §12 de la Feuille de route BIS)

- [x] 1. Schéma : rôles, mises à jour datées, instantanés, champs soumis à validation, drapeaux — 90c3bff
- [x] 2. Données de démonstration — 46c451f
- [x] 3. Moteur de workflow (circuit unique, raccourcis, envoi groupé, auto-validation interdite, NNO) — b6b149a (+ routes projets/suivi, acces.ts, transaction.ts)
- [x] 4. RBAC et menus, profil Consultation, lecture sectorielle — 69ba0b0
- [x] 5. Écran de mise à jour, détail d'une mise à jour, arrêté semestriel automatique — 8c2e2cd
- [x] 6. Tableau de bord : filtre semestre, KPI FVC, indicateurs de suivi, dormants — 0d78ab3
- [x] 7. Notifications : panneau cliquable, rappel J-30, alerte dormant (5120abf)
- [x] 8. README, manuel, recette (§14) — 9f885f0

### Lot B — étapes

- [x] B1. Schéma : `projet_financements`, `projet_localisations`, `taux_change`, instantanés enrichis, vues — 0889db1
- [x] B2. Données de démonstration (3 projets cofinancés, 1 projet sur deux provinces, 1 projet National, taux) — 6f7c579
- [x] B3. API : contrôles, écriture des lignes et totaux, mise à jour par ligne, NNO cofinanceur, périmètre bailleur, taux — 355f28c
- [x] B4. Écrans : déclaration, mise à jour, fiche, registre, détail de mise à jour — aa83c13
- [x] B5. Tableau de bord : parts par bailleur, provinces pondérées, « National » — 795c607 (+ 0cd5872)
- [x] B6. Sélecteur de devise et gestion des taux — c79fba5
- [x] B7. Documentation et recette

## 5. Recette du lot A (§14 de la Feuille de route BIS) — 4 décembre 2026

Déroulée sur une base de démonstration fraîche (`npm run db:reset`) : script API pour les règles
métier, Playwright pour les écrans des 7 profils (aucune erreur console ou de page).

| Critère §14 | Résultat |
| --- | --- |
| Projet non FVC : entité puis DSO, sans étape NNO | ✅ |
| Projet FVC « En attente NNO » tant que la NNO n'est pas validée par le DSO | ✅ |
| Validateur déclarant : dossier directement au DSO | ✅ |
| Entité d'une seule personne : DSO avec « sans validation entité » | ✅ |
| Un validateur ne valide pas sa propre saisie | ✅ (projet : raccourci DSO, aucune étape entité ; mise à jour : refus 403) |
| Le DSO ne peut pas déclarer de projet | ✅ (403) |
| Demande visible par tous les validateurs, disparaît dès que l'un agit | ✅ (liste « à traiter » et notifications) |
| Champs libres publiés ; montants en attente, registre à l'ancienne valeur | ✅ |
| Dates / avancement publiés ; bailleur → FVC repasse par le DSO et la NNO | ✅ (validation DSO refusée, 409, sans NNO validée) |
| Plusieurs mises à jour dans un semestre | ✅ |
| Arrêté : instantané par projet, à actualiser puis dormant, sans sortir des KPI | ✅ (arrêté rejoué : 0 doublon) |
| Rappel J-30 vers tous les validateurs, projets sans mise à jour validée | ✅ |
| Filtre semestre au tableau de bord | ✅ (Playwright) |
| Consultation : registre seul, lecture ; NNO hors DSO / admin | ✅ avec l'écart décidé : icône d'état NNO visible, PDF et métadonnées réservés à l'entité et au DSO / admin |
| Cofinancement par deux bailleurs ; FVC cofinanceur → NNO | ⏭ lot B |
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
| FVC cofinanceur à la déclaration → NNO exigée | ✅ |
| Projet « National » : aucune province ; catégorie « National » au tableau de bord une fois actif | ✅ |
| Mise à jour ajoutant le FVC en cofinanceur → validation DSO refusée sans NNO | ✅ (409) |
| Mise à jour validée : décaissement de la période ajouté au cumul de chaque ligne | ✅ |
| Le bailleur voit les projets qu'il cofinance ; ses KPI = sa part (91,9 M USD engagés = somme des lignes FVC) | ✅ |
| Fiche : tableau de cofinancement, provinces avec leur part | ✅ (Playwright) |
| Devise d'affichage XAF / USD / EUR, taux et date affichés, choix mémorisé | ✅ (Playwright) |
| Taux : saisie DSO (USD), EUR refusé, déclarant refusé, taux le plus récent appliqué | ✅ (201 / 400 / 403) |
| Arrêté rejoué avec parts et provinces figées | ✅ |
| `npm run build` (backend, frontend) ; `npm run db:reset` ; `npm run lint` | ✅ (lint : 7 erreurs préexistantes sur `main`, aucune nouvelle) |

Anomalie corrigée pendant la recette : l'évolution aux arrêtés ignorait la part du bailleur — 0cd5872.

Limites connues :
- la correction d'un instantané (`instantane:correct`) modifie les totaux mais pas les parts JSONB figées ;
- la colonne texte héritée `projets.bailleur_principal` subsiste (non utilisée par les écrans) ;
- l'export CSV du registre reste en USD, quelle que soit la devise d'affichage.
