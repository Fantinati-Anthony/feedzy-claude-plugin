// LANCER DANS CETTE CONVERSATION (lot « Lancer », 18/10/2026, demandé par l'utilisateur : « des vrais boutons d'action
// qui lancent directement ») — la moitié Claude Code de `mcp/src/lancements.js`.
//
// Un serveur MCP ne peut pas démarrer un tour (les « channels » exigent un lancement au terminal, avec une option ; rien
// n'est documenté pour l'extension VS Code). Ce mod, lui, le peut : `$.prompt.submit`. Mais il ne joint pas le pont (il
// n'a pas son jeton). Le relais est donc un FICHIER LOCAL, comme le quota dans l'autre sens :
//  · le serveur MCP de CETTE conversation écrit `<dossier personnel>/.feedzy/lancements/<conversation>.json` quand
//    l'extension lui confie un texte (`POST /lancer`, authentifié) ;
//  · le mod le relève toutes les 2 s, soumet chaque texte NEUF comme tes propres mots, et l'inscrit dans
//    `<conversation>.lus.json` AVANT de le soumettre : un texte ne part jamais deux fois, même si la soumission traîne —
//    et, la conversation ouverte deux fois (deux mods), il le PREND d'abord (`prendre`, un `mkdir` exclusif) ;
//  · il bat `<conversation>.mod.json` toutes les 10 s : c'est par ce battement que le serveur SAIT qu'un lancement sera
//    relevé, et le dit à l'extension. Sans battement récent, le serveur refuse, et l'extension garde son chemin d'avant
//    (la saisie pré-remplie) au lieu d'un lancement que personne ne lirait ;
//  · il ACCUSE chaque soumission dans `<conversation>.lus.json` (`accuses` : `soumis` ou `echec`, par id — lot
//    l-sans-dette ②) : l'extension ne dit « Lancé » qu'à cet accusé, et « reçu, en attente » sans lui ;
//  · pour un lancement qui la DEMANDE (`reponse: true`, FZ-366 : Jarvis, la conversation à voix haute du panneau), il
//    garde la RÉPONSE de Claude Code au tour que ce texte a ouvert — masquée, 8 000 caractères au plus — dans
//    `<conversation>.lus.json` (`reponses`) : le serveur la rend au panneau, qui la lit à voix haute. Le fil (`fil.ts`)
//    n'en garde que 300 caractères, et c'est voulu (E3) : ce canal-ci est le seul à porter le texte entier.
//
// `<conversation>` est `$.session.id()`, le même uuid que le `CLAUDE_CODE_SESSION_ID` que le serveur reçoit (mesuré le
// 18/10/2026, Claude Code 2.1.301 dans VS Code) — relu à CHAQUE relevé : après un `/clear`, l'id change sans que le
// mod ni le serveur ne redémarrent, et ce mod bat sous le nouveau nom ; le serveur, lui, relit le nouvel id dans le
// fichier de session de Claude Code (`mcp/src/session.js`, mesuré le 23/10/2026, 2.1.306). Un texte de plus de 10 min
// ne part plus : un lancement qui n'a pas été relevé à temps ne surgit pas des heures plus tard.
//
// Une conversation occupée ne s'interrompt pas : le texte d'un plugin part « une fois la conversation au repos », derrière
// le tour en cours. La soumission n'est donc pas attendue — le battement et le relevé continuent pendant ce temps.
import type { EngineInterface, On } from 'claude-code';
import { langueDe } from './agents';
import { dossierPersonnel, joindre, titreSur } from './chemins';
import {
  compterFinDeTour,
  feedLie,
  finsDeTourVues,
  nomEnAttente,
  nomRetenu,
  nomTraite,
  retenirNom,
} from './feed-lie';
import { noterLancement } from './fil';
import { masquer } from './masque';

const RELEVE_MS = 2_000;
const BATTEMENT_MS = 10_000;
const VIE_MS = 10 * 60_000;
const LUS_MAX = 50;
/** Les refus gardés dans `.lus.json` (les derniers). */
const REFUS_MAX = 20;
const ID_SUR = /^[A-Za-z0-9-]{8,80}$/;
const ID_LANCEMENT = /^[A-Za-z0-9_.:-]{1,80}$/;
const TEXTE_MAX = 100_000;

/**
 * LE MODÈLE ET L'EFFORT CONSEILLÉS (FZ-190, tranché par l'utilisateur le 2/11/2026 : « le modèle ET l'effort », pour une
 * NEUVE ; étendu le 3/11/2026 aux conversations déjà ouvertes, derrière un réglage de l'extension activé par défaut —
 * `ouverte` sur le lancement, voir `Lancement`) — listes FERMÉES, les mêmes que
 * `shared/core/aller-retour.js` (`MODELES_CONSEIL`, `EFFORTS_CONSEIL`) et `mcp/src/lancements.js` (`_MODELES`,
 * `_EFFORTS`) ; `tests/claude-plugin-reglage.test.js` confronte les trois. Ce sont des mots que `/model` et `/effort`
 * acceptent (`$.command.run`, mesuré le 2/11/2026 dans le panneau, extension 2.1.314 : « Set model to `Sonnet 5.5` for
 * this session only », « Set effort level to medium (this session only) ») : rien d'autre ne part vers le moteur.
 */
export const MODELES = ['fable', 'opus', 'sonnet', 'haiku'];
export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];

/**
 * `ouverte` (t-conseil-conversation-ouverte, ses choix du 3/11/2026 : « il l'applique seul, mais […] il faut donc que ce
 * soit une option ») : le serveur l'écrit quand le panneau dit que SON réglage applique le conseil aux conversations déjà
 * ouvertes — un champ EXPLICITE du lancement, jamais une devinette du mod.
 * `reponse` (FZ-366) : le panneau veut la réponse du tour que ce texte ouvre (`attendu`, `noterFinDeTour`) — explicite lui
 * aussi : un « Envoyer à Claude Code » ordinaire ne laisse aucune réponse sur le disque.
 * `discret` (Feed B, 5/12/2026) : un job de la conversation « Préparation » — PAS de toast « lancement reçu » (sinon un
 * toast à chaque fin de frappe) ; le reste (relevé, accusé, soumission) est celui de tout lancement.
 */
type Lancement = {
  id: string;
  texte: string;
  at: number;
  modele?: string;
  effort?: string;
  ouverte?: boolean;
  titre?: string;
  reponse?: boolean;
  discret?: boolean;
};

/**
 * LE TITRE D'UNE NEUVE (FZ-276, 4/11/2026 — sa capture de la liste des conversations de Claude Code : presque toutes
 * s'appelaient « /model »). Claude Code nomme une conversation par son titre personnalisé (`custom-title`, celui du crayon
 * de la liste et de `/rename`), sinon par celui qu'il génère, sinon par le dernier ou le premier message — et `/model`, que
 * ce mod lance en premier, en était un. Le lancement porte donc `titre` (« FZ-182 · titre » pour une tâche numérotée), et
 * le mod lance `/rename` AVANT `/model` : le CLI écrit le titre dans le journal et le dit à VS Code
 * (`session_title_changed`), qui renomme l'onglet et la ligne de la liste. Une neuve seulement : une conversation déjà
 * ouverte garde le nom qu'on lui a donné. Nettoyé comme le CLI le lit (caractères de contrôle retirés, 200 au plus).
 */
export { titreSur };
/**
 * L'ÉTIQUETTE DE SON ONGLET dans VS Code : la vue web de Claude Code coupe le titre à 24 caractères suivis de « … » au-delà
 * de 25 (`kHe`, webview/index.js, 2.1.317) — `close_tab` cherche un onglet par cette étiquette exacte.
 */
export function etiquetteOnglet(titre: string): string {
  return titre.length > 25 ? titre.substring(0, 24) + '…' : titre;
}

let minuteur: { cancel: () => void } | null = null;
let occupe = false;
let dernierBattement = Number.NEGATIVE_INFINITY;
/** La conversation sous laquelle le dernier battement a été écrit : un autre id (`/clear`) bat tout de suite. */
let dernierId = '';

/** Le dossier des lancements : `FEEDZY_LANCEMENTS_DIR` s'il est posé, sinon `<dossier personnel>/.feedzy/lancements`. */
async function dossierDe($: EngineInterface): Promise<string | null> {
  const force = await $.env.get('FEEDZY_LANCEMENTS_DIR');
  if (force) return force;
  const racine = await dossierPersonnel($);
  return racine ? joindre(racine, '.feedzy', 'lancements') : null;
}

/** Un fichier JSON du dossier, ou null (absent, à moitié écrit, étranger). */
async function lireJson($: EngineInterface, chemin: string): Promise<unknown> {
  try {
    return JSON.parse(String(await $.fs.read(chemin)));
  } catch {
    return null;
  }
}

/** Les lancements du fichier, réduits à leur forme ; un élément sans id sûr, sans texte ou sans date n'en est pas un. */
function lancementsDe(brut: unknown): Lancement[] {
  const liste = brut && typeof brut === 'object' ? (brut as { lancements?: unknown }).lancements : null;
  if (!Array.isArray(liste)) return [];
  const out: Lancement[] = [];
  for (const l of liste.slice(0, 20)) {
    if (!l || typeof l !== 'object') continue;
    const { id, texte, at, modele, effort, ouverte, reponse, discret } = l as Record<string, unknown>;
    if (typeof id !== 'string' || !ID_LANCEMENT.test(id)) continue;
    if (typeof texte !== 'string' || !texte.trim() || texte.length > TEXTE_MAX) continue;
    if (typeof at !== 'number' || !Number.isFinite(at)) continue;
    const titre = titreSur((l as Record<string, unknown>).titre);
    // Hors des listes fermées, le mot est IGNORÉ (pas le lancement) : le texte part, sans réglage.
    out.push({
      ...(titre && { titre }),
      id,
      texte,
      at,
      ...(typeof modele === 'string' && MODELES.includes(modele) && { modele }),
      ...(typeof effort === 'string' && EFFORTS.includes(effort) && { effort }),
      ...(ouverte === true && { ouverte: true }),
      ...(reponse === true && { reponse: true }),
      ...(discret === true && { discret: true }),
    });
  }
  return out;
}

/** Les ids déjà relevés. */
function lusDe(brut: unknown): string[] {
  const ids = brut && typeof brut === 'object' ? (brut as { ids?: unknown }).ids : null;
  return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string').slice(-LUS_MAX) : [];
}

type Refus = { id: string; raison: string; at: number };
/** Les lancements REFUSÉS déjà dits (`.lus.json`, `refus`) : gardés quand le fichier est réécrit. */
function refusDe(brut: unknown): Refus[] {
  const r = brut && typeof brut === 'object' ? (brut as { refus?: unknown }).refus : null;
  if (!Array.isArray(r)) return [];
  const out: Refus[] = [];
  for (const x of r) {
    if (!x || typeof x !== 'object') continue;
    const { id, raison, at } = x as Record<string, unknown>;
    if (typeof id !== 'string' || !ID_LANCEMENT.test(id) || typeof raison !== 'string') continue;
    if (typeof at !== 'number' || !Number.isFinite(at)) continue;
    out.push({ id, raison: raison.slice(0, 40), at });
  }
  return out.slice(-REFUS_MAX);
}

/**
 * L'ACCUSÉ D'UN LANCEMENT SOUMIS (lot l-sans-dette ②, « trois états honnêtes », 23/10/2026) — `soumis` : le moteur a pris
 * le texte (`$.prompt.submit` tenu) ; `echec` : il l'a refusé (sa promesse rejetée). Écrit dans `.lus.json` (`accuses`),
 * le canal des refus : le serveur le rend dans `/snapshot`, et l'extension ne dit « Lancé » qu'à lui — avant, elle le
 * disait dès que le serveur avait posé le fichier, que le mod l'ait relevé ou non.
 */
type EtatAccuse = 'soumis' | 'echec';
type Accuse = { id: string; etat: EtatAccuse; at: number };
/** Les accusés gardés dans `.lus.json` (les derniers). */
const ACCUSES_MAX = 20;
function accusesDe(brut: unknown): Accuse[] {
  const a = brut && typeof brut === 'object' ? (brut as { accuses?: unknown }).accuses : null;
  if (!Array.isArray(a)) return [];
  const out: Accuse[] = [];
  for (const x of a) {
    if (!x || typeof x !== 'object') continue;
    const { id, etat, at } = x as Record<string, unknown>;
    if (typeof id !== 'string' || !ID_LANCEMENT.test(id)) continue;
    if (etat !== 'soumis' && etat !== 'echec') continue;
    if (typeof at !== 'number' || !Number.isFinite(at)) continue;
    out.push({ id, etat, at });
  }
  return out.slice(-ACCUSES_MAX);
}

/**
 * L'ACCUSÉ DU RÉGLAGE (FZ-190) — le modèle a le sien, à part de celui du texte : un texte `soumis` ne dit pas sur quel
 * modèle il est parti. Par id de lancement : ce qui était demandé (`modele`, `effort`), ce qui a pris (`etat` : `ok` tout,
 * `partiel` une partie, `echec` rien), et le modèle que la session dit APRÈS (`vu`, `$.session.model()` — l'identifiant
 * complet, `claude-sonnet-5-5`). Écrit dans `.lus.json` (`reglages`), là où vivent les accusés ; le serveur le rend.
 * `avant` (3/11/2026) : le modèle que la session disait AVANT le réglage — le panneau dit « Passée de Opus à Sonnet », ou
 * rien de neuf si elle y était déjà. `ouverte` : réglée alors qu'elle était déjà ouverte (ses réglages d'avant ont changé).
 */
type EtatReglage = 'ok' | 'partiel' | 'echec';
type Reglage = {
  id: string;
  etat: EtatReglage;
  at: number;
  modele?: string;
  effort?: string;
  vu?: string;
  avant?: string;
  ouverte?: boolean;
};
const REGLAGES_MAX = 20;
const MODELE_VU = /^[A-Za-z0-9._[\]-]{1,80}$/;
function reglagesDe(brut: unknown): Reglage[] {
  const a = brut && typeof brut === 'object' ? (brut as { reglages?: unknown }).reglages : null;
  if (!Array.isArray(a)) return [];
  const out: Reglage[] = [];
  for (const x of a) {
    if (!x || typeof x !== 'object') continue;
    const { id, etat, at, modele, effort, vu, avant, ouverte } = x as Record<string, unknown>;
    if (typeof id !== 'string' || !ID_LANCEMENT.test(id)) continue;
    if (etat !== 'ok' && etat !== 'partiel' && etat !== 'echec') continue;
    if (typeof at !== 'number' || !Number.isFinite(at)) continue;
    out.push({
      id,
      etat,
      at,
      ...(typeof modele === 'string' && MODELES.includes(modele) && { modele }),
      ...(typeof effort === 'string' && EFFORTS.includes(effort) && { effort }),
      ...(typeof vu === 'string' && MODELE_VU.test(vu) && { vu }),
      ...(typeof avant === 'string' && MODELE_VU.test(avant) && { avant }),
      ...(ouverte === true && { ouverte: true }),
    });
  }
  return out.slice(-REGLAGES_MAX);
}

/**
 * LA RÉPONSE D'UN LANCEMENT (FZ-366, Jarvis dans VS Code) — pour un lancement `reponse`, ce que Claude Code a répondu au
 * tour qu'il a ouvert : `repondu` (le texte, MASQUÉ comme le fil — aucune clé, aucun secret ne part vers le panneau —,
 * coupé à `REPONSE_TEXTE_MAX`, `coupe` le dit) ou `interrompu` (le tour s'est arrêté avant de répondre : Échap, une erreur ;
 * texte vide). Écrite dans `.lus.json` (`reponses`), le canal des accusés : le serveur la rend dans `/snapshot` cinq minutes
 * (`mcp/src/lancements.js`, `reponses`) ; ce fichier-ci en garde les 5 dernières, gardées à chaque réécriture.
 */
type EtatReponse = 'repondu' | 'interrompu';
type Reponse = { id: string; etat: EtatReponse; texte: string; coupe?: true; at: number };
const REPONSES_MAX = 5;
/** La borne du texte, la même que le serveur (`_REPONSE_TEXTE_MAX`) : au-delà, il couperait lui-même. */
const REPONSE_TEXTE_MAX = 8_000;
function reponsesDe(brut: unknown): Reponse[] {
  const a = brut && typeof brut === 'object' ? (brut as { reponses?: unknown }).reponses : null;
  if (!Array.isArray(a)) return [];
  const out: Reponse[] = [];
  for (const x of a) {
    if (!x || typeof x !== 'object') continue;
    const { id, etat, texte, coupe, at } = x as Record<string, unknown>;
    if (typeof id !== 'string' || !ID_LANCEMENT.test(id)) continue;
    if (etat !== 'repondu' && etat !== 'interrompu') continue;
    if (typeof texte !== 'string' || texte.length > REPONSE_TEXTE_MAX) continue;
    if (typeof at !== 'number' || !Number.isFinite(at)) continue;
    out.push({ id, etat, texte, ...(coupe === true && { coupe: true as const }), at });
  }
  return out.slice(-REPONSES_MAX);
}
/** Le texte d'une réponse : masqué, puis coupé (le masque AVANT la coupe, comme le fil) — sans casser un caractère double. */
function texteDeReponse(answer: unknown): { texte: string; coupe: boolean } {
  const t = masquer(String(answer ?? '')).trim();
  if (t.length <= REPONSE_TEXTE_MAX) return { texte: t, coupe: false };
  let c = t.slice(0, REPONSE_TEXTE_MAX);
  if (/[\ud800-\udbff]$/.test(c)) c = c.slice(0, -1);
  return { texte: c, coupe: true };
}

/** Ce que dit `<conversation>.lus.json` : les ids relevés, les refus, les accusés, ceux des réglages, et les réponses. */
type Releve = { ids: string[]; refus: Refus[]; accuses: Accuse[]; reglages: Reglage[]; reponses: Reponse[] };
async function lireReleve($: EngineInterface, dossier: string, conversation: string): Promise<Releve> {
  const brut = await lireJson($, joindre(dossier, conversation + '.lus.json'));
  return {
    ids: lusDe(brut),
    refus: refusDe(brut),
    accuses: accusesDe(brut),
    reglages: reglagesDe(brut),
    reponses: reponsesDe(brut),
  };
}
async function ecrireReleve(
  $: EngineInterface,
  dossier: string,
  conversation: string,
  r: Releve,
  maintenant: number,
): Promise<void> {
  await $.fs.write(
    joindre(dossier, conversation + '.lus.json'),
    JSON.stringify({
      v: 1,
      at: maintenant,
      ids: r.ids.slice(-LUS_MAX),
      ...(r.refus.length && { refus: r.refus.slice(-REFUS_MAX) }),
      ...(r.accuses.length && { accuses: r.accuses.slice(-ACCUSES_MAX) }),
      ...(r.reglages.length && { reglages: r.reglages.slice(-REGLAGES_MAX) }),
      ...(r.reponses.length && { reponses: r.reponses.slice(-REPONSES_MAX) }),
    }) + '\n',
  );
}

/**
 * LES ACCUSÉS À ÉCRIRE (② « trois états honnêtes ») — la soumission n'est pas attendue (le relevé continue) : sa promesse
 * se tient plus tard, hors du relevé. Son accusé attend ICI d'être écrit par un relevé (`ecrireLesAccuses`, sous `occupe`)
 * : écrit à la volée, il aurait pu croiser la réécriture de `.lus.json` qu'un relevé fait au même moment, et l'une des
 * deux perdait l'autre.
 */
const accusesAEcrire: { conversation: string; id: string; etat: EtatAccuse; at: number }[] = [];
/** Les accusés de RÉGLAGE à écrire (FZ-190), par le même relevé que ceux des soumissions, pour la même raison. */
const reglagesAEcrire: (Reglage & { conversation: string })[] = [];
/**
 * Les RÉPONSES à écrire (FZ-366) : la fin de tour les file (`noterFinDeTour`, sans `$` — le crochet du fil l'appelle tel
 * quel), le relevé suivant les écrit, sous `occupe`, pour la même raison que les accusés. Datées à l'écriture (l'heure du
 * relevé, 2 s plus tard au plus) : la fin de tour n'a pas d'horloge du moteur sous la main.
 */
const reponsesAEcrire: (Omit<Reponse, 'at'> & { conversation: string })[] = [];
async function ecrireLesAccuses($: EngineInterface, dossier: string, maintenant: number): Promise<void> {
  if (!accusesAEcrire.length && !reglagesAEcrire.length && !reponsesAEcrire.length) return;
  const parConversation = new Map<string, { accuses: Accuse[]; reglages: Reglage[]; reponses: Reponse[] }>();
  const de = (c: string) => {
    const x = parConversation.get(c) ?? { accuses: [], reglages: [], reponses: [] };
    parConversation.set(c, x);
    return x;
  };
  for (const a of accusesAEcrire.splice(0))
    de(a.conversation).accuses.push({ id: a.id, etat: a.etat, at: a.at });
  for (const { conversation, ...g } of reglagesAEcrire.splice(0)) de(conversation).reglages.push(g);
  for (const { conversation, ...p } of reponsesAEcrire.splice(0))
    de(conversation).reponses.push({ ...p, at: maintenant });
  for (const [conversation, neufs] of parConversation) {
    const r = await lireReleve($, dossier, conversation);
    const ids = new Set(neufs.accuses.map((a) => a.id));
    r.accuses = r.accuses.filter((a) => !ids.has(a.id)).concat(neufs.accuses);
    const idsR = new Set(neufs.reglages.map((a) => a.id));
    r.reglages = r.reglages.filter((a) => !idsR.has(a.id)).concat(neufs.reglages);
    const idsP = new Set(neufs.reponses.map((a) => a.id));
    r.reponses = r.reponses.filter((a) => !idsP.has(a.id)).concat(neufs.reponses);
    await ecrireReleve($, dossier, conversation, r, maintenant);
  }
}

/**
 * RÉGLER LE MODÈLE ET L'EFFORT D'UNE NEUVE — OU D'UNE OUVERTE QUAND LE LANCEMENT LE DIT (`ouverte`) —, JUSTE AVANT DE
 * SOUMETTRE (FZ-190) — `$.command.run`, au repos (le relevé ne
 * soumet qu'hors d'un tour) : `/model` puis `/effort`, « for this session only » (aucun réglage écrit, aucun appel d'API —
 * mesuré le 2/11/2026). Le modèle a PRIS si la session le dit après (`$.session.model()` contient sa famille) ; l'effort,
 * si le moteur l'a redit (« Set effort level to medium »). Rien ne jette : un réglage refusé ne retient JAMAIS le texte
 * (« un conseil ne retient jamais l'envoi ») — il est accusé `echec` ou `partiel`, et le texte part quand même.
 */
// ⚠️ `$` S'ÉCRIT TOUJOURS `$.nom.verbe(...)` : le moteur refuse un module qui le lie à un nom (`const m = $` — mesuré au
// premier essai dans le panneau : le module ne se chargeait plus, aucun battement). Pas de garde `typeof $.command` non plus.
async function regler($: EngineInterface, l: Lancement): Promise<Omit<Reglage, 'at'>> {
  const lancer = async (command: string, args: string): Promise<string | null> => {
    try {
      const r: unknown = await $.command.run({ command, args });
      return r && typeof r === 'object' && typeof (r as { text?: unknown }).text === 'string'
        ? (r as { text: string }).text
        : '';
    } catch {
      return null;
    }
  };
  const lireModele = async (): Promise<string> => {
    try {
      const v: unknown = await $.session.model();
      return typeof v === 'string' && MODELE_VU.test(v) ? v : '';
    } catch {
      return '';
    }
  };
  // CE QU'ELLE ÉTAIT AVANT (3/11/2026) : relu avant `/model`, pour que le panneau dise « Passée de Opus à Sonnet ».
  const avant = await lireModele();
  let pris = 0;
  let demandes = 0;
  if (l.modele) {
    demandes++;
    await lancer('model', l.modele);
    if ((await lireModele()).toLowerCase().includes(l.modele)) pris++;
  }
  if (l.effort) {
    demandes++;
    const t = await lancer('effort', l.effort);
    if (t !== null && new RegExp('\\b' + l.effort + '\\b', 'i').test(t)) pris++;
  }
  const vu = await lireModele();
  return {
    id: l.id,
    etat: pris === demandes ? 'ok' : pris ? 'partiel' : 'echec',
    ...(l.modele && { modele: l.modele }),
    ...(l.effort && { effort: l.effort }),
    ...(vu && { vu }),
    ...(avant && { avant }),
    ...(l.ouverte === true && { ouverte: true }),
  };
}

/**
 * NOMMER LA CONVERSATION (FZ-276) — `/rename <titre>` par `$.command.run`, au repos, comme `/model`. Ce qu'il en est se dit
 * dans `<conversation>.nom.json` (`{ v, id, titre, etat: ok | echec, at }`) : le pilote le relit. Rien ne jette.
 */
async function nommer(
  $: EngineInterface,
  dossier: string,
  conversation: string,
  id: string,
  titre: string,
): Promise<boolean> {
  let pris = true;
  try {
    await $.command.run({ command: 'rename', args: titre });
    retenirNom(titre, conversation); // la bande dit le même nom (FZ-466)
  } catch {
    pris = false;
  }
  try {
    await $.fs.write(
      joindre(dossier, conversation + '.nom.json'),
      JSON.stringify({ v: 1, id, titre, etat: pris ? 'ok' : 'echec', at: await $.clock.now() }) + '\n',
    );
  } catch {
    // ignore : un nom qu'on ne note pas reste donné
  }
  return pris;
}

/**
 * LE NOM DONNÉ AU JOURNAL (`custom-title`, celui du crayon de la liste et de `/rename`) : la DERNIÈRE ligne custom-title du texte.
 * `null` : aucune ; '' : la dernière est vide (l'humain a effacé son nom) ; un texte : le nom.
 */
function dernierNomDonne(texte: string): string | null {
  const lignes = String(texte || '').split('\n');
  for (let i = lignes.length - 1; i >= 0; i--) {
    const l = lignes[i]!;
    if (!l.includes('"type":"custom-title"')) continue;
    try {
      const o = JSON.parse(l) as { type?: unknown; customTitle?: unknown };
      if (o && o.type === 'custom-title') return titreSur(o.customTitle);
    } catch {
      // ignore : une ligne coupée (le début du morceau, une écriture en cours) ne se lit pas
    }
  }
  return null;
}
/** Le nom donné dans un texte de journal ('' : aucun, ou vidé). */
export function nomDonneDansLaFin(texte: string): string {
  return dernierNomDonne(texte) ?? '';
}

/**
 * LE JOURNAL SE LIT PAR LA FIN, MORCEAU PAR MORCEAU, JUSQU'À LA DERNIÈRE custom-title OU LE DÉBUT (relecture de FZ-466, 26/11/2026).
 * Claude Code ne réécrit la custom-title que par intervalles : mesuré sur 226 journaux, elle est à plus de 64 Ko de la fin
 * 30 % du temps (écart médian 38 Ko, p90 118 Ko, max 582 Ko) — un seul morceau de 64 Ko aurait pris ce nom pour une absence et
 * écrasé celui de l'humain. Une absence ne vaut preuve qu'après lecture jusqu'au DÉBUT ; au plafond (4 Mo) sans l'avoir atteint :
 * on ne sait pas.
 */
const MORCEAU_JOURNAL = 64 * 1024;
const PLAFOND_JOURNAL = 4 * 1024 * 1024;

/**
 * Le nom donné à la conversation, lu au journal. `null` : on ne sait pas (journal absent ou illisible, plafond atteint avant le
 * début, lecture qui ne rend pas ce qu'on lui a demandé) — alors on ne touche à rien. '' : le journal est lu en entier, sans nom.
 */
async function nomDonneAuJournal($: EngineInterface): Promise<string | null> {
  try {
    const { transcriptPath } = await $.session.info();
    if (!transcriptPath) return null;
    const { size } = await $.fs.stat(transcriptPath);
    let fin = size;
    let suite = ''; // la 1re ligne du morceau d'après, coupée par sa frontière : sa tête est à la queue de celui-ci
    while (fin > 0 && size - fin < PLAFOND_JOURNAL) {
      const debut = Math.max(0, fin - MORCEAU_JOURNAL);
      const lu = String(await $.fs.read(transcriptPath, { offset: debut, length: fin - debut }));
      if (lu.length > fin - debut) return null; // plus que demandé : la lecture ignore ses options, on ne sait pas
      const nom = dernierNomDonne(lu + suite);
      if (nom !== null) return nom;
      const coupe = lu.indexOf('\n');
      suite = coupe < 0 ? lu + suite : lu.slice(0, coupe);
      if (suite.length > MORCEAU_JOURNAL) suite = ''; // une ligne énorme (une sortie d'outil) n'est pas un titre
      fin = debut;
    }
    return fin === 0 ? '' : null;
  } catch {
    return null;
  }
}

/**
 * REBAPTISER À LA LIAISON (FZ-466, la suite) : l'agent a lu le Feed-tâche de cette conversation (`feed-lie.ts` en a retenu
 * « FZ-451 · titre ») — elle prend le nom de celles qu'on lance d'ici. AU REPOS (jamais pendant un tour : `/rename` se lance
 * comme au lancement), UNE SEULE TENTATIVE, et JAMAIS sur le nom de l'humain : si le journal porte déjà un nom donné (son
 * `/rename`, le crayon de la liste), ou si on ne peut pas le lire, rien n'est posé. Ce que le mod ne peut pas voir — un nom
 * donné AVANT le début du journal lu — reste la limite de cette règle.
 */
async function rebaptiserSiDemande($: EngineInterface): Promise<void> {
  const a = nomEnAttente();
  // AU REPOS : aucun tour ET une fin de tour VUE après la demande (`apres`) — un mod rechargé en plein tour pose `reposDepuis` au
  // premier relevé sans avoir vu ce tour finir : la demande attend alors la fin du tour en cours
  if (!a || tourDepuis !== null || reposDepuis === null || finsDeTourVues() <= a.apres) return;
  nomTraite();
  try {
    if (nomRetenu()) return;
    // le Feed COURANT de la bande est celui dont on a retenu le nom : un autre (planifié, lu entre-temps) n'est plus le sien
    const courant = feedLie();
    if (courant && courant.id && courant.id !== a.feed) return;
    if ((await nomDonneAuJournal($)) !== '') return;
    const nom = titreSur(a.numero + ' · ' + a.titre);
    if (!nom) return;
    await $.command.run({ command: 'rename', args: nom });
    retenirNom(nom, await $.session.id().catch(() => ''));
  } catch {
    // ignore : un nom qu'on ne pose pas, la conversation garde le sien
  }
}

/**
 * FERMER UNE CONVERSATION FINIE (FZ-276, sa demande du 4/11/2026 : « fermer réellement son onglet, pour libérer les
 * processus et les terminaux »). Le pilote — lui seul, et seulement pour une de SES tâches intégrée ou finie, jamais une
 * qui attend ta réponse — dépose `<conversation>.fermer.json` (`{ v, id, titre, at }`). Le mod de CETTE conversation la
 * ferme, au repos depuis `REPOS_AVANT_FERMER_MS` (un tour en cours, une question qui attend un clic : il ne touche à rien) :
 *  1. il la renomme d'abord (`titre`) — l'onglet d'une conversation lancée avant FZ-276 s'appelait « /model », et c'est par
 *     son étiquette qu'on le ferme ;
 *  2. au relevé suivant, il note la demande (`<conversation>.ferme.json`, `etat: demande`) AVANT d'appeler l'outil
 *     `close_tab` du serveur MCP de VS Code (`claude-vscode`), qui ferme l'onglet dont l'étiquette est `etiquetteOnglet` ;
 *  3. sans lui — MESURÉ le 4/11/2026 dans une vraie conversation (2.1.317) : « no connected MCP tool "close_tab" », VS Code
 *     ne le donne pas aux conversations —, il note `sortie` puis lance `/exit` : le processus de la conversation s'arrête,
 *     avec ses terminaux et ses serveurs MCP. Refusé aussi : `echec`, ses raisons, et c'est dit.
 * Une fois par demande (`id`) : rouverte à la main depuis la liste, elle ne se referme pas.
 */
const REPOS_AVANT_FERMER_MS = 60_000;
const APRES_NOM_MS = 1_500;
const SERVEURS_IDE = ['claude-vscode', 'ide'];
type Fermeture = { id: string; titre: string };
function fermetureDe(brut: unknown): Fermeture | null {
  if (!brut || typeof brut !== 'object') return null;
  const { id, titre } = brut as Record<string, unknown>;
  const t = titreSur(titre);
  return typeof id === 'string' && ID_LANCEMENT.test(id) && t ? { id, titre: t } : null;
}
/** Le repos de la conversation : depuis quand aucun tour ne tourne (`null` pendant un tour, et juste après). */
let reposDepuis: number | null = null;
/** La demande dont le nom est déjà donné, et quand : la fermeture attend `APRES_NOM_MS` que l'onglet l'ait pris. */
let nommeePour: { conversation: string; id: string; at: number } | null = null;
/** @returns vrai si ce relevé a servi une fermeture (rien d'autre ne part alors) */
async function fermerSiDemande(
  $: EngineInterface,
  dossier: string,
  conversation: string,
  maintenant: number,
): Promise<boolean> {
  const d = fermetureDe(await lireJson($, joindre(dossier, conversation + '.fermer.json')));
  if (!d) return false;
  const fait = await lireJson($, joindre(dossier, conversation + '.ferme.json'));
  if (fait && typeof fait === 'object' && (fait as { id?: unknown }).id === d.id) return false;
  if (tourDepuis !== null || reposDepuis === null || maintenant - reposDepuis < REPOS_AVANT_FERMER_MS)
    return false;
  if (!nommeePour || nommeePour.conversation !== conversation || nommeePour.id !== d.id) {
    await nommer($, dossier, conversation, d.id, d.titre);
    nommeePour = { conversation, id: d.id, at: maintenant };
    return true;
  }
  if (maintenant - nommeePour.at < APRES_NOM_MS) return true;
  const noter = (o: Record<string, unknown>) =>
    $.fs.write(
      joindre(dossier, conversation + '.ferme.json'),
      JSON.stringify({ v: 1, id: d.id, at: maintenant, ...o }) + '\n',
    );
  await noter({ etat: 'demande' });
  const raisons: string[] = [];
  for (const serveur of SERVEURS_IDE) {
    try {
      await $.mcp.call(serveur, 'close_tab', { tab_name: etiquetteOnglet(d.titre) });
      return true;
    } catch (err) {
      raisons.push(String((err as { message?: unknown })?.message ?? err).slice(0, 200));
    }
  }
  // Noté AVANT : `/exit` arrête ce processus, et ce mod avec lui.
  await noter({ etat: 'sortie', raison: raisons.join(' | ').slice(0, 400) });
  try {
    await $.command.run({ command: 'exit', args: '' });
    return true;
  } catch (err) {
    raisons.push(String((err as { message?: unknown })?.message ?? err).slice(0, 200));
  }
  await noter({ etat: 'echec', raison: raisons.join(' | ').slice(0, 600) });
  $.ui.toast(
    'Feedzy.ai : le pilote voulait fermer cette conversation finie, et VS Code ne l’a pas permis. Ferme son onglet à la main.',
  );
  return true;
}

/**
 * UN TOUR EN COURS DANS CETTE CONVERSATION ? (cinquième relecture des verrous, G1, l'hypothèse du relecteur) — tenu par
 * `turn.start` et `turn.complete` du fil principal (`register.ts`). `$.prompt.submit` met un texte EN FILE derrière le
 * tour en cours (« once the session is idle ») ; un `/clear` ou un `/resume` tapé pendant ce tour passe AVANT lui, et le
 * texte tournait alors dans la conversation d'APRÈS — contre le verrou ① (un texte ne part que dans la conversation
 * visée). Le mod ne soumet donc JAMAIS pendant un tour : il attend le repos — l'id relu à chaque relevé, il ne soumet que
 * dans la conversation que le fichier nomme.
 * ⚠️ ET UN TOUR TROP LONG NE LÂCHE RIEN EN SILENCE (sixième relecture, BLOQUANT) : la vie d'un lancement est de 10 min
 * (`VIE_MS`, le serveur l'efface ensuite) ; un lancement qui attend encore à `ATTENTE_MAX_MS` (9 min 30), ou qui arrive
 * dans un tour de plus de `TOUR_MAX_MS` (une fin de tour qui n'arrive jamais : `fil.ts` en échec, un mod rechargé en plein
 * tour), est REFUSÉ (`tour_trop_long`) — inscrit, dit ici et dans le panneau — au lieu d'être soumis pendant le tour
 * (la seconde relecture le lâchait après 15 min, et le trou du `/clear` se rouvrait) ou perdu sans un mot (après 10 min,
 * il n'était plus ni soumis, ni refusé, ni inscrit, et le panneau avait dit « Lancé »).
 */
let tourDepuis: number | null = null;
const TOUR_MAX_MS = 15 * 60_000;
const ATTENTE_MAX_MS = VIE_MS - 30_000;
/** Le fil principal commence un tour. @param at l'heure du moteur */
export function noterDebutDeTour(at: number): void {
  tourDepuis = at;
  reposDepuis = null;
}
/**
 * LE LANCEMENT DONT ON ATTEND LA RÉPONSE (FZ-366) — retenu JUSTE AVANT `$.prompt.submit` : sa promesse peut se tenir après
 * la fin du tour (le moteur met le texte en file « once the session is idle », et rien ne dit qu'il la tient avant d'avoir
 * répondu) — retenu dans son `.then`, il aurait manqué la fin du tour qu'il attendait. Une FILE bornée (FZ-398, `ATTENDUS_MAX`) : chaque fin
 * de tour répond au plus ancien ; au-delà, le plus ancien est oublié. Son accusé `echec` l'oublie (le texte
 * n'est pas parti : la fin de tour d'après n'est pas la sienne).
 */
const ATTENDUS_MAX = 5;
const attendus: { conversation: string; id: string }[] = [];
/**
 * Le fil principal a fini son tour (`fil.ts`, `surFinDeTour` — jamais pour un sous-agent). Si un lancement `reponse`
 * l'attendait : `answer` — sa réponse, masquée et bornée (`texteDeReponse`) ; toute autre raison — `interrompu`, sans texte.
 * Filée, pas écrite : le relevé suivant l'écrit (`ecrireLesAccuses`). Rien ici ne jette : le crochet du fil ne doit pas
 * relancer `next`.
 */
export function noterFinDeTour(fin?: { reason?: unknown; answer?: unknown }): void {
  compterFinDeTour(); // le nom en attente (`rebaptiserSiDemande`) n'est posé qu'après une fin de tour vue
  tourDepuis = null;
  tourId = null;
  // « ARRÊTER » : le tour du fil principal est fini — les outils repassent, l'arrêt est accusé (`arrete`).
  desarmer();
  try {
    const premier = attendus.shift();
    if (!premier) return;
    const { conversation, id } = premier;
    if (fin && fin.reason === 'answer') {
      const { texte, coupe } = texteDeReponse(fin.answer);
      reponsesAEcrire.push({
        conversation,
        id,
        etat: 'repondu',
        texte,
        ...(coupe && { coupe: true as const }),
      });
    } else reponsesAEcrire.push({ conversation, id, etat: 'interrompu', texte: '' });
    while (reponsesAEcrire.length > REPONSES_MAX) reponsesAEcrire.shift();
  } catch {
    // ignore : une réponse qu'on ne note pas, Jarvis dit qu'il ne l'a pas reçue — le tour, lui, est fini
  }
}
/**
 * Le DÉBUT des tours du FIL PRINCIPAL (un sous-agent n'occupe pas la conversation), appelé par `register.ts` ; leur FIN
 * vient du crochet `turn.complete` du fil (`fil.ts`, `surFinDeTour`) : le moteur n'en admet qu'un sans filtre. Observe
 * seulement : `turn.start` ne change rien à ce qu'il rend.
 */
export function suivreLesTours(on: On): void {
  on('turn.start', async ($, e, next) => {
    const r = await next(e);
    // Ce qui suit `next` ne jette jamais : sinon le `.catch` relancerait `next`, et le tour démarrerait deux fois.
    try {
      if (e.agentId === undefined) {
        // « ARRÊTER » : un AUTRE tour du fil principal commence (la fin du précédent ne nous est pas parvenue) — l'arrêt
        // armé pour l'ancien ne refuse pas les outils du nouveau.
        if (arme && arme.tourId !== e.turnId) desarmer();
        tourId = typeof e.turnId === 'string' && e.turnId ? e.turnId : null;
        noterDebutDeTour(await $.clock.now());
        // « PAUSE OU NET » (19/11/2026) : un tour qui commence après une PAUSE la lève (`repris`). Son propre `try` : une
        // session qu'on ne lit pas ne défait pas le tour qu'on vient de dater.
        try {
          noterReprise(await $.session.id());
        } catch {
          // ignore : la pause reste dite ; le panneau la lève aussi dès que la conversation retravaille
        }
      }
    } catch {
      // ignore : un tour qu'on ne date pas n'en retient aucun
    }
    return r;
  }).catch(($, e, next) => next(e));
}

/**
 * « ARRÊTER » L'AGENT DE CETTE CONVERSATION (18/11/2026, demandé par l'utilisateur : un bouton « Arrêter » sur chaque
 * élément « Au travail » du panneau, validé — docs/claude/pont-ide.md), EN DEUX MODES depuis le 19/11/2026 (« Mettre en
 * pause » ou « Arrêter net », son choix). Le panneau signe une demande ; le serveur MCP de cette conversation l'écrit dans
 * `<conversation>.arreter.json` `{ v: 1, id, at, mode }` (`mcp/src/lancements.js` `arreter`, `mode` : `pause` par
 * défaut, ou `net`) ; le relevé (toutes les 2 s) la lit, UNE FOIS PAR ID, et accuse dans `<conversation>.arrete.json`
 * `{ v: 1, id, at, etat, mode }` :
 *  · aucun tour ne tourne → `repos`, rien d'armé (les deux modes) ;
 *  · un tour du fil principal tourne → `arme` : TOUT appel d'outil (sous-agents compris — le crochet n'a pas de filtre)
 *    est refusé avec la CONSIGNE (`{ deny }` sans `next` : le modèle la lit comme le résultat en erreur de l'outil) —
 *    `CONSIGNE_PAUSE` en `pause` (l'agent dit où il en est, « il te relancera »), `CONSIGNE_ARRET` en `net` ;
 *  · en `net`, TOUT DE SUITE (au relevé qui lit la demande) `$.turn.abort({ turnId })` (l'Échap : le tour s'arrête, ses
 *    outils en cours aussi, la conversation reste) → `interrompu` ; un abort qui jette (le tour a changé) : reste `arme`
 *    (le panneau propose alors de fermer l'onglet) ;
 *  · en `pause`, encore armé `ABORT_APRES_MS` après → le même abort, en filet, et `interrompu` ;
 *  · une seconde demande pendant l'armement (M7) reprend l'arrêt sous son id ; une demande `net` sur une `pause` armée
 *    interrompt TOUT DE SUITE (on peut durcir) ; une `pause` sur un `net` le laisse `net` ;
 *  · la fin du tour du fil principal (`noterFinDeTour`), un autre tour qui commence, un `/clear` ou `ARME_MAX_MS` →
 *    désarmé, `arrete` ;
 *  · LA REPRISE : après un accusé de PAUSE `arrete` ou `interrompu`, le PROCHAIN `turn.start` du fil principal de cette
 *    conversation (un prompt tapé, « Reprendre » du panneau, un lancement) accuse `repris` (même id, même mode) : le
 *    panneau ne dit plus « En pause » (`noterReprise`) ; et, sans mémoire, au premier relevé de chaque tour : un accusé de
 *    pause écrit AVANT le début du tour devient `repris` (`leverUnePausePerimee` : un mod rechargé, une conversation
 *    rouverte, un `turn.start` manqué) ;
 *  · PENDANT LA PAUSE, un lancement posté AVANT elle attend `repris` (`pauseEnCours`, dans `relever`) ; un lancement posté
 *    après (« Reprendre », un nouvel envoi) part, et son tour lève la pause.
 * La consigne ne nomme personne : le plugin est public.
 */
export const ABORT_APRES_MS = 15_000;
/** Armé plus longtemps sans fin de tour (une fin perdue) : désarmé quand même — l'arrêt ne bloque pas la conversation. */
const ARME_MAX_MS = 2 * 60_000;
export const CONSIGNE_ARRET: Record<string, string> = {
  fr: 'L’humain t’arrête depuis Feedzy.ai : n’appelle plus aucun outil. Dis en une ou deux phrases où tu en es et ce qui reste, puis arrête-toi.',
  en: 'The human is stopping you from Feedzy.ai: do not call any more tools. Say in one or two sentences where you are and what is left, then stop.',
  es: 'El humano te detiene desde Feedzy.ai: no llames a ninguna herramienta más. Di en una o dos frases dónde estás y qué falta, y luego detente.',
  de: 'Der Mensch stoppt dich über Feedzy.ai: Rufe kein Werkzeug mehr auf. Sag in ein oder zwei Sätzen, wo du stehst und was fehlt, und hör dann auf.',
  it: 'L’umano ti ferma da Feedzy.ai: non chiamare più nessuno strumento. Di’ in una o due frasi a che punto sei e cosa resta, poi fermati.',
  pt: 'O humano está a parar-te pelo Feedzy.ai: não chames mais nenhuma ferramenta. Diz numa ou duas frases onde estás e o que falta, e depois para.',
  nl: 'De mens stopt je vanuit Feedzy.ai: roep geen enkel hulpmiddel meer aan. Zeg in een of twee zinnen waar je bent en wat er nog rest, en stop dan.',
};
/** La consigne d'une PAUSE (« Pause ou net », 19/11/2026) : l'agent dit où il en est — l'humain le relancera. */
export const CONSIGNE_PAUSE: Record<string, string> = {
  fr: 'L’humain met ton travail en pause depuis Feedzy.ai : n’appelle plus aucun outil. Dis en une ou deux phrases où tu en es et ce qui reste, puis arrête-toi : il te relancera.',
  en: 'The human is pausing your work from Feedzy.ai: do not call any more tools. Say in one or two sentences where you are and what is left, then stop: they will restart you.',
  es: 'El humano pone tu trabajo en pausa desde Feedzy.ai: no llames a ninguna herramienta más. Di en una o dos frases dónde estás y qué falta, y luego detente: te volverá a lanzar.',
  de: 'Der Mensch pausiert deine Arbeit über Feedzy.ai: Rufe kein Werkzeug mehr auf. Sag in ein oder zwei Sätzen, wo du stehst und was fehlt, und hör dann auf: Er startet dich wieder.',
  it: 'L’umano mette in pausa il tuo lavoro da Feedzy.ai: non chiamare più nessuno strumento. Di’ in una o due frasi a che punto sei e cosa resta, poi fermati: ti farà ripartire.',
  pt: 'O humano está a pôr o teu trabalho em pausa pelo Feedzy.ai: não chames mais nenhuma ferramenta. Diz numa ou duas frases onde estás e o que falta, e depois para: ele vai voltar a lançar-te.',
  nl: 'De mens pauzeert je werk vanuit Feedzy.ai: roep geen enkel hulpmiddel meer aan. Zeg in een of twee zinnen waar je bent en wat er nog rest, en stop dan: hij start je weer.',
};
type EtatArret = 'arme' | 'interrompu' | 'arrete' | 'repos' | 'repris';
type ModeArret = 'pause' | 'net';
type Arme = {
  conversation: string;
  id: string;
  depuis: number;
  tourId: string | null;
  consigne: string;
  interrompu: boolean;
  mode: ModeArret;
};
/** L'id du tour du fil principal en cours (son `turn.start`), ou null : c'est lui que `$.turn.abort` vise. */
let tourId: string | null = null;
/** L'arrêt armé : tant qu'il l'est, chaque appel d'outil est refusé avec sa consigne. */
let arme: Arme | null = null;
/**
 * Les accusés filés hors du relevé (synchrones) : `arrete` par une fin de tour, `repris` par un tour qui commence après
 * une pause. Le relevé suivant les écrit, DANS L'ORDRE (le dernier écrit est l'état).
 */
const arretsAEcrire: { conversation: string; id: string; mode: ModeArret; etat: 'arrete' | 'repris' }[] = [];
/**
 * LA PAUSE EN COURS (« Pause ou net », 19/11/2026) : le dernier accusé écrit pour cette conversation est une pause `arrete`
 * ou `interrompu` — le prochain tour du fil principal la lève (`noterReprise`). Tout autre accusé l'efface.
 */
let enPause: { conversation: string; id: string } | null = null;
function filer(a: (typeof arretsAEcrire)[number]): void {
  arretsAEcrire.push(a);
  while (arretsAEcrire.length > 5) arretsAEcrire.shift();
}
function desarmer(): void {
  const a = arme;
  if (!a) return;
  arme = null;
  filer({ conversation: a.conversation, id: a.id, mode: a.mode, etat: 'arrete' });
}
/**
 * UN TOUR DU FIL PRINCIPAL COMMENCE (`suivreLesTours`) : s'il suit une PAUSE de cette conversation — écrite, ou encore filée
 * (une fin de tour que le relevé n'a pas encore écrite) — il la lève : `repris`, même id, même mode. Ne jette jamais.
 */
function noterReprise(conversation: string): void {
  if (enPause && enPause.conversation === conversation) {
    filer({ conversation, id: enPause.id, mode: 'pause', etat: 'repris' });
    enPause = null;
    return;
  }
  const dernier = [...arretsAEcrire].reverse().find((x) => x.conversation === conversation);
  if (dernier && dernier.mode === 'pause' && dernier.etat === 'arrete')
    filer({ conversation, id: dernier.id, mode: 'pause', etat: 'repris' });
}
async function accuserArret(
  $: EngineInterface,
  dossier: string,
  conversation: string,
  id: string,
  etat: EtatArret,
  at: number,
  mode: ModeArret,
): Promise<void> {
  // La pause en cours suit le dernier accusé de la conversation (un accusé perdu ne la fait pas durer : le panneau la lève
  // aussi quand la conversation retravaille).
  if (mode === 'pause' && (etat === 'arrete' || etat === 'interrompu')) enPause = { conversation, id };
  else if (enPause && enPause.conversation === conversation) enPause = null;
  try {
    await $.fs.write(
      joindre(dossier, conversation + '.arrete.json'),
      JSON.stringify({ v: 1, id, at, etat, mode }) + '\n',
    );
  } catch {
    // ignore : un accusé perdu — le panneau le voit (la conversation travaille encore, ou retravaille)
  }
}
/**
 * L'ACCUSÉ DE PAUSE TENU SUR LE DISQUE (relecture du 19/11/2026, n° 4 et 5) : `<conversation>.arrete.json` dit une pause
 * `arrete` ou `interrompu` (un accusé sans `mode` vaut pause, comme au serveur) — sinon null. `at` : l'heure de l'accusé.
 */
function pauseDe(brut: unknown): { id: string; at: number } | null {
  if (!brut || typeof brut !== 'object') return null;
  const { id, at, etat, mode } = brut as Record<string, unknown>;
  if (typeof id !== 'string' || !ID_LANCEMENT.test(id) || typeof at !== 'number' || !Number.isFinite(at))
    return null;
  if (mode !== undefined && mode !== 'pause') return null;
  return etat === 'arrete' || etat === 'interrompu' ? { id, at } : null;
}
/** Le début du tour dont le disque a déjà été relu (`leverUnePausePerimee`) : une relecture par tour. */
let pauseRelueAuTour: number | null = null;
/**
 * UNE PAUSE QUE LA MÉMOIRE N'A PAS LEVÉE (relecture du 19/11/2026, n° 4) : `noterReprise` ne lève que la pause que CE mod a
 * vue — un mod rechargé, une conversation rouverte ailleurs (`claude --resume`), un `turn.start` manqué la laissaient dite
 * jusqu'à 12 h (`_PAUSE_MS` du serveur), et « Reprendre » relançait un travail fini. Une fois par tour du fil principal
 * (au premier relevé qui le voit : 2 s au plus après son `turn.start`, ou le démarrage du mod quand il le connaît déjà), le
 * DISQUE est relu : un accusé de pause d'AVANT le début de ce tour → `repris` (même id, même mode). Celui qu'un arrêt écrit
 * PENDANT le tour qu'il interrompt (`interrompu` du net, ou de l'Échap filet de la pause) date d'APRÈS son début : il
 * reste — et un tour armé (celui qu'on met en pause) n'est pas relu.
 */
async function leverUnePausePerimee(
  $: EngineInterface,
  dossier: string,
  conversation: string,
  maintenant: number,
): Promise<void> {
  const debut = tourDepuis;
  if (debut === null || pauseRelueAuTour === debut) return;
  if (arme && arme.conversation === conversation) return;
  pauseRelueAuTour = debut;
  const p = pauseDe(await lireJson($, joindre(dossier, conversation + '.arrete.json')));
  if (p && p.at < debut) await accuserArret($, dossier, conversation, p.id, 'repris', maintenant, 'pause');
}
/**
 * LA PAUSE EN COURS, VUE DU DISQUE (relecture du 19/11/2026, n° 5, son choix) : l'heure à partir de laquelle un lancement
 * est posté APRÈS elle — celle de la demande (`.arreter.json`, l'heure du serveur, comme l'`at` d'un lancement) quand c'est
 * celle de l'accusé, sinon celle de l'accusé. Null : pas de pause.
 */
async function pauseEnCours(
  $: EngineInterface,
  dossier: string,
  conversation: string,
): Promise<number | null> {
  const p = pauseDe(await lireJson($, joindre(dossier, conversation + '.arrete.json')));
  if (!p) return null;
  const d = demandeDArretDe(await lireJson($, joindre(dossier, conversation + '.arreter.json')));
  return d && d.id === p.id ? d.at : p.at;
}
function demandeDArretDe(brut: unknown): { id: string; at: number; mode: ModeArret } | null {
  if (!brut || typeof brut !== 'object') return null;
  const { id, at, mode } = brut as Record<string, unknown>;
  return typeof id === 'string' && ID_LANCEMENT.test(id) && typeof at === 'number' && Number.isFinite(at)
    ? { id, at, mode: mode === 'net' ? 'net' : 'pause' }
    : null;
}
/**
 * L'ÉCHAP (`$.turn.abort`) sur le tour armé : vrai s'il a été accepté (`interrompu` posé). Un rejet (le tour a changé ou
 * fini) ne casse rien : l'arrêt reste armé, la fin du tour le désarme.
 */
async function interrompre($: EngineInterface, a: Arme): Promise<boolean> {
  if (!a.tourId) return false;
  try {
    await $.turn.abort({ turnId: a.tourId });
    a.interrompu = true;
    return true;
  } catch {
    return false;
  }
}
/** Le pas « Arrêter » d'un relevé (sous `occupe`) : les accusés filés, l'interruption due, puis une demande neuve. */
async function arreterSiDemande(
  $: EngineInterface,
  dossier: string,
  conversation: string,
  maintenant: number,
): Promise<void> {
  if (arme && (arme.conversation !== conversation || maintenant - arme.depuis > ARME_MAX_MS)) desarmer();
  while (arretsAEcrire.length) {
    const a = arretsAEcrire.shift()!;
    await accuserArret($, dossier, a.conversation, a.id, a.etat, maintenant, a.mode);
  }
  const a = arme;
  // LE FILET (la pause, ou un `net` refusé) : encore armé `ABORT_APRES_MS` après, l'Échap — une seule fois.
  if (a && !a.interrompu && maintenant - a.depuis >= ABORT_APRES_MS) {
    if (await interrompre($, a))
      await accuserArret($, dossier, a.conversation, a.id, 'interrompu', maintenant, a.mode);
    a.interrompu = true;
  }
  await leverUnePausePerimee($, dossier, conversation, maintenant);
  const d = demandeDArretDe(await lireJson($, joindre(dossier, conversation + '.arreter.json')));
  // Une demande de plus de `VIE_MS` (un mod rechargé bien après) ou venue du futur ne sert pas.
  if (!d || maintenant - d.at > VIE_MS || d.at > maintenant + 60_000) return;
  if (arme && arme.id === d.id) return;
  const fait = await lireJson($, joindre(dossier, conversation + '.arrete.json'));
  if (fait && typeof fait === 'object' && (fait as { id?: unknown }).id === d.id) return;
  // UNE SECONDE DEMANDE PENDANT L'ARRÊT (relecture M7 : deux panneaux, deux validations) : elle REPREND l'arrêt en cours
  // sous son id — ni l'armement ni les 15 s avant l'interruption ne repartent de zéro. Le premier id n'est jamais accusé :
  // le panneau qui l'attendait lit l'accusé plus récent que sa demande (`arreter-agent.etat`).
  // « PAUSE OU NET » : une demande `net` sur une `pause` armée la durcit — consigne d'arrêt et Échap TOUT DE SUITE (même
  // après un filet refusé) ; une `pause` sur un `net` le laisse `net`.
  if (arme && arme.conversation === conversation) {
    const r = arme;
    r.id = d.id;
    let net = false;
    if (d.mode === 'net' && r.mode === 'pause') {
      r.mode = 'net';
      r.consigne = CONSIGNE_ARRET[await langueDe($)] ?? CONSIGNE_ARRET.en!;
      net = await interrompre($, r);
    }
    const etat = net || (r.interrompu && arme === r) ? 'interrompu' : 'arme';
    await accuserArret($, dossier, conversation, d.id, etat, maintenant, r.mode);
    return;
  }
  if (tourDepuis === null) {
    await accuserArret($, dossier, conversation, d.id, 'repos', maintenant, d.mode);
    return;
  }
  // LA DEMANDE VISAIT UN TOUR DÉJÀ FINI (relecture M5) : lue jusqu'à 2 s après le clic, elle trouve un tour qui a commencé
  // APRÈS elle (un prompt tapé tout de suite, un lancement soumis) — ce n'est pas celui que l'humain voulait arrêter, et le
  // sien est fini : rien d'armé. En `net` : `arrete`. En `pause` (« Pause ou net », 19/11/2026) : `repris` — ce tour-là,
  // personne ne l'a mis en pause ; `arrete` ferait dire « En pause » à l'élément à sa fin. (`d.at` : l'heure du serveur
  // MCP ; `tourDepuis` : celle du moteur — la même machine, la même horloge murale.)
  if (d.at < tourDepuis) {
    await accuserArret(
      $,
      dossier,
      conversation,
      d.id,
      d.mode === 'pause' ? 'repris' : 'arrete',
      maintenant,
      d.mode,
    );
    return;
  }
  const consignes = d.mode === 'net' ? CONSIGNE_ARRET : CONSIGNE_PAUSE;
  const consigne = consignes[await langueDe($)] ?? consignes.en!;
  const nouveau: Arme = {
    conversation,
    id: d.id,
    depuis: maintenant,
    tourId,
    consigne,
    interrompu: false,
    mode: d.mode,
  };
  arme = nouveau;
  // « ARRÊTER NET » : l'Échap TOUT DE SUITE, au relevé qui lit la demande ; refusé, l'arrêt reste armé (`arme`) et le
  // filet le retente une fois à `ABORT_APRES_MS`.
  const net = d.mode === 'net' && (await interrompre($, nouveau));
  await accuserArret($, dossier, conversation, d.id, net ? 'interrompu' : 'arme', maintenant, d.mode);
}
/** Armé depuis plus de `ARME_MAX_MS`, ou pour une conversation qu'on a quittée (`/clear`) ? Un moteur qui ne répond pas : non. */
async function armeEchu($: EngineInterface, a: Arme): Promise<boolean> {
  try {
    if ((await $.clock.now()) - a.depuis > ARME_MAX_MS) return true;
    return (await $.session.id()) !== a.conversation;
  } catch {
    return false;
  }
}
/**
 * LE REFUS PENDANT L'ARRÊT : un crochet `tool.call` SANS FILTRE (le seul du plugin — le moteur n'en admet qu'un par
 * événement), branché par `register.ts`. Désarmé, il passe la main tout de suite ; armé, il rend la consigne sans `next`.
 */
export function refuserPendantLArret(on: On): void {
  on('tool.call', async ($, e, next) => {
    const a = arme;
    if (!a) return next(e);
    // LE FILET, ICI AUSSI (relecture I4) : celui du relevé (`ARME_MAX_MS`, une autre conversation) vient APRÈS le battement —
    // un relevé qui échoue plus tôt ne l'atteint jamais. Ici, il tourne exactement quand il compte : à chaque outil refusé.
    if (await armeEchu($, a)) {
      if (arme === a) desarmer();
      return next(e);
    }
    return { deny: a.consigne };
  }).catch(($, e, next) => next(e));
}
/** Les lancements vus PENDANT un tour, et la conversation où ils attendaient le repos : id → conversation. */
const differes = new Map<string, string>();

/**
 * L'ACCUSÉ D'UN LANCEMENT REFUSÉ (cinquième relecture, G1) : inscrit dans `<conversation>.lus.json` — il ne partira plus,
 * ni d'ici ni d'une autre fenêtre de la même conversation — avec sa raison (`refus`), que le serveur rend au panneau
 * (`/snapshot`, `refus`) : le panneau le DIT. Et ici, un toast par raison (`DIT_REFUS`).
 */
type Raison = 'conversation_changee' | 'tour_trop_long';
function refuser(r: Releve, id: string, raison: Raison, maintenant: number): void {
  if (!r.ids.includes(id)) r.ids.push(id);
  r.refus = r.refus.filter((x) => x.id !== id);
  r.refus.push({ id, raison, at: maintenant });
}
const DIT_REFUS: Record<Raison, string> = {
  conversation_changee:
    'Feedzy.ai : un lancement attendait la fin du tour, et la conversation a changé (/clear ou /resume) : il n’est pas parti. Relance-le depuis l’extension.',
  tour_trop_long:
    'Feedzy.ai : un lancement attendait la fin du tour depuis près de 10 minutes : il n’est pas parti. Relance-le depuis l’extension quand la conversation aura fini.',
};

/**
 * LES PRISES DE CE MOD (sixième relecture, G1) — `<conversation>\u0000<id>` : une prise qu'il a déjà faite est la sienne
 * (un lancement pris puis remis à plus tard, un relevé interrompu entre la prise et l'inscription) — il ne s'en exclut pas.
 */
const mesPrises = new Set<string>();
/** Une prise plus vieille que ça, dont le lancement n'est pas inscrit, a été abandonnée (un mod rechargé, planté). */
const PRISE_ABANDONNEE_MS = 30_000;

/** Lance `mkdir <nom>` DANS le dossier des lancements (aucun chemin sur la ligne de commande). @returns son code */
async function creerDossier($: EngineInterface, dossier: string, nom: string): Promise<number> {
  // Un dossier Windows (`C:\…`, `\\serveur\…`) : `mkdir` est une commande de `cmd`. Le NOM seul passe sur la ligne de
  // commande — l'id de la conversation et celui du lancement, réduits à `[A-Za-z0-9_.-]` : rien que `cmd` interprète
  // (`&`, `%`, `^`, `|`, `<`, `>`). Le dossier, lui, est le répertoire courant du processus (`cwd`), qu'aucun shell ne lit
  // (sixième relecture, sonde-mkdir : un profil `Tom&Jerry` coupait la commande en deux et créait `Tom` à côté ;
  // `50%PATH%x` s'expansait ; `a^b` perdait son `^`).
  const windows = /^([A-Za-z]:[\\/]|\\\\)/.test(dossier);
  const argv = windows ? ['cmd', '/d', '/c', 'mkdir', nom.replace(/\//g, '\\')] : ['mkdir', nom];
  const r = await $.process.run(argv, { cwd: dossier, timeoutMs: 10_000 });
  return r.exitCode;
}

/**
 * LA PRISE EXCLUSIVE D'UN LANCEMENT (cinquième relecture des verrous, 23/10/2026, G1). La MÊME conversation ouverte deux
 * fois (VS Code et `claude --resume`), le plugin dans les deux : deux mods relèvent `<conversation>.json`. Chacun lisait
 * `.lus.json`, y ajoutait l'id, le réécrivait — sans prise : deux relevés à quelques millisecondes l'un de l'autre
 * soumettaient le texte DEUX fois (sonde-deux-mods : 10/10 à 0-3 ms d'écart ; ≈ 0,3 % des lancements à 2 s de cadence).
 * `$.fs` n'a ni création exclusive, ni renommage : la prise est un DOSSIER, `<conversation>.<id>.pris`, créé par
 * `mkdir` (atomique, et exclusif, sous Windows comme ailleurs) — celui qui le crée soumet, l'autre passe. Le serveur la
 * retire avec le reste (`mcp/src/lancements.js`, `nettoyer`).
 * ⚠️ UN `mkdir` REFUSÉ N'EST PAS TOUJOURS « L'AUTRE L'A PRIS » (sixième relecture) : le dossier de prise doit EXISTER
 * (`$.fs.stat`) — sinon la commande a échoué pour autre chose (un droit, un chemin), et le texte part, comme pour une
 * commande que le moteur refuse de lancer. Il existe et c'est la NÔTRE (`mesPrises`) : prise. Il existe depuis plus de
 * `PRISE_ABANDONNEE_MS` sans que le lancement soit inscrit (son preneur a planté, ou c'était nous avant un rechargement) :
 * on le REPREND — par un second `mkdir`, `<prise>/reprise`, exclusif lui aussi : un seul repreneur.
 * @returns vrai si CE mod a pris le lancement
 */
async function prendre(
  $: EngineInterface,
  dossier: string,
  conversation: string,
  id: string,
  maintenant: number,
): Promise<boolean> {
  const cle = conversation + '\u0000' + id;
  if (mesPrises.has(cle)) return true;
  const nom = conversation + '.' + id.replace(/[^A-Za-z0-9_.-]/g, '_') + '.pris';
  try {
    if ((await creerDossier($, dossier, nom)) === 0) {
      mesPrises.add(cle);
      return true;
    }
  } catch {
    return true; // le moteur refuse de lancer la commande : rien ne bloque, comme avant la prise
  }
  let st: { mtimeMs: number } | null = null;
  try {
    st = await $.fs.stat(joindre(dossier, nom));
  } catch {
    st = null;
  }
  if (!st) return true; // la commande a échoué sans rien créer : ce n'est pas une prise de l'autre
  if (maintenant - st.mtimeMs <= PRISE_ABANDONNEE_MS) return false; // l'autre mod l'a, en ce moment
  try {
    if ((await creerDossier($, dossier, nom + '/reprise')) === 0) {
      mesPrises.add(cle);
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

/**
 * Un relevé : le battement s'il est dû ; les lancements qui attendaient le repos dans une conversation QUITTÉE, refusés ;
 * puis — hors d'un tour — chaque lancement neuf, PRIS, l'id relu, inscrit, puis soumis ; pendant un tour, mis en attente,
 * ou refusé s'il attend trop.
 */
async function relever($: EngineInterface): Promise<void> {
  if (occupe) return;
  occupe = true;
  try {
    const dossier = await dossierDe($);
    const conversation = await $.session.id();
    if (!dossier || !ID_SUR.test(conversation)) return;
    const maintenant = await $.clock.now();
    const quittee = dernierId && dernierId !== conversation ? dernierId : '';
    // UN NOUVEL ID BAT TOUT DE SUITE (relecture du 23/10/2026) : après un `/clear`, le battement attendait sa prochaine
    // échéance (jusqu'à 10 s) — et le serveur, qui suit déjà le nouvel id, ne trouvait pas de battement sous ce nom :
    // `/snapshot` disait `lancer: false` entre-temps, et l'extension pré-remplissait au lieu de lancer.
    // ET IL DÉCLARE QU'IL ACCUSE (`accuse: 1`, relecture G3 du 23/10/2026) : chaque soumission (ou son échec) est accusée
    // dans `.lus.json` ; le serveur le rend dans `/snapshot`. Un mod d'avant ne le dit pas : l'extension ne promet alors
    // aucune cause (« reçu par son serveur, sans confirmation »).
    if (conversation !== dernierId || maintenant - dernierBattement >= BATTEMENT_MS) {
      dernierId = conversation;
      dernierBattement = maintenant;
      await $.fs.write(
        joindre(dossier, conversation + '.mod.json'),
        // ET QU'IL RÈGLE (`reglage`, FZ-190) : le modèle et l'effort d'une neuve, avec leur accusé (`reglages`) — `2`
        // depuis le 3/11/2026 : aussi d'une conversation déjà ouverte quand le lancement le dit (`ouverte`). Un mod d'avant
        // ne le dit pas (ou dit `1`) : le panneau dit alors que le conseil n'a pas pu s'appliquer.
        // ET QU'IL REND LA RÉPONSE d'un lancement `reponse` (`repond`, FZ-366) : sans lui, Jarvis n'attend pas une réponse
        // qu'un mod d'avant n'écrira jamais.
        JSON.stringify({ v: 1, at: maintenant, accuse: 1, reglage: 2, repond: true }) + '\n',
      );
    }
    // LES ACCUSÉS DES SOUMISSIONS TENUES DEPUIS LE DERNIER RELEVÉ (②) : écrits ICI, sous `occupe`, avant toute relecture
    // de `.lus.json` par ce relevé.
    await ecrireLesAccuses($, dossier, maintenant);
    // LE REPOS (FZ-276) : compté d'un relevé à l'autre, remis à zéro par chaque tour qui commence (`noterDebutDeTour`) —
    // même un tour plus court que les 2 s entre deux relevés.
    if (tourDepuis !== null) reposDepuis = null;
    else if (reposDepuis === null) reposDepuis = maintenant;
    // LA CONVERSATION A CHANGÉ PENDANT QU'UN LANCEMENT ATTENDAIT LE REPOS (G1) : il était pour celle qu'on a QUITTÉE — il
    // ne part pas dans la nouvelle. PRIS (une autre fenêtre de l'ancienne conversation l'aurait déjà soumis : il est à
    // elle), il est refusé, et c'est dit.
    if (quittee) {
      const ancien = await lireReleve($, dossier, quittee);
      let dits = 0;
      for (const [id, c] of [...differes]) {
        if (c !== quittee) continue;
        differes.delete(id);
        if (ancien.ids.includes(id) || !(await prendre($, dossier, quittee, id, maintenant))) continue;
        refuser(ancien, id, 'conversation_changee', maintenant);
        dits++;
      }
      if (dits) {
        await ecrireReleve($, dossier, quittee, ancien, maintenant);
        $.ui.toast(DIT_REFUS.conversation_changee);
      }
    }
    // « ARRÊTER » (18/11/2026) : la demande du panneau, l'interruption due, les accusés — avant tout le reste.
    await arreterSiDemande($, dossier, conversation, maintenant);
    // LE NOM DE LA TÂCHE LUE (FZ-466) : au repos, si l'humain n'a pas nommé la conversation.
    await rebaptiserSiDemande($);
    // UNE CONVERSATION FINIE QUE LE PILOTE FERME (FZ-276) : ce relevé ne sert qu'elle.
    if (await fermerSiDemande($, dossier, conversation, maintenant)) return;
    const lancements = lancementsDe(await lireJson($, joindre(dossier, conversation + '.json')));
    if (!lancements.length) return;
    const releve = await lireReleve($, dossier, conversation);
    /** Refuse ce lancement (pris d'abord : une autre fenêtre l'a peut-être), l'inscrit et le dit. */
    const refuserIci = async (id: string, raison: Raison): Promise<void> => {
      differes.delete(id);
      if (!(await prendre($, dossier, conversation, id, maintenant))) return;
      refuser(releve, id, raison, maintenant);
      await ecrireReleve($, dossier, conversation, releve, maintenant);
      $.ui.toast(DIT_REFUS[raison]);
    };
    // LA PAUSE TIENT (relecture du 19/11/2026, n° 5, son choix) : relue du disque, au repos seulement (pendant un tour,
    // tout attend déjà).
    const pause = tourDepuis === null ? await pauseEnCours($, dossier, conversation) : null;
    for (const l of lancements) {
      if (releve.ids.includes(l.id) || l.at > maintenant + 60_000) continue;
      const age = maintenant - l.at;
      // UN TOUR EN COURS (G1) : il attend le repos — soumis maintenant, il passerait derrière un `/clear` déjà en file.
      // Il attend trop (sa vie s'achève), ou le tour dure plus que de raison : refusé, et dit — jamais soumis pendant le
      // tour, jamais lâché sans un mot.
      if (tourDepuis !== null) {
        if (age > ATTENTE_MAX_MS || maintenant - tourDepuis > TOUR_MAX_MS)
          await refuserIci(l.id, 'tour_trop_long');
        else differes.set(l.id, conversation);
        continue;
      }
      if (age > VIE_MS) {
        // Mort : il ne part plus. S'il attendait un tour ici, on le dit ; sinon (arrivé mort), comme avant.
        if (differes.has(l.id)) await refuserIci(l.id, 'tour_trop_long');
        continue;
      }
      // UN LANCEMENT POSTÉ AVANT LA PAUSE NE LA DÉFAIT PAS (relecture du 19/11/2026, n° 5, son choix) : « Lancer » du Fil,
      // « Envoyer à Claude Code », le pilote, Jarvis, qui attendaient la fin du tour mis en pause, partaient au relevé
      // suivant — et leur tour levait la pause avant que l'élément ne la dise. Il attend `repris` (« Reprendre », ou tout
      // envoi posté APRÈS la pause, qui part, lui), puis part au repos suivant, comme tout lancement en file ; il vieillit
      // selon la règle d'un lancement qui attend un tour (`ATTENTE_MAX_MS` → `tour_trop_long`, dit ici et au panneau).
      if (pause !== null && l.at < pause) {
        if (age > ATTENTE_MAX_MS) await refuserIci(l.id, 'tour_trop_long');
        else differes.set(l.id, conversation);
        continue;
      }
      // PRIS D'ABORD (G1, cinquième relecture) : un autre mod de la même conversation l'a pris — il le soumet, pas nous.
      if (!(await prendre($, dossier, conversation, l.id, maintenant))) continue;
      // L'ID RELU AU MOMENT DE SOUMETTRE (G1) : la conversation a changé depuis le début de ce relevé — il était pour
      // l'ancienne : refusé, et c'est dit.
      if ((await $.session.id()) !== conversation) {
        await refuserIci(l.id, 'conversation_changee');
        continue;
      }
      // LE TOUR RELU AU MOMENT DE SOUMETTRE (sixième relecture) : un tour a commencé pendant ce relevé — il attend, la
      // prise gardée (elle est la nôtre).
      if (tourDepuis !== null) {
        differes.set(l.id, conversation);
        continue;
      }
      differes.delete(l.id);
      // UNE NEUVE, OU UNE OUVERTE QUE LE LANCEMENT DÉSIGNE (FZ-190, puis ses choix du 3/11/2026) : une conversation qui a
      // déjà relevé un lancement garde son modèle, SAUF si le lancement porte `ouverte: true` — le serveur ne l'écrit que
      // quand le panneau dit que son réglage applique le conseil aux conversations ouvertes. Un fichier mal formé qui
      // porterait un réglage sans ce champ ne change rien : ceci en est la ceinture. Lu AVANT l'inscription de celui-ci.
      const neuve = releve.ids.length === 0;
      const reglable = neuve || l.ouverte === true;
      // INSCRIT ENSUITE : relu au prochain relevé, il ne repartira pas — même si la soumission échoue (on le dit).
      releve.ids.push(l.id);
      await ecrireReleve($, dossier, conversation, releve, maintenant);
      if (!l.discret) $.ui.toast('Feedzy.ai : lancement reçu de l’extension');
      // LE FIL (E3) : le moteur ne repasse pas ce texte par les crochets de ce plugin — il est noté ici, avant de partir.
      await noterLancement($, l.texte);
      // L'ACCUSÉ (② « trois états honnêtes ») : la soumission TENUE (`soumis`) ou refusée (`echec`), par id, écrite au
      // relevé qui suit — tout de suite, sans attendre les 2 s du minuteur. C'est lui, et lui seul, qui fait dire
      // « Lancé » à l'extension.
      const accuser = async (etat: EtatAccuse): Promise<void> => {
        try {
          accusesAEcrire.push({ conversation, id: l.id, etat, at: await $.clock.now() });
          while (accusesAEcrire.length > ACCUSES_MAX) accusesAEcrire.shift();
        } catch {
          // ignore : un accusé qu'on ne date pas n'est pas écrit — l'extension dit « reçu, en attente »
        }
        void relever($);
      };
      // ÉCARTÉ N'EST PAS SOUMIS (mesuré dans le kit de test du moteur, 2.1.309) : un crochet `prompt.submit` qui écarte le
      // texte (`{ drop }`) ne fait PAS rejeter la promesse — elle se tient sur `{ drop }`. C'est un échec, comme un rejet.
      const echec = (): Promise<void> => {
        // Parti nulle part : la prochaine fin de tour n'est pas la sienne (FZ-366).
        const i = attendus.findIndex((a) => a.id === l.id && a.conversation === conversation);
        if (i >= 0) attendus.splice(i, 1);
        $.ui.toast('Feedzy.ai : le lancement n’a pas pu partir. Colle-le à la main depuis l’extension.');
        return accuser('echec');
      };
      // LE NOM D'ABORD (FZ-276) : une neuve prend son titre avant `/model` — sinon « /model » devenait son nom. Le texte part
      // quoi qu'il en soit.
      if (neuve && l.titre) await nommer($, dossier, conversation, l.id, l.titre);
      // LE RÉGLAGE, À LA MÊME ATTENTE DU REPOS, JUSTE AVANT DE SOUMETTRE (FZ-190) : accusé à part, écrit avec ceux des
      // soumissions — le texte part quoi qu'il en soit.
      // ③ (3/11/2026) : aucun retour au modèle d'avant — la conversation reste sur le conseil.
      if (reglable && (l.modele || l.effort)) {
        try {
          const g = await regler($, l);
          reglagesAEcrire.push({ conversation, ...g, at: await $.clock.now() });
          while (reglagesAEcrire.length > REGLAGES_MAX) reglagesAEcrire.shift();
        } catch {
          // ignore : un réglage qu'on n'accuse pas se dit « n'a pas pu s'appliquer » au panneau — le texte part
        }
      }
      // LA RÉPONSE ATTENDUE (FZ-366) : retenue ICI, après `/rename` et `/model` (leurs fins ne sont pas la sienne) et AVANT
      // de soumettre — voir `attendu`.
      if (l.reponse) {
        attendus.push({ conversation, id: l.id });
        while (attendus.length > ATTENDUS_MAX) attendus.shift();
      }
      $.prompt
        .submit({ text: l.texte, asUser: true })
        .then(
          (r: unknown) =>
            r && typeof r === 'object' && (r as { drop?: unknown }).drop !== undefined
              ? echec()
              : accuser('soumis'),
          echec,
        );
    }
  } catch {
    // ignore : un relevé raté (disque, droits) attend le suivant, 2 s plus tard
  } finally {
    occupe = false;
  }
}

/**
 * Branche le relevé, au démarrage de la session (et à chaque rechargement du mod, qui la relève). Appelé DEPUIS le
 * `session.start` de `register.ts` : le moteur n'admet qu'un crochet `session.start` sans filtre par plugin.
 */
export async function demarrerLesLancements($: EngineInterface): Promise<void> {
  if (minuteur) minuteur.cancel();
  dernierBattement = Number.NEGATIVE_INFINITY;
  // Au démarrage, la pause est relue du disque (`leverUnePausePerimee`), même pour un tour déjà relu.
  pauseRelueAuTour = null;
  minuteur = $.clock.every(RELEVE_MS, () => {
    void relever($);
  });
  // Le premier relevé est ATTENDU : le battement est posé avant que la session ne rende la main — sans lui, le serveur
  // refuserait (`mod_absent`) un lancement confirmé dans les 2 premières secondes.
  await relever($);
}
