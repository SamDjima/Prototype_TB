# Manuel d'utilisation — Plateforme AGADEV

**Système national de suivi du financement climatique — Autorité Nationale Désignée (Gabon)**

Ce manuel présente l'application profil par profil, conformément au modèle de la Feuille de route
BIS : un circuit unique de validation (entité → DSO), des mises à jour datées et un arrêté
semestriel automatique. Les captures d'écran (dossier [`captures/`](captures/), non versionné) sont
issues de l'environnement de démonstration (données fictives).

---

## 1. Généralités

### 1.1 Connexion

En développement, l'application est accessible à l'adresse `http://localhost:5173`. La page de
connexion demande un **e-mail** et un **mot de passe**. La zone « Comptes de démonstration »
pré-remplit l'e-mail d'un profil d'un clic.

| Profil | E-mail | Remarque |
|---|---|---|
| Administrateur | `admin@agadev.ga` | |
| DG AND | `dg@agadev.ga` | |
| DSO · AND / AGADEV | `dso@agadev.ga` | |
| Déclarant | `declarant@environnement.ga` | Ministère de l'Environnement (2 validateurs) |
| Déclarant | `referent@fao.org` | FAO Gabon — entité d'une seule personne |
| Validateur | `pointfocal@environnement.ga`, `validateur2@environnement.ga` | Ministère de l'Environnement |
| Bailleur | `bailleur@gcfund.org` | Fonds vert pour le climat |
| Consultation | `consultation@agadev.ga` | Observateur |

Mot de passe commun de démonstration : `Agadev2026!` (à ne jamais réutiliser en production).

### 1.2 Navigation générale

Toutes les pages partagent une **barre latérale** à gauche : logo, menu, **cloche de
notifications** 🔔, identité de l'utilisateur (rôle et entité) et bouton **Déconnexion**. Le
bouton « « » replie la barre en mode icônes. Les modules non autorisés apparaissent **grisés**.

| Icône | Module | Contenu |
|---|---|---|
| 🏠 | **Accueil** | Tableau de bord adapté au profil |
| 📋 | **Registre** | Répertoire national des projets et des entités |
| 📝 | **Déclarer** | Déclaration d'un nouveau projet |
| 📊 | **Mises à jour** | Mises à jour datées des projets (à traiter, historique) |
| ⚙️ | **Administration** | Journal d'audit, utilisateurs, entités, référentiels, provinces |

### 1.3 Matrice d'accès par profil

| Module | Admin | DG | DSO | Déclarant | Validateur | Bailleur | Consultation |
|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| Accueil | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | — |
| Registre | tous | tous | tous | son entité ¹ | son entité ¹ | ses projets | projets actifs |
| Déclarer | — | — | — | ✅ | ✅ | — | — |
| Mises à jour | lecture | lecture | validation finale | saisie | saisie + validation entité | lecture | lecture |
| Administration | ✅ (tout) | — | sans Utilisateurs | Entités (la sienne) | Entités (la sienne) | — | — |

¹ Plus les projets des secteurs ouverts si l'entité bénéficie de la **lecture sectorielle**.

### 1.3 bis Devise d'affichage

En haut de chaque page, la liste **Devise d'affichage** (XAF, USD, EUR) convertit les montants
affichés ; le choix est mémorisé sur le poste. Le taux appliqué et sa date sont indiqués à côté.
**Toute saisie se fait en USD**, quelle que soit la devise choisie ; les exports restent en USD.

### 1.4 Notifications

La cloche affiche le nombre de notifications non lues. Un clic ouvre le panneau ; un clic sur une
notification la marque comme lue et ouvre la fiche du projet ou la mise à jour concernée.

| Icône | Type | Destinataires |
|---|---|---|
| ✅ | Validation requise | Tous les validateurs de l'entité, puis le DSO. Disparaît dès que l'un d'eux agit. |
| ⏰ | Demande d'actualisation | De J-30 à la date d'arrêté (30/06, 31/12), pour les projets sans mise à jour validée dans le semestre : validateurs de l'entité (ou déclarants s'il n'y en a pas). |
| 💤 | Projet dormant | DSO : projet sans mise à jour validée deux semestres de suite. |
| 📨 | Décision | Auteur : projet rejeté ou intégré au registre. |

---

## 2. Les circuits

### 2.1 Déclaration d'un projet

`Brouillon` → *Soumis à l'entité* → `Validé tech.` → *[`En attente NNO`]* → `Validé nat.` → `Actif`

1. Un **déclarant** (ou un validateur) saisit le projet dans **Déclarer**. L'entité est celle de
   son compte. Il peut **enregistrer sans soumettre** ou **créer et soumettre**.
2. À la soumission, la demande arrive chez **tous les validateurs** de l'entité. Le premier qui
   valide ou rejette la traite pour tous.
3. **Raccourci vers le DSO** : si l'auteur est validateur, ou si l'entité n'a qu'un seul membre, le
   dossier arrive directement au DSO avec la mention **« sans validation entité »**.
4. Le **DSO** valide au niveau national puis **intègre le projet au registre** (`Actif`).
5. Un rejet (motif obligatoire) renvoie le projet en brouillon chez son auteur.

**Personne ne valide sa propre saisie.** Le DSO ne déclare pas de projet.

**Financement et provinces** (formulaire *Déclarer*) :
- une **ligne par bailleur** (engagé, approuvé, décaissé cumulé, **en USD**) ; un seul bailleur
  **principal** (bouton radio) ; *+ Ajouter un cofinanceur* pour chaque bailleur supplémentaire.
  Les totaux du projet sont la somme des lignes ;
- une ou plusieurs **provinces** avec leur **part (%)**, dont le total doit faire 100 %
  (*Répartir à parts égales* aide à la saisie) ; ou la case **« Projet National »**.

### 2.2 Lettre de non-objection (NNO)

- Exigée dès que le **FVC/GCF** figure parmi les bailleurs du projet, **principal ou cofinanceur**.
- Les membres de l'entité **déposent, remplacent ou suppriment** la lettre (PDF) depuis la fiche
  projet, jusqu'à sa validation par le DSO.
- Tant que la NNO n'est pas **validée par le DSO**, la validation nationale place le projet en
  **« En attente NNO »**.
- Le registre n'affiche qu'une **icône d'état** ; le PDF n'est accessible qu'aux membres de
  l'entité et au DSO / à l'administrateur.

### 2.3 Mises à jour

Une mise à jour porte une **date d'effet** ; plusieurs mises à jour par semestre sont possibles.

- **Publiées immédiatement** : dates, avancement, narration (avancement, difficultés, mesures
  correctives), intitulé, description, référent, partenaire, programme…
- **Soumises à validation** (entité → DSO) : financement par bailleur, provinces et parts,
  statut, pipeline, drapeaux FVC / REDD+, secteur, type d'action et indicateurs MRV.
  Le registre garde l'ancienne valeur jusqu'à la validation.
- **Financement** : le tableau reprend tous les bailleurs du projet ; on peut ajouter ou retirer un
  cofinanceur, changer le principal, corriger engagé / approuvé. Le **décaissement saisi est celui
  de la période** : il s'ajoute au cumul de chaque bailleur (le nouveau cumul s'affiche sous la case).
- Ajouter le **FVC/GCF** parmi les bailleurs rend la NNO exigée avant la validation DSO.
- La page de détail d'une mise à jour présente les valeurs **avant / après**, l'historique et le
  motif d'un éventuel rejet. Une mise à jour rejetée peut être corrigée puis soumise de nouveau.

### 2.4 Arrêté semestriel

Au **30 juin** et au **31 décembre**, l'application fige automatiquement chaque projet actif
(instantané) avec son **état de suivi** :

| État | Signification |
|---|---|
| À jour | Au moins une mise à jour validée dans le semestre |
| À actualiser | Aucune mise à jour validée dans le semestre |
| Dormant | Aucune mise à jour validée deux semestres consécutifs |

Un projet dormant **reste dans le registre et dans les indicateurs**. Si le serveur était éteint
à la date d'arrêté, l'arrêté est rattrapé au redémarrage (l'écart est journalisé).

---

## 3. Administrateur

> Service informatique AGADEV : accès total, comptes, référentiels, corrections exceptionnelles.

![Accueil administrateur](captures/admin_accueil.png)

- **Accueil** : tâches en attente, indicateurs, KPI FVC, suivi (à jour / à actualiser / dormants)
  et graphiques. Filtres : année, **semestre**, bailleur, secteur, province, pipeline, recherche.
  Un semestre clos affiche les **valeurs figées** de l'arrêté.
  Avec le filtre **bailleur**, les montants sont la **part de ce bailleur** ; avec le filtre
  **province**, ils sont pondérés par la **part de la province**. Un projet sur plusieurs provinces
  compte dans chacune ; « National » est une catégorie à part.
- **Registre** : tous les projets, export CSV / Excel (montants en USD).
- **Administration** :
  - *Journal d'audit* : statistiques (dont mises à jour en attente, entités sans membre), alertes
    « à actualiser » / « dormant », journal de toutes les actions.
  - *Utilisateurs* : création de compte avec **rôle**, **entité** et **qualité** (Point focal,
    Référent projet, Technique, Opérationnel), désactivation, réinitialisation du mot de passe.
    Le dernier membre actif d'une entité ne peut pas être retiré.
  - *Entités*, *Référentiels*, *Provinces* : voir §5.
- **Corrections d'instantané** : réservées à l'administrateur, motif obligatoire, journalisées.

![Administration — Utilisateurs](captures/admin_administration.png)

---

## 4. DG AND

> Lecture globale : tableau de bord, registre, fiches projet. Aucune saisie.

![Accueil DG](captures/dg_accueil.png)

Le DG dispose du tableau de bord complet (filtres, KPI, KPI FVC, suivi, graphiques par semestre)
et du registre de tous les projets.

---

## 5. DSO · AND / AGADEV

> Validation nationale, NNO, intégration au registre, entités et référentiels. Ne déclare pas
> de projet.

![Accueil DSO](captures/dso_accueil.png)

- **Accueil** : bloc **« À traiter »** (projets et mises à jour en attente de validation
  nationale), liste des **projets dormants**, KPI (dont « NNO en attente », avec les lettres fournies à vérifier) et graphiques.
- **Fiche projet** : boutons *Valider (national)*, *Intégrer au registre*, *Rejeter* ; bloc NNO
  avec *Ouvrir le PDF* et *Valider / Invalider la NNO*.

![Fiche projet DSO](captures/dso_fiche.png)

- **Mises à jour** : onglet *À traiter* ; la page de détail permet de **valider** ou de
  **rejeter** (motif obligatoire) après comparaison avant / après.

![Mises à jour DSO](captures/dso_suivi.png)

- **Administration → Entités** : création, statuts **membre AGADEV/AND**, **accréditée** ou
  **candidate à l'accréditation** (exclusifs), **lecture sectorielle** (secteurs ouverts en
  lecture aux membres de l'entité), badge « ⚠ Aucun membre ».
- **Administration → Référentiels / Provinces** : listes de référence.
- **Administration → Taux de change** : saisie du taux **USD → XAF** avec sa date d'effet et sa
  source (ex. BEAC). Le taux le plus récent dont la date est atteinte s'applique ; l'historique est
  conservé. EUR → XAF est la parité fixe 655,957. Le taux livré avec la démonstration (600) est
  signalé « valeur de démonstration » et doit être remplacé.

---

## 6. Déclarant

> Membre d'une entité : déclare et met à jour les projets de son entité, dépose la NNO.

![Accueil déclarant](captures/declarant_accueil.png)

- **Accueil** : ses tâches (brouillons, rejets, rappels d'actualisation), **Mes projets** (projets
  de son entité) et les indicateurs de son périmètre.
- **Déclarer** : formulaire de déclaration ; NNO jointe facultative à ce stade.

![Déclarer](captures/declarant_declarer.png)

- **Mises à jour** : bouton **Nouvelle mise à jour** ; formulaire par catégories (champs
  publiés immédiatement / champs soumis à validation / MRV / narration).

![Mises à jour déclarant](captures/declarant_suivi.png)

- **Administration → Entités** : modification de sa propre entité.

---

## 7. Validateur

> Double contrôle interne de l'entité. Peut aussi déclarer et mettre à jour : ses dossiers vont
> directement au DSO.

![Accueil validateur](captures/validateur_accueil.png)

- **Accueil** : demandes de validation de l'entité et rappels d'actualisation.
- **Fiche projet / détail d'une mise à jour** : *Valider (entité)* ou *Rejeter* (motif
  obligatoire). Un validateur ne peut pas valider sa propre saisie.

![Mises à jour validateur](captures/validateur_suivi.png)

---

## 8. Bailleur

> Lecture des projets qu'il finance.

![Accueil bailleur](captures/bailleur_accueil.png)

Tableau de bord et registre limités à son portefeuille : tous les projets qu'il finance, comme
bailleur **principal ou cofinanceur**. Les indicateurs financiers ne comptent que **sa part**.
Mises à jour publiées ou validées uniquement.

---

## 9. Consultation

> Partenaires et observateurs : **registre seul, en lecture**.

![Registre Consultation](captures/consultation_registre.png)

Le profil Consultation arrive directement sur le registre (projets actifs). Il ouvre les fiches
projet mais ne voit ni le circuit interne, ni les mises à jour en attente, ni le PDF de la NNO.

---

*Document de référence du lot 1 de la Feuille de route BIS. Données fictives de démonstration.*
