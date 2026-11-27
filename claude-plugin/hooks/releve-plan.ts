// Feedzy.ai pour Claude Code — QUI A VRAIMENT FAIT CHAQUE ÉTAPE D'UN PLAN (FZ-465 « le modèle conseillé contre le modèle
// utilisé », 22/11/2026 ; reprise du même jour après relecture : la FENÊTRE).
//
// Une étape de `feedzy_plan` porte un rôle (research, build, review) et, parfois, un modèle : ce qui est CONSEILLÉ. La
// bulle du plan le montrait comme ce qui avait tourné — un plan de trois étapes à rôle sans modèle affichait Haiku,
// Sonnet, Opus, alors que la conversation (Opus) avait tout fait elle-même. Seul Claude Code sait ce qui a tourné : ce
// mod le RELÈVE, à l'appel `feedzy_plan` (de n'importe quel serveur Feedzy : le local, le relais) qui coche une étape.
//
// ⭐ LA RÈGLE DE TOUT LE FICHIER : ON NE SAIT PAS → PAS DE RELEVÉ, et la bulle dit « conseillé ». Un relevé faux est
// pire que pas de relevé (première version : une conversation qui menait deux Feeds attribuait le sous-agent de l'un à
// l'étape de l'autre, et disait « cette conversation » pour le second — relecture B1).
//
//  · LA FENÊTRE D'UNE ÉTAPE : de l'appel où le mod l'a VUE OUVERTE (pas cochée) dans CETTE conversation, à l'appel qui la
//    montre cochée pour la première fois. Le mod retient, par Feed et par empreinte, cette heure et le rôle déclaré (dès
//    la publication : un rôle pas redit à la coche vaut encore). Une étape qu'il n'a jamais vue ouverte — un plan repris,
//    publié d'emblée coché, un mod rechargé entre-temps — n'a PAS de relevé. Et le relevé se fait à CET appel-là ou
//    jamais : une étape restée cochée sans relevé n'en reçoit pas plus tard (décochée puis recochée, elle rouvre une
//    fenêtre).
//  · « SOUS-AGENT » : les `feedzy:<rôle>` LANCÉS ET FINIS dans la fenêtre, pas encore attribués (`agents.ts` tient leur
//    début, leur fin et leur modèle RÉSOLU par le moteur) → les familles de leurs modèles. Deux étapes du même rôle
//    cochées dans le même appel partagent le lot. Un sous-agent attribué ne l'est plus pour une autre étape.
//  · « CONVERSATION » : AUCUN sous-agent n'a pu la faire — aucun `feedzy:<rôle>` n'a fini dans la fenêtre, ni aucun
//    sous-agent d'un autre type (general-purpose, Explore, un autre rôle) qui ne soit attribué à une autre étape → la
//    famille du modèle du fil principal (`tete.ts`).
//  · IL SE TAIT (pas de relevé) quand : un `feedzy:<rôle>` tourne encore à la coche ; un sous-agent jamais vu naître a
//    fini dans la fenêtre ; un `feedzy:<rôle>` fini dans la fenêtre avait été lancé AVANT elle, ou est déjà attribué à
//    une autre étape ; un AUTRE Feed de la conversation avait une étape ouverte de ce rôle pendant la fenêtre (à qui
//    était le sous-agent ?) ; et, faute de sous-agent du rôle, quand un sous-agent d'un autre type, attribué à rien, a
//    fini dans la fenêtre (c'est peut-être lui).
//  · IL L'ÉCRIT AVANT QUE L'APPEL NE PARTE, dans `<dossier personnel>/.feedzy/releves-plan/<conversation>.json`
//    (`FEEDZY_RELEVES_PLAN_DIR` le remplace, la même variable des deux côtés) : le serveur MCP local relit ce fichier
//    dans ce même appel (`mcp/src/releve-plan.js`) et pose `fait` sur l'étape. Les arguments de l'outil ne changent PAS :
//    un agent ne peut pas DÉCLARER ce qui a tourné par les arguments de l'outil, et le contrat des outils reste celui des
//    deux serveurs. (Cela vaut pour les ARGUMENTS, pas pour le disque : un agent qui a un shell peut écrire ce fichier
//    lui-même — c'est un relevé, pas une preuve.)
//  · PAS DE TEXTE, NI DANS LE FICHIER NI EN MÉMOIRE : une étape est nommée par l'empreinte de son texte (`cleDe` — la même
//    fonction que le serveur, vecteurs communs dans les deux suites de tests). Borné : 20 Feeds, 20 étapes chacun dans
//    le fichier. Les heures d'ouverture et les rôles ne vivent QUE dans la session.
//  · UN APPEL À LA FOIS, ET PAS PLUS DE 1,5 s : deux `feedzy_plan` du même tour passent l'un après l'autre (une file) —
//    jamais deux écritures mêlées du même fichier ; et le plan n'attend jamais le mod au-delà de `ATTENTE_MS` (un disque
//    qui ne répond pas) : il part sans relevé. `$.fs` n'a ni renommage ni suppression (relu dans le binaire 2.1.330 :
//    ancestors, exists, list, read, stat, write) : l'écriture n'est pas atomique — le lecteur du serveur relit un fichier
//    pris à moitié écrit, et c'est lui qui purge les fichiers de plus de 30 jours.
//  · RIEN QUI JUGE : l'appel passe tel quel, toujours ; une erreur du mod (disque, droits) laisse le plan partir sans
//    relevé.
//
// ⚠️ CE QUE LE MOTEUR NE DIT PAS (relu dans le binaire 2.1.330) : pour quel Feed un sous-agent travaille — d'où la
// fenêtre et le silence dès que deux Feeds se croisent. Et le journal d'un sous-agent Sonnet porte souvent UNE ligne
// `"model": "claude-opus-…"` (`pickedEffortModel`) : artefact connu, que ce relevé ne lit pas — il prend le modèle RÉSOLU
// d'`agent.spawn`.
//
// Gardé par tests/releve-plan.test.ts.
import type { EngineInterface, On } from 'claude-code';
import { derniereFinInconnue, sousAgents } from './agents';
import { dossierPersonnel, joindre } from './chemins';
import { modeleDuFil } from './tete';

export const FEEDS_MAX = 20;
export const ETAPES_MAX = 20;
/** Ce que le plan attend le mod, au plus, avant de partir. */
export const ATTENTE_MS = 1_500;
/** Les Feeds dont la session retient les étapes vues (des empreintes et des heures, en mémoire seulement). */
const VUES_MAX = 64;

const ID_SUR = /^[A-Za-z0-9-]{8,80}$/;
const ROLES = ['research', 'build', 'review'];
const FAMILLE = /(haiku|sonnet|opus|fable)/i;

export type Releve = { cle: string; par: 'conversation' | 'sous-agent'; modeles: string[] };
type Plan = { at: number; etapes: Releve[] };
type Fichier = { v: 1; conversation: string; at: number; plans: Record<string, Plan> };
/** Une étape VUE : son rôle déclaré, depuis quand elle est ouverte (`null` : jamais vue ouverte), quand elle a été cochée. */
type Vue = { role: string; depuis: number | null; fermee: number | null };
type SousAgent = ReturnType<typeof sousAgents>[number];

/** Ce que cette conversation a relevé : en mémoire, sinon relu de son fichier, sinon neuf. */
let memoire: Fichier | null = null;
/** Ce que cette session a VU de chaque plan, par Feed puis par empreinte — le dernier appelé en dernier. */
const vues = new Map<string, Map<string, Vue>>();
/** La conversation de `vues` : une autre, et tout repart. */
let vuesDe = '';
/** Les sous-agents déjà attribués à une étape (leurs ids) : la session, comme `agents.ts`. */
const comptes = new Set<string>();
/** Un relevé en mémoire que le fichier n'a pas encore (une écriture ratée) : l'appel suivant le réécrit. */
let sale = false;
/** Les relevés passent UN À UN : deux `feedzy_plan` du même tour n'écrivent jamais le fichier ensemble. */
let file: Promise<unknown> = Promise.resolve();

/**
 * L'EMPREINTE DU TEXTE D'UNE ÉTAPE : sa longueur et un FNV-1a de 32 bits sur ses unités UTF-16 — LA MÊME que
 * `mcp/src/releve-plan.js` (`_cleDe`), sur le texte tel que l'outil le reçoit.
 */
export function cleDe(texte: unknown): string {
  if (typeof texte !== 'string' || !texte) return '';
  let h = 0x811c9dc5;
  for (let i = 0; i < texte.length; i++) {
    h ^= texte.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return texte.length + ':' + ('0000000' + h.toString(16)).slice(-8);
}

/** « opus » depuis `claude-opus-4-8[1m]` — la famille d'un modèle résolu, ou rien. */
export function familleDe(modele: unknown): string {
  const m = typeof modele === 'string' ? FAMILLE.exec(modele) : null;
  return m ? m[1]!.toLowerCase() : '';
}

/** Le dossier des relevés : `FEEDZY_RELEVES_PLAN_DIR` s'il est posé, sinon `<dossier personnel>/.feedzy/releves-plan`. */
async function dossierDe($: EngineInterface): Promise<string | null> {
  const force = await $.env.get('FEEDZY_RELEVES_PLAN_DIR');
  if (force) return force;
  const racine = await dossierPersonnel($);
  return racine ? joindre(racine, '.feedzy', 'releves-plan') : null;
}

/** Des plans sans prototype : un id de Feed (`__proto__`, `constructor`) n'y est jamais qu'une clé. */
const sansPrototype = (): Record<string, Plan> => Object.create(null) as Record<string, Plan>;

/** Un fichier relu, ramené à sa forme (bornée) — ou rien s'il n'est pas celui de cette conversation. */
function fichierDe(brut: unknown, conversation: string): Fichier | null {
  const f = brut as Partial<Fichier> | null;
  if (!f || typeof f !== 'object' || f.v !== 1 || f.conversation !== conversation) return null;
  const plans = sansPrototype();
  const lus = f.plans && typeof f.plans === 'object' ? Object.entries(f.plans) : [];
  for (const [id, p] of lus.slice(0, FEEDS_MAX)) {
    if (!p || typeof p !== 'object' || !Array.isArray(p.etapes)) continue;
    const etapes: Releve[] = [];
    for (const e of p.etapes.slice(0, ETAPES_MAX)) {
      if (!e || typeof e.cle !== 'string' || (e.par !== 'conversation' && e.par !== 'sous-agent')) continue;
      const modeles = Array.isArray(e.modeles) ? e.modeles.filter((m) => typeof m === 'string') : [];
      etapes.push({ cle: e.cle, par: e.par, modeles: modeles.slice(0, 4) });
    }
    plans[id] = { at: typeof p.at === 'number' ? p.at : 0, etapes };
  }
  return { v: 1, conversation, at: typeof f.at === 'number' ? f.at : 0, plans };
}

async function courant($: EngineInterface, chemin: string, conversation: string): Promise<Fichier> {
  if (memoire && memoire.conversation === conversation) return memoire;
  let relu: Fichier | null = null;
  try {
    relu = fichierDe(JSON.parse(String(await $.fs.read(chemin))), conversation);
  } catch {
    relu = null;
  }
  return (memoire = relu ?? { v: 1, conversation, at: 0, plans: sansPrototype() });
}

/** Les familles, sans doublon, dans l'ordre où elles arrivent. */
const familles = (modeles: readonly string[]): string[] => [
  ...new Set(modeles.map(familleDe).filter((m) => m !== '')),
];

/** Le modèle du fil principal : celui de sa dernière requête (`tete.ts`), sinon celui que la session dit. */
async function modeleDeLaConversation($: EngineInterface): Promise<string> {
  const vu = modeleDuFil();
  if (vu) return vu;
  try {
    const v: unknown = await $.session.model();
    return typeof v === 'string' ? v : '';
  } catch {
    return '';
  }
}

/** Les étapes d'un appel, par empreinte : cochée ou non, et le rôle qu'elle déclare ('' : aucun, ou inconnu). */
function etapesDe(steps: unknown[]): Map<string, { done: boolean; role: string }> {
  const out = new Map<string, { done: boolean; role: string }>();
  for (const s of steps.slice(0, 200)) {
    // Une chaîne nue est une étape pas faite, sans rôle.
    const e = (typeof s === 'string' ? { text: s } : s) as {
      text?: unknown;
      done?: unknown;
      role?: unknown;
    } | null;
    if (!e || typeof e !== 'object') continue;
    const cle = cleDe(e.text);
    if (!cle || out.has(cle)) continue;
    out.set(cle, {
      done: e.done === true,
      role: typeof e.role === 'string' && ROLES.includes(e.role) ? e.role : '',
    });
  }
  return out;
}

/**
 * UN AUTRE FEED de la conversation avait-il une étape OUVERTE de ce rôle pendant la fenêtre ? Alors un sous-agent du
 * rôle fini dans la fenêtre peut être le sien : on ne sait pas.
 */
function autreFeedOuvert(id: string, role: string, depuis: number, maintenant: number): boolean {
  for (const [autre, etapes] of vues) {
    if (autre === id) continue;
    for (const v of etapes.values()) {
      if (v.role !== role || v.depuis === null || v.depuis > maintenant) continue;
      if (v.fermee === null || v.fermee >= depuis) return true;
    }
  }
  return false;
}

/**
 * LES SOUS-AGENTS DU RÔLE QUI ONT FAIT UNE ÉTAPE, d'après ce qui a tourné dans SA fenêtre (`depuis` → `maintenant`) :
 * leur liste, une liste VIDE (aucun sous-agent du rôle n'a fini dans la fenêtre — reste à savoir si c'est la conversation,
 * `autreTypeDansLaFenetre`), ou `null` : on ne sait pas. `attribues` : ceux déjà attribués AVANT cet appel (deux
 * étapes du même rôle cochées dans le même appel partagent leur lot).
 */
function sousAgentsDe(
  o: { id: string; role: string; depuis: number; maintenant: number },
  tous: readonly SousAgent[],
  attribues: ReadonlySet<string>,
): SousAgent[] | null {
  const duRole = tous.filter((a) => a.type === 'feedzy:' + o.role);
  // Un sous-agent du rôle tourne encore : c'est peut-être lui qui fait l'étape.
  if (duRole.some((a) => a.fin === null)) return null;
  // Un sous-agent jamais vu naître a fini dans la fenêtre : ni son type ni son début ne sont connus.
  if (derniereFinInconnue() >= o.depuis) return null;
  const dansLaFenetre = duRole.filter((a) => a.fin !== null && a.fin >= o.depuis);
  if (!dansLaFenetre.length) return [];
  // Tous ceux du rôle finis dans la fenêtre doivent y être NÉS et ne pas déjà servir une autre étape.
  if (dansLaFenetre.some((a) => a.debut < o.depuis || attribues.has(a.id))) return null;
  if (autreFeedOuvert(o.id, o.role, o.depuis, o.maintenant)) return null;
  return dansLaFenetre;
}

/**
 * Un sous-agent d'un AUTRE type (general-purpose, Explore, un autre rôle), attribué à AUCUNE étape, a-t-il fini dans la
 * fenêtre ? Alors « cette conversation » ne se dit pas : c'est peut-être lui qui a fait l'étape.
 */
function autreTypeDansLaFenetre(
  o: { role: string; depuis: number },
  tous: readonly SousAgent[],
  attribues: ReadonlySet<string>,
): boolean {
  const type = 'feedzy:' + o.role;
  return tous.some((a) => a.type !== type && a.fin !== null && a.fin >= o.depuis && !attribues.has(a.id));
}

/**
 * LE RELEVÉ D'UN APPEL `feedzy_plan` : retient ce que l'appel montre du plan (étapes ouvertes, cochées, rôles), relève
 * les étapes qu'il coche, et écrit le fichier si quelque chose a changé. Rend ce qui a été relevé de NEUF (les tests le
 * lisent ; le crochet l'ignore).
 */
export async function relever(
  $: EngineInterface,
  args: { id?: unknown; steps?: unknown },
): Promise<Releve[]> {
  const id = typeof args.id === 'string' ? args.id.trim() : '';
  if (!id || id.length > 120 || !Array.isArray(args.steps)) return [];
  const conversation = await $.session.id();
  const dossier = await dossierDe($);
  if (!dossier || !ID_SUR.test(conversation)) return [];
  const chemin = joindre(dossier, conversation + '.json');
  const f = await courant($, chemin, conversation);
  const maintenant = await $.clock.now();
  if (vuesDe !== conversation) {
    vues.clear();
    vuesDe = conversation;
  }

  // CE QUE L'APPEL MONTRE, confronté à ce que la session avait vu de ce Feed.
  const etapes = etapesDe(args.steps);
  const avant = vues.get(id) ?? new Map<string, Vue>();
  const apres = new Map<string, Vue>();
  const aRelever: { cle: string; role: string; depuis: number }[] = [];
  for (const [cle, e] of etapes) {
    const v = avant.get(cle);
    // Le rôle dit à cet appel, sinon celui de la publication (un rôle pas redit à la coche vaut encore).
    const role = e.role || (v ? v.role : '');
    const ouverte = v && v.depuis !== null && v.fermee === null ? v.depuis : null;
    if (!e.done) {
      apres.set(cle, { role, depuis: ouverte ?? maintenant, fermee: null });
    } else if (ouverte !== null) {
      // COCHÉE POUR LA PREMIÈRE FOIS depuis qu'on l'a vue ouverte : c'est cet appel qui relève, ou aucun.
      apres.set(cle, { role, depuis: ouverte, fermee: maintenant });
      aRelever.push({ cle, role, depuis: ouverte });
    } else {
      // Déjà cochée (ou jamais vue ouverte) : rien à relever, ni maintenant ni plus tard.
      apres.set(cle, v ? { ...v, role } : { role, depuis: null, fermee: maintenant });
    }
  }
  vues.delete(id);
  vues.set(id, apres);
  while (vues.size > VUES_MAX) vues.delete(vues.keys().next().value as string);

  const plan: Plan = f.plans[id] ?? { at: maintenant, etapes: [] };
  // Une étape DÉCOCHÉE, ou partie du plan, perd son relevé : elle n'a été faite par personne.
  const gardees = plan.etapes.filter((r) => etapes.get(r.cle)?.done === true);
  let change = gardees.length !== plan.etapes.length;
  const connues = new Set(gardees.map((r) => r.cle));

  const neufs: Releve[] = [];
  const candidates = aRelever.filter((e) => !connues.has(e.cle) && ROLES.includes(e.role));
  if (candidates.length) {
    const tous = sousAgents();
    // D'ABORD les étapes qu'un sous-agent de leur rôle a faites ; ENSUITE celles de la conversation — un sous-agent
    // attribué à l'étape d'à côté (dans cet appel ou avant) n'empêche pas de dire « cette conversation ».
    const attribues = new Set(comptes);
    const sansSousAgent: typeof candidates = [];
    for (const e of candidates) {
      const agents = sousAgentsDe({ id, role: e.role, depuis: e.depuis, maintenant }, tous, attribues);
      if (!agents) continue;
      if (!agents.length) {
        sansSousAgent.push(e);
        continue;
      }
      for (const a of agents) comptes.add(a.id);
      neufs.push({
        cle: e.cle,
        par: 'sous-agent',
        modeles: familles(agents.map((a) => a.modele)).slice(0, 4),
      });
    }
    for (const e of sansSousAgent) {
      if (autreTypeDansLaFenetre(e, tous, comptes)) continue;
      neufs.push({ cle: e.cle, par: 'conversation', modeles: familles([await modeleDeLaConversation($)]) });
    }
    // L'ordre du fichier est celui du plan.
    const rang = new Map(candidates.map((e, i) => [e.cle, i]));
    neufs.sort((a, b) => rang.get(a.cle)! - rang.get(b.cle)!);
  }
  if (neufs.length) change = true;
  if (!change && !sale) return [];

  plan.etapes = [...gardees, ...neufs].slice(-ETAPES_MAX);
  plan.at = maintenant;
  if (plan.etapes.length) f.plans[id] = plan;
  else delete f.plans[id];
  // Les Feeds les plus anciens partent : 20 au plus.
  const ids = Object.keys(f.plans);
  if (ids.length > FEEDS_MAX) {
    ids.sort((a, b) => f.plans[a]!.at - f.plans[b]!.at);
    for (const vieux of ids.slice(0, ids.length - FEEDS_MAX)) delete f.plans[vieux];
  }
  f.at = maintenant;
  sale = true;
  await $.fs.write(chemin, JSON.stringify(f) + '\n');
  sale = false;
  return neufs;
}

/** La fin de la session (une sortie, un /clear), dite par `agents.ts` : la suivante a ses propres sous-agents. */
export function oublierLesReleves(): void {
  memoire = null;
  sale = false;
  comptes.clear();
  vues.clear();
  vuesDe = '';
  file = Promise.resolve();
}

/** Un travail, ou rien au bout de `ATTENTE_MS` — jamais une erreur : le plan n'attend pas le mod plus longtemps. */
function borne<T>($: EngineInterface, travail: Promise<T>): Promise<T | undefined> {
  return new Promise((rendre) => {
    let rendu = false;
    const finir = (v: T | undefined) => {
      if (rendu) return;
      rendu = true;
      minuteur.cancel();
      rendre(v);
    };
    const minuteur = $.clock.after(ATTENTE_MS, () => finir(undefined));
    travail.then(finir, () => finir(undefined));
  });
}

/** Un relevé APRÈS celui qui le précède (jamais deux écritures du fichier à la fois) — chacun borné, la file avance. */
function aLaSuite($: EngineInterface, args: { id?: unknown; steps?: unknown }): Promise<unknown> {
  const tour = file.then(() => borne($, relever($, args)));
  file = tour.catch(() => undefined);
  return tour;
}

export function releverLePlan(on: On): void {
  on('tool.call', { tool: /^mcp__.+__feedzy_plan$/ }, async ($, e, next) => {
    try {
      await borne($, aLaSuite($, e as { id?: unknown; steps?: unknown }));
    } catch {
      // ignore : sans relevé, le plan part tel quel — la bulle dira « conseillé ».
    }
    return next(e);
  });
}
