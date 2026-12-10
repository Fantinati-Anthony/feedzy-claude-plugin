// Feedzy.ai pour Claude Code — LE FEED LIÉ À CETTE CONVERSATION, tel que la session le voit passer (lot « La bande de
// Claude Code », É2, 23/11/2026). La bande (`bande.ts`) en dit le titre (en lien), l'étape du plan en cours, le temps
// restant, et le modèle conseillé pour l'étape.
//
// D'OÙ ÇA SORT — aucune lecture neuve, aucun fichier neuf, aucun appel réseau : le mod REGARDE passer les appels d'outils
// Feedzy que l'agent fait de toute façon (de n'importe quel serveur Feedzy : le local, le relais), comme `rappel-vues.ts` et
// `releve-plan.ts` :
//  · `feedzy_get_feedback` (réponse acceptée) → le TITRE du Feed (`title`) et son id ;
//  · `feedzy_plan` (appel accepté)            → l'ÉTAPE : les étapes cochées sur le total, et le modèle CONSEILLÉ de la
//                                              première étape pas faite (`model`, si l'agent l'a posé) ;
//  · `feedzy_view` (appel accepté)            → le TEMPS RESTANT : la pastille `eta` (minutes) d'une vue à pastilles
//                                              (la vue `avancement`, relevée toutes les 3 à 5 min).
// ⭐ ON NE SAIT PAS → ON NE DIT RIEN : sans appel vu, rien n'est retenu et la bande se tait ; un temps restant plus vieux
// que `ETA_PERIME_MS` (la vue n'est plus renvoyée : la tâche est finie, ou l'agent a oublié) ne se dit plus ; un plan
// entièrement coché n'a plus de temps restant ni de conseil.
// Ce qu'il retient vit dans le module : la session et pas au-delà (un rechargement l'oublie ; le prochain appel le réapprend).
// Gardé par tests/bande.test.ts.
import type { EngineInterface, On } from 'claude-code';
import { dossierPersonnel, joindre, titreSur } from './chemins';

/** Le plus grand numéro de tâche que le socle écrit (`NUMERO_MAX` de `shared/core/espaces-artifacts.js`) : au-delà, le numéro n'est pas le sien. */
const NUMERO_MAX = 999_999;

/** Au-delà, un temps restant n'est plus dit : l'avancement est renvoyé toutes les 3 à 5 min. */
export const ETA_PERIME_MS = 15 * 60_000;
const MODELES_CONSEILLES = ['haiku', 'sonnet', 'opus', 'fable'];

export type FeedLie = {
  /** '' : un appel sans `id` (le Feed lié, que le serveur sait et pas nous). */
  id: string;
  titre: string;
  etape: { fait: number; total: number } | null;
  /** Le modèle conseillé de l'étape en cours ('' : aucun). */
  conseil: string;
  eta: { minutes: number; at: number } | null;
};

let courant: FeedLie | null = null;

export const feedLie = (): FeedLie | null => courant;
export function oublierLeFeed(): void {
  courant = null;
  enAttente = null; // un nom demandé pour la conversation d'avant ne se pose pas dans la nouvelle (le nom DONNÉ, lui, se garde pour SA session : `sessionDemarree`)
}

/**
 * LE NOM QUE LE MOD A DONNÉ À CETTE CONVERSATION (`/rename`, `lancer.ts`) : « FZ-451 · titre du Feed » (FZ-466). La bande dit le
 * même nom que l'onglet et le Fil — mais seulement quand ce nom est celui du Feed lié (il se termine par son titre) : une
 * conversation qui en lit un autre garde le titre de cet autre Feed.
 */
let nomDonne = '';
/** La conversation à qui le nom a été donné ('' : pas encore connue — la prochaine session qui démarre l'adopte). */
let nomSession = '';
export function retenirNom(nom: string, session = ''): void {
  nomDonne = typeof nom === 'string' ? nom.trim() : '';
  nomSession = nomDonne && typeof session === 'string' ? session : '';
}
/**
 * Une session démarre (`session.start`, un /clear compris) : le nom donné reste à SA conversation. Un nom retenu pour une autre
 * session est oublié (sinon, après un /clear, la nouvelle conversation ne serait jamais rebaptisée et la bande montrerait l'ancien
 * nom) ; un nom posé avant que la session soit connue (sans id) est adopté par celle-ci.
 */
export function sessionDemarree(session: string): void {
  if (!nomDonne || !session) return;
  if (!nomSession) nomSession = session;
  else if (nomSession !== session) {
    nomDonne = '';
    nomSession = '';
  }
}
export function nomAffiche(titre: string): string {
  if (!titre || !nomDonne) return titre;
  if (nomDonne === titre || nomDonne.endsWith(' · ' + titre)) return nomDonne;
  // un titre de ≥ ~192 caractères : `/rename` a coupé le nom à 200 (`titreSur`) — on le reconnaît en recomposant « préfixe · titre » de la même façon
  const sep = nomDonne.indexOf(' · ');
  return sep > 0 && nomDonne === titreSur(nomDonne.slice(0, sep) + ' · ' + titre) ? nomDonne : titre;
}

const texte = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/**
 * LE NOM À POSER À LA LIAISON (FZ-466, la suite) : une conversation déjà ouverte que l'agent lie ensuite à une TÂCHE (il lit son
 * Feed, `feedzy_get_feedback`) prend le même nom que celle qu'on lance d'ici : « FZ-451 · titre du Feed ». Le numéro se compose
 * de `task.space` + `task.number` (la réponse du serveur) et du code de l'espace, lu dans `~/.feedzy/espaces.json` (le résumé
 * que le pont écrit déjà, que la bande lit déjà : pas un champ neuf au socle). Ce module ne FAIT RIEN : il retient la demande ;
 * c'est `lancer.ts` (`rebaptiserSiDemande`) qui la pose, AU REPOS et si l'humain n'a pas nommé la conversation lui-même.
 * Une seule demande À LA FOIS (la première retenue) ; elle suit le Feed COURANT au repos (`adopter` l'efface quand un autre Feed
 * devient le courant, la dernière tâche lue gagne), et une conversation déjà nommée ne l'est pas deux fois (`nomRetenu`).
 * `apres` : le nombre de fins de tour vues quand la demande est née — `lancer.ts` ne rebaptise qu'après une fin de tour VUE depuis
 * (un mod rechargé en plein tour ne sait pas si le tour est fini : il ne lit pas un repos qu'il n'a pas vu).
 */
export type NomEnAttente = { feed: string; numero: string; titre: string; apres: number };
let enAttente: NomEnAttente | null = null;
let finsDeTour = 0;
/** Le fil principal a fini un tour (`noterFinDeTour` de `lancer.ts`). */
export function compterFinDeTour(): void {
  finsDeTour++;
}
export const finsDeTourVues = (): number => finsDeTour;
export const nomEnAttente = (): NomEnAttente | null => enAttente;
export function nomTraite(): void {
  enAttente = null;
}
/** Le nom que le mod a déjà donné à cette conversation ('' : aucun) — une conversation déjà nommée par lui ne l'est pas deux fois. */
export const nomRetenu = (): string => nomDonne;

/** Le code d'un espace (« FZ »), lu dans le résumé `espaces.json` ; '' : introuvable ou illisible — alors aucun nom n'est posé. */
export function codeDeLEspace(brut: unknown, espace: string): string {
  const liste = (brut as { espaces?: unknown } | null | undefined)?.espaces;
  if (!espace || !Array.isArray(liste)) return '';
  for (const e of liste) {
    const o = e && typeof e === 'object' ? (e as { id?: unknown; code?: unknown }) : null;
    if (o && o.id === espace) {
      // ce que le socle écrit (`couper(brut.code, 8)`) est valide ; on n'écarte que ce qui casserait le nom : un contrôle, la
      // barre « · » (le séparateur du nom), un code vide ou plus long que le socle ne l'écrit
      const c = texte(o.code);
      return c && [...c].length <= 8 && !/[\u0000-\u001f\u007f-\u009f·]/.test(c) ? c : '';
    }
  }
  return '';
}

async function lireLeResume($: EngineInterface): Promise<unknown> {
  try {
    const force = await $.env.get('FEEDZY_ESPACES_FILE');
    const racine = force ? '' : await dossierPersonnel($);
    const chemin = force || (racine ? joindre(racine, '.feedzy', 'espaces.json') : '');
    return chemin ? JSON.parse(String(await $.fs.read(chemin))) : null;
  } catch {
    return null;
  }
}

/** Le Feed dont on parle : un autre `id` repart de zéro ; un appel sans `id` garde le Feed courant. */
function adopter(id: string): FeedLie {
  if (!courant || (id && courant.id && id !== courant.id)) {
    courant = { id, titre: '', etape: null, conseil: '', eta: null };
    // UN AUTRE FEED est devenu le courant (lu, planifié ou vu) : le nom demandé pour le précédent n'est plus celui de la bande
    // — il ne se pose pas (le get_feedback qui suit en demande un neuf, s'il lit une tâche).
    enAttente = null;
  } else if (id && !courant.id) {
    courant.id = id;
  }
  return courant;
}

/**
 * UN SOUS-AGENT (`agentId`) ne fait pas basculer la bande sur un AUTRE Feed (ni n'efface le nom en attente) : il ne coche que le plan
 * ou la vue du Feed COURANT (ou d'un appel sans `id`). Pas de filtre en bloc : les `build` cochent le plan de la mère.
 */
function duFilPrincipalOuDuCourant(e: unknown, id: string): boolean {
  if ((e as { agentId?: unknown }).agentId === undefined) return true;
  return !id || (courant !== null && id === courant.id);
}

/** L'étape et le conseil, lus dans les `steps` d'un `feedzy_plan` ; rien de lisible : `null`. */
export function planDe(steps: unknown): { fait: number; total: number; conseil: string } | null {
  if (!Array.isArray(steps) || steps.length === 0) return null;
  let fait = 0;
  let conseil = '';
  let courante = false;
  for (const s of steps) {
    const o = s && typeof s === 'object' ? (s as { done?: unknown; model?: unknown }) : null;
    if (o && o.done === true) {
      fait++;
      continue;
    }
    if (!courante) {
      courante = true; // la première étape pas faite
      const m = o ? texte(o.model) : '';
      if (MODELES_CONSEILLES.includes(m)) conseil = m;
    }
  }
  return { fait, total: steps.length, conseil };
}

/**
 * Le temps restant (minutes), lu dans une vue à pastilles : la pastille `eta`, un nombre > 0 ; sinon `null`. Les noms se lisent en
 * anglais (`blocks`, `kind`, `value` : ceux de `feedzy_view`) ou en français (`blocs`, `sorte`, `valeur` : la forme normalisée, que
 * le serveur accepte aussi — relecture m8).
 */
export function etaDe(view: unknown): number | null {
  const v = view as { blocks?: unknown; blocs?: unknown } | null | undefined;
  const blocs = v?.blocks ?? v?.blocs;
  if (!Array.isArray(blocs)) return null;
  for (const b of blocs) {
    const items = b && typeof b === 'object' ? (b as { type?: unknown; items?: unknown }).items : null;
    if (!Array.isArray(items)) continue;
    for (const i of items) {
      const p = i as { kind?: unknown; sorte?: unknown; value?: unknown; valeur?: unknown } | null;
      const sorte = p ? (p.kind ?? p.sorte) : null;
      if (!p || (sorte !== 'eta' && sorte !== 'temps')) continue;
      const brute = p.value ?? p.valeur;
      const n = typeof brute === 'number' ? brute : Number(texte(brute));
      if (Number.isFinite(n) && n > 0) return n;
    }
  }
  return null;
}

/**
 * Le titre et l'id, lus dans la réponse de `feedzy_get_feedback` ; sans titre lisible : `null`. Pour une TÂCHE (`task`), son
 * espace et son numéro aussi (FZ-466) — absents d'un Feed qui n'en est pas une, ou sans numéro encore.
 */
export function titreDe(r: unknown): { id: string; titre: string; espace?: string; numero?: number } | null {
  // la réponse d'un outil : `{ result: { content } }` (comme `organiser.ts`) ; `{ content }` nu aussi, pour le serveur lui-même
  const q = r as { result?: { content?: unknown }; content?: unknown } | null | undefined;
  const c = (q?.result?.content ?? q?.content) as { type?: string; text?: string }[] | undefined;
  if (!Array.isArray(c)) return null;
  for (const x of c) {
    if (!x || x.type !== 'text' || typeof x.text !== 'string') continue;
    try {
      const j = JSON.parse(x.text) as {
        id?: unknown;
        title?: unknown;
        task?: { space?: unknown; number?: unknown };
      };
      const titre = texte(j.title);
      if (titre) {
        const espace = texte(j.task?.space);
        const n = j.task?.number;
        const numero = typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= NUMERO_MAX ? n : 0;
        return {
          id: texte(j.id),
          titre: titreSur(titre), // comme le nom posé par `/rename` : `nomAffiche` compare le nom au titre, mot pour mot
          ...(espace && numero ? { espace, numero } : {}),
        };
      }
    } catch {
      // ignore : une réponse qui n'est pas du JSON n'a pas de titre à lire
    }
  }
  return null;
}

/**
 * UN FEED NEUF, CRÉÉ D'ICI (le clic droit « Dans un nouveau Feed », `menu-feedzy.ts`, 9/12/2026) : le serveur l'a lié à la
 * conversation (`lier(id, null)` dans `create`) — il devient le Feed lié que la bande et le menu connaissent. `titre` : celui qu'on
 * lui a donné (les premiers mots de la pièce).
 */
export function retenirFeedNeuf(id: string, titre: string): void {
  const i = texte(id);
  if (!i) return;
  const f = adopter(i);
  const t = texte(titre);
  if (t) f.titre = titreSur(t);
}

/**
 * L'ID DU FEED LIÉ, lu dans la RÉPONSE d'un `feedzy_view` SANS `id` (9/12/2026) : le serveur y vise le Feed lié à cette
 * conversation et rend `{ id, key, action, … }` (`mcp/src/bridge.js`, `view`). Seulement si la forme est SÛRE : un objet JSON
 * dont `id` a la forme d'un id de Feed (`dem_…`, `mcp-…` : lettres, chiffres, `_`, `-`) ET `key` une chaîne ET `action` un des trois mots du serveur.
 * La vue posée sur la ligne de la conversation (aucun Feed lié : `posted: 'conversation'`) n'a pas d'`id` : rien. Sinon : ''.
 */
export function idDeLaVue(r: unknown): string {
  const q = r as { result?: { content?: unknown }; content?: unknown } | null | undefined;
  const c = (q?.result?.content ?? q?.content) as { type?: string; text?: string }[] | undefined;
  if (!Array.isArray(c) || c.length !== 1) return '';
  const x = c[0];
  if (!x || x.type !== 'text' || typeof x.text !== 'string') return '';
  try {
    const j = JSON.parse(x.text) as {
      id?: unknown;
      key?: unknown;
      action?: unknown;
      posted?: unknown;
    } | null;
    if (!j || typeof j !== 'object' || Array.isArray(j)) return '';
    if (j.posted === 'conversation') return '';
    if (typeof j.key !== 'string' || !['created', 'updated', 'unchanged'].includes(String(j.action)))
      return '';
    const id = typeof j.id === 'string' ? j.id : '';
    return /^[A-Za-z0-9][A-Za-z0-9_-]{2,120}$/.test(id) ? id : '';
  } catch {
    return '';
  }
}

export function suivreLeFeed(on: On): void {
  on('tool.call', { tool: /^mcp__.+__feedzy_get_feedback$/ }, async ($, e, next) => {
    const r = await next(e);
    try {
      if (r.deny !== undefined || r.isError) return r;
      // LE FEED D'UN SOUS-AGENT N'EST PAS CELUI DE LA CONVERSATION (`agentId` : comme `turn.start` de `lancer.ts`, `fil.ts`, `tete.ts`) :
      // ni la bande ni le nom de la mère ne le suivent
      if ((e as { agentId?: unknown }).agentId !== undefined) return r;
      const t = titreDe(r);
      const id = texte((e as { id?: unknown }).id);
      if (t && (!t.id || !id || t.id === id)) {
        adopter(id || t.id).titre = t.titre;
        // UNE TÂCHE NUMÉROTÉE, ET RIEN NE L'A ENCORE NOMMÉE : on retient le nom à poser (`lancer.ts` le pose au repos).
        if (t.espace && t.numero && !enAttente && !nomDonne) {
          const code = codeDeLEspace(await lireLeResume($), t.espace);
          if (code)
            enAttente = {
              feed: t.id || id,
              numero: code + '-' + t.numero,
              titre: t.titre,
              apres: finsDeTour,
            };
        }
      }
    } catch {
      // ignore : sans titre lu, la bande se tait là-dessus
    }
    return r;
  });

  on('tool.call', { tool: /^mcp__.+__feedzy_plan$/ }, async ($, e, next) => {
    const r = await next(e);
    try {
      if (r.deny !== undefined || r.isError) return r;
      const p = planDe((e as { steps?: unknown }).steps);
      if (!p) return r;
      const id = texte((e as { id?: unknown }).id);
      if (!duFilPrincipalOuDuCourant(e, id)) return r;
      const f = adopter(id);
      f.etape = { fait: p.fait, total: p.total };
      f.conseil = p.conseil;
      if (p.fait >= p.total) f.eta = null; // un plan fini n'a plus de temps restant
    } catch {
      // ignore : sans plan lu, la bande se tait là-dessus
    }
    return r;
  });

  on('tool.call', { tool: /^mcp__.+__feedzy_view$/ }, async ($, e, next) => {
    const r = await next(e);
    try {
      if (r.deny !== undefined || r.isError) return r;
      const minutes = etaDe((e as { view?: unknown }).view);
      const demande = texte((e as { id?: unknown }).id);
      // sans `id` dans l'appel : le serveur a visé le Feed LIÉ — sa réponse le nomme (`idDeLaVue`, forme sûre seulement)
      const id = demande || idDeLaVue(r);
      if (minutes === null && (demande || !id)) return r;
      // L'ID RÉSOLU, pas celui de l'appel (relecture du 9/12, n° 2) : la vue sans `id` d'un SOUS-AGENT nomme dans sa réponse le
      // dernier Feed que le serveur l'a vu toucher — elle ne s'adopte que si c'est le Feed courant, jamais un autre.
      if (!duFilPrincipalOuDuCourant(e, id)) return r;
      const f = adopter(id);
      if (minutes !== null) f.eta = { minutes, at: await $.clock.now() };
    } catch {
      // ignore : sans temps lu, la bande se tait là-dessus
    }
    return r;
  });
}
