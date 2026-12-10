// LE BANDEAU DU MOD (E4, t-eco-e4, 20/10/2026 ; « L'état en couleur », lot « La bande de Claude Code », 23/11/2026) —
// au-dessus de ta saisie dans Claude Code, la BANDE : un bandeau par sujet (Ce Feed, À toi, Claude, Machine, Pilote),
// teinté de son pire état, trié du pire au meilleur (le modèle et le dessin : `bande.ts`). Ce module LIT le monde et le
// passe à la bande ; il ne dessine rien lui-même.
//
// D'où il sait :
//  · le résumé de tes artifacts que Claude Code dépose (`~/.feedzy/espaces.json`, la recette `mes-espaces` ;
//    `FEEDZY_ESPACES_FILE` le remplace — la règle du serveur MCP, `mcp/src/espaces.js`). L'espace de CETTE conversation
//    est celui dont les `depots` nomment son dossier (`chemins.dossierDeLaSession`) — la règle de l'extension
//    (`espaces-artifacts.espaceDuDossier`) : « N à toi » (lien vers l'espace) et « N à trancher » — dans tous les espaces
//    si la conversation n'en sert aucun ; rien à 0 ;
//  · LES CHIFFRES DU PANNEAU d'abord (FZ-479, `~/.feedzy/a-toi.json`, `FEEDZY_A_TOI_FILE` le remplace ; écrit par le pont MCP,
//    `mcp/src/a-toi.js`, d'après la barre des états du Fil, `sidepanel/render/a-toi-bande.js`) : « N à toi » est alors CELUI du
//    panneau (le total, ou celui de l'espace de la conversation). Plus vieux que `COMPTE_PERIME_MS` (panneau fermé), il se tait ;
//    absent (une extension d'avant), les chiffres d'`espaces.json` restent ;
//  · les réglages de la bande (`~/.feedzy/bande.json`, `FEEDZY_BANDE_FILE` le remplace ; écrit par le serveur MCP
//    d'après Réglages de l'extension) : les blocs allumés — absent ou illisible, les cinq ;
//  · la session, en mémoire : la semaine de quota et sa reprise, le contexte rempli (`$.session.usage()`), le modèle et
//    l'effort du fil principal (`tete.ts`), les sous-agents qui tournent (`agents.ts`).
// Les deux fichiers sont relus au démarrage, puis toutes les minutes ; la session, toutes les 5 s — la bande ne se
// redessine (`$.ui.invalidate`) que si ce qu'elle dirait a CHANGÉ.
//
// LA LIGNE D'ÉTAT SE TAIT (son choix `choix/barres` = une, 23/11/2026) : plus aucun `$.ui.status` — ni quota, ni « N à
// toi » ; la bande seule. Les liens « Mes espaces » et « Cette conversation » ne sont plus dans la bande (son choix : pas
// d'info « espaces ») ; `/feedzy-espace` les dit toujours dans la conversation.
//
// ⚠️ VS CODE LE DESSINE DEPUIS CLAUDE CODE 2.1.304 (la 2.1.301 n'y attachait aucune surface : « no `ui.render` names
// `vscode` today ») ; mesuré chez l'utilisateur le 20/10, qui a cliqué « This conversation ».
//
// Rien ne quitte la machine : le mod lit des fichiers locaux, n'appelle aucun réseau. Une adresse n'est gardée que si
// c'est celle d'un ARTIFACT de claude.ai : un fichier piégé ne fait cliquer nulle part ailleurs.
import type { EngineInterface, On, RenderNode } from 'claude-code';
import { langueDe, sonderLePont, sousAgents } from './agents';
import {
  BLOCS,
  DEFAUT,
  blocsDe,
  dessinerLaBande,
  lienDeLaConversation,
  dispositionDe,
  limiteDe,
  lignesDe,
  plafonner,
  reglagesDe,
  type Reglages,
  type Sources,
  type SurfaceBande,
  type Table,
} from './bande';
import { analyserCharge, infosMachine, type Charge } from './bande-machine';
import { dossierDeLaSession, dossierPersonnel, joindre } from './chemins';
import { ETA_PERIME_MS, feedLie, nomAffiche, oublierLeFeed, sessionDemarree } from './feed-lie';
import { familleDe } from './releve-plan';
import { effortDuFil, modeleDuFil } from './tete';

const RELIRE_MS = 60_000;
/**
 * `bande.json` (les blocs choisis dans Réglages) et `charge.json` (la machine, écrite toutes les 15 s par le pont) : un
 * `stat` toutes les 15 s, le fichier relu SEULEMENT si sa date a changé — un réglage se voit à la quinzaine de secondes,
 * pas à la minute. `espaces.json` et le pont gardent `RELIRE_MS`.
 */
const RAPIDE_MS = 15_000;
/** La session (quota, contexte, modèle, sous-agents) : en mémoire, regardée toutes les 5 s. */
const VEILLER_MS = 5_000;
const ARTIFACT =
  /^https:\/\/claude\.ai\/(?:artifact\/[A-Za-z0-9]{10,64}|code\/artifact\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
const ID_SUR = /^[A-Za-z0-9-]{8,80}$/;
/** Un id d'espace qui finit dans un nom de fichier (la règle de `mcp/src/file-taches.js`). */
const ID_ESPACE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
/** Une file du Pilote plus vieille que ça n'est plus lue : le serveur la renouvelle toutes les 10 min quand le panneau vit. */
export const FILE_PERIMEE_MS = 30 * 60_000;
/**
 * Le compte du PANNEAU (`a-toi.json`, FZ-479) plus vieux que ça se tait : le pont le réécrit au moins toutes les 2 min tant que le
 * panneau pousse ses instantanés (`mcp/src/a-toi.js` `RAFRAICHIR`) — passé 10 min, le panneau est fermé et le chiffre n'est plus suivi.
 */
export const COMPTE_PERIME_MS = 10 * 60_000;

/** Les mots du bandeau ; `aToi` est celui du panneau de l'extension (`suivi.a_toi_n`, confronté par un test de la racine). */
export const MOTS_BANDEAU: Readonly<Record<string, { conversation: string; aToi: string; accueil: string }>> =
  {
    fr: { conversation: 'Cette conversation', aToi: '{n} à toi', accueil: 'Mes espaces' },
    en: { conversation: 'This conversation', aToi: '{n} for you', accueil: 'My spaces' },
    es: { conversation: 'Esta conversación', aToi: '{n} para ti', accueil: 'Mis espacios' },
    de: { conversation: 'Dieses Gespräch', aToi: '{n} für dich', accueil: 'Meine Bereiche' },
    it: { conversation: 'Questa conversazione', aToi: '{n} per te', accueil: 'I miei spazi' },
    pt: { conversation: 'Esta conversa', aToi: '{n} para ti', accueil: 'Os meus espaços' },
    nl: { conversation: 'Dit gesprek', aToi: '{n} voor jou', accueil: 'Mijn ruimtes' },
  };

type Lien = { libelle: string; url: string };
export type Bandeau = {
  accueil: Lien | null;
  conversation: Lien | null;
  aToi: Lien | null;
  /** Les comptes lus (0 : rien, ou illisible) — la bande les dit, jamais « 0 ». */
  nAToi: number;
  nATrancher: number;
  /** L'id de l'espace de la conversation (`~/.feedzy/file.d/<id>.json`), '' si la conversation n'en sert aucun. */
  espaceId: string;
  /** Où mène « N à toi » (l'artifact de l'espace, sinon l'accueil), quel que soit le compte : '' si aucun (FZ-479). */
  lienAToi: string;
};

let bandeau: Bandeau | null = null;
let reglages: Reglages = DEFAUT;
/** La file du Pilote de l'espace (`file.d`), lue au rythme du résumé ; `null` : absente ou illisible. */
let filePilote: unknown = null;
/** Le pont, sondé au rythme du résumé : `null` quand on ne sait pas. */
let pont: boolean | null = null;
/** La charge de la machine (`charge.json`, É4) : relue avec les autres fichiers ; à moitié écrite, celle d'avant reste. */
let charge: Charge | null = null;
let langue = 'en';
/** La langue de la bande (celle du panneau, relue avec le résumé) : le clic droit « Envoyer à Feedzy » parle la même (`menu-feedzy.ts`). */
export const langueDuBandeau = (): string => langue;
let lu = '';
let vu = '';
let minuteur: { cancel: () => void } | null = null;
let veille: { cancel: () => void } | null = null;
let rapide: { cancel: () => void } | null = null;
/** La date (`mtimeMs`) des deux fichiers relus vite, à leur dernière lecture RÉUSSIE ; `undefined` : jamais vue, `null` : absent. */
let dateBande: number | null | undefined;
/** Le dernier texte de `bande.json` lu avec succès (`''` : absent) — gardé quand une lecture suivante échoue. */
let brutBandeGarde = '';
let dateCharge: number | null | undefined;
/** Le compte « À toi » du panneau (`a-toi.json`, FZ-479), tel que lu ; `null` : absent. Illisible ou à moitié écrit : celui d'avant reste. */
let comptePanneau: unknown = null;
let dateCompte: number | null | undefined;

/** Un fichier de `~/.feedzy` : `force` (sa variable d'environnement) s'il est posé, sinon `<dossier personnel>/.feedzy/<nom>`. */
async function cheminDe($: EngineInterface, force: string | undefined, nom: string): Promise<string | null> {
  if (force) return force;
  const racine = await dossierPersonnel($);
  return racine ? joindre(racine, '.feedzy', nom) : null;
}
// (`$.env.get` exige un nom LITTÉRAL au site d'appel — le moteur liste ainsi les variables qu'un module lit : d'où deux
// appels ; et `$` ne se suit, passé un import, que dans une DÉCLARATION de fonction, jamais une flèche)
async function cheminDuResume($: EngineInterface): Promise<string | null> {
  return cheminDe($, await $.env.get('FEEDZY_ESPACES_FILE'), 'espaces.json');
}
async function cheminDeLaBande($: EngineInterface): Promise<string | null> {
  return cheminDe($, await $.env.get('FEEDZY_BANDE_FILE'), 'bande.json');
}
/** Le compte « À toi » du panneau : `FEEDZY_A_TOI_FILE`, sinon `~/.feedzy/a-toi.json` (écrit par le pont MCP, FZ-479). */
async function cheminDuCompte($: EngineInterface): Promise<string | null> {
  return cheminDe($, await $.env.get('FEEDZY_A_TOI_FILE'), 'a-toi.json');
}
/** La file de l'espace : `<FEEDZY_FILE_DIR ou ~/.feedzy>/file.d/<espace>.json` (la règle de `file-taches.js`, `_racine`). */
async function cheminDeLaFile($: EngineInterface, espace: string): Promise<string | null> {
  if (!ID_ESPACE.test(espace)) return null;
  const force = await $.env.get('FEEDZY_FILE_DIR');
  if (force) return joindre(force, 'file.d', espace + '.json');
  const racine = await dossierPersonnel($);
  return racine ? joindre(racine, '.feedzy', 'file.d', espace + '.json') : null;
}
/** La charge de la machine : `FEEDZY_CHARGE_FILE`, sinon `~/.feedzy/charge.json` (écrit par le pont MCP, É4). */
async function cheminDeLaCharge($: EngineInterface): Promise<string | null> {
  return cheminDe($, await $.env.get('FEEDZY_CHARGE_FILE'), 'charge.json');
}

async function lire($: EngineInterface, chemin: string | null): Promise<string> {
  try {
    return chemin ? String(await $.fs.read(chemin)) : '';
  } catch {
    return '';
  }
}

/** Une erreur de lecture qui dit « le fichier n'est pas là » (et non « je n'ai pas pu le lire »). */
const ABSENT = /ENOENT|no such file|not found|introuvable|n'existe pas|does not exist/i;

/**
 * La lecture qui DISTINGUE : fichier absent → `''` (rien à montrer, le défaut) ; fichier illisible (droit refusé, verrou, disque)
 * → l'erreur REMONTE et l'appelant garde la lecture d'avant (relecture m7 : un `''` d'une lecture ratée rallumait les cinq blocs
 * de `bande.json` jusqu'à 10 minutes, et faisait disparaître la Machine).
 */
async function lireOuRefuser($: EngineInterface, chemin: string | null): Promise<string> {
  if (!chemin) return '';
  try {
    return String(await $.fs.read(chemin));
  } catch (e) {
    const dit = e instanceof Error ? e.message : String(e);
    const code = (e as { code?: unknown } | null)?.code;
    if (code === 'ENOENT' || ABSENT.test(dit)) return '';
    throw e;
  }
}

const urlSure = (v: unknown): string => (typeof v === 'string' && ARTIFACT.test(v.trim()) ? v.trim() : '');
const nombre = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
const texte = (v: unknown, n: number): string =>
  typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '';

/** Au-delà, les chiffres du résumé (« à toi », « à trancher ») ne s'affichent plus (rustine bêta+1, 27/11/2026). */
export const PEREMPTION_RESUME_MS = 24 * 60 * 60 * 1000;

/**
 * LE RÉSUMÉ EST-IL TROP VIEUX POUR SES CHIFFRES ? Rien n'est écrit par l'extension dans `espaces.json` (seule la recette
 * `mes-espaces` le fait) : figé au 11/11, la bande disait « 26 à toi » le 23/11. Sa date d'écriture : le champ `at` du
 * fichier (des millisecondes ou une date ISO), sinon la date du fichier (`mtimeMs`). Une date qu'on ne sait pas lire,
 * ou dans le futur, ne prouve rien de frais : le chiffre se tait (« une info qu'on ne sait pas lire ne s'affiche pas »).
 * Le vrai correctif (l'extension écrit un fichier frais) viendra après la bêta.
 */
export function resumePerime(brut: unknown, mtimeMs: number | null, maintenant: number): boolean {
  const at = brut && typeof brut === 'object' ? (brut as { at?: unknown }).at : undefined;
  const ecrit =
    typeof at === 'number' && Number.isFinite(at) && at > 0
      ? at
      : typeof at === 'string' && Number.isFinite(Date.parse(at))
        ? Date.parse(at)
        : mtimeMs;
  if (ecrit === null || !Number.isFinite(ecrit) || !Number.isFinite(maintenant)) return true;
  const age = maintenant - ecrit;
  return age < 0 || age > PEREMPTION_RESUME_MS;
}

/**
 * LE BANDEAU d'une conversation, depuis le résumé — totale : `null` quand il n'y a rien à montrer (pas de résumé, ni
 * accueil ni espace lisibles). Exportée pour le test qui la confronte à la règle de l'extension. `perime` : le résumé a
 * plus de 24 h (`resumePerime`) — ses liens restent, ses CHIFFRES se taisent (jamais 0 : l'info manque).
 */
export function bandeauDe(
  brut: unknown,
  dossier: string | null,
  conversation: string,
  langue: string,
  perime = false,
): Bandeau | null {
  if (!brut || typeof brut !== 'object' || (brut as { v?: unknown }).v !== 1) return null;
  const r = brut as { accueil?: { nom?: unknown; url?: unknown }; espaces?: unknown };
  const mots = MOTS_BANDEAU[langue] ?? MOTS_BANDEAU.en!;
  const urlAccueil = urlSure(r.accueil && r.accueil.url);
  const accueil = urlAccueil ? { libelle: texte(r.accueil!.nom, 60) || mots.accueil, url: urlAccueil } : null;
  const espaces = (Array.isArray(r.espaces) ? r.espaces.slice(0, 32) : [])
    .map((e) => (e && typeof e === 'object' ? (e as Record<string, unknown>) : null))
    .filter((e): e is Record<string, unknown> => !!e && !!urlSure(e.url))
    .map((e) => ({
      url: urlSure(e.url),
      id: typeof e.id === 'string' && ID_ESPACE.test(e.id) ? e.id : '',
      aToi: nombre(e.aToi),
      aTrancher: nombre(e.aTrancher),
      depots: (Array.isArray(e.depots) ? e.depots : [])
        .filter((d): d is string => typeof d === 'string')
        .slice(0, 8),
    }));
  const nom = (dossier || '').toLowerCase();
  const sien = nom ? espaces.find((e) => e.depots.some((d) => d.trim().toLowerCase() === nom)) : undefined;
  const conv =
    sien && ID_SUR.test(conversation)
      ? { libelle: mots.conversation, url: sien.url + '#conv:' + conversation }
      : null;
  const n = perime ? 0 : sien ? sien.aToi : espaces.reduce((s, e) => s + e.aToi, 0);
  const t = perime ? 0 : sien ? sien.aTrancher : espaces.reduce((s, e) => s + e.aTrancher, 0);
  const lienAToi = sien ? sien.url : accueil ? accueil.url : '';
  const aToi = n > 0 && lienAToi ? { libelle: mots.aToi.replace('{n}', String(n)), url: lienAToi } : null;
  if (!accueil && !conv && !aToi) return null;
  return {
    accueil,
    conversation: conv,
    aToi,
    nAToi: aToi ? n : 0,
    nATrancher: t,
    espaceId: sien ? sien.id : '',
    lienAToi,
  };
}

/**
 * LE COMPTE « À TOI » DU PANNEAU (FZ-479) — `~/.feedzy/a-toi.json`, écrit par le pont MCP (`mcp/src/a-toi.js`) d'après ce que
 * la barre des états du Fil montre sous « À toi » (`sidepanel/render/a-toi-bande.js`) : le MÊME chiffre que le panneau, jamais
 * recalculé ici. Totale :
 *   · `null` — pas de compte du panneau (fichier absent, d'une autre version, illisible) : la bande garde `espaces.json` ;
 *   · `'perime'` — un compte plus vieux que `COMPTE_PERIME_MS` (ou daté dans le futur, ou sans date) : le panneau ne le suit plus,
 *     le chiffre SE TAIT (jamais celui de la recette à sa place : un autre calcul) ;
 *   · sinon `{ aToi, aTrancher }` — ceux de l'espace de la conversation (`espaceId`, 0 s'il n'en a aucun), ou le total.
 */
export function compteDuPanneau(
  brut: unknown,
  espaceId: string,
  maintenant: number,
): { aToi: number; aTrancher: number } | 'perime' | null {
  if (!brut || typeof brut !== 'object' || (brut as { v?: unknown }).v !== 1) return null;
  const c = brut as { at?: unknown; aToi?: unknown; aTrancher?: unknown; espaces?: unknown };
  if (typeof c.aToi !== 'number' || !Number.isFinite(c.aToi)) return null;
  if (typeof c.at !== 'number' || !Number.isFinite(c.at) || !Number.isFinite(maintenant)) return 'perime';
  const age = maintenant - c.at;
  if (age < 0 || age > COMPTE_PERIME_MS) return 'perime';
  const espaces =
    c.espaces && typeof c.espaces === 'object' && !Array.isArray(c.espaces)
      ? (c.espaces as Record<string, unknown>)
      : {};
  if (espaceId && ID_ESPACE.test(espaceId)) {
    const e = Object.prototype.hasOwnProperty.call(espaces, espaceId) ? espaces[espaceId] : null;
    const x = e && typeof e === 'object' ? (e as { aToi?: unknown; aTrancher?: unknown }) : {};
    return { aToi: nombre(x.aToi), aTrancher: nombre(x.aTrancher) };
  }
  return { aToi: nombre(c.aToi), aTrancher: nombre(c.aTrancher) };
}

/**
 * LE PILOTE, lu dans la file de l'espace (`~/.feedzy/file.d/<espace>.json`, écrite par `mcp/src/file-taches.js`) : la
 * prochaine tâche PRÊTE à confier à un agent (la première dans l'ordre de la file, `executant` agent, hors pause) et le
 * nombre de tâches prêtes. Totale : un fichier absent, illisible, d'une autre version ou plus vieux que
 * `FILE_PERIMEE_MS` ne dit rien ; zéro tâche prête ne dit rien non plus (jamais « 0 »).
 */
export function piloteDe(
  brut: unknown,
  maintenant: number | undefined,
): { suivante?: string; prets?: number } {
  if (!brut || typeof brut !== 'object' || (brut as { v?: unknown }).v !== 1) return {};
  const f = brut as { at?: unknown; taches?: unknown; projets?: unknown };
  if (typeof f.at !== 'number' || !Number.isFinite(f.at)) return {};
  if (typeof maintenant === 'number' && maintenant - f.at > FILE_PERIMEE_MS) return {};
  const projets = f.projets && typeof f.projets === 'object' ? (f.projets as Record<string, unknown>) : {};
  const prets = (Array.isArray(f.taches) ? f.taches : [])
    .map((t) => (t && typeof t === 'object' ? (t as Record<string, unknown>) : null))
    .filter(
      (t): t is Record<string, unknown> =>
        !!t &&
        t.etat === 'prete' &&
        t.executant === 'agent' &&
        t.pause !== true &&
        !(typeof t.projet === 'string' && projets[t.projet]),
    );
  if (!prets.length) return {};
  const titre = texte(prets[0]!.titre, 120);
  return { prets: prets.length, ...(titre ? { suivante: titre } : {}) };
}

/** Ce que la bande dirait, depuis ce qui est lu et la session ; tout ce qui manque se tait. */
async function sourcesDe($: EngineInterface): Promise<Sources> {
  const s: Sources = {};
  const mots = MOTS_BANDEAU[langue] ?? MOTS_BANDEAU.en!;
  // LE CHIFFRE DU PANNEAU D'ABORD (FZ-479) : frais, il remplace celui de la recette ; périmé, il se tait ; absent, la recette.
  const panneau = compteDuPanneau(comptePanneau, bandeau ? bandeau.espaceId : '', await $.clock.now());
  if (panneau === null) {
    if (bandeau && bandeau.aToi && bandeau.nAToi > 0)
      s.aToi = { n: bandeau.nAToi, mot: mots.aToi.replace('{n}', '').trim(), url: bandeau.aToi.url };
    if (bandeau && bandeau.nATrancher > 0) s.aTrancher = bandeau.nATrancher;
  } else if (panneau !== 'perime') {
    if (panneau.aToi > 0)
      s.aToi = {
        n: panneau.aToi,
        mot: mots.aToi.replace('{n}', '').trim(),
        ...(bandeau && bandeau.lienAToi ? { url: bandeau.lienAToi } : {}),
      };
    if (panneau.aTrancher > 0) s.aTrancher = panneau.aTrancher;
  }
  try {
    const usage = await $.session.usage();
    const f = usage.rateLimits.find((x) => x.kind === 'seven_day');
    if (f && typeof f.percentUsed === 'number' && Number.isFinite(f.percentUsed))
      s.semaine = { pct: f.percentUsed, ...(f.resetsAt ? { resetsAt: f.resetsAt } : {}) };
    if (typeof usage.context.percent === 'number') s.contexte = usage.context.percent;
  } catch {
    // ignore : une session illisible tait la semaine et le contexte
  }
  const modele = modeleDuFil();
  if (modele) s.modele = { id: modele, effort: effortDuFil() };
  const enCours = sousAgents().filter((a) => a.fin === null);
  if (enCours.length) s.agents = { modeles: enCours.map((a) => a.modele) };
  s.maintenant = await $.clock.now();
  try {
    s.conversation = await $.session.id();
  } catch {
    // ignore : sans id, le lien « Ouvrir dans Feedzy » ne vit que du Feed lié
  }
  // Ce Feed : ce que la session a vu passer (`feed-lie.ts`) ; le temps restant se tait passé `ETA_PERIME_MS`.
  const lie = feedLie();
  if (lie) {
    const eta = lie.eta && s.maintenant - lie.eta.at <= ETA_PERIME_MS ? lie.eta.minutes : undefined;
    s.feed = {
      ...(lie.id ? { id: lie.id } : {}),
      ...(lie.titre ? { titre: nomAffiche(lie.titre) } : {}),
      ...(lie.etape ? { etape: lie.etape } : {}),
      ...(eta !== undefined ? { eta } : {}),
    };
    if (lie.conseil)
      s.conseil = {
        modele: lie.conseil,
        principal: familleDe(modele),
        enCours: enCours.map((a) => familleDe(a.modele)).filter((x) => x !== ''),
      };
  }
  const p = piloteDe(filePilote, s.maintenant);
  if (p.prets !== undefined) s.pilote = p;
  if (pont !== null) s.pont = pont;
  const machine = infosMachine(charge, s.maintenant, langue);
  if (machine.length) s.machine = machine;
  return s;
}

/** Ce qui, dans la session, changerait la bande (l'heure exclue : elle ne compte qu'au dessin). */
async function cleDeLaSession($: EngineInterface): Promise<string> {
  const { maintenant: _, ...s } = await sourcesDe($);
  return JSON.stringify(s);
}

/** Regarde la session ; si ce que la bande dirait a changé, la redessine. */
async function veiller($: EngineInterface): Promise<void> {
  try {
    const cle = await cleDeLaSession($);
    if (cle === vu) return;
    vu = cle;
    $.ui.invalidate('ui.render');
  } catch {
    // ignore : la bande est un à-côté ; le regard suivant, 5 s plus tard
  }
}

/** La date d'un fichier (`$.fs.stat`) ; `null` s'il est absent ou si la date ne se lit pas. */
async function dateDe($: EngineInterface, chemin: string | null): Promise<number | null> {
  try {
    const st = chemin ? await $.fs.stat(chemin) : null;
    return st && typeof st.mtimeMs === 'number' && Number.isFinite(st.mtimeMs) ? st.mtimeMs : null;
  } catch {
    return null;
  }
}

/** Relit `charge.json` ; vrai si elle est lue (à moitié écrite : la charge d'avant reste, faux). */
async function relireLaCharge($: EngineInterface): Promise<boolean> {
  try {
    // La charge à part : elle change à chaque mesure, et la veille de 5 s la redessine (grisée passé 2 min).
    const c = analyserCharge(await lireOuRefuser($, await cheminDeLaCharge($)));
    if (c === undefined) return false;
    charge = c;
    return true;
  } catch {
    return false; // ignore : la charge d'avant reste
  }
}

/** Relit `a-toi.json` (le compte du panneau) ; vrai s'il est lu (absent : `null` ; illisible, à moitié écrit : celui d'avant reste, faux). */
async function relireLeCompte($: EngineInterface): Promise<boolean> {
  try {
    const brut = await lireOuRefuser($, await cheminDuCompte($));
    comptePanneau = brut ? (JSON.parse(brut) as unknown) : null;
    return true;
  } catch {
    return false;
  }
}

/** Relit `bande.json` (les réglages) ; vrai s'il est lu (à moitié écrit : les réglages d'avant restent, faux). */
async function relireLesReglages($: EngineInterface): Promise<boolean> {
  try {
    const brut = await lireOuRefuser($, await cheminDeLaBande($));
    const json: unknown = brut ? JSON.parse(brut) : null;
    reglages = reglagesDe(json);
    brutBandeGarde = brut;
    return true;
  } catch {
    return false;
  }
}

/**
 * Toutes les 15 s : un `stat` de `bande.json` et de `charge.json` ; un fichier dont la date a changé est relu et la bande
 * redessinée. Le fichier à moitié écrit ne retient pas sa date : il est relu au tour suivant. Sans `stat` lisible (date
 * `null` deux fois de suite), rien n'est relu ici — la relecture d'une minute, elle, lit tout.
 */
async function relireVite($: EngineInterface): Promise<void> {
  try {
    let change = false;
    const dc = await dateDe($, await cheminDeLaCharge($));
    if (dc !== dateCharge && (await relireLaCharge($))) {
      dateCharge = dc;
      change = true;
    }
    const db = await dateDe($, await cheminDeLaBande($));
    if (db !== dateBande && (await relireLesReglages($))) {
      dateBande = db;
      change = true;
    }
    const dt = await dateDe($, await cheminDuCompte($));
    if (dt !== dateCompte && (await relireLeCompte($))) {
      dateCompte = dt;
      change = true;
    }
    if (change) $.ui.invalidate('ui.render');
  } catch {
    // ignore : la bande est un à-côté ; le tour suivant, 15 s plus tard
  }
}

/** Relit le résumé et les réglages de la bande ; si l'un change, redessine. */
async function relire($: EngineInterface): Promise<void> {
  await relireLaCharge($);
  // Le compte du panneau (FZ-479) : la veille de 5 s redessine s'il a changé (il est dans la clé de la session).
  await relireLeCompte($);
  try {
    const brut = await lire($, await cheminDuResume($));
    // Illisible (≠ absent) : la lecture d'avant reste, dans la clé comme dans les réglages (relecture m7).
    let brutBande = brutBandeGarde;
    try {
      brutBande = await lireOuRefuser($, await cheminDeLaBande($));
    } catch {
      /* illisible : `brutBandeGarde` */
    }
    const dossier = await dossierDeLaSession($);
    const conversation = await $.session.id();
    const l = await langueDe($);
    // Le pont : sondé à chaque relecture (une fois par minute), jamais bloquant.
    try {
      pont = await sonderLePont($);
    } catch {
      pont = null;
    }
    let json: unknown = null;
    try {
      json = brut ? JSON.parse(brut) : null;
    } catch {
      return; // à moitié écrit : la bande d'avant reste, et la clé n'est pas retenue
    }
    const perime = resumePerime(json, await dateDe($, await cheminDuResume($)), await $.clock.now());
    const sien = bandeauDe(json, dossier, conversation, l, perime);
    const brutFile = await lire($, await cheminDeLaFile($, sien ? sien.espaceId : ''));
    const cle =
      brut + '|' + brutBande + '|' + brutFile + '|' + dossier + '|' + conversation + '|' + l + '|' + perime;
    if (cle === lu) return; // (le pont qui change se voit à la veille de 5 s : il est dans la clé de la session)
    let jsonBande: unknown = null;
    let jsonFile: unknown = null;
    try {
      jsonBande = brutBande ? JSON.parse(brutBande) : null;
      jsonFile = brutFile ? JSON.parse(brutFile) : null;
    } catch {
      return; // à moitié écrit : la bande d'avant reste, et la clé n'est pas retenue
    }
    lu = cle;
    langue = l;
    bandeau = sien;
    filePilote = jsonFile;
    reglages = reglagesDe(jsonBande);
    brutBandeGarde = brutBande;
    $.ui.invalidate('ui.render');
  } catch {
    // ignore : la bande est un à-côté ; la relecture suivante, une minute plus tard
  }
}

/** Les liens, en texte : la réponse de `/feedzy-espace` (là où le bandeau ne se dessine pas). */
export function texteDuBandeau(b: Bandeau | null): string {
  const liens = b ? [b.accueil, b.conversation, b.aToi].filter((l): l is Lien => !!l) : [];
  if (!liens.length)
    return 'Feedzy.ai : aucun espace relié à cette conversation. Relie tes artifacts (« Relier tes artifacts », dans l’accueil de l’extension).';
  return liens.map((l) => `[${l.libelle}](${l.url})`).join(' · ');
}

/** Au démarrage de la session (appelé DEPUIS le `session.start` de `register.ts`) : la commande, une lecture, la relecture. */
export async function demarrerLeBandeau($: EngineInterface): Promise<void> {
  if (minuteur) minuteur.cancel();
  if (veille) veille.cancel();
  if (rapide) rapide.cancel();
  dateBande = undefined;
  dateCharge = undefined;
  dateCompte = undefined;
  comptePanneau = null;
  brutBandeGarde = '';
  lu = '';
  vu = '';
  oublierLeFeed();
  try {
    sessionDemarree(await $.session.id());
  } catch {
    // ignore : sans id de session, le nom donné reste (comme avant)
  }
  filePilote = null;
  pont = null;
  try {
    await $.command.register({
      name: 'feedzy-espace',
      description: 'Feedzy.ai : les liens de ton espace — Mes espaces, cette conversation, ce qui t’attend',
    });
  } catch {
    // ignore : sans la commande, la bande reste
  }
  await relire($);
  minuteur = $.clock.every(RELIRE_MS, () => {
    void relire($);
  });
  veille = $.clock.every(VEILLER_MS, () => {
    void veiller($);
  });
  rapide = $.clock.every(RAPIDE_MS, () => {
    void relireVite($);
  });
}

/**
 * Le nom de CE plugin tel que le moteur le donne à sa rangée (`e.plugin` de son `AbovePrompt`) : c'est lui qu'on retire des
 * rangées de la bande (`AbovePromptList`) pour la dessiner sans la boîte marquée « From the feedzy plugin ».
 */
let notrePlugin = 'feedzy';

/** Ce que la bande dessine pour une surface et ses `props` (`AbovePrompt` ou `AbovePromptList`), ou null : rien à dessiner. */
async function dessinerIci(
  $: EngineInterface,
  e: { surface: string; props: { bodyColumns: number; maxRows: number } },
): Promise<RenderNode | null> {
  const s = await sourcesDe($);
  const d = dispositionDe(e.props.bodyColumns);
  // la forme `deux` (le défaut) : des LIGNES nommées, allumées une à une ; la bande défile, aucun « + n »
  const lignes = reglages.forme === 'deux' ? lignesDe(s, reglages, langue) : [];
  if (reglages.forme === 'deux' && !lignes.length) return null;
  const { blocs, coupees } = plafonner(
    // le catalogue prend la machine même si son bloc est éteint : c'est elle qu'il montre
    blocsDe(s, reglages.forme === 'catalogue' ? new Set(BLOCS) : reglages.blocs, langue),
    d,
    reglages.forme,
    limiteDe(e.props.maxRows),
    // la place : la largeur (les formes qui coulent) ; un cadre coûte deux rangées au terminal, un trait d'un pixel
    // ailleurs (mesuré dans VS Code le 23/11 : 29 px physiques une tuile, 27 une rangée de texte)
    { colonnes: e.props.bodyColumns, cadre: e.surface === 'terminal' ? 2 : 0 },
  );
  if (!blocs.length && reglages.forme !== 'catalogue' && reglages.forme !== 'deux') return null;
  const t = $.ui.resolve(e as never) as unknown as Table;
  // `Svg` : VS Code, le bureau, le téléphone — pas le terminal, où un élément absent de la table dessine un fragment.
  const table: Table =
    e.surface === 'terminal'
      ? {
          Box: t.Box,
          Text: t.Text,
          Link: t.Link,
          Progress: t.Progress,
          Markdown: t.Markdown,
          Raster: t.Raster,
        }
      : t;
  const el = dessinerLaBande(table, blocs, {
    disposition: d,
    forme: reglages.forme,
    pictos: reglages.pictos,
    coupees,
    langue,
    terminal: e.surface === 'terminal',
    surface: e.surface as SurfaceBande,
    lignes,
    colonnes: e.props.bodyColumns,
    barre: reglages.barre,
    lienOuvrir: lienDeLaConversation(s),
  });
  // `h` rend un RenderNode (ou rien) : le rendu de la bande n'est jamais un texte nu
  return el !== null && typeof el === 'object' ? el : null;
}

/** Le dessin au-dessus de la saisie, et la commande. */
export function suivreLeBandeau(on: On): void {
  // NOTRE rangée de la bande : le moteur la pose dans une boîte marquée « From the feedzy plugin » (`AbovePromptRow`) ; elle
  // reste dessinée ici — c'est elle que la bande montre si le réarrangement plus bas est refusé ou passé (le repli).
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e);
    if (typeof e.plugin === 'string' && e.plugin) notrePlugin = e.plugin;
    const el = await dessinerIci($, e);
    // sans dessin, la saisie reste telle quelle
    return el !== null && typeof el === 'object' ? el : next(e);
  });

  // SANS « From the feedzy plugin » (son choix du 23/11) : ce qui est ÉCRIT (reference.md : « To hide or reorder rows, or wrap
  // the band, hook `AbovePromptList`: pass on only rows from its `e.props.rows`, or answer around `await next(e)` ») — notre
  // rangée retirée des `rows` passées plus loin, NOTRE arbre redessiné (jamais une copie de la rangée : « never with rows
  // copied by value ») au-dessus de ce que la suite empile ; les rangées des autres plugins restent intactes, dans leur ordre.
  // Une erreur ici, ou rien à dessiner : la bande d'avant, telle quelle (« A bad answer is passed over »).
  // `plugin: '*'` (d.ts l. 7503) : sans lui, un matcher est lu « le plugin de ce crochet » là où le moteur pose `plugin` sur
  // l'`e` ; celui d'AbovePromptList n'en a pas — le journal de VS Code (23/11, 592 rendus, tous `key=above-prompt`, aucun pour
  // la liste) montrait un crochet jamais appelé. `"*"` entend aussi un `e` sans la clé.
  on('ui.render', { component: 'AbovePromptList', plugin: '*' }, async ($, e, next) => {
    const rows = e.props.rows;
    if (e.props.hasSurvey || !rows.some((r) => r.plugin === notrePlugin)) return next(e);
    const el = await dessinerIci($, e).catch(() => null);
    if (!el) return next(e);
    const autres = rows.filter((r) => r.plugin !== notrePlugin);
    const reste = await next({ ...e, props: { ...e.props, rows: autres } });
    const { Box } = $.ui.resolve(e) as unknown as Table;
    const tout = h(
      Box,
      { key: 'feedzy-bande-libre', flexDirection: 'column' },
      el,
      autres.length ? reste : null,
    );
    return tout !== null && typeof tout === 'object' ? tout : next(e);
  });

  // (le nom écrit EN TOUTES LETTRES, ici et à l'enregistrement : c'est ainsi que le moteur sait qu'elle se répond à elle-même)
  on('command.run', { command: 'feedzy-espace' }, async ($) => {
    await relire($);
    return { text: texteDuBandeau(bandeau) };
  });
}
