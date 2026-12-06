# Manuel d'utilisation — Plateforme AND

**Système national de suivi du financement climatique — Autorité Nationale Désignée (Gabon)**

Ce manuel présente l'application profil par profil, conformément au modèle de la Feuille de route
BIS (révision du 7 décembre 2026) : un circuit unique de validation (entité → DSO), des mises à
jour datées, un arrêté semestriel automatique, un circuit de NNO signé par le DG, une interface
bilingue, des exports, un import Excel, des délais avec relance et escalade. Les captures d'écran
(dossier [`captures/`](captures/), non versionné) sont issues de l'environnement de démonstration
(données fictives).

---

## 1. Généralités

### 1.1 Connexion

L'environnement de test est en ligne à l'adresse `https://tb.eclat-laverie.com` (accès protégé,
identifiants transmis séparément) ; en développement, `http://localhost:5173`. La page de
connexion demande un **e-mail** et un **mot de passe**. La zone « Comptes de démonstration »
pré-remplit l'e-mail d'un profil d'un clic. La base de démonstration est remise à zéro à chaque
publication.

| Profil | E-mail | Remarque |
|---|---|---|
| Administrateur | `admin@and.ga` | |
| DG AND | `dg@and.ga` | |
| DSO · AND | `dso@and.ga` | |
| Déclarant | `declarant@environnement.ga` | Ministère de l'Environnement (2 validateurs) |
| Déclarant | `referent@fao.org` | FAO Gabon — entité d'une seule personne |
| Validateur | `pointfocal@environnement.ga`, `validateur2@environnement.ga` | Ministère de l'Environnement |
| Bailleur | `bailleur@gcfund.org` | GCF (Fonds vert pour le climat) |
| Consultation | `consultation@and.ga` | Observateur |

Mot de passe commun de démonstration : `And2026!` (à ne jamais réutiliser en production).

### 1.2 Navigation générale

Toutes les pages partagent une **barre latérale** à gauche : logo, menu, bouton **À traiter**,
**cloche de notifications**, identité de l'utilisateur (rôle et entité) et bouton **Déconnexion**.
Le bouton « « » replie la barre en mode icônes. Les modules non autorisés apparaissent **grisés**.
Chaque page s'ouvre par un bandeau avec son titre et, selon le profil, le bouton **Exporter**.

| Module | Contenu |
|---|---|
| **Accueil** | Tableau de bord adapté au profil |
| **Registre** | Répertoire national : onglets Projets et Entités |
| **Déclarer** | Déclaration d'un nouveau projet ; lien *Importer depuis Excel* |
| **Mises à jour** | Mises à jour datées des projets (à traiter, historique ; filtre *Archives* au-delà de 12 mois) |
| **Demandes NNO** | Demandes de lettre de non-objection (entité, DSO, DG) |
| **Bilan semestriel** | Bilan d'un arrêté, comparé au précédent ; impression PDF et export Excel |
| **Administration** | Journal d'audit, utilisateurs, entités, référentiels, provinces, paramètres, REDD+, boîte d'envoi |

### 1.2 bis Langue

Le sélecteur **FR / EN** bascule toute l'interface en anglais. Les **données** (noms de projets,
d'entités, commentaires) restent dans leur langue de saisie. Les semestres s'affichent S1 / S2 en
français et H1 / H2 en anglais. La lettre de NNO reste en français.

### 1.3 Matrice d'accès par profil

| Module | Admin | DG | DSO | Déclarant | Validateur | Bailleur | Consultation |
|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| Accueil | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | — |
| Registre | tous | tous | tous | son entité ¹ | son entité ¹ | ses projets | projets actifs |
| Déclarer, import Excel | reprise initiale | — | — | ✅ | ✅ | — | — |
| Mises à jour | lecture | lecture | validation finale | saisie | saisie + validation entité | lecture | lecture |
| Demandes NNO | instruction | lecture + **signature** | instruction | demande | demande | — | — |
| Bilan semestriel | toutes entités | toutes entités | toutes entités | son entité | son entité | — | — |
| Exporter | ✅ | ✅ | ✅ | son entité | son entité | — | — |
| Administration | ✅ (tout) | — | sans Utilisateurs ni boîte d'envoi | Entités (la sienne) | Entités (la sienne) | — | — |

¹ Plus les projets des secteurs ouverts si l'entité bénéficie de la **lecture sectorielle** (sans export).

### 1.3 bis Devise

Tous les montants sont saisis, affichés et exportés en **dollars américains (USD)**.

### 1.4 Notifications

Le bouton **À traiter** ouvre un panneau des dossiers qui attendent une action de l'utilisateur ;
chaque point se déplie sur les dossiers concernés. La **cloche**, séparée, affiche le nombre de
notifications non lues. Un clic ouvre le panneau ; un clic sur une notification la marque comme
lue et ouvre la fiche du projet ou la mise à jour concernée.

| Icône | Type | Destinataires |
|---|---|---|
| ✅ | Validation requise | Tous les validateurs de l'entité, puis le DSO. Disparaît dès que l'un d'eux agit. |
| ⏰ | Demande d'actualisation | De J-30 à la date d'arrêté (30/06, 31/12), pour les projets sans mise à jour validée dans le semestre : validateurs de l'entité (ou déclarants s'il n'y en a pas). |
| 💤 | Projet dormant | DSO : projet sans mise à jour validée deux semestres de suite. |
| 📨 | Décision | Auteur : projet rejeté ou intégré au registre ; demandeur : NNO accordée ou refusée. |
| ✅ | Demande de NNO | DSO : demande à instruire ; membres de l'entité : complément demandé. |
| ⏰ | NNO en retard | DSO : échéance d'instruction d'une demande dépassée. |
| ⏰ | Retard | À qui doit agir, quand le délai cible de son étape est dépassé (§2.5). |
| ⚠ | Escalade | Au niveau supérieur, après le délai d'escalade : entité → DSO, DSO → DG, NNO → DG. |

**E-mails** : seules les notifications qui demandent une action (validation, complément, signature)
et les relances ou escalades partent aussi par e-mail. Sur l'environnement de test, aucun e-mail
n'est réellement envoyé : l'administrateur les consulte dans la **boîte d'envoi**.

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

- Exigée dès qu'un bailleur **soumis à NNO** (case du référentiel des bailleurs ; GCF par défaut)
  figure parmi les bailleurs du projet, **principal ou cofinanceur**.
- **L'entité demande, le DSO instruit, le DG signe, le DSO intègre.** Depuis la fiche projet, un
  membre de l'entité clique **Demander la NNO** : objet, montant (USD), entité accréditée,
  justification, dossier PDF facultatif. Une seule demande en cours par projet.
- Le DSO l'**instruit** (menu **Demandes NNO**), peut **demander un complément** ou **refuser**
  (motif obligatoire, communiqué à l'entité). Sinon, il ouvre *Préparer la lettre* (modèle
  pré-rempli, avec QR code de vérification) et la **soumet à la signature du DG**.
- Le **DG**, seul habilité, **signe** d'un clic (action tracée au journal) puis signe le papier ; ou
  il **renvoie** la lettre au DSO avec un motif, que l'entité ne voit pas.
- Après la signature, le DSO **téléverse la lettre signée et scannée** : la NNO du projet est
  validée et la lettre devient visible de l'entité.
- **QR code** : scanné avec un téléphone, il ouvre une page publique de vérification, sans
  connexion, qui indique seulement si la lettre est authentique et en vigueur (ou révoquée, non
  encore signée, refusée), son numéro, sa date de signature, le signataire, le projet et l'entité.
- **Dépôt direct** (fiche projet, DSO ou administrateur) : réservé aux NNO **déjà obtenues** (lettre
  antérieure à la plateforme, ou NNO d'un projet du même périmètre), avec un motif obligatoire ;
  impossible si une demande est en cours.
- Après un complément demandé, l'entité corrige la demande (et peut remplacer le dossier) puis
  la **soumet à nouveau**. Après un refus, elle peut déposer une nouvelle demande.
- **Délais** : instruction 15 jours, signature 7 jours par défaut (Administration → Paramètres),
  recalculés à chaque dépôt ; une demande en retard est signalée au DSO, puis escaladée au DG.
- Tant que la NNO n'est pas **accordée**, la validation nationale place le projet en
  **« En attente NNO »**.
- Le registre n'affiche qu'une **icône d'état**, visible de tous ; le PDF n'est accessible qu'aux
  membres de l'entité, au DSO, au DG et à l'administrateur.

### 2.3 Mises à jour

Une mise à jour porte une **date d'effet** ; plusieurs mises à jour par semestre sont possibles.

- **Publiées immédiatement** : dates, avancement, narration (avancement, difficultés, mesures
  correctives), intitulé, description, référent, partenaire, programme…
- **Soumises à validation** (entité → DSO) : financement par bailleur, provinces et parts,
  statut, pipeline, drapeaux GCF / REDD+, secteur, type d'action et indicateurs MRV.
  Le registre garde l'ancienne valeur jusqu'à la validation.
- **Financement** : le tableau reprend tous les bailleurs du projet ; on peut ajouter ou retirer un
  cofinanceur, changer le principal, corriger engagé / approuvé. Le **décaissement saisi est celui
  de la période** : il s'ajoute au cumul de chaque bailleur (le nouveau cumul s'affiche sous la case).
- **Ajouter** un bailleur soumis à NNO rend la NNO exigée avant la validation DSO. La règle n'est
  pas rétroactive : un bailleur inscrit plus tard sur la liste ne bloque pas les projets qui le
  comptaient déjà.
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

Le menu **Bilan semestriel** présente, pour un arrêté, les indicateurs, la comparaison avec le
semestre précédent, les actualisations et les projets dormants. *Exporter → PDF (impression)*
produit un PDF par le navigateur ; *Exporter → Excel*, un classeur. L'administrateur, le DG et le DSO voient toutes
les entités ou une entité au choix ; un membre d'entité voit le bilan de son entité.

### 2.5 Délais, relances et escalade

| Étape | Délai cible | À l'échéance | Après 7 jours de plus |
|---|---|---|---|
| Validation par l'entité | 15 jours | Relance aux validateurs | Escalade au DSO |
| Validation par le DSO | 15 jours | Relance au DSO | Escalade au DG |
| Instruction d'une NNO | 15 jours | Relance au DSO | Escalade au DG |
| Signature d'une NNO | 7 jours | Relance au DG | — |

Les délais se règlent dans **Administration → Paramètres** (DSO, administrateur) ; un changement est
pris en compte immédiatement.

### 2.6 Exports et import

- **Exporter** (bandeau de chaque page) : Excel, CSV ou PDF, avec les filtres affichés. Ouvert à
  l'administrateur, au DG, au DSO et aux membres d'entité (projets et bilan de leur entité). Tout
  export est inscrit au journal d'audit. Le journal d'audit lui-même ne s'exporte que par
  l'administrateur.
- **Importer depuis Excel** (page *Déclarer*) : télécharger le modèle, le remplir, l'envoyer. Une
  **analyse à blanc** liste toutes les erreurs ; l'import n'a lieu que si tout est correct (tout ou
  rien). Un membre d'entité crée des **brouillons** de son entité, qui suivent le circuit normal.
  L'administrateur fait la **reprise initiale** (*Administration → Reprise Excel des projets*) :
  projets créés « Actif », toutes entités, motif obligatoire.

---

## 3. Administrateur

> Service informatique AND : accès total, comptes, référentiels, corrections exceptionnelles.

![Accueil administrateur](captures/admin_accueil.png)

- **Accueil** : tâches en attente, indicateurs, KPI GCF, suivi (à jour / à actualiser / dormants)
  et graphiques. Filtres : année, **semestre**, bailleur, secteur, province, pipeline, recherche.
  Un semestre clos affiche les **valeurs figées** de l'arrêté.
  Avec le filtre **bailleur**, les montants sont la **part de ce bailleur** ; avec le filtre
  **province**, ils sont pondérés par la **part de la province**. Un projet sur plusieurs provinces
  compte dans chacune ; « National » est une catégorie à part.
- **Registre** : tous les projets, bouton *Exporter* (montants en USD).
- **Administration** :
  - *Journal d'audit* : statistiques (dont mises à jour en attente, entités sans membre), alertes
    « à actualiser » / « dormant », journal de toutes les actions.
  - *Utilisateurs* : création de compte avec **rôle**, **entité** et **qualité** (Point focal,
    Référent projet, Technique, Opérationnel), désactivation, réinitialisation du mot de passe.
    Le dernier membre actif d'une entité ne peut pas être retiré.
  - *Entités*, *Référentiels*, *Provinces*, *Paramètres*, *REDD+* : voir §5.
  - *Journal d'audit* : bouton *Exporter* (administrateur seul).
  - *Boîte d'envoi* : e-mails d'action et de retard, avec leur statut (en attente, envoyé, non
    envoyé, échec, annulé) ; *Renvoyer* un e-mail non parti. Un bandeau indique si le serveur de
    messagerie (SMTP) est configuré.
  - *Reprise Excel des projets* : voir §2.6.
- **Corrections d'instantané** : réservées à l'administrateur, motif obligatoire, journalisées.

![Administration — Utilisateurs](captures/admin_administration.png)

---

## 4. DG AND

> Lecture globale : tableau de bord, registre, fiches projet, bilan. **Signe les lettres de NNO.**

![Accueil DG](captures/dg_accueil.png)

Le DG dispose du tableau de bord complet (filtres, KPI, KPI GCF, suivi, graphiques par semestre),
du registre de tous les projets, du **bilan semestriel** et des **exports**.

- **Demandes NNO** : toutes les demandes en lecture ; dans *À traiter*, les lettres **à signer**.
  Sur le détail, *Signer* (validation d'un clic, tracée) ou *Renvoyer au DSO* avec un motif (voir §2.2).
- Il reçoit les **escalades** de retard (validation DSO, instruction NNO).

---

## 5. DSO · AND

> Validation nationale, NNO, intégration au registre, entités et référentiels. Ne déclare pas
> de projet.

![Accueil DSO](captures/dso_accueil.png)

- **Accueil** : bloc **« À traiter »** (projets et mises à jour en attente de validation
  nationale, demandes de NNO à instruire dont en retard), liste des **projets dormants**, KPI
  (dont le bloc **GCF et NNO** : demandes à instruire, compléments attendus, en retard, délai
  moyen d'instruction ; et le bloc **REDD+**) et graphiques.
- **Demandes NNO** : liste et détail ; *Ouvrir l'instruction*, *Préparer la lettre*, *Soumettre à
  la signature du DG*, *Intégrer la lettre signée*, *Demander un complément*, *Refuser* (voir §2.2).
- **Fiche projet** : boutons *Valider (national)*, *Intégrer au registre*, *Rejeter* ; bloc NNO
  avec les demandes du projet, *Télécharger la lettre* et le **dépôt direct** d'une NNO déjà obtenue.

![Fiche projet DSO](captures/dso_fiche.png)

- **Mises à jour** : onglet *À traiter* ; la page de détail permet de **valider** ou de
  **rejeter** (motif obligatoire) après comparaison avant / après.

![Mises à jour DSO](captures/dso_suivi.png)

- **Administration → Entités** : création, statuts **membre AND**, **accréditée** ou
  **candidate à l'accréditation** (exclusifs), **lecture sectorielle** (secteurs ouverts en
  lecture aux membres de l'entité), badge « ⚠ Aucun membre ».
- **Administration → Référentiels / Provinces** : listes de référence ; la case **« soumis à
  NNO »** d'un bailleur l'inscrit sur la liste des bailleurs exigeant une NNO.
- **Administration → Paramètres** : délais d'instruction et de signature des NNO, délais de
  validation (entité, DSO) et délai d'escalade (§2.5).
- **Bilan semestriel** et **Exporter** : voir §2.4 et §2.6.
- **Administration → REDD+** : statut et avancement des 4 éléments (non démarré = 0 %, en cours
  = 1 à 99 %, finalisé ou soumis à la CCNUCC = 100 %).

---

## 6. Déclarant

> Membre d'une entité : déclare et met à jour les projets de son entité, demande la NNO.

![Accueil déclarant](captures/declarant_accueil.png)

- **Accueil** : ses tâches (brouillons, rejets, rappels d'actualisation), **Mes projets** (projets
  de son entité) et les indicateurs de son périmètre.
- **Déclarer** : formulaire de déclaration ; si un bailleur soumis à NNO est choisi, la demande
  de NNO se dépose ensuite depuis la fiche du projet. *Importer depuis Excel* crée plusieurs
  brouillons d'un coup (§2.6).
- **Bilan semestriel** et **Exporter** : bilan et projets de son entité.
- **Demandes NNO** : demandes de son entité ; *Compléter la demande* quand le DSO l'a demandé.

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
Mises à jour publiées ou validées uniquement. Les fiches projet affichent les coordonnées du
déclarant. Pas d'export pour le moment (décision du 6 décembre 2026).

---

## 9. Consultation

> Partenaires et observateurs : **registre seul, en lecture**.

![Registre Consultation](captures/consultation_registre.png)

Le profil Consultation arrive directement sur le registre (projets actifs). Il ouvre les fiches
projet mais ne voit ni le circuit interne, ni les mises à jour en attente, ni le PDF de la NNO, ni
les coordonnées du déclarant.

---

*Manuel aligné sur la Feuille de route BIS, révision du 7 décembre 2026 (lots A à F). Données fictives de démonstration.*
