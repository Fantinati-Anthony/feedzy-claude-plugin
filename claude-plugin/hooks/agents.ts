// Feedzy.ai pour Claude Code — le mod qui montre les sous-agents et les tâches de la conversation (lot V3, 09/10/2026).
//
// Quand Claude Code lance des sous-agents (l'outil Agent) ou tient une liste de tâches, rien ne le disait dans Feedzy :
// l'humain voyait un Feed silencieux pendant que six agents travaillaient. Le mod écoute les événements hérités du
// moteur — `classic.SubagentStart` / `classic.SubagentStop` (`agent_id`, `agent_type`) et `classic.TaskCreated` /
// `classic.TaskCompleted` (`task_id`, `task_subject`, `teammate_name`, et `agent_id` quand la tâche naît DANS un
// sous-agent) —, tient l'arbre en mémoire, et l'envoie en VUE VIVANTE (clé `agents-<conversation>` depuis FZ-480 — une
// bulle par conversation, son choix du 27/11 ; `agents` seul sans id de conversation) par l'outil `feedzy_view` du serveur
// MCP de Feedzy, SANS `id` : le serveur la pose sur le Feed lié à CETTE conversation (le dernier qu'elle a lu, ou celui
// que l'humain y a lié), et refuse (`no_linked_feed`) quand il n'y en a pas — rien n'est écrit, rien n'est deviné.
//
// Mesuré sur Claude Code 2.1.291 / 2.1.294 (l'API des mods est en accès anticipé : les noms des événements et de leurs
// champs sont relus dans le binaire installé avant d'écrire).
//
// Quatre règles, chacune gardée par tests/agents.test.ts :
//  · CHAQUE ENVOI QUI CHANGE LA VUE EST UN ÉVÉNEMENT CHIFFRÉ, SYNCHRONISÉ ET GARDÉ (le journal du Feed, chez toute
//    l'équipe) : on n'appelle qu'au CHANGEMENT de l'arbre (un agent ou une tâche qui naît ou finit), au plus une fois
//    toutes les 5 s, et le DERNIER état gagne. Une rafale (six agents lancés ensemble) attend 1 s et part en un appel.
//  · RIEN N'EST PERDU À LA FIN : le `SubagentStop` du dernier agent qui tourne envoie tout de suite ce qui attend, et la
//    fin de la session aussi (puis l'arbre repart de zéro : après un /clear, la conversation suivante a le sien).
//  · RIEN N'EST INVENTÉ : sans Feed lié, le serveur refuse et RIEN n'est écrit ; l'arbre reste en mémoire, et le prochain
//    changement l'envoie entier — c'est un état, pas une suite de différences.
//  · PAS DE DERNIER MESSAGE D'UN SOUS-AGENT DANS LA VUE : `last_assistant_message` peut porter n'importe quoi (un extrait
//    de fichier, un secret), et la vue part dans le journal de toute l'équipe, pour toujours. Le nom de l'agent, son état
//    et ses tâches suffisent à dire où il en est.
//
// ET LE MODÈLE DE CHAQUE SOUS-AGENT (09/10/2026, lot M1 « un modèle par tâche ») : « Explore · Haiku 4.5 ». Ni
// `classic.SubagentStart` ni `classic.SubagentStop` ne le portent (relu dans les types de 2.1.292 et le binaire 2.1.295 :
// `agent_id`, `agent_type`, rien d'autre) ; l'événement `agent.spawn` du moteur, si — son résultat est le modèle RÉSOLU
// (`{ model, agentId }`, « from core the resolved id »), celui que l'outil Agent a vraiment lancé, l'alias du plan compris.
// Il n'est donc jamais DÉDUIT du type d'agent : un agent du plugin (`feedzy:research`, haiku par défaut) lancé avec
// `model: "opus"` est dit Opus. Les deux événements arrivent dans un ordre que le moteur ne promet pas : le modèle attend
// son agent (`modeles`, borné), ou rejoint celui qui est déjà là.
//
// ET LE SERVEUR QUE LE PLUGIN APPORTE (10/10/2026, lot M1b, « pluginmcp = b ») : le manifeste déclare le serveur MCP de
// Feedzy (`mcpServers.feedzy`), que Claude Code range sous `plugin:feedzy:feedzy`. Le mod l'appelle D'ABORD sous ce nom,
// PUIS sous celui que Réglages → MCP fait ajouter à la main (`feedzy`) — une personne qui ne l'a pas encore retiré (ou
// qui garde le sien tant que `@feedzy/mcp` n'est pas publié) garde la vue des agents —, puis cherche parmi les outils de
// la session. Le premier qui répond est RETENU pour les envois suivants — un serveur que l'extension n'a jamais joint
// (« hasn't connected yet » : celui du plugin sans jeton du pont) ne compte pas comme une réponse (`pasRaccorde`, plus
// bas). (Le quota, lui, n'appelle aucun serveur : il écrit un fichier, que le serveur relit.)
//
// ET LA FORME DU PANNEAU DE CLAUDE CODE DESKTOP, SUR LE FEED DE CHAQUE TÂCHE (FZ-475, 27/11/2026). Deux manques :
//  · LA LIGNE D'UN AGENT : sa DESCRIPTION (celle que l'outil Agent reçoit, « Lire le mod des agents »), son type et son
//    modèle, et SON HEURE DE DÉPART (`when` d'une chronologie) — la durée écoulée se calcule À L'AFFICHAGE (l'horloge de la
//    page), jamais un événement par seconde. Les agents finis gardent l'heure de leur fin ; le panneau les replie en
//    « Terminés : N ». L'arbre ne porte plus que les TÂCHES (quand Claude Code en tient). La carte dit « faits/total »
//    (`summary`, des chiffres, sans langue) comme l'arbre le disait.
//  · LE FEED DE LA TÂCHE : un sous-agent qui ÉCRIT sur un AUTRE Feed (`feedzy_plan`, `feedzy_comment`, `feedzy_resolve`,
//    `feedzy_ask` avec un `id`, depuis ce sous-agent — une LECTURE ne compte pas : FZ-304, lire ne lie pas) y paraît aussi —
//    la même vue, réduite à SES agents, posée AVEC `id` (FZ-417 : une vue posée avec un `id` ne lie jamais la conversation)
//    sous une clé à CETTE conversation (`agents-<conversation>`), pour qu'une autre conversation qui pose sa vue `agents`
//    sur ce Feed ne la récrive pas (une bulle par clé et par appareil). Et cette clé NE DATE PAS la visée (le serveur,
//    `mcp/src/session.js` `vueDesAgents`) : sans quoi la part refaisait de la tâche « le Feed de cette conversation », et la
//    vue entière partait dessus au lieu du Feed de la mère. Sans id de conversation, aucune part (la clé serait commune à
//    toutes). Le Feed de la conversation (l'`id` que la réponse sans `id` rend) n'en reçoit pas une seconde : la vue entière
//    y est déjà. Sans Feed lié (`no_linked_feed`), les vues des Feeds visés partent quand même. Même débit : elles partent
//    dans le MÊME envoi, une par Feed dont la part a changé — au plus une mise à jour toutes les 5 s PAR FEED ; une part
//    refusée (un Feed d'un formulaire public, un droit manquant) n'est plus retentée de la session.
//  · L'AGENT EXACT, JAMAIS DEVINÉ : la description arrive par `agent.spawn` (son entrée la porte, son résultat dit
//    l'`agentId`), rangée par agent ; un `agentId` inconnu est cherché dans `$.agent.list()`, sinon il ne compte pas.
//  · LA FIN DE LA SESSION dit les agents qui tournaient encore « arrêtés » (état `waiting`, l'heure de la fin), avant le
//    dernier envoi : une bulle figée ne les dit pas « en cours » pour toujours.
//  · LE FEED DE LA MÈRE (3ᵉ passe, S1) : le dernier Feed que la conversation ELLE-MÊME a écrit (un outil qui vise, avec un
//    `id`, sans `agentId`) reçoit la vue entière AVEC son `id` — la clé `agents` ne date pas la visée, comme la part. Sans
//    quoi le `feedzy_plan` d'un sous-agent liait SON Feed à la conversation, la vue sans `id` partait dessus, et le Feed de
//    la mère se figeait tant que le sous-agent écrivait. Sans Feed écrit par la mère (un Feed lié à la main), ou quand il
//    refuse, la vue part sans `id`, comme avant.
//  · UN FEED QUI SORT DES BORNES (S2) reçoit une DERNIÈRE part, qui dit l'état réel : fini, arrêté, ou « plus suivi ici »
//    (en attente) — jamais « en cours » pour toujours. Puis il n'est plus mis à jour, sauf s'il rentre dans les bornes.
//  · UN REFUS (F2) n'est retenu pour la session que PERMANENT (formulaire public, lecture seule, Feed effacé) ; un refus
//    passager (un instantané incompatible, une erreur d'E/S ou de verrou du mode dossier) se retente au plus une fois par
//    minute, comme la tête (`tete.ts`).
//
// ET LES SIX SUITES DE LA RELECTURE (FZ-480, 27/11/2026) :
//  · UNE BULLE PAR CONVERSATION (défaut 2) : la vue ENTIÈRE part, elle aussi, sous la clé de CETTE conversation
//    (`agents-<conversation>`, `cleCiblee`) — deux conversations qui écrivent sur le même Feed avaient la même clé
//    `agents` et s'écrasaient l'une l'autre. `agents` seul ne reste que sans id de conversation (et alors, aucune part).
//  · UN FEED QUI CHANGE DE RÔLE (défaut 3) : la vue entière et la part d'un Feed ont désormais la même clé — la vue entière
//    RECOUVRE la part du Feed qui devient celui de la conversation (et ce Feed n'est plus tenu pour posé : s'il redevient un
//    Feed visé, sa part repart). L'ancien Feed de la conversation, que plus aucune part ne recouvre, reçoit une DERNIÈRE
//    vue entière (« plus suivi ici » pour qui tourne encore), comme un Feed qui sort des bornes (S2).
//  · UNE DERNIÈRE PART NE SE PERD PLUS (défaut 6) : un Feed dont la part a échoué (serveur injoignable, refus passager)
//    reste tenu pour posé (`''` : à refaire) et attend sa dernière part ; un refus passager se retente de lui-même au bout
//    de sa minute (`reprendreDans`), même sans autre changement.
//  · UN AGENT SORTI DES BORNES (défaut 7) reste sur un Feed qui reste suivi (par un autre agent), dit « plus suivi ici ».
import type { EngineInterface, On } from 'claude-code';
import { masquer } from './masque';

/** Au plus un appel par fenêtre de 5 s. */
const DEBIT_MS = 5_000;
/** Une rafale (six `SubagentStart` dans la même seconde) part en un appel. */
const RAFALE_MS = 1_000;
/**
 * Les noms sous lesquels la session sert Feedzy, dans l'ordre : celui du serveur que le plugin APPORTE
 * (`plugin:<plugin>:<serveur>` — `tests/claude-plugin-serveur.test.js` le confronte au manifeste), puis celui que
 * Réglages → MCP fait ajouter à la main (`claude mcp add feedzy …`).
 */
const SERVEURS = ['plugin:feedzy:feedzy', 'feedzy'];
const OUTIL = 'feedzy_view';
const CLE = 'agents';

/** `debut` et `fin` : l'heure du moteur à son lancement et à sa fin (`null` tant qu'il tourne) — le relevé du plan les lit. */
/** `description` : celle de l'outil Agent (masquée, bornée) ; `feeds` : les Feeds que ce sous-agent a visés (FZ-475). */
/** `arrete` : il tournait encore quand la session a fini (FZ-475) — dit « arrêté », plus « en cours ». */
type Agent = {
  id: string;
  type: string;
  fini: boolean;
  arrete: boolean;
  modele: string;
  debut: number;
  fin: number | null;
  description: string;
  feeds: string[];
  /** Les Feeds sortis de `feeds` par la borne (S2) : ils attendent leur dernière part, puis en sont retirés. */
  partis: string[];
};
type Tache = { id: string; sujet: string; finie: boolean; agent: string; coequipier: string };
type Etat = 'done' | 'in_progress' | 'waiting';
type Noeud = { text: string; state: Etat; count?: string; children?: Noeud[] };
type Mots = { titre: string; agents: string; taches: string; arrete: string; plusSuivi: string };
/** Un moment de la chronologie des agents : sa ligne, son état, son heure (le départ s'il tourne, la fin s'il est fini). */
type Moment = { text: string; state: Etat; when: number };

/** Les Feeds qu'un sous-agent peut viser — au plus `MAX_FEEDS_AGENT` par agent, `MAX_FEEDS` en tout par envoi. */
const MAX_FEEDS_AGENT = 4;
const MAX_FEEDS = 8;
/** Une description d'agent : bornée (le moment d'une chronologie en tient 300 ; le type et le modèle la suivent). */
const MAX_DESCRIPTION = 160;
/** Les agents qu'une chronologie montre (elle en tient 100) : tous ceux qui tournent, puis les derniers finis. */
const MAX_MOMENTS = 100;
/**
 * Les outils de Feedzy dont l'`id` désigne le Feed sur lequel un sous-agent TRAVAILLE : les gestes qui ÉCRIVENT. Une
 * lecture (`feedzy_get_feedback`) n'en est pas un (FZ-304 : lire ne lie pas — un agent qui lit cinq Feeds voisins pour
 * chercher des doublons n'y pose rien) ; une vue posée non plus.
 */
const OUTILS_QUI_VISENT = /^mcp__.+__feedzy_(plan|comment|resolve|ask)$/;
/**
 * LA LECTURE DE LA MÈRE (4ᵉ passe, défaut 1 de la 3ᵉ relecture) : le serveur fait « le Feed de cette conversation » du
 * dernier Feed qu'elle a LU ou écrit (`mcp/src/bridge.js` `get()` → `lier`) — le mod s'y aligne pour `feedMere`. Le
 * crochet écoute donc aussi `feedzy_get_feedback`, mais une lecture d'un SOUS-agent n'y vise RIEN (FZ-304 : lire ne lie pas).
 */
const LECTURE = /^mcp__.+__feedzy_get_feedback$/;
const OUTILS_ECOUTES = /^mcp__.+__feedzy_(plan|comment|resolve|ask|get_feedback)$/;

/** Les mots du mod, dans la langue de la conversation (`language` des réglages de Claude Code), l'anglais sinon. */
const MOTS: Record<string, Mots> = {
  fr: {
    titre: 'Agents de Claude Code',
    agents: 'Agents',
    taches: 'Tâches',
    arrete: 'arrêté',
    plusSuivi: 'plus suivi ici',
  },
  en: {
    titre: 'Claude Code agents',
    agents: 'Agents',
    taches: 'Tasks',
    arrete: 'stopped',
    plusSuivi: 'no longer tracked here',
  },
  es: {
    titre: 'Agentes de Claude Code',
    agents: 'Agentes',
    taches: 'Tareas',
    arrete: 'detenido',
    plusSuivi: 'ya no se sigue aquí',
  },
  de: {
    titre: 'Claude-Code-Agenten',
    agents: 'Agenten',
    taches: 'Aufgaben',
    arrete: 'gestoppt',
    plusSuivi: 'hier nicht mehr verfolgt',
  },
  it: {
    titre: 'Agenti di Claude Code',
    agents: 'Agenti',
    taches: 'Attività',
    arrete: 'interrotto',
    plusSuivi: 'non più seguito qui',
  },
  pt: {
    titre: 'Agentes do Claude Code',
    agents: 'Agentes',
    taches: 'Tarefas',
    arrete: 'interrompido',
    plusSuivi: 'já não seguido aqui',
  },
  nl: {
    titre: 'Claude Code-agents',
    agents: 'Agents',
    taches: 'Taken',
    arrete: 'gestopt',
    plusSuivi: 'hier niet meer gevolgd',
  },
};
const LANGUES: Array<[RegExp, string]> = [
  [/^(fr|french|francais)/, 'fr'],
  [/^(es|spanish|espanol|castellano)/, 'es'],
  [/^(de|german|deutsch)/, 'de'],
  [/^(it|italian|italiano)/, 'it'],
  [/^(pt|portuguese|portugues)/, 'pt'],
  [/^(nl|dutch|nederlands)/, 'nl'],
];

/** L'arbre de la conversation : les agents dans l'ordre où ils sont nés, les tâches de même. */
const agents = new Map<string, Agent>();
/** Le modèle d'un agent dont `agent.spawn` a répondu AVANT son `SubagentStart` — au plus `MAX_MODELES`, le plus ancien cède. */
const modeles = new Map<string, string>();
const MAX_MODELES = 64;
/**
 * L'heure de la dernière fin d'un sous-agent que le mod n'a JAMAIS vu naître (lancé avant un rechargement du mod) : on ne
 * sait ni son type ni depuis quand il tournait — le relevé du plan se tait sur ce qui était ouvert à cette heure-là.
 */
let finInconnue = Number.NEGATIVE_INFINITY;
const taches = new Map<string, Tache>();
/** L'arbre a changé depuis le dernier envoi. */
let sale = false;
let dernierEnvoi = Number.NEGATIVE_INFINITY;
let minuteur: { cancel: () => void } | null = null;
/** Les envois passent un à un : un minuteur et une fin d'agent peuvent tomber ensemble. */
let file: Promise<void> = Promise.resolve();
/** Le nom sous lequel cette session a répondu, une fois trouvé — essayé d'abord aux envois suivants. */
let serveur: string | null = null;
/**
 * La description d'un agent dont `agent.spawn` a répondu AVANT son `SubagentStart` (FZ-475) — rangée par `agentId`, comme
 * `modeles`, au plus `MAX_MODELES`. Jamais une file par type : un appel refusé, ou deux agents du même type nés dans
 * l'autre ordre, donnaient une mission à l'agent d'à côté.
 */
const descriptions = new Map<string, string>();
/** Le Feed de cette conversation, tel que la dernière réponse sans `id` l'a dit ('' : inconnu ou refusé). */
let feedConversation = '';
/** Ce qui est parti sur chaque Feed visé (la vue, en JSON) : une part qui n'a pas changé ne repart pas. */
const posees = new Map<string, string>();
/**
 * Les Feeds dont le serveur a REFUSÉ la part, et l'heure à partir de laquelle on la retente (F2) : `Infinity` pour un refus
 * PERMANENT (`REFUS_PERMANENT`), une minute plus tard pour un refus passager.
 */
const refusees = new Map<string, number>();
/** Un refus passager n'est retenté qu'au plus une fois par minute (comme la tête, `tete.ts`). */
const REESSAI_MS = 60_000;
/**
 * LES REFUS QUI NE PASSERONT PAS (F2) : un Feed d'un formulaire public (`feed_widget`), partagé en lecture seule
 * (`read_only`), effacé ou inconnu (« No feedback with id », `mcp/src/bridge.js` `need`, `folder.js`). Tout autre refus —
 * un instantané incompatible (`rejectedVersion`) jusqu'à la mise à jour, une extension qui ne dessine pas encore les vues,
 * une erreur d'E/S ou de verrou du mode dossier (EBUSY sous Windows) — est passager.
 */
const REFUS_PERMANENT = /feed_widget|read_only|No feedback with id/;
/**
 * LE FEED DE LA MÈRE (S1) : le dernier Feed que la conversation ELLE-MÊME a écrit ou LU (un outil de `OUTILS_QUI_VISENT`
 * ou `feedzy_get_feedback`, avec `id`, sans `agentId`, qui a réussi) — la vue entière y part AVEC cet `id` ('' : aucun).
 */
let feedMere = '';
/**
 * Un refus PASSAGER du Feed de la mère (4ᵉ passe, défaut 5) : l'heure avant laquelle on ne le retente pas. D'ici là, la vue
 * entière ATTEND — pas de repli sans `id`, qui retomberait sur le Feed qu'un sous-agent a lié côté serveur.
 */
let mereEnAttente = Number.NEGATIVE_INFINITY;
/** Le minuteur qui retente un refus passager à la fin de son attente — la mère, une part, un adieu (`reprendreDans`). */
let minuteurMere: { cancel: () => void } | null = null;
/** L'heure de la dernière visite de chaque Feed visé : les bornes gardent les plus récemment visités (FZ-475, R3). */
const visites = new Map<string, number>();

/** @returns la langue des mots du mod : celle que la personne a demandée à Claude, l'anglais sinon. */
export async function langueDe($: EngineInterface): Promise<string> {
  try {
    const brut = (await $.settings.read()).language;
    const v = typeof brut === 'string' ? brut.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '') : '';
    for (const [re, l] of LANGUES) if (re.test(v)) return l;
  } catch {
    // ignore : des réglages illisibles laissent l'anglais
  }
  return 'en';
}

/**
 * « Haiku 4.5 », « Sonnet 4.6 », « Opus » — le nom court d'un modèle, depuis l'identifiant RÉSOLU que le moteur rend
 * (`claude-haiku-4-5-20251001`, un alias, un identifiant Bedrock). Un numéro de plus de deux chiffres est une date, pas
 * une version : il est tu. Ce qui n'est pas un modèle Claude reconnu reste tel quel, borné.
 */
export function nomDuModele(id: string): string {
  const m = /(haiku|sonnet|opus|fable)(?:[-_ ](\d{1,2})(?:[-_.](\d{1,2})(?!\d))?(?!\d))?/i.exec(id);
  if (!m) return id.slice(0, 40);
  const nom = m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1).toLowerCase();
  return m[2] ? nom + ' ' + m[2] + (m[3] ? '.' + m[3] : '') : nom;
}

/**
 * Les sous-agents de la session, tels qu'on les a vus : leur type (`feedzy:build`…), le modèle que le moteur a RÉSOLU
 * pour eux ('' : pas encore dit), et QUAND ils ont tourné (`debut`, `fin` — `null` tant qu'ils tournent). Lu par le
 * relevé du plan (`releve-plan.ts`, FZ-465) — une copie.
 */
export function sousAgents(): {
  id: string;
  type: string;
  modele: string;
  debut: number;
  fin: number | null;
}[] {
  return [...agents.values()].map((a) => ({
    id: a.id,
    type: a.type,
    modele: a.modele,
    debut: a.debut,
    fin: a.fin,
  }));
}

/** L'heure de la dernière fin d'un sous-agent jamais vu naître (`-Infinity` : aucune) — lu par le relevé du plan. */
export function derniereFinInconnue(): number {
  return finInconnue;
}

/** Le nombre de sous-agents qui tournent encore — la pastille « Agents » de la tête de suivi (`tete.ts`, FZ-163). */
export function agentsEnCours(): number {
  let n = 0;
  for (const a of agents.values()) if (!a.fini) n++;
  return n;
}

/** Une description d'agent telle qu'elle part : masquée (elle part au journal de toute l'équipe), puis bornée. */
function descriptionDe(brut: unknown): string {
  const d = typeof brut === 'string' ? brut.trim() : '';
  return d ? masquer(d).slice(0, MAX_DESCRIPTION) : '';
}

/** Une case bornée : la plus ancienne cède. */
function ranger(m: Map<string, string>, id: string, v: string): void {
  m.set(id, v);
  if (m.size > MAX_MODELES) m.delete(m.keys().next().value as string);
}

/**
 * UN `agentId` QUE LE MOD NE CONNAÎT PAS (lancé avant un rechargement du mod, un agent de workflow) : le moteur le nomme
 * dans `$.agent.list()` (`id`, `type`, `description`, `startTime`) — on crée CET agent-là. Absent de la liste (ou une liste
 * illisible) : `undefined`, il ne compte pas. Jamais « le seul agent qui tourne » : ce serait deviner.
 */
async function agentDeLaListe($: EngineInterface, id: string): Promise<Agent | undefined> {
  let liste: unknown;
  try {
    liste = await $.agent.list();
  } catch {
    return undefined;
  }
  if (!Array.isArray(liste)) return undefined;
  const x = liste.find((y) => y && typeof y === 'object' && (y as { id?: unknown }).id === id) as
    | { type?: unknown; description?: unknown; startTime?: unknown; model?: unknown }
    | undefined;
  if (!x) return undefined;
  const a: Agent = {
    id,
    type: typeof x.type === 'string' && x.type ? x.type : 'agent',
    fini: false, // il vient d'appeler un outil : il tourne
    arrete: false,
    modele: typeof x.model === 'string' ? x.model : '',
    debut:
      typeof x.startTime === 'number' && Number.isFinite(x.startTime) ? x.startTime : await $.clock.now(),
    fin: null,
    description: descriptionDe(x.description),
    feeds: [],
    partis: [],
  };
  agents.set(id, a);
  return a;
}

/** « 2/3 » : ce qui est fait sur ce qui est à faire. */
const compte = (ts: Tache[]): string => ts.filter((t) => t.finie).length + '/' + ts.length;
const noeudTache = (t: Tache): Noeud => ({ text: t.sujet, state: t.finie ? 'done' : 'waiting' });

/** Un nœud qui porte des tâches : fait quand toutes le sont, en cours sinon — en attente quand on ne le suit plus (S2). */
function noeudGroupe(text: string, ts: Tache[], fini?: boolean, enAttente = false): Noeud {
  const toutes = ts.length > 0 && ts.every((t) => t.finie);
  const n: Noeud = {
    text,
    state: (fini ?? toutes) ? 'done' : enAttente ? 'waiting' : 'in_progress',
  };
  if (ts.length) {
    n.count = compte(ts);
    n.children = ts.map(noeudTache);
  }
  return n;
}

/** Le nom de chaque agent : son type, son rang quand deux se suivent (« Explore », « Explore 2 »), puis son modèle. */
function nomsDesAgents(): Map<string, string> {
  const noms = new Map<string, string>();
  const parType = new Map<string, number>();
  for (const a of agents.values()) {
    const n = (parType.get(a.type) ?? 0) + 1;
    parType.set(a.type, n);
    const nom = n > 1 ? a.type + ' ' + n : a.type;
    noms.set(a.id, a.modele ? nom + ' · ' + nomDuModele(a.modele) : nom);
  }
  return noms;
}

/**
 * LA LIGNE D'UN AGENT (FZ-475) : « Lire le mod des agents — feedzy:research · Haiku 4.5 » (sa description, puis qui il
 * est), et SON HEURE : le départ tant qu'il tourne (le panneau en tire « depuis 4 min »), la fin une fois fini.
 */
function momentDe(a: Agent, nom: string, mots: Mots, adieu = false): Moment {
  const ligne = a.description ? a.description + ' — ' + nom : nom;
  // ARRÊTÉ PAR LA FIN DE LA SESSION (R2) : ni « en cours » (il ne tourne plus), ni « fait » (il n'a pas fini) — en attente,
  // dit « arrêté », à l'heure de la fin.
  if (a.arrete) return { text: ligne + ' · ' + mots.arrete, state: 'waiting', when: a.fin ?? a.debut };
  // LA DERNIÈRE PART D'UN FEED QUI SORT DES BORNES (S2) : il tourne encore, mais ce Feed ne sera plus mis à jour — « en
  // cours » y mentirait pour toujours. En attente, dit « plus suivi ici ».
  if (adieu && !a.fini) return { text: ligne + ' · ' + mots.plusSuivi, state: 'waiting', when: a.debut };
  return {
    text: ligne,
    state: a.fini ? 'done' : 'in_progress',
    when: a.fini ? (a.fin ?? a.debut) : a.debut,
  };
}

/**
 * LA VUE — la chronologie des agents (une ligne chacun, dans l'ordre où ils sont nés), l'arbre des TÂCHES (celles d'un
 * agent sous son nom, celles d'un coéquipier, celles de la conversation), puis les comptes ; `null` tant qu'il n'y a rien
 * à montrer. `feed` : la part d'UN Feed visé — ses agents et leurs tâches seulement (FZ-475). `adieu` : la DERNIÈRE part
 * d'un Feed qui sort des bornes (S2) — ses agents, ceux qui l'ont quitté compris, et ceux qui tournent encore dits « plus
 * suivi ici ».
 */
function vueDe(mots: Mots, feed = '', adieu = false): Record<string, unknown> | null {
  // UN AGENT QUI A QUITTÉ CE FEED PAR LA BORNE (défaut 7) y reste, dit « plus suivi ici », même quand le Feed reste suivi
  // par un autre agent — sans quoi il en disparaissait sans un mot.
  const parti = (a: Agent): boolean =>
    adieu || (!!feed && !a.feeds.includes(feed) && a.partis.includes(feed));
  const siens = [...agents.values()].filter(
    (a) => !feed || a.feeds.includes(feed) || a.partis.includes(feed),
  );
  const ids = new Set(siens.map((a) => a.id));
  const lesTaches = [...taches.values()].filter((t) => !feed || ids.has(t.agent));
  if (!siens.length && !lesTaches.length) return null;
  const noms = nomsDesAgents();
  const blocks: Record<string, unknown>[] = [];
  // Les feuilles, comme l'arbre d'avant les comptait : un agent sans tâche en est une, sinon ses tâches.
  let faits = 0;
  let total = 0;
  if (siens.length) {
    // Une chronologie en tient 100 : tous ceux qui tournent d'abord, puis les derniers finis — dans l'ordre de naissance.
    const enCours = siens.filter((a) => !a.fini);
    const finis = siens.filter((a) => a.fini).slice(-Math.max(0, MAX_MOMENTS - enCours.length));
    const gardes = new Set([...enCours, ...finis]);
    const items = siens
      .filter((a) => gardes.has(a))
      .map((a) => momentDe(a, noms.get(a.id) ?? a.type, mots, parti(a)));
    blocks.push({ type: 'timeline', items });
  }
  const noeuds: Noeud[] = [];
  const rangees = new Set<string>();
  for (const a of siens) {
    const siennes = lesTaches.filter((t) => t.agent === a.id);
    for (const t of siennes) rangees.add(t.id);
    if (siennes.length) noeuds.push(noeudGroupe(noms.get(a.id) ?? a.type, siennes, a.fini, parti(a)));
    else {
      total++;
      if (a.fini) faits++;
    }
  }
  // Les tâches d'un coéquipier (une équipe d'agents), puis celles de la conversation elle-même.
  const parCoequipier = new Map<string, Tache[]>();
  const principales: Tache[] = [];
  for (const t of lesTaches) {
    if (rangees.has(t.id)) continue;
    if (t.coequipier) parCoequipier.set(t.coequipier, [...(parCoequipier.get(t.coequipier) ?? []), t]);
    else principales.push(t);
  }
  for (const [nom, ts] of parCoequipier) noeuds.push(noeudGroupe(nom, ts));
  if (principales.length) noeuds.push(noeudGroupe('Claude Code', principales));
  if (noeuds.length) blocks.push({ type: 'tree', nodes: noeuds });
  total += lesTaches.length;
  faits += lesTaches.filter((t) => t.finie).length;
  const mesures: Record<string, unknown>[] = [];
  if (siens.length) {
    const finis = siens.filter((a) => a.fini).length;
    mesures.push({ label: mots.agents, value: finis, total: siens.length });
  }
  if (lesTaches.length) {
    const finies = lesTaches.filter((t) => t.finie).length;
    mesures.push({ label: mots.taches, value: finies, total: lesTaches.length });
  }
  if (mesures.length) blocks.push({ type: 'metrics', items: mesures });
  // Le résumé : « 7/11 », des chiffres sans langue (la carte le disait de l'arbre ; une chronologie dirait « N événements »).
  return { key: CLE, title: mots.titre, summary: faits + '/' + total, blocks };
}

/**
 * La clé de la vue posée sur un Feed visé : à CETTE conversation (`agents-<12 premiers signes de son id>`, la forme que le
 * serveur reconnaît : `mcp/src/session.js` `vueDesAgents`). '' sans id de conversation (ou de moins de 12 signes) : AUCUNE part — une clé commune
 * (`agents-claude`) ferait s'écraser les conversations entre elles.
 */
async function cleCiblee($: EngineInterface): Promise<string> {
  let id = '';
  try {
    id = String((await $.session.id()) ?? '');
  } catch {
    // ignore : sans id de conversation, pas de part
  }
  const court = id
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 12);
  return court.length === 12 ? CLE + '-' + court : ''; // la forme exacte que le serveur et le panneau reconnaissent
}

/** L'`id` du Feed que la réponse de `feedzy_view` dit avoir visé — '' pour un refus ou une réponse illisible. */
export function feedDeLaReponse(r: unknown): string {
  const res = r as { isError?: boolean; content?: { type?: string; text?: string }[] } | null | undefined;
  if (!res || res.isError === true || !Array.isArray(res.content)) return '';
  for (const c of res.content) {
    if (!c || c.type !== 'text' || typeof c.text !== 'string') continue;
    try {
      const j = JSON.parse(c.text) as { id?: unknown } | null;
      if (j && typeof j.id === 'string') return j.id;
    } catch {
      // ignore : pas du JSON
    }
  }
  return '';
}

/**
 * Les Feeds visés par les sous-agents — au plus `MAX_FEEDS` : ceux d'un agent qui TOURNE d'abord, puis les plus récemment
 * VISITÉS (`visites`), jamais l'ordre de naissance des agents (R3 : un agent né tôt qui vise un Feed tard était coupé). Un
 * Feed qui sort des bornes reçoit une DERNIÈRE part (S2, `poserLesParts`) qui dit l'état réel de ses agents.
 */
function feedsVises(): string[] {
  const tourne = new Set<string>();
  const vus = new Set<string>();
  for (const a of agents.values())
    for (const f of a.feeds) {
      vus.add(f);
      if (!a.fini && !a.arrete) tourne.add(f);
    }
  return [...vus]
    .sort(
      (x, y) =>
        Number(tourne.has(y)) - Number(tourne.has(x)) || (visites.get(y) ?? 0) - (visites.get(x) ?? 0),
    )
    .slice(0, MAX_FEEDS);
}

/**
 * Un nom de serveur tel qu'il apparaît dans un nom d'outil (`mcp__<serveur>__<outil>`) : le moteur y remplace tout ce qui
 * n'est ni lettre, ni chiffre, ni `_`, ni `-` — `plugin:feedzy:feedzy` y devient `plugin_feedzy_feedzy` (relu dans le
 * binaire 2.1.295). Deux noms de même forme désignent le même serveur : on ne le rappelle pas.
 */
const forme = (n: string): string => n.replace(/[^a-zA-Z0-9_-]/g, '_');

/** Le nom d'un serveur qui sert `feedzy_view`, lu dans les outils de la session (le local d'abord, le relais ensuite). */
async function chercherServeur($: EngineInterface, essayes: readonly string[]): Promise<string | null> {
  try {
    const deja = essayes.map(forme);
    const noms = (await $.tool.list())
      .map((t) => /^mcp__(.+)__feedzy_view$/.exec(t.name)?.[1] ?? '')
      .filter((n) => n && !deja.includes(forme(n)));
    noms.sort((a, b) => Number(a.startsWith('claude_ai_')) - Number(b.startsWith('claude_ai_')));
    return noms[0] ?? null;
  } catch {
    return null;
  }
}

/**
 * UN SERVEUR QUE L'EXTENSION N'A JAMAIS JOINT N'EST PAS UN SERVEUR QUI RÉPOND (23/10/2026, lot l-sans-dette ⑦, relecture).
 * Depuis que le plugin lance le serveur DU DÉPÔT, `plugin:feedzy:feedzy` DÉMARRE — mais sans le jeton du pont (l'option
 * `bridge_token` non posée : celui du serveur ajouté à la main est dans l'`env` de CE serveur-là), l'extension ne le
 * trouve jamais, et chacun de ses outils répond « The Feedzy extension hasn't connected yet » (`mcp/src/bridge.js`,
 * `connected()`). Pris pour une réponse, ce refus RETENAIT ce serveur : la vue « Agents » n'atteignait plus jamais celui
 * qui marche. Il cède donc au suivant, comme un serveur absent — et n'est pas retenu. Même règle pour un serveur qui n'a
 * trouvé aucun port (« Feedzy bridge unavailable », `sourceSansPont`). Tout AUTRE refus reste une réponse
 * (`no_linked_feed` : le bon serveur, qui n'a pas de Feed lié). `tests/claude-plugin-agents-pont.test.js` (racine)
 * confronte ce motif aux messages du VRAI serveur.
 */
const PAS_RACCORDE = /The Feedzy extension hasn't connected yet|Feedzy bridge unavailable/;

/** Le résultat d'un appel est-il le refus d'un serveur que l'extension n'a jamais joint ? */
function pasRaccorde(r: unknown): boolean {
  const res = r as { isError?: boolean; content?: { type?: string; text?: string }[] } | null | undefined;
  if (!res || res.isError !== true || !Array.isArray(res.content)) return false;
  return res.content.some((c) => c && c.type === 'text' && PAS_RACCORDE.test(String(c.text ?? '')));
}

/**
 * Un essai : la RÉPONSE de ce serveur s'il a répondu (il est alors retenu), `null` s'il n'est pas là (le moteur rejette
 * l'appel) ou si l'extension ne l'a jamais joint (`pasRaccorde`). Un serveur retenu ne redevient pas « jamais joint » :
 * son instantané reste (`snap.at`, `mcp/src/bridge.js`).
 */
async function essayer(
  $: EngineInterface,
  nom: string,
  vue: Record<string, unknown>,
  id = '',
): Promise<unknown> {
  let r: unknown;
  try {
    r = await $.mcp.call(nom, OUTIL, id ? { id, view: vue } : { view: vue });
  } catch {
    return null; // ce serveur n'est pas là (pas déclaré, pas démarré, retiré)
  }
  if (pasRaccorde(r)) return null;
  serveur = nom;
  return r ?? {};
}

/**
 * L'APPEL — sans `id` : le serveur vise le Feed de cette conversation, ou refuse. Un refus (`no_linked_feed`…) ne jette
 * rien — c'est une RÉPONSE : l'arbre reste en mémoire, le prochain changement le renvoie entier. Un serveur qui n'est pas
 * là, ou que l'extension n'a jamais joint, cède au suivant : celui qui a répondu la dernière fois, puis ceux de
 * `SERVEURS`, puis un serveur nommé autrement par la personne, cherché parmi les outils de la session.
 *
 * EXPORTÉ (FZ-163) : la tête de suivi (`tete.ts`) pose sa vue par le MÊME chemin — le même serveur retenu, les mêmes
 * refus qui cèdent. Rend la réponse du serveur qui a répondu (un refus `isError` compris), `null` sans serveur joignable.
 */
export async function poserVue($: EngineInterface, vue: Record<string, unknown>, id = ''): Promise<unknown> {
  const essais = [...new Set([...(serveur ? [serveur] : []), ...SERVEURS])];
  for (const nom of essais) {
    const r = await essayer($, nom, vue, id);
    if (r !== null) return r;
  }
  const autre = await chercherServeur($, essais);
  // Sans serveur Feedzy joignable, rien n'est écrit ; le prochain changement réessaiera.
  return autre ? essayer($, autre, vue, id) : null;
}

/**
 * LES FEEDS VISÉS (FZ-475) — la part de chacun (ses agents, leurs tâches), posée AVEC `id`, sauf sur le Feed de la
 * conversation (la vue entière y est). Une part identique à la dernière posée ne repart pas. Une part que le serveur
 * REFUSE de façon permanente (un Feed d'un formulaire public, partagé en lecture seule, effacé) n'est plus retentée de la
 * session (R4) ; un refus passager l'est au plus une fois par minute (F2) ; sans serveur joignable (`null`), rien n'est
 * retenu : le changement suivant réessaie.
 *
 * LES ADIEUX (S2) : un Feed qui a reçu une part et qui sort des bornes (`MAX_FEEDS_AGENT` d'un agent, `MAX_FEEDS` en tout)
 * reçoit une DERNIÈRE part — ses agents finis « faits », arrêtés « arrêtés », ceux qui tournent encore « plus suivi ici »
 * (en attente) — puis n'est plus mis à jour ; il redevient un Feed visé s'il rentre dans les bornes.
 */
async function poserLesParts($: EngineInterface, mots: Mots): Promise<void> {
  const cle = await cleCiblee($);
  if (!cle) return;
  const maintenant = await $.clock.now();
  const vises = feedsVises();
  for (const feed of vises) {
    if (feed === feedConversation) continue;
    if (refusee(feed, maintenant)) {
      if (refusees.get(feed) !== Infinity) reprendreDans($, refusees.get(feed)! - maintenant); // passager : sa minute
      continue;
    }
    const part = vueDe(mots, feed);
    if (!part) continue;
    part.key = cle;
    const json = JSON.stringify(part);
    if (posees.get(feed) === json) continue;
    const r = await poserVue($, part, feed);
    if (r === null || noterRefus(feed, r, maintenant)) {
      // DÉFAUT 6 : un Feed qui a déjà reçu une part la GARDE (périmée) — il reste tenu pour posé (`''`, à refaire), et
      // donc dû d'une dernière part s'il sort des bornes. Un refus passager se retente de lui-même au bout de sa minute.
      if (posees.has(feed)) posees.set(feed, '');
      if (r !== null && refusees.get(feed) !== Infinity) reprendreDans($, REESSAI_MS);
    } else posees.set(feed, json);
  }
  for (const feed of [...posees.keys()]) {
    if (vises.includes(feed)) continue;
    // DÉFAUT 6 : un adieu refusé en passant ATTEND sa minute (il n'est pas oublié), puis repart de lui-même.
    const t = refusees.get(feed);
    if (feed !== feedConversation && t !== undefined && t !== Infinity && maintenant < t) {
      reprendreDans($, t - maintenant);
      continue;
    }
    const part = feed === feedConversation || t === Infinity ? null : vueDe(mots, feed, true);
    if (part) {
      part.key = cle;
      const json = JSON.stringify(part);
      if (posees.get(feed) !== json) {
        const r = await poserVue($, part, feed);
        if (r === null) continue; // sans serveur : l'adieu attend l'envoi suivant
        if (noterRefus(feed, r, maintenant) && refusees.get(feed) !== Infinity) {
          posees.set(feed, '');
          reprendreDans($, REESSAI_MS);
          continue;
        }
      }
    }
    posees.delete(feed);
    for (const a of agents.values()) a.partis = a.partis.filter((f) => f !== feed);
  }
}

/** Ce Feed a-t-il refusé sa part, et est-il trop tôt pour la retenter (F2) ? */
function refusee(feed: string, maintenant: number): boolean {
  const t = refusees.get(feed);
  return t !== undefined && maintenant < t;
}

/** Le texte d'une réponse d'outil (ses parts `text` mises bout à bout). */
function texteDe(r: unknown): string {
  const res = r as { content?: { type?: string; text?: string }[] } | null | undefined;
  if (!res || !Array.isArray(res.content)) return '';
  return res.content.map((c) => (c && c.type === 'text' ? String(c.text ?? '') : '')).join('\n');
}

/**
 * La réponse de ce Feed est-elle un REFUS ? Il est alors noté (F2) : pour la session s'il est permanent
 * (`REFUS_PERMANENT`), pour une minute sinon. Un succès efface le refus d'avant.
 */
function noterRefus(feed: string, r: unknown, maintenant: number): boolean {
  if ((r as { isError?: boolean } | null)?.isError !== true) {
    refusees.delete(feed);
    return false;
  }
  refusees.set(feed, REFUS_PERMANENT.test(texteDe(r)) ? Infinity : maintenant + REESSAI_MS);
  return true;
}

/** Envoie l'arbre s'il a changé — un envoi à la fois : la vue de la conversation, puis la part de chaque Feed visé. */
function envoyer($: EngineInterface): Promise<void> {
  file = file
    .then(async () => {
      if (!sale) return;
      sale = false;
      dernierEnvoi = await $.clock.now();
      const mots = MOTS[await langueDe($)] ?? MOTS.en!;
      const vue = vueDe(mots);
      // DÉFAUT 2 : la vue entière sous la clé de CETTE conversation, comme ses parts — `agents` seul sans id de conversation.
      const cle = await cleCiblee($);
      const avant = feedConversation;
      if (vue) {
        if (cle) vue.key = cle;
        // S1 : le Feed que la mère a écrit ou lu, avec son `id` — la clé `agents` ne date pas la visée (`vueDesAgents`),
        // le `feedzy_plan` d'un sous-agent ne l'emporte donc plus sur lui. Un refus PERMANENT l'oublie (le chemin sans
        // `id`, comme avant) ; un refus PASSAGER le fait retenter au plus une fois par minute, et la vue attend.
        let r: unknown = null;
        let pose = false;
        const maintenant = await $.clock.now();
        if (feedMere && maintenant < mereEnAttente) {
          reprendreDans($, mereEnAttente - maintenant);
        } else if (feedMere) {
          r = await poserVue($, vue, feedMere);
          pose = r !== null && (r as { isError?: boolean } | null)?.isError !== true;
          if (pose) mereEnAttente = Number.NEGATIVE_INFINITY;
          else if (r !== null && REFUS_PERMANENT.test(texteDe(r))) feedMere = '';
          else if (r !== null) {
            mereEnAttente = maintenant + REESSAI_MS;
            reprendreDans($, REESSAI_MS);
          }
        }
        if (pose) feedConversation = feedDeLaReponse(r) || feedMere;
        else if (!feedMere) {
          r = await poserVue($, vue);
          // Le Feed de la conversation : celui que la réponse a visé ; un refus (`no_linked_feed`) le laisse inconnu.
          if (r !== null) feedConversation = feedDeLaReponse(r);
        }
        // DÉFAUT 3 : la vue entière a RECOUVERT la part de ce Feed (même clé) — il n'est plus tenu pour posé : s'il redevient
        // un Feed visé, sa part repart, même identique à la dernière.
        if (feedConversation) posees.delete(feedConversation);
        // L'ANCIEN Feed de la conversation, que la vue entière quitte : sans part qui le recouvre (aucun agent ne le vise,
        // ou pas de clé de conversation), il reçoit une DERNIÈRE vue entière — « plus suivi ici » pour qui tourne encore.
        if (avant && r !== null && feedConversation !== avant && (!cle || !feedsVises().includes(avant))) {
          const adieu = vueDe(mots, '', true);
          if (adieu) {
            if (cle) adieu.key = cle;
            await poserVue($, adieu, avant);
          }
        }
      }
      await poserLesParts($, mots);
    })
    .catch(() => {
      // ignore : un envoi raté attend le changement suivant ; rien d'autre à dire
    });
  return file;
}

/**
 * Le Feed de la mère a refusé en passant (défaut 5) : la vue est retenue, et un envoi est prévu à la fin de l'attente —
 * sans quoi elle n'y repartirait qu'au prochain changement de l'arbre. Un minuteur à lui : les parts des Feeds visés
 * gardent leur débit de 5 s pendant que la mère attend. Le même minuteur reprend une part ou un adieu refusés en passant
 * (FZ-480, défaut 6) : le premier prévu l'emporte, l'envoi qu'il lance revoit tout (un refus encore frais se reprogramme).
 */
function reprendreDans($: EngineInterface, ms: number): void {
  if (minuteurMere) return;
  minuteurMere = $.clock.after(ms, () => {
    minuteurMere = null;
    sale = true;
    void envoyer($);
  });
}

/** L'arbre a changé : un envoi est prévu — après la rafale, et pas avant la fin de la fenêtre de 5 s. */
async function changer($: EngineInterface): Promise<void> {
  sale = true;
  if (minuteur) return; // déjà prévu : le DERNIER état gagnera
  const attente = Math.max(RAFALE_MS, dernierEnvoi + DEBIT_MS - (await $.clock.now()));
  minuteur = $.clock.after(attente, () => {
    minuteur = null;
    void envoyer($);
  });
}

/** La fin (dernier agent, fin de session) : ce qui attend part TOUT DE SUITE — rien n'est perdu. */
function forcer($: EngineInterface): Promise<void> {
  if (minuteur) {
    minuteur.cancel();
    minuteur = null;
  }
  return envoyer($);
}

/**
 * Les accroches : `register.ts` les pose, à côté de celles du quota.
 *
 * Chacune finit par `.catch(($, e, next) => next(e))` : si elle jette, la chaîne CONTINUE comme si le mod n'était pas là
 * — il observe, il ne juge rien (ces événements peuvent bloquer un agent : `claude plugin validate` les dit « gating »).
 * Après `next`, `next(e)` rejoue ce qu'il a rendu ; rien ne tourne deux fois.
 */
export function suivreLesAgents(on: On, options: { surFinDeSession?: () => void } = {}): void {
  on('classic.SubagentStart', async ($, e, next) => {
    const r = await next(e);
    if (typeof e.agent_id === 'string' && e.agent_id && !agents.has(e.agent_id)) {
      const modele = modeles.get(e.agent_id) ?? '';
      modeles.delete(e.agent_id);
      const description = descriptions.get(e.agent_id) ?? '';
      descriptions.delete(e.agent_id);
      const debut = await $.clock.now();
      agents.set(e.agent_id, {
        id: e.agent_id,
        type: e.agent_type || 'agent',
        fini: false,
        arrete: false,
        modele,
        debut,
        fin: null,
        description,
        feeds: [],
        partis: [],
      });
      await changer($);
    }
    return r;
  }).catch(($, e, next) => next(e));

  // LE MODÈLE D'UN SOUS-AGENT (lot M1) : le résultat de `agent.spawn`, le modèle RÉSOLU. On observe, on ne décide rien —
  // jamais un `deny`, jamais un autre modèle : la chaîne rend ce que `next` a rendu. Après `next`, `next(e)` rejoue
  // ce qu'il a rendu ; rien ne tourne deux fois.
  //
  // ET SA DESCRIPTION (FZ-475) : l'ENTRÉE d'`agent.spawn` la porte (`description`, celle que l'outil Agent a reçue), son
  // RÉSULTAT dit à quel agent elle va (`agentId`) — rangée par agent, masquée, bornée. Un spawn refusé (`deny`) ne range
  // rien : sa description ne va à personne.
  on('agent.spawn', async ($, e, next) => {
    const r = await next(e);
    const id = r && !r.deny && typeof r.agentId === 'string' ? r.agentId : '';
    const modele = r && !r.deny && typeof r.model === 'string' ? r.model : '';
    let description = '';
    try {
      description = descriptionDe((e as { description?: unknown }).description);
    } catch {
      // ignore : sans description, l'agent est dit par son type
    }
    if (id && (modele || description)) {
      const a = agents.get(id);
      if (a) {
        let change = false;
        if (modele && a.modele !== modele) {
          a.modele = modele;
          change = true;
        }
        if (description && a.description !== description) {
          a.description = description;
          change = true;
        }
        if (change) await changer($);
      } else {
        if (modele) ranger(modeles, id, modele);
        if (description) ranger(descriptions, id, description);
      }
    }
    return r;
  }).catch(($, e, next) => next(e));

  on('classic.SubagentStop', async ($, e, next) => {
    const r = await next(e);
    const a = typeof e.agent_id === 'string' ? agents.get(e.agent_id) : undefined;
    if (!a && typeof e.agent_id === 'string' && e.agent_id) finInconnue = await $.clock.now();
    if (a && !a.fini) {
      a.fini = true;
      a.fin = await $.clock.now();
      sale = true;
      // LE DERNIER AGENT QUI TOURNAIT : ce qui attend part maintenant.
      if ([...agents.values()].every((x) => x.fini)) await forcer($);
      else await changer($);
    }
    return r;
  }).catch(($, e, next) => next(e));

  on('classic.TaskCreated', async ($, e, next) => {
    const r = await next(e);
    if (typeof e.task_id === 'string' && e.task_id && !taches.has(e.task_id)) {
      taches.set(e.task_id, {
        id: e.task_id,
        sujet: masquer(e.task_subject || e.task_id),
        finie: false,
        // `agent_id` est celui du sous-agent DANS lequel la tâche est née (absent sur la conversation elle-même).
        agent: typeof e.agent_id === 'string' ? e.agent_id : '',
        coequipier: typeof e.teammate_name === 'string' ? masquer(e.teammate_name) : '',
      });
      await changer($);
    }
    return r;
  }).catch(($, e, next) => next(e));

  on('classic.TaskCompleted', async ($, e, next) => {
    const r = await next(e);
    if (typeof e.task_id === 'string' && e.task_id) {
      const t = taches.get(e.task_id);
      if (!t) {
        // Une tâche née avant que le mod ne tourne (plugin rechargé) : elle compte, finie.
        taches.set(e.task_id, {
          id: e.task_id,
          sujet: masquer(e.task_subject || e.task_id),
          finie: true,
          agent: typeof e.agent_id === 'string' ? e.agent_id : '',
          coequipier: typeof e.teammate_name === 'string' ? masquer(e.teammate_name) : '',
        });
        await changer($);
      } else if (!t.finie) {
        t.finie = true;
        await changer($);
      }
    }
    return r;
  }).catch(($, e, next) => next(e));

  // LE FEED QU'UN SOUS-AGENT VISE (FZ-475) : un outil de Feedzy qui ÉCRIT, appelé DEPUIS un sous-agent (`agentId`) avec un
  // `id`, et qui a réussi. Un `agentId` que le mod ne connaît pas est cherché dans `$.agent.list()` (`agentDeLaListe`) ;
  // absent, il ne compte pas — jamais un Feed deviné. Au-delà de `MAX_FEEDS_AGENT`, le Feed le moins récemment visité sort.
  on('tool.call', { tool: OUTILS_ECOUTES }, async ($, e, next) => {
    const r = await next(e);
    try {
      // Refusé, ou en erreur — que le moteur le dise à plat ou dans le résultat de l'outil (`{ result: { isError } }`).
      const res = (r as { result?: { isError?: unknown } }).result;
      if (r.deny !== undefined || r.isError || (res && typeof res === 'object' && res.isError === true))
        return r;
      const x = e as { agentId?: unknown; id?: unknown; tool?: unknown };
      const feed = typeof x.id === 'string' ? x.id.trim() : '';
      if (!feed) return r;
      // LA MÈRE ELLE-MÊME (S1) : pas d'`agentId` — ce Feed, qu'elle l'ait écrit ou LU (le serveur le lie dans les deux
      // cas), devient celui où part la vue entière ; il ne va à aucun agent.
      if (x.agentId === undefined || x.agentId === '') {
        if (feed !== feedMere) {
          feedMere = feed;
          mereEnAttente = Number.NEGATIVE_INFINITY; // un autre Feed : son refus d'avant ne le concerne pas
          if (agents.size || taches.size) await changer($);
        }
        return r;
      }
      // UN SOUS-AGENT QUI LIT ne vise rien (FZ-304, R1) : seuls ses gestes qui écrivent (`OUTILS_QUI_VISENT`) — le nom de
      // l'outil est celui que le filtre du crochet lit (`tool`).
      if (typeof x.tool !== 'string' || LECTURE.test(x.tool) || !OUTILS_QUI_VISENT.test(x.tool)) return r;
      if (typeof x.agentId !== 'string') return r;
      const a = agents.get(x.agentId) ?? (await agentDeLaListe($, x.agentId));
      if (!a) return r;
      visites.set(feed, await $.clock.now());
      a.partis = a.partis.filter((f) => f !== feed); // revenu : plus d'adieu à lui faire
      const deja = a.feeds.indexOf(feed);
      if (deja >= 0) {
        a.feeds.splice(deja, 1); // revisité : il passe le dernier, rien d'autre ne change
        a.feeds.push(feed);
      } else {
        a.feeds.push(feed);
        // Au-delà de la borne, le moins récemment visité sort : il attend sa dernière part (S2, `poserLesParts`).
        const sorti = a.feeds.length > MAX_FEEDS_AGENT ? a.feeds.shift() : undefined;
        if (sorti) a.partis = [...a.partis.filter((f) => f !== sorti), sorti].slice(-MAX_FEEDS);
        await changer($);
      }
    } catch {
      // ignore : sans Feed lu, l'agent ne paraît que sur le Feed de la conversation
    }
    return r;
  }).catch(($, e, next) => next(e));

  // LA FIN DE LA SESSION (une sortie, ou un /clear — qui n'a pas de `session.start` après lui) : les agents qui tournaient
  // encore sont dits ARRÊTÉS (à l'heure de la fin), ce qui attend part, puis l'arbre repart de zéro.
  on('session.end', async ($, e, next) => {
    try {
      const fin = await $.clock.now();
      for (const a of agents.values())
        if (!a.fini && !a.arrete) {
          a.arrete = true;
          a.fin = fin;
          sale = true;
        }
    } catch {
      // ignore : l'envoi part tel quel
    }
    await forcer($);
    agents.clear();
    taches.clear();
    modeles.clear();
    descriptions.clear();
    posees.clear();
    refusees.clear();
    visites.clear();
    feedConversation = '';
    feedMere = '';
    mereEnAttente = Number.NEGATIVE_INFINITY;
    minuteurMere?.cancel();
    minuteurMere = null;
    finInconnue = Number.NEGATIVE_INFINITY;
    sale = false;
    dernierEnvoi = Number.NEGATIVE_INFINITY;
    // La tête de suivi (`tete.ts`, FZ-163) repart de zéro aussi : le moteur n'admet qu'UN crochet `session.end` sans
    // filtre par plugin.
    options.surFinDeSession?.();
    return next(e);
  });
}

/**
 * LE PONT, SONDÉ (lot « La bande », É2, 23/11/2026) — l'extension répond-elle ? Un `feedzy_status` (lecture seule, qui
 * n'écrit rien) au serveur retenu puis à ceux de `SERVEURS`. `true` : un serveur a répondu sans refus ; `false` : au
 * moins un serveur est là mais l'extension ne l'a jamais joint (`pasRaccorde`), et aucun n'a répondu ; `null` : aucun
 * serveur Feedzy n'est joignable ou le refus est autre — on ne sait pas, et la bande se tait. À appeler au plus une fois
 * par minute.
 *
 * ⚠️ UNE EXTENSION QUI S'EST TUE RÉPOND QUAND MÊME : le serveur garde son dernier instantané et le dit dans la réponse
 * (`stale: true, silentFor`, `mcp/src/bridge.js` `age()`) — navigateur fermé, pont coupé. C'est « injoignable », pas « joignable ».
 */
export async function sonderLePont($: EngineInterface): Promise<boolean | null> {
  let injoint = false;
  for (const nom of [...new Set([...(serveur ? [serveur] : []), ...SERVEURS])]) {
    let r: unknown;
    try {
      r = await $.mcp.call(nom, 'feedzy_status', { max: 1 });
    } catch {
      continue; // ce serveur n'est pas là
    }
    if (pasRaccorde(r)) {
      injoint = true;
      continue;
    }
    const res = r as { isError?: boolean } | null | undefined;
    if (res && res.isError === true) return null; // un refus d'une autre sorte : on ne sait pas
    if (silencieuse(r)) {
      injoint = true; // le serveur est là, l'extension s'est tue : un autre serveur peut encore répondre frais
      continue;
    }
    return true;
  }
  return injoint ? false : null;
}

/** La réponse de `feedzy_status` dit-elle `stale: true` (l'extension n'a rien poussé depuis plus que son rythme ne l'explique) ? */
function silencieuse(r: unknown): boolean {
  const res = r as { content?: { type?: string; text?: string }[] } | null | undefined;
  const c = res && Array.isArray(res.content) ? res.content.find((x) => x && x.type === 'text') : undefined;
  if (!c || typeof c.text !== 'string') return false;
  try {
    const j = JSON.parse(c.text) as { stale?: unknown } | null;
    return !!j && typeof j === 'object' && j.stale === true;
  } catch {
    return false; // ni du JSON ni une réponse que nous savons lire : on garde « joignable » comme avant
  }
}
