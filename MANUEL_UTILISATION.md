# Manuel d'utilisation — Plateforme AGADEV

**Système national de suivi du financement climatique — Autorité Nationale Désignée (Gabon)**

Ce manuel présente l'application AGADEV profil par profil. Chaque écran accessible est illustré par une capture d'écran (dossier [`captures/`](captures/)) accompagnée d'un commentaire décrivant les éléments de l'interface et les actions possibles.

---

## 1. Généralités

### 1.1 Connexion

L'application est accessible à l'adresse `http://localhost:5173`. La page de connexion demande un **email** et un **mot de passe**. Un lien « Mot de passe oublié ? » renvoie vers l'administrateur AGADEV. Une zone « Comptes de démonstration » permet de pré-remplir l'email d'un profil d'un simple clic.

| Profil (rôle métier) | Email | Mot de passe |
|---|---|---|
| Directeur Général | `dg@agadev.ga` | `Agadev2026!` |
| Super Administrateur | `admin@agadev.ga` | `Agadev2026!` |
| DSO · Cellule AGADEV | `dso@agadev.ga` | `Agadev2026!` |
| Référent projet · FAO | `referent@fao.org` | `Agadev2026!` |
| Référent projet · Agriculture | `suivi@agriculture.ga` | `Agadev2026!` |
| Point Focal | `pointfocal@environnement.ga` | `Agadev2026!` |
| Bailleur (FVC) | `bailleur@gcfund.org` | `Agadev2026!` |

### 1.2 Navigation générale

Toutes les pages partagent une **barre latérale verticale** (bleue) à gauche : logo AGADEV, menu de navigation, badge Notifications, identité de l'utilisateur connecté et bouton **Déconnexion**. Le bouton « « » replie la barre en mode icônes.

Le menu comporte jusqu'à **6 modules** ; **les modules non autorisés pour le profil connecté apparaissent grisés** (non cliquables) plutôt que masqués :

| Icône | Module | Rôle |
|---|---|---|
| 🏠 | **Accueil** | Tableau de bord adapté au profil |
| 📋 | **Registre** | Répertoire national des projets et entités |
| 📝 | **Déclarer** | Assistant de déclaration d'un nouveau projet (Workflow 1) |
| 📊 | **Suivi** | Rapports trimestriels de suivi (Workflow 2) |
| 🏢 | **Entités** | Répertoire des institutions / agences |
| ⚙️ | **Administration** | Journal d'audit, utilisateurs, référentiels, provinces |

### 1.3 Matrice d'accès par profil

| Module | Directeur Général | Super Admin | DSO | Référent | Point Focal | Bailleur |
|---|:---:|:---:|:---:|:---:|:---:|:---:|
| Accueil | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Registre | ✅ (tous) | ✅ (tous) | ✅ (tous) | ✅ (son entité) | ✅ (son entité) | ✅ (ses projets) |
| Déclarer | — | ✅ | ✅ | ✅ | ✅ | — |
| Suivi | — | ✅ | ✅ | ✅ | ✅ | — |
| Entités | — | ✅ | ✅ | ✅ (la sienne) | ✅ (la sienne) | — |
| Administration | — | ✅ | ✅ (sans Utilisateurs) | — | — | — |

---

## 2. Directeur Général

> **Rôle :** vision globale complète, en **lecture seule** — aucune saisie. Deux modules : Accueil et Registre.

### 2.1 Accueil — Tableau de bord stratégique

![Tableau de bord Directeur Général](captures/directeur_general_accueil.png)

Le tableau de bord du DG est un **résumé exécutif** orienté pilotage :

- **Barre de filtres cumulables** (Année, Trimestre, Secteur, Bailleur, Province, Pipeline, Recherche) : tous les indicateurs et graphiques se recalculent en fonction des filtres actifs.
- **Bandeau « Résumé exécutif »** (vert) : Total mobilisé (129,2 M USD), Taux de décaissement (38 %), nombre de Projets (12), Provinces (8), Projets FVC (5), Initiatives REDD+ (3).
- **Graphiques stratégiques** : Financement par année (engagé vs décaissé), Répartition par secteur (anneau), Financement par bailleur, Répartition par type d'action, Projets par province.
- **Exporter rapport PDF** : génère une version imprimable du tableau de bord.

*Aucun bouton d'action de saisie : le DG observe mais ne modifie rien.*

### 2.2 Registre — Répertoire national des projets

![Registre Directeur Général](captures/directeur_general_registre.png)

Le registre liste **l'ensemble des 12 projets** du portefeuille national. Trois vues à onglets en haut : **Projets**, **Membres permanents AGADEV/AND**, **Entités accréditées**.

- **Filtres** : recherche libre, Secteur, Province, Bailleur, Type d'action, Année, Statut, Pipeline.
- **Colonnes** : Code projet (triable), Projet (lien vers la fiche détaillée), Secteur, Province, Bailleur, Montant approuvé, Partenaire d'exécution, Programme, Code partenaire, NNO (✓ si lettre de non-objection requise), Statut projet, Progression (jauge décaissé/approuvé en %).
- Cliquer sur le **nom d'un projet** ouvre sa fiche complète.

---

## 3. Super Administrateur

> **Rôle :** accès complet — toutes les fonctionnalités système sont activées. Les 6 modules sont accessibles.

### 3.1 Accueil — Tableau de bord opérationnel

![Tableau de bord Super Administrateur](captures/super_administrateur_accueil.png)

Version « opérationnelle » du tableau de bord, enrichie d'un bloc d'action :

- **Bandeau « Tâches en attente »** (rouge) : projets en attente de validation, projets actifs sans suivi récent, entités non membres — avec les boutons **Voir les projets**, **Voir les alertes**, **Gérer les entités** qui redirigent vers l'écran concerné.
- **KPIs financiers** : Total mobilisé, Approuvé, Décaissé, Taux de décaissement.
- **KPIs projets (cliquer pour filtrer)** : Projets actifs, Projets FVC, Initiatives REDD+, Pipeline financé, Pipeline non financé — chaque carte agit comme un filtre rapide.
- **Graphiques** avec boutons **Exporter Excel/CSV** et **Exporter PDF**.

### 3.2 Registre

![Registre Super Administrateur](captures/super_administrateur_registre.png)

Même registre que le DG, mais avec le bouton **Exporter CSV/Excel** actif (réservé Admin/DSO). L'administrateur voit les 12 projets et peut ouvrir chaque fiche.

### 3.3 Déclarer — Assistant de déclaration (Workflow 1)

![Déclaration de projet](captures/super_administrateur_declarer.png)

Assistant en **3 étapes** (stepper en haut : Identification · Financement · Résumé). Le bandeau rappelle que le projet est créé au statut **Brouillon**, sa validation (technique puis nationale) suivant dans le registre.

- **Étape 1 – Identification** : Code projet, Nom, Pipeline (amont non financé / actif financé), Statut projet, Secteur, Type d'action, Province, Institution déclarante, Bénéficiaire, Description.
- Boutons **Enregistrer le brouillon** (sauvegarde partielle) et **Suivant →**. La saisie est automatiquement sauvegardée dans le navigateur (reprise possible).

### 3.4 Suivi — Rapports trimestriels (Workflow 2)

![Suivi Super Administrateur](captures/super_administrateur_suivi.png)

Le bandeau rappelle le circuit : *Brouillon → Soumis (Point focal) → Soumis (DSO) → Validé DSO → Archivé (immuable)*, avec notifications J-30 / J-25 / J-15.

- L'administrateur n'ayant pas d'entité de rattachement, la zone de saisie affiche « Aucun projet dans votre périmètre de suivi ».
- **Liste « Rapports de suivi » (40)** avec filtres Trimestre / Année / Statut / Projet. Colonnes : Projet, Période, Décaissé (période), Cumulé, MRV CO₂, Progression (jauge), **Statut** (badges colorés : Brouillon, Soumis — Point focal, Soumis — DSO, Validé DSO, Archivé), **Actions** 👁️ (voir le rapport) / ✏️ (modifier).

### 3.5 Entités — Répertoire des institutions

![Entités Super Administrateur](captures/super_administrateur_entites.png)

Liste des **10 entités** (ministères, agences d'exécution, bailleurs, secteur privé).

- **+ Nouvelle entité** (haut droite) : créer une institution.
- **Filtres** : Catégorie, Membre AGADEV/AND, Bailleur.
- **Colonnes** : Logo, Entité, Catégorie, Membre AGADEV/AND (✓ Oui / — Non), Accréditée, **Actions** 👁️ (fiche) / ✏️ (édition — permet de valider les statuts « membre » et « accréditée »).

### 3.6 Administration

L'onglet Administration regroupe quatre sous-onglets. L'administrateur les voit tous les quatre.

#### 3.6.1 Journal d'audit

![Administration — Journal d'audit](captures/super_administrateur_administration_audit.png)

- **Alertes — projets actifs sans suivi récent** : projets nécessitant un rapport (tableau Code / Projet / Bailleur / Nb suivis / Dernier suivi).
- **Journal d'audit (50)** : traçabilité de toutes les actions système (Date, Acteur, Action — ex. CONNEXION, VALIDATION, CRÉATION —, Table concernée, Statut).

#### 3.6.2 Utilisateurs *(réservé Super Admin)*

![Administration — Utilisateurs](captures/super_administrateur_administration_utilisateurs.png)

Gestion des **10 comptes** :

- **+ Nouveau compte** : créer un utilisateur.
- **Colonnes** : Nom & fonction, Email, **Rôle** (liste déroulante modifiable directement), Actif, Dernière connexion.
- **Actions** : **Désactiver** (suspendre le compte), **Reset MDP** (réinitialiser le mot de passe), **Suppr.** (supprimer).

#### 3.6.3 Référentiels

![Administration — Référentiels](captures/super_administrateur_administration_referentiels.png)

Gestion des listes de référence via sous-onglets : **Bailleurs**, **Secteurs**, **Programmes**, **Partenaires d'exécution**.

- Champs **Code** + **Nom** et bouton **Ajouter** pour créer une entrée.
- Chaque ligne (Code, Nom, Type, Ordre, Actif) dispose de **Désactiver** et **Suppr.** (avec pré-comptage des projets associés avant suppression).

#### 3.6.4 Zones géographiques / Provinces

![Administration — Provinces](captures/super_administrateur_administration_provinces.png)

Gestion des **9 provinces** qui alimentent le sélecteur « Province » de la déclaration.

- Champs **Province / Code / Chef-lieu** + **Ajouter**.
- Chaque ligne dispose de **Modifier** et **Supprimer**.

---

## 4. DSO · Cellule AGADEV

> **Rôle :** validation nationale, publication du registre, gestion des entités et des référentiels. Accès aux 6 modules, **mais l'onglet « Utilisateurs » de l'Administration lui est masqué**.

### 4.1 Accueil

![Tableau de bord DSO](captures/dso_accueil.png)

Tableau de bord opérationnel identique à celui de l'administrateur (Tâches en attente, KPIs, graphiques, exports) : le DSO pilote la validation et le suivi du portefeuille national.

### 4.2 Registre

![Registre DSO](captures/dso_registre.png)

Registre complet des 12 projets avec export CSV/Excel. Le DSO assure la **validation nationale** des projets déclarés.

### 4.3 Déclarer

![Déclaration DSO](captures/dso_declarer.png)

Le DSO peut lui aussi déclarer un projet (assistant 3 étapes identique).

### 4.4 Suivi

![Suivi DSO](captures/dso_suivi.png)

Le DSO est le **valideur final** du circuit de suivi : il traite les rapports au statut « Soumis — DSO » et les archive. La liste des 40 rapports et ses filtres sont identiques à ceux de l'administrateur.

### 4.5 Entités

![Entités DSO](captures/dso_entites.png)

Le DSO **crée, modifie et valide** les entités (statuts « membre AGADEV/AND » et « accréditée »). Bouton **+ Nouvelle entité** disponible.

### 4.6 Administration

Le DSO accède à trois sous-onglets : **Journal d'audit**, **Référentiels**, **Provinces** (pas de gestion des utilisateurs).

![Administration DSO — Journal d'audit](captures/dso_administration_audit.png)

![Administration DSO — Référentiels](captures/dso_administration_referentiels.png)

![Administration DSO — Provinces](captures/dso_administration_provinces.png)

Ces écrans fonctionnent comme pour l'administrateur (voir §3.6.1, §3.6.3, §3.6.4).

---

## 5. Référent projet — FAO

> **Rôle :** déclaration des projets de son entité et **initiation** du suivi trimestriel (→ Point focal → DSO). Périmètre limité aux projets de son entité (FAO Gabon). Modules : Accueil, Registre, Déclarer, Suivi, Entités. **Administration masquée.**

### 5.1 Accueil

![Tableau de bord Référent FAO](captures/referent_fao_accueil.png)

Tableau de bord filtré sur le **périmètre de l'entité FAO** : les indicateurs ne reflètent que les projets rattachés.

### 5.2 Registre

![Registre Référent FAO](captures/referent_fao_registre.png)

Le registre est **restreint aux projets de l'entité** : ici, un seul projet (GAB-CLIM-2024-004 — Conservation Ogooué-Ivindo). Pas de bouton d'export (réservé Admin/DSO).

### 5.3 Déclarer

![Déclaration Référent FAO](captures/referent_fao_declarer.png)

Le référent peut déclarer un nouveau projet au nom de son entité (assistant 3 étapes).

### 5.4 Suivi

![Suivi Référent FAO](captures/referent_fao_suivi.png)

Le référent **initie** un rapport trimestriel via le formulaire **« Saisir un rapport trimestriel »** (Projet, Année, Trimestre, Décaissement de la période, Avancement global, indicateurs MRV : CO₂ évité, superficie, bénéficiaires directs, difficultés). Après « Enregistrer le brouillon », le rapport est soumis au Point focal.

### 5.5 Entités

![Entités Référent FAO](captures/referent_fao_entites.png)

Le référent peut consulter et **modifier sa propre entité** (une modification repasse l'entité en statut « En attente » pour modération légère par le DSO).

---

## 6. Référent projet — Agriculture

> Même rôle que le Référent FAO, mais rattaché à l'entité **Ministère de l'Agriculture et de l'Élevage**. Le périmètre (registre, suivi) porte sur les projets de cette entité.

### 6.1 Accueil

![Tableau de bord Référent Agriculture](captures/referent_agriculture_accueil.png)

### 6.2 Registre

![Registre Référent Agriculture](captures/referent_agriculture_registre.png)

Registre restreint aux projets de l'entité Agriculture.

### 6.3 Déclarer

![Déclaration Référent Agriculture](captures/referent_agriculture_declarer.png)

### 6.4 Suivi

![Suivi Référent Agriculture](captures/referent_agriculture_suivi.png)

Formulaire de saisie d'un rapport trimestriel + liste des rapports de son périmètre.

### 6.5 Entités

![Entités Référent Agriculture](captures/referent_agriculture_entites.png)

---

## 7. Point Focal

> **Rôle :** déclaration, suivi et **validation de niveau Point focal** pour son entité. Modules : Accueil, Registre, Déclarer, Suivi, Entités. **Administration masquée.** (Compte illustré : Marie Obame, Ministère de l'Environnement et du Climat.)

### 7.1 Accueil

![Tableau de bord Point Focal](captures/point_focal_accueil.png)

Tableau de bord filtré sur le périmètre de l'entité du point focal.

### 7.2 Registre

![Registre Point Focal](captures/point_focal_registre.png)

Registre restreint aux projets de son entité.

### 7.3 Déclarer

![Déclaration Point Focal](captures/point_focal_declarer.png)

Déclaration d'un nouveau projet + **validation technique** (Workflow 1) des projets de son entité.

### 7.4 Suivi

![Suivi Point Focal](captures/point_focal_suivi.png)

Le point focal peut **saisir** un rapport (formulaire complet MRV) **et valider** les rapports soumis par les référents (statut « Soumis — Point focal ») avant transmission au DSO. La liste basse est filtrée par défaut sur son périmètre.

### 7.5 Entités

![Entités Point Focal](captures/point_focal_entites.png)

Consultation et **édition de sa propre entité** (repasse en « En attente » pour modération DSO).

---

## 8. Bailleur (FVC)

> **Rôle :** lecture seule de **ses projets financés uniquement**. Deux modules : Accueil et Registre. (Compte illustré : Ahmed Diallo, Fonds Vert pour le Climat.)

### 8.1 Accueil — Tableau de bord bailleur

![Tableau de bord Bailleur](captures/bailleur_accueil.png)

Tableau de bord spécifique au bailleur, centré sur son portefeuille :

- **Mes projets financés** : cartes des projets financés par le bailleur (montant engagé, statut, lien **Détails →**), avec bouton **Télécharger rapport PDF**.
- **Indicateurs agrégés (vos projets)** : Total engagé (89,5 M USD), CO₂ évité cumulé (241 000 t), Provinces couvertes (5).
- **Derniers rapports de suivi** : tableau Projet / Période / Avancement (jauge) / Statut, limité aux projets du bailleur.

### 8.2 Registre

![Registre Bailleur](captures/bailleur_registre.png)

Registre **restreint aux projets financés par le bailleur** (périmètre « registre:read:bailleur »). Aucune fonction d'écriture ni d'export.

---

## 9. Récapitulatif des workflows

**Workflow 1 — Déclaration d'un projet** : `Brouillon → Validé technique (Point focal) → [En attente NNO si GCF/FVC] → Validé national (DSO) → Actif`.

**Workflow 2 — Suivi trimestriel** (6 statuts, immuabilité de l'archivé) :
`Brouillon → Soumis (Point focal) → Soumis (DSO) → Validé DSO → Archivé`.
Trois circuits possibles selon l'initiateur : Référent → Point focal → DSO, ou Point focal → DSO (soumission directe). Notifications automatiques à J-30 / J-25 / J-15 avant échéance.

---

*Document généré à partir de captures d'écran de l'environnement de démonstration AGADEV (données fictives). Dossier des captures : [`captures/`](captures/).*
