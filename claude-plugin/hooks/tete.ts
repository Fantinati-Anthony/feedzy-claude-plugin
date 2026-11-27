// Feedzy.ai pour Claude Code — le mod qui pose la TÊTE DE SUIVI du Feed lié (FZ-163 « La tête de suivi d'un Feed et ses
// huit pastilles »).
//
// La tête de suivi est épinglée au-dessus du fil d'un Feed et résumée sur sa carte (`shared/core/tete-suivi.js`) : ce que
// Feedzy sait seul, puis les PASTILLES que les agents posent — un bloc `badges` dans une vue (`shared/core/vue-forme.js`,
// `_pastille`, `NOMS_SORTES`). L'agent pose, Feedzy dessine. Ce mod pose, dans une vue de clé `tete` (titre
// « Claude Code »), les quatre pastilles que la CONVERSATION connaît mieux que l'agent qui y travaille :
//
//  · `model` — le modèle et l'effort du fil principal, « Opus 5.5 · high » : lus à chaque requête du fil principal
//    (`turn.step` sans `agentId` : `model` tel que le moteur l'a RÉSOLU, `effort` quand le modèle en prend un). Le nom
//    court est celui de la vue « Agents » (`nomDuModele`, `agents.ts`). Un effort chiffré (un budget, pas un niveau) est tu :
//    le modèle seul.
//  · `tokens` — le pourcentage de TA fenêtre de quota : la SEMAINE (`seven_day` des `rateLimits` de
//    `session.measure`) — la fenêtre de cinq heures a disparu de Claude, il ne reste que la semaine (B78, 22/11/2026, comme
//    `_fenetreAffichee` de `sidepanel/render/pied-quota.js`) ; faute de semaine, la première fenêtre nommée qui n'est pas
//    `five_hour` (une passerelle : `spend_limit`), jamais la session de 5 h —, arrondi comme la ligne du quota (`pourcent`), et son état selon les MÊMES seuils (`niveau` de
//    `ligne-quota.ts`) : `ok`, puis `waiting` (presque plein), puis `blocked` (plein). Pourquoi pas le remplissage du
//    contexte (`context.percent`) : le contrat de la pastille dit « % de la fenêtre de l'humain » (`outils-mcp.js`), et
//    c'est la fenêtre de la semaine qui l'ARRÊTE ; le contexte se compacte tout seul. Hors abonnement (clé API, Bedrock),
//    pas de fenêtre : pas de pastille.
//  · `skill` — la dernière compétence chargée : le paramètre `skill` d'un appel de l'outil `Skill` qui a abouti (celui d'un
//    sous-agent compris : c'est le travail de la conversation). Jamais ses `args` : ils peuvent porter n'importe quoi.
//  · `agents` — le nombre de sous-agents qui tournent encore (`agentsEnCours`, l'arbre que tient `agents.ts`), en cours ;
//    aucune pastille quand il n'en tourne aucun.
//
// Quatre règles, chacune gardée par tests/tete.test.ts (et la forme, confrontée à `normaliserVue`, par
// tests/claude-plugin-tete.test.js à la racine) :
//  · AU CHANGEMENT SEULEMENT : chaque vue posée est un événement chiffré, synchronisé et gardé, chez toute l'équipe. Une
//    mesure, une requête, une compétence recalculent la vue ; elle ne part que si elle DIFFÈRE de la dernière que le
//    serveur a acceptée. Le débit est celui de la vue « Agents » : au plus un appel toutes les 5 s, une rafale attend 1 s,
//    le DERNIER état gagne.
//  · RIEN N'EST INVENTÉ : sans Feed lié, le serveur refuse (`no_linked_feed`) et rien n'est écrit. La vue refusée n'est
//    pas tenue pour posée — mais elle n'est retentée qu'au plus une fois par minute (`REESSAI_MS`) : une conversation sans
//    Feed ne doit pas appeler le serveur à chaque réponse de l'API.
//  · LE MÊME CHEMIN QUE LA VUE « AGENTS » : `poserVue` d'`agents.ts` — le même serveur retenu, les mêmes refus qui cèdent
//    (`PAS_RACCORDE`), le même `feedzy_view` sans `id`.
//  · RIEN QUI JUGE : chaque crochet laisse passer l'événement tel quel, et ne jette jamais après `next`.
//
// Le moteur n'admet qu'UN crochet sans filtre par plugin et par événement : `session.measure` reste dans `register.ts`
// (qui appelle `mesurerLaTete`), `session.end` dans `agents.ts` (qui appelle `oublierLaTete`). Ce module accroche
// `turn.step` (personne d'autre) et `tool.call` filtré sur `Skill`.
import type { EngineInterface, On, SessionRateLimit } from 'claude-code';
import { agentsEnCours, nomDuModele, poserVue } from './agents';
import { niveau, pourcent } from './ligne-quota';

/** Au plus un appel par fenêtre de 5 s (le débit de la vue « Agents »). */
const DEBIT_MS = 5_000;
/** Une rafale (une mesure, puis la requête qui la suit) part en un appel. */
const RAFALE_MS = 1_000;
/** Une vue que le serveur a refusée (pas de Feed lié) n'est retentée qu'au plus une fois par minute. */
const REESSAI_MS = 60_000;
export const CLE = 'tete';
export const TITRE = 'Claude Code';
/** Les fenêtres que la pastille Tokens peut dire, par ordre de préférence : la semaine d'abord (B78 : plus de session de 5 h), sinon une passerelle. */
const FENETRES_DITES = ['seven_day', 'spend_limit'];
/** La valeur d'une pastille : 40 caractères (`BORNES.VALEUR_PASTILLE` de `vue-forme`). */
const VALEUR_MAX = 40;
/** Les niveaux d'effort qu'on nomme ; un effort chiffré n'en est pas un. */
const NIVEAUX = /^(low|medium|high|xhigh|max)$/;

export type Releve = {
  /** Le pourcentage brut de la fenêtre de cinq heures, `null` hors abonnement ou avant la première lecture. */
  quota: number | null;
  /** L'identifiant RÉSOLU du modèle du fil principal, '' tant qu'aucune requête n'est partie. */
  modele: string;
  /** Le niveau d'effort du fil principal, '' sans effort connu. */
  effort: string;
  /** La dernière compétence chargée, ''. */
  competence: string;
  /** Les sous-agents qui tournent encore. */
  agents: number;
};
type Pastille = { kind: string; value: string | number; state?: string };

const vide = (): Releve => ({ quota: null, modele: '', effort: '', competence: '', agents: 0 });
let releve: Releve = vide();
/** La signature de la dernière vue que le serveur a ACCEPTÉE. */
let posee = '';
/** La signature de la dernière vue refusée, et l'instant de l'essai. */
let refusee = '';
let dernierRefus = Number.NEGATIVE_INFINITY;
let dernierEnvoi = Number.NEGATIVE_INFINITY;
let minuteur: { cancel: () => void } | null = null;
/** Les envois passent un à un. */
let file: Promise<void> = Promise.resolve();

const couper = (t: string): string => (t.length > VALEUR_MAX ? t.slice(0, VALEUR_MAX - 1) + '…' : t);

/** « Opus 5.5 · high », « Sonnet 4.6 » sans effort connu ; '' sans modèle. */
export function valeurModele(modele: string, effort: string): string {
  if (!modele) return '';
  const nom = nomDuModele(modele);
  return couper(NIVEAUX.test(effort) ? nom + ' · ' + effort : nom);
}

/** L'état de la pastille Tokens, selon les seuils de la ligne du quota (`niveau`) — jamais recopiés ici. */
export function etatQuota(p: number): 'ok' | 'waiting' | 'blocked' {
  const n = niveau(p);
  return n === 'plein' ? 'blocked' : n === 'presque' ? 'waiting' : 'ok';
}

/** LA VUE — un bloc `badges`, une pastille par sorte connue ; `null` tant que rien n'est connu. */
export function vueDeLaTete(r: Releve): Record<string, unknown> | null {
  const items: Pastille[] = [];
  const modele = valeurModele(r.modele, r.effort);
  if (modele) items.push({ kind: 'model', value: modele });
  if (r.quota !== null) items.push({ kind: 'tokens', value: pourcent(r.quota), state: etatQuota(r.quota) });
  if (r.agents > 0) items.push({ kind: 'agents', value: r.agents, state: 'in_progress' });
  if (r.competence) items.push({ kind: 'skill', value: couper(r.competence) });
  if (!items.length) return null;
  return { key: CLE, title: TITRE, blocks: [{ type: 'badges', items }] };
}

/** Le serveur a-t-il accepté la vue ? Un refus (`no_linked_feed`) est un `isError` ; `null`, aucun serveur joignable. */
function acceptee(r: unknown): boolean {
  return r !== null && typeof r === 'object' && (r as { isError?: unknown }).isError !== true;
}

/** Pose la vue si elle diffère de la dernière acceptée — un envoi à la fois. */
function envoyer($: EngineInterface): Promise<void> {
  file = file
    .then(async () => {
      const vue = vueDeLaTete({ ...releve, agents: agentsEnCours() });
      if (!vue) return;
      const sig = JSON.stringify(vue);
      if (sig === posee) return;
      const maintenant = await $.clock.now();
      if (sig === refusee && maintenant - dernierRefus < REESSAI_MS) return;
      dernierEnvoi = maintenant;
      const r = await poserVue($, vue);
      if (acceptee(r)) {
        posee = sig;
        refusee = '';
      } else {
        refusee = sig;
        dernierRefus = maintenant;
      }
    })
    .catch(() => {
      // ignore : un envoi raté attend le changement suivant ; rien d'autre à dire
    });
  return file;
}

/** Quelque chose a pu changer : un envoi est prévu — après la rafale, et pas avant la fin de la fenêtre de 5 s. */
async function rafraichir($: EngineInterface): Promise<void> {
  if (minuteur) return; // déjà prévu : le DERNIER état gagnera
  const vue = vueDeLaTete({ ...releve, agents: agentsEnCours() });
  if (!vue || JSON.stringify(vue) === posee) return; // rien de neuf : pas même un minuteur
  const attente = Math.max(RAFALE_MS, dernierEnvoi + DEBIT_MS - (await $.clock.now()));
  minuteur = $.clock.after(attente, () => {
    minuteur = null;
    void envoyer($);
  });
}

/** Une mesure (`session.measure`, levée dans `register.ts`) : la fenêtre de la semaine. */
export async function mesurerLaTete(
  $: EngineInterface,
  rateLimits: readonly SessionRateLimit[],
): Promise<void> {
  try {
    const f = FENETRES_DITES.map((k) => rateLimits.find((x) => x.kind === k)).find((x) => x !== undefined);
    releve.quota =
      f && typeof f.percentUsed === 'number' && Number.isFinite(f.percentUsed) ? f.percentUsed : null;
    await rafraichir($);
  } catch {
    // ignore : la tête manque une lecture, la conversation ne manque rien
  }
}

/** Le modèle du fil principal, tel que sa dernière requête l'a porté ('' : aucune encore) — lu par `releve-plan.ts` (FZ-465). */
export function modeleDuFil(): string {
  return releve.modele;
}

/** Le niveau d'effort du fil principal ('' : aucun connu) — lu par la bande (`bandeau.ts`). */
export function effortDuFil(): string {
  return releve.effort;
}

/** La fin de la session (une sortie, un /clear), dite par `agents.ts` : la tête repart de zéro. */
export function oublierLaTete(): void {
  minuteur?.cancel();
  minuteur = null;
  releve = vide();
  posee = '';
  refusee = '';
  dernierRefus = Number.NEGATIVE_INFINITY;
  dernierEnvoi = Number.NEGATIVE_INFINITY;
}

/** Les accroches : `register.ts` les pose. */
export function suivreLaTete(on: On): void {
  // LE MODÈLE ET L'EFFORT : chaque requête du fil principal les porte, tels que le moteur les a résolus. Une requête d'un
  // sous-agent ne les change pas, mais redit le nombre d'agents. `turn.step` est un flux : le crochet est un générateur,
  // qui note AVANT de passer la main et rend le flux tel quel.
  on('turn.step', async function* ($, e, next) {
    try {
      if (e.agentId === undefined) {
        if (typeof e.model === 'string') releve.modele = e.model;
        releve.effort = typeof e.effort === 'string' ? e.effort : '';
      }
      await rafraichir($);
    } catch {
      // ignore : idem
    }
    return yield* next(e);
  });

  // LA DERNIÈRE COMPÉTENCE CHARGÉE : un appel de l'outil `Skill` qui a abouti.
  on('tool.call', { tool: 'Skill' }, async ($, e, next) => {
    const r = await next(e);
    try {
      const nom = (e as { skill?: unknown }).skill;
      if (r.deny === undefined && !r.isError && typeof nom === 'string' && nom.trim()) {
        releve.competence = nom.trim();
        await rafraichir($);
      }
    } catch {
      // ignore : idem
    }
    return r;
  }).catch(($, e, next) => next(e));
}
