// =============================================================================
// Traduction à l'affichage des notifications (lot D).
//
// Le serveur rédige les notifications en français et les enregistre telles quelles :
// c'est la trace de ce qui a été notifié, elle n'est jamais modifiée. En anglais, on
// traduit seulement l'affichage :
//   - titre « Libellé — CODE » : le libellé passe par le dictionnaire (en.ts) ;
//   - message : reconnu parmi les modèles ci-dessous, les données (noms de projets,
//     motifs, dates) sont reprises telles quelles.
// Un message non reconnu s'affiche en français.
//
// ⚠️ Les modèles reflètent les textes produits par backend/src/notifications.ts et par
// les routes projets.ts, suivi.ts et nno.ts : toute modification d'un texte côté serveur
// doit être reportée ici.
// =============================================================================
import { langueCourante, t } from './index';

type Modele = [RegExp, (m: RegExpMatchArray) => string];

const MODELES: Modele[] = [
  // Lot F : retards et escalades (backend/src/notifications.ts, SQL_RETARDS_ATTENDUS).
  [/^(Le projet|Une mise à jour du projet) « (.+) » attend la validation (de l'entité|du DSO) depuis le (.+) : le délai cible de (\d+) jours est dépassé\.$/s,
    (m) => `${m[1] === 'Le projet' ? 'Project' : 'An update of project'} “${m[2]}” has been awaiting ${m[3] === 'du DSO' ? 'the DSO' : "the entity"}'s validation since ${m[4]}: the target time of ${m[5]} days is exceeded.`],
  [/^(Le projet|Une mise à jour du projet) « (.+) » attend la validation (de l'entité|du DSO) depuis le (.+), au-delà du délai cible \((\d+) jours\) et du délai d'escalade \((\d+) jours\)\. Merci de relancer (l'entité|le DSO)\.$/s,
    (m) => `${m[1] === 'Le projet' ? 'Project' : 'An update of project'} “${m[2]}” has been awaiting ${m[3] === 'du DSO' ? 'the DSO' : "the entity"}'s validation since ${m[4]}, beyond the target time (${m[5]} days) and the escalation time (${m[6]} days). Please follow up with ${m[7] === 'le DSO' ? 'the DSO' : 'the entity'}.`],
  [/^La demande de NNO (\S+) \(projet (\S+)\) n'est pas instruite : l'échéance du (.+) est dépassée de plus de (\d+) jours\. Merci de relancer le DSO\.$/s,
    (m) => `NNO request ${m[1]} (project ${m[2]}) has not been reviewed: the ${m[3]} deadline is exceeded by more than ${m[4]} days. Please follow up with the DSO.`],
  [/^Le projet « (.+) » a été soumis par votre entité et attend une validation\. Tous les validateurs de l'entité sont notifiés : le premier qui agit traite le dossier\.$/s,
    (m) => `Project “${m[1]}” was submitted by your entity and awaits validation. All of the entity's validators are notified: the first to act handles the file.`],
  [/^Le projet « (.+) » attend une action du DSO \((.+?)(, sans validation entité)?\)\.$/s,
    (m) => `Project “${m[1]}” awaits action by the DSO (${t(m[2])}${m[3] ? ', without entity validation' : ''}).`],
  [/^Une mise à jour du projet « (.+) » \(date d'effet (.+)\) attend la validation de l'entité\.$/s,
    (m) => `An update of project “${m[1]}” (effective date ${m[2]}) awaits the entity's validation.`],
  [/^Une mise à jour du projet « (.+) » attend la validation nationale( \(sans validation entité\))?\.$/s,
    (m) => `An update of project “${m[1]}” awaits national validation${m[2] ? ' (without entity validation)' : ''}.`],
  [/^La demande de NNO (\S+) \(projet (\S+)\) attend l'instruction du DSO, échéance le (.+)\.$/s,
    (m) => `NNO request ${m[1]} (project ${m[2]}) awaits review by the DSO, deadline ${m[3]}.`],
  [/^La lettre de non-objection de la demande (\S+) \(projet (\S+)\) attend la signature du DG, échéance le (.+)\.$/s,
    (m) => `The no-objection letter for request ${m[1]} (project ${m[2]}) awaits the DG's signature, deadline ${m[3]}.`],
  [/^La lettre de la demande (\S+) \(projet (\S+)\) est signée par le DG : téléversez la lettre signée pour accorder la NNO\.$/s,
    (m) => `The letter for request ${m[1]} (project ${m[2]}) is signed by the DG: upload the signed letter to grant the NNO.`],
  [/^La signature de la lettre de la demande (\S+) \(projet (\S+)\) devait intervenir le (.+)\.$/s,
    (m) => `The letter for request ${m[1]} (project ${m[2]}) was due to be signed on ${m[3]}.`],
  [/^Le DG renvoie la lettre de la demande (\S+) \(projet (\S+)\) : (.*)$/s,
    (m) => `The DG returns the letter for request ${m[1]} (project ${m[2]}): ${m[3]}`],
  [/^Le DSO demande un complément sur la demande de NNO (\S+) \(projet (\S+)\) : (.*)$/s,
    (m) => `The DSO requests additional information on NNO request ${m[1]} (project ${m[2]}): ${m[3]}`],
  [/^Le projet « (.+) » n'a pas de mise à jour validée pour le (S[12] \d{4})\. L'arrêté du (.+) figera ses valeurs : sans mise à jour validée, il passera « à actualiser »\.$/s,
    (m) => `Project “${m[1]}” has no validated update for ${m[2].replace('S', 'H')}. The ${m[3]} closing will freeze its values: without a validated update, it will become “to be updated”.`],
  [/^Le projet « (.+) » n'a reçu aucune mise à jour validée depuis deux semestres \(arrêté S([12]) (\d{4})\)\.$/s,
    (m) => `Project “${m[1]}” has received no validated update for two half-years (H${m[2]} ${m[3]} closing).`],
  [/^L'instruction de la demande (\S+) \(projet (\S+)\) devait aboutir le (.+)\.$/s,
    (m) => `The review of request ${m[1]} (project ${m[2]}) was due on ${m[3]}.`],
  [/^Le DSO a refusé la demande (\S+) \(projet (\S+)\) : (.*)$/s,
    (m) => `The DSO refused request ${m[1]} (project ${m[2]}): ${m[3]}`],
  [/^La lettre de non-objection du projet (\S+) est accordée et disponible sur la demande\.$/s,
    (m) => `The no-objection letter for project ${m[1]} is granted and available on the request.`],
  [/^Votre projet « (.+) » a été renvoyé en brouillon\. Motif : (.*)$/s,
    (m) => `Your project “${m[1]}” was returned to draft. Reason: ${m[2]}`],
  [/^Votre projet « (.+) » est désormais actif au registre\.$/s,
    (m) => `Your project “${m[1]}” is now active in the registry.`],
  [/^Votre mise à jour du projet « (.+) » vous est renvoyée\. Motif : (.*)$/s,
    (m) => `Your update of project “${m[1]}” has been returned to you. Reason: ${m[2]}`],
  [/^Votre mise à jour du projet « (.+) » a été validée : le registre est à jour\.$/s,
    (m) => `Your update of project “${m[1]}” has been validated: the registry is up to date.`],
];

export function titreNotification(titre: string): string {
  if (langueCourante() === 'fr') return titre;
  const i = titre.indexOf(' — ');
  return i < 0 ? t(titre) : `${t(titre.slice(0, i))}${titre.slice(i)}`;
}

export function messageNotification(message: string): string {
  if (langueCourante() === 'fr') return message;
  for (const [motif, rendu] of MODELES) {
    const m = message.match(motif);
    if (m) return rendu(m);
  }
  return message;
}
