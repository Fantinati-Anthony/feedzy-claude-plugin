// Feedzy.ai pour Claude Code — le mod qui montre les sous-agents et les tâches de la conversation (lot V3, 09/10/2026).
//
// Quand Claude Code lance des sous-agents (l'outil Agent) ou tient une liste de tâches, rien ne le disait dans Feedzy :
// l'humain voyait un Feed silencieux pendant que six agents travaillaient. Le mod écoute les événements hérités du
// moteur — `classic.SubagentStart` / `classic.SubagentStop` (`agent_id`, `agent_type`) et `classic.TaskCreated` /
// `classic.TaskCompleted` (`task_id`, `task_subject`, `teammate_name`, et `agent_id` quand la tâche naît DANS un
// sous-agent) —, tient l'arbre en mémoire, et l'envoie en VUE VIVANTE (clé `agents`) par l'outil `feedzy_view` du serveur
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
import type { EngineInterface, On } from 'claude-code';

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

type Agent = { id: string; type: string; fini: boolean; modele: string };
type Tache = { id: string; sujet: string; finie: boolean; agent: string; coequipier: string };
type Etat = 'done' | 'in_progress' | 'waiting';
type Noeud = { text: string; state: Etat; count?: string; children?: Noeud[] };
type Mots = { titre: string; agents: string; taches: string };

/** Les mots du mod, dans la langue de la conversation (`language` des réglages de Claude Code), l'anglais sinon. */
const MOTS: Record<string, Mots> = {
  fr: { titre: 'Agents de Claude Code', agents: 'Agents', taches: 'Tâches' },
  en: { titre: 'Claude Code agents', agents: 'Agents', taches: 'Tasks' },
  es: { titre: 'Agentes de Claude Code', agents: 'Agentes', taches: 'Tareas' },
  de: { titre: 'Claude-Code-Agenten', agents: 'Agenten', taches: 'Aufgaben' },
  it: { titre: 'Agenti di Claude Code', agents: 'Agenti', taches: 'Attività' },
  pt: { titre: 'Agentes do Claude Code', agents: 'Agentes', taches: 'Tarefas' },
  nl: { titre: 'Claude Code-agents', agents: 'Agents', taches: 'Taken' },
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
const taches = new Map<string, Tache>();
/** L'arbre a changé depuis le dernier envoi. */
let sale = false;
let dernierEnvoi = Number.NEGATIVE_INFINITY;
let minuteur: { cancel: () => void } | null = null;
/** Les envois passent un à un : un minuteur et une fin d'agent peuvent tomber ensemble. */
let file: Promise<void> = Promise.resolve();
/** Le nom sous lequel cette session a répondu, une fois trouvé — essayé d'abord aux envois suivants. */
let serveur: string | null = null;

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

/** Le nombre de sous-agents qui tournent encore — la pastille « Agents » de la tête de suivi (`tete.ts`, FZ-163). */
export function agentsEnCours(): number {
  let n = 0;
  for (const a of agents.values()) if (!a.fini) n++;
  return n;
}

/** « 2/3 » : ce qui est fait sur ce qui est à faire. */
const compte = (ts: Tache[]): string => ts.filter((t) => t.finie).length + '/' + ts.length;
const noeudTache = (t: Tache): Noeud => ({ text: t.sujet, state: t.finie ? 'done' : 'waiting' });

/** Un nœud qui porte des tâches : fait quand toutes le sont, en cours sinon. */
function noeudGroupe(text: string, ts: Tache[], fini?: boolean): Noeud {
  const toutes = ts.length > 0 && ts.every((t) => t.finie);
  const n: Noeud = { text, state: (fini ?? toutes) ? 'done' : 'in_progress' };
  if (ts.length) {
    n.count = compte(ts);
    n.children = ts.map(noeudTache);
  }
  return n;
}

/** LA VUE — l'arbre (les agents et leurs tâches), puis les comptes ; `null` tant qu'il n'y a rien à montrer. */
function vueDe(mots: Mots): Record<string, unknown> | null {
  if (!agents.size && !taches.size) return null;
  const noeuds: Noeud[] = [];
  const parType = new Map<string, number>();
  const rangees = new Set<string>();
  for (const a of agents.values()) {
    // Deux agents du même type se distinguent par leur rang : « Explore », « Explore 2 ».
    const n = (parType.get(a.type) ?? 0) + 1;
    parType.set(a.type, n);
    const siennes = [...taches.values()].filter((t) => t.agent === a.id);
    for (const t of siennes) rangees.add(t.id);
    const nom = n > 1 ? a.type + ' ' + n : a.type;
    noeuds.push(noeudGroupe(a.modele ? nom + ' · ' + nomDuModele(a.modele) : nom, siennes, a.fini));
  }
  // Les tâches d'un coéquipier (une équipe d'agents), puis celles de la conversation elle-même.
  const parCoequipier = new Map<string, Tache[]>();
  const principales: Tache[] = [];
  for (const t of taches.values()) {
    if (rangees.has(t.id)) continue;
    if (t.coequipier) parCoequipier.set(t.coequipier, [...(parCoequipier.get(t.coequipier) ?? []), t]);
    else principales.push(t);
  }
  for (const [nom, ts] of parCoequipier) noeuds.push(noeudGroupe(nom, ts));
  if (principales.length) noeuds.push(noeudGroupe('Claude Code', principales));
  const blocks: Record<string, unknown>[] = [{ type: 'tree', nodes: noeuds }];
  const mesures: Record<string, unknown>[] = [];
  if (agents.size) {
    const finis = [...agents.values()].filter((a) => a.fini).length;
    mesures.push({ label: mots.agents, value: finis, total: agents.size });
  }
  if (taches.size) {
    const finies = [...taches.values()].filter((t) => t.finie).length;
    mesures.push({ label: mots.taches, value: finies, total: taches.size });
  }
  if (mesures.length) blocks.push({ type: 'metrics', items: mesures });
  // Pas de `summary` : la carte dit le compte des feuilles de l'arbre (« 7/11 »), dans la langue de Feedzy.
  return { key: CLE, title: mots.titre, blocks };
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
async function essayer($: EngineInterface, nom: string, vue: Record<string, unknown>): Promise<unknown> {
  let r: unknown;
  try {
    r = await $.mcp.call(nom, OUTIL, { view: vue });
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
export async function poserVue($: EngineInterface, vue: Record<string, unknown>): Promise<unknown> {
  const essais = [...new Set([...(serveur ? [serveur] : []), ...SERVEURS])];
  for (const nom of essais) {
    const r = await essayer($, nom, vue);
    if (r !== null) return r;
  }
  const autre = await chercherServeur($, essais);
  // Sans serveur Feedzy joignable, rien n'est écrit ; le prochain changement réessaiera.
  return autre ? essayer($, autre, vue) : null;
}

/** Envoie l'arbre s'il a changé — un envoi à la fois. */
function envoyer($: EngineInterface): Promise<void> {
  file = file
    .then(async () => {
      if (!sale) return;
      sale = false;
      dernierEnvoi = await $.clock.now();
      const vue = vueDe(MOTS[await langueDe($)] ?? MOTS.en!);
      if (vue) await poserVue($, vue);
    })
    .catch(() => {
      // ignore : un envoi raté attend le changement suivant ; rien d'autre à dire
    });
  return file;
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
      agents.set(e.agent_id, { id: e.agent_id, type: e.agent_type || 'agent', fini: false, modele });
      await changer($);
    }
    return r;
  }).catch(($, e, next) => next(e));

  // LE MODÈLE D'UN SOUS-AGENT (lot M1) : le résultat de `agent.spawn`, le modèle RÉSOLU. On observe, on ne décide rien —
  // jamais un `deny`, jamais un autre modèle : la chaîne rend ce que `next` a rendu. Après `next`, `next(e)` rejoue
  // ce qu'il a rendu ; rien ne tourne deux fois.
  on('agent.spawn', async ($, e, next) => {
    const r = await next(e);
    const id = r && !r.deny && typeof r.agentId === 'string' ? r.agentId : '';
    const modele = r && !r.deny && typeof r.model === 'string' ? r.model : '';
    if (id && modele) {
      const a = agents.get(id);
      if (a) {
        if (a.modele !== modele) {
          a.modele = modele;
          await changer($);
        }
      } else {
        modeles.set(id, modele);
        if (modeles.size > MAX_MODELES) modeles.delete(modeles.keys().next().value as string);
      }
    }
    return r;
  }).catch(($, e, next) => next(e));

  on('classic.SubagentStop', async ($, e, next) => {
    const r = await next(e);
    const a = typeof e.agent_id === 'string' ? agents.get(e.agent_id) : undefined;
    if (a && !a.fini) {
      a.fini = true;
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
        sujet: e.task_subject || e.task_id,
        finie: false,
        // `agent_id` est celui du sous-agent DANS lequel la tâche est née (absent sur la conversation elle-même).
        agent: typeof e.agent_id === 'string' ? e.agent_id : '',
        coequipier: typeof e.teammate_name === 'string' ? e.teammate_name : '',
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
          sujet: e.task_subject || e.task_id,
          finie: true,
          agent: typeof e.agent_id === 'string' ? e.agent_id : '',
          coequipier: typeof e.teammate_name === 'string' ? e.teammate_name : '',
        });
        await changer($);
      } else if (!t.finie) {
        t.finie = true;
        await changer($);
      }
    }
    return r;
  }).catch(($, e, next) => next(e));

  // LA FIN DE LA SESSION (une sortie, ou un /clear — qui n'a pas de `session.start` après lui) : ce qui attend part, puis
  // l'arbre repart de zéro.
  on('session.end', async ($, e, next) => {
    await forcer($);
    agents.clear();
    taches.clear();
    modeles.clear();
    sale = false;
    dernierEnvoi = Number.NEGATIVE_INFINITY;
    // La tête de suivi (`tete.ts`, FZ-163) repart de zéro aussi : le moteur n'admet qu'UN crochet `session.end` sans
    // filtre par plugin.
    options.surFinDeSession?.();
    return next(e);
  });
}
