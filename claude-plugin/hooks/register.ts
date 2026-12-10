// Feedzy.ai pour Claude Code — le mod qui relève le quota de l'abonnement Claude, et (lot V3) celui qui montre les
// sous-agents et les tâches de la conversation en vue vivante (`agents.ts`, posé ici, à côté).
//
// Claude Code reçoit, avec chaque réponse de l'API, l'état des fenêtres de quota du COMPTE
// (cinq heures, sept jours) : ce que sa ligne d'état affiche. Le mod l'écrit dans un petit
// fichier local, `<dossier personnel>/.feedzy/claude-quota.json`, que le serveur MCP de
// Feedzy relit pour l'extension. Rien ne quitte la machine : le mod n'appelle aucun réseau.
//
// Mesuré sur Claude Code 2.1.291 / 2.1.292 (l'API des mods est en accès anticipé).
//
// Trois règles, chacune gardée par tests/quota.test.ts :
//  · LA DATE EST CELLE DE LA LECTURE. Une mesure (`session.measure`) n'est levée que sur une
//    réponse de l'API : fin d'un tour, ou fenêtre qui bouge d'un point entier. Chacune redate
//    le fichier, même quand les pourcentages n'ont pas bougé — sinon « il y a 25 min » dirait
//    l'âge du dernier MOUVEMENT, pas de la dernière lecture.
//  · AU PLUS UNE ÉCRITURE TOUTES LES 10 S, et la dernière lecture n'est jamais perdue : celle
//    qui arrive trop tôt attend l'échéance (un minuteur, un seul), avec SA date.
//  · RIEN QUAND IL N'Y A RIEN À DIRE : hors abonnement (clé API, Bedrock, Vertex) la liste des
//    fenêtres est vide, et l'on n'écrit pas. Au démarrage, une lecture déjà là n'est écrite que
//    si la session vient de naître : reprise ou plugin rechargé, son âge est inconnu, et la
//    dater de maintenant serait inventer de la fraîcheur.
//  · LA LIGNE D'ÉTAT SE TAIT (23/11/2026, son choix `choix/barres` = une) : la lecture ne se dit plus par
//    `$.ui.status` (de 18/10 au 23/11) ; la semaine se lit dans la BANDE au-dessus de la saisie (`bandeau.ts`,
//    `bande.ts`), qui la prend dans `$.session.usage()`.
import type { EngineInterface, Register, SessionRateLimit } from 'claude-code';
import { suivreLesAgents } from './agents';
import { suivreLeFeed } from './feed-lie';
import { demarrerLeBandeau, suivreLeBandeau } from './bandeau';
import { dossierPersonnel, joindre } from './chemins';
import { suivreLeFil } from './fil';
import { envoyerDepuisLeMenu } from './menu-feedzy';
import { demarrerLesLancements, noterFinDeTour, refuserPendantLArret, suivreLesTours } from './lancer';
import { proposerDOrganiser } from './organiser';
import { rappelerLesVues } from './rappel-vues';
import { oublierLesReleves, releverLePlan } from './releve-plan';
import { mesurerLaTete, oublierLaTete, suivreLaTete } from './tete';

const DEBIT_MS = 10_000;
const NAISSANCE_MS = 60_000;

type Fenetre = { kind: string; percentUsed: number; resetsAt?: string };
type Lecture = { at: number; fenetres: Fenetre[] };

/** La dernière écriture (horloge du moteur), la lecture qui attend son tour, et son minuteur. */
let derniereEcriture = Number.NEGATIVE_INFINITY;
let enAttente: Lecture | null = null;
let minuteur: { cancel: () => void } | null = null;
/** Les écritures passent une à une : un minuteur et une mesure peuvent tomber ensemble. */
let file: Promise<void> = Promise.resolve();
let version: string | null = null;

/** Ce que le moteur rend, réduit à la forme du fichier ; une fenêtre sans nom ni nombre n'en est pas une. */
function fenetresDe(rateLimits: readonly SessionRateLimit[]): Fenetre[] {
  const out: Fenetre[] = [];
  for (const f of rateLimits) {
    if (typeof f.kind !== 'string' || f.kind === '') continue;
    if (typeof f.percentUsed !== 'number' || !Number.isFinite(f.percentUsed)) continue;
    out.push({
      kind: f.kind,
      percentUsed: f.percentUsed,
      ...(typeof f.resetsAt === 'string' && f.resetsAt !== '' && { resetsAt: f.resetsAt }),
    });
  }
  return out;
}

/**
 * Le fichier, convenu avec le serveur MCP : `FEEDZY_QUOTA_FILE` s'il est posé, sinon
 * `<dossier personnel>/.feedzy/claude-quota.json`. Le dossier personnel est celui de
 * `os.homedir()` de Node, que le serveur lira : USERPROFILE sous Windows, HOME ailleurs.
 * Un USERPROFILE qui n'est pas un chemin Windows (WSL qui l'exporte) cède à HOME.
 */
async function fichierDe($: EngineInterface): Promise<string | null> {
  const force = await $.env.get('FEEDZY_QUOTA_FILE');
  if (force) return force;
  const racine = await dossierPersonnel($);
  return racine ? joindre(racine, '.feedzy', 'claude-quota.json') : null;
}

/** La date de la lecture déjà dans le fichier, ou null (absent, tronqué, étranger). */
async function dateDuFichier($: EngineInterface, chemin: string): Promise<number | null> {
  try {
    const at = JSON.parse(String(await $.fs.read(chemin)))?.at;
    return typeof at === 'number' && Number.isFinite(at) ? at : null;
  } catch {
    return null;
  }
}

async function ecrire($: EngineInterface, lecture: Lecture): Promise<void> {
  derniereEcriture = await $.clock.now();
  const chemin = await fichierDe($);
  if (!chemin) return;
  // Plusieurs conversations écrivent le même fichier : une lecture plus RÉCENTE ne recule pas.
  const deja = await dateDuFichier($, chemin);
  if (deja !== null && deja > lecture.at) return;
  if (version === null) version = (await $.session.version()).version;
  const contenu = { v: 1, at: lecture.at, fenetres: lecture.fenetres, source: 'claude-code', version };
  await $.fs.write(chemin, JSON.stringify(contenu, null, 2) + '\n');
}

/** Écrit la lecture en attente, s'il y en a une. */
function vider($: EngineInterface): Promise<void> {
  file = file
    .then(async () => {
      const lecture = enAttente;
      enAttente = null;
      if (lecture) await ecrire($, lecture);
    })
    .catch(() => {
      // ignore : une écriture ratée (disque, droits) attend la lecture suivante ; rien à dire de plus.
    });
  return file;
}

/** Une lecture fraîche : écrite tout de suite si le débit le permet, sinon à l'échéance. */
async function relever($: EngineInterface, rateLimits: readonly SessionRateLimit[]): Promise<void> {
  const fenetres = fenetresDe(rateLimits);
  if (fenetres.length === 0) return;
  const maintenant = await $.clock.now();
  enAttente = { at: maintenant, fenetres };
  if (minuteur) return;
  const reste = derniereEcriture + DEBIT_MS - maintenant;
  if (reste <= 0) {
    await vider($);
    return;
  }
  minuteur = $.clock.after(reste, () => {
    minuteur = null;
    void vider($);
  });
}

export const register: Register = (on) => {
  on('session.start', async ($, e, next) => {
    const r = await next(e);
    const usage = await $.session.usage();
    if (usage.rateLimits.length > 0 && (await $.clock.now()) - usage.startedAt < NAISSANCE_MS) {
      await relever($, usage.rateLimits);
    }
    // LANCER DANS CETTE CONVERSATION (lot « Lancer », 18/10/2026) : ce que l'extension a confirmé part comme tes mots.
    // Ici, et pas dans un second `session.start` : le moteur n'en admet qu'un sans filtre par plugin.
    await demarrerLesLancements($);
    // LE BANDEAU (E4) : « Mes espaces », « Cette conversation », « N à toi » — ici aussi, pour la même raison.
    await demarrerLeBandeau($);
    return r;
  });

  on('session.measure', async ($, e, next) => {
    const r = await next(e);
    await relever($, e.rateLimits);
    // LA TÊTE DE SUIVI (FZ-163) : la pastille Tokens — ici, le moteur n'admet qu'un `session.measure` sans filtre.
    await mesurerLaTete($, e.rateLimits);
    return r;
  });

  // LES SOUS-AGENTS ET LES TÂCHES DE LA CONVERSATION, en vue vivante sur le Feed qu'elle traite (lot V3).
  suivreLesAgents(on, {
    surFinDeSession: () => {
      oublierLaTete();
      oublierLesReleves();
    },
  });

  // LA TÊTE DE SUIVI DU FEED LIÉ (FZ-163) : le modèle et l'effort, ta fenêtre de quota, la dernière compétence, les
  // sous-agents en cours — en pastilles, dans la vue `tete`.
  suivreLaTete(on);

  // LE FIL DES CONVERSATIONS (E3) : chaque échange, masqué, pour la vue « Conversations » de l'espace.
  suivreLeFil(on, { surFinDeTour: noterFinDeTour });

  // LE BANDEAU DU MOD (E4) : au-dessus de ta saisie, et la commande /feedzy-espace là où il ne se dessine pas.
  suivreLeBandeau(on);

  // LE FEED LIÉ, vu passer (É2 de la bande) : son titre, l'étape du plan, le temps restant, le modèle conseillé (`feed-lie.ts`).
  suivreLeFeed(on);

  // LES TOURS DU FIL PRINCIPAL (cinquième relecture, G1) : un lancement n'est pas soumis pendant un tour — en file, il
  // passerait derrière un `/clear` tapé entre-temps, dans la conversation d'après.
  suivreLesTours(on);

  // « ARRÊTER » (18/11/2026) : armé par le panneau, chaque appel d'outil de l'agent est refusé avec la consigne de
  // s'arrêter et de dire où il en est (`lancer.ts`, `refuserPendantLArret`) — le seul `tool.call` sans filtre du plugin.
  refuserPendantLArret(on);

  // LES VUES SOURCÉES (FZ-221) : Feedzy ne relit jamais la forge ; après chaque étape cochée, le modèle lit lesquelles
  // renvoyer (`rappel-vues.ts`).
  rappelerLesVues(on);

  // QUI A VRAIMENT FAIT CHAQUE ÉTAPE (FZ-465) : à la coche d'une étape, les sous-agents finis de son rôle et leurs modèles
  // (sinon le modèle de la conversation), écrits AVANT que `feedzy_plan` ne parte — le serveur les pose sur l'étape, et la
  // bulle dit le conseillé contre le fait (`releve-plan.ts`).
  releverLePlan(on);

  // L'AGENT PROPOSE D'ORGANISER, AU BON MOMENT (FZ-161) : des seuils mesurés sans IA ; à la fin d'une pièce, une ligne que le
  // modèle lit et qui lui dit la fiche à poser (`organiser.ts`).
  proposerDOrganiser(on);

  // LE CLIC DROIT « ENVOYER À FEEDZY » (9/12/2026, l'app de bureau seule) : la sélection, le code ou le message cliqué part dans
  // le Feed lié, ou dans un Feed neuf lié à la conversation (`menu-feedzy.ts`) — des crochets FILTRÉS, à eux.
  envoyerDepuisLeMenu(on);
};
