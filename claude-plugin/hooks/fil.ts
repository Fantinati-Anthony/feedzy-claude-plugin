// LE FIL DES CONVERSATIONS (E3, t-eco-e3, 20/10/2026) — le mod note chaque échange de la conversation, pour que le
// tableau de bord de l'espace le range sous le projet qu'elle sert (vue « Conversations »).
//
// Ta décision du 19/10 (lot l-ecosysteme ④, option 0) :
//  · TES messages, en entier (bornés à 20 000 caractères) ; les réponses que tu donnes aux questions, en entier ;
//  · MES réponses, en bref : leur début (300 caractères) et leurs liens — le reste vit dans la conversation ;
//  · MASQUÉS (aucune clé, aucun secret) : le masque de l'extension, recopié (`masque.ts`), posé AVANT de couper — un
//    jeton coupé en deux ne ressemblerait plus à un jeton ;
//  · une question posée dans le chat y devient une DÉCISION DÉJÀ RÉPONDUE : celle d'AskUserQuestion (la question, ses
//    choix, ta réponse), et celle qui finit ma réponse (`question`), à laquelle ton message suivant répond.
//
// Le relais est un FICHIER LOCAL, comme le quota et les lancements : `<dossier personnel>/.feedzy/echanges/<conversation>.json`
// (`FEEDZY_ECHANGES_DIR` le remplace, la même variable des deux côtés), que le serveur MCP de Feedzy.ai relit pour
// l'extension. Rien ne quitte la machine : le mod n'appelle aucun réseau.
//
// Ce qui n'est PAS noté : une commande (`/…`), un message que tu ne vois pas tel quel (`isMeta`), ce qui ne vient pas de
// toi (une notification de tâche, une autre session, un plugin qui parle en son nom), le tour d'un SOUS-AGENT (son
// dernier message ne part jamais : il peut porter n'importe quoi), un tour interrompu, refusé ou en erreur.
//
// BORNÉ : les 200 derniers échanges, et moins de 1 Mo en tout (le moteur ne relit pas un fichier de plus de 4 Mio — le
// mod rechargé perdrait le fil). PAS DE DÉBIT : un échange va au rythme d'un humain, et une écriture différée serait
// perdue à la sortie ; les écritures passent une à une. JAMAIS BLOQUANT : un échec d'écriture attend l'échange suivant.
import type { EngineInterface, On } from 'claude-code';
import { dossierDeLaSession, dossierPersonnel, joindre } from './chemins.ts';
import { masquer } from './masque.ts';

export const ECHANGES_MAX = 200;
export const OCTETS_MAX = 1_000_000;
export const TOI_MAX = 20_000;
export const BREF_MAX = 300;
export const LIENS_MAX = 8;
export const QUESTION_MAX = 300;
const OPTIONS_MAX = 6;
const OPTION_MAX = 200;
const ID_SUR = /^[A-Za-z0-9-]{8,80}$/;

type Commun = { n: number; at: number };
export type Echange = Commun &
  (
    | { de: 'toi'; texte: string; lance?: true }
    | { de: 'claude'; texte: string; coupe?: true; liens?: string[]; question?: string }
    | { de: 'decision'; texte: string; reponse: string; options?: string[]; multiple?: true }
  );
type Neuf = Echange extends infer E ? (E extends Echange ? Omit<E, 'n' | 'at'> : never) : never;
export type Fil = {
  v: 1;
  conversation: string;
  depot: string | null;
  dossier: string | null;
  debut: number;
  maj: number;
  n: number;
  echanges: Echange[];
};

let fil: Fil | null = null;
let file: Promise<void> = Promise.resolve();

/** Le dossier du fil : `FEEDZY_ECHANGES_DIR` s'il est posé, sinon `<dossier personnel>/.feedzy/echanges`. */
async function dossierDe($: EngineInterface): Promise<string | null> {
  const force = await $.env.get('FEEDZY_ECHANGES_DIR');
  if (force) return force;
  const racine = await dossierPersonnel($);
  return racine ? joindre(racine, '.feedzy', 'echanges') : null;
}

/**
 * Le dépôt, `propriétaire/nom`, lu dans l'URL du remote — sans rien d'autre : une URL `https://jeton@github.com/…` ne
 * laisse pas son jeton dans le fil. Null quand l'URL n'a pas cette forme.
 */
export function depotDe(remote: string | null | undefined): string | null {
  if (typeof remote !== 'string') return null;
  const m = /[:/]([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(remote.trim());
  return m ? m[1] : null;
}

/** Un texte coupé à `max` caractères, à la fin d'un mot quand il y en a une assez loin, suivi de « … ». */
function couper(texte: string, max: number): { texte: string; coupe: boolean } {
  if (texte.length <= max) return { texte, coupe: false };
  let c = texte.slice(0, max);
  const espace = c.lastIndexOf(' ');
  if (espace > max * 0.6) c = c.slice(0, espace);
  return { texte: c.trimEnd() + '…', coupe: true };
}

/** Les liens d'un texte DÉJÀ MASQUÉ, une fois chacun, sans la ponctuation qui les suit ; au plus 8. */
export function liensDe(texte: string): string[] {
  const out: string[] = [];
  for (const m of texte.matchAll(/https?:\/\/[^\s<>()[\]"'`]+/g)) {
    const lien = m[0].replace(/[.,;:!?»*_]+$/, '');
    if (lien.length > 2_000 || out.includes(lien)) continue;
    out.push(lien);
    if (out.length >= LIENS_MAX) break;
  }
  return out;
}

/**
 * La question qui FINIT une réponse (sa dernière ligne non vide, si elle finit par « ? »), sans ses marques Markdown :
 * c'est à elle que ton message suivant répond. Null sinon.
 */
export function questionFinale(texte: string): string | null {
  const lignes = texte
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const derniere = lignes[lignes.length - 1];
  if (!derniere) return null;
  const nue = derniere
    .replace(/^(?:[-*>#]+\s*|\d+[.)]\s*)/, '')
    .replace(/[*_`]+/g, '')
    .trim();
  if (!/\?\s*[»")\]]*$/.test(nue)) return null;
  return couper(nue, QUESTION_MAX).texte;
}

/** Ma réponse, en bref : masquée en entier, puis son début, ses liens et la question qui la finit. */
export function enBref(reponse: string): Neuf | null {
  const masquee = masquer(reponse).trim();
  if (!masquee) return null;
  const { texte, coupe } = couper(masquee.replace(/\s+/g, ' '), BREF_MAX);
  const liens = liensDe(masquee);
  const question = questionFinale(masquee);
  return {
    de: 'claude',
    texte,
    ...(coupe && { coupe: true as const }),
    ...(liens.length > 0 && { liens }),
    ...(question && { question }),
  };
}

/** Un fil relu, réduit à sa forme ; un fil d'une autre conversation, à moitié écrit ou étranger, n'en est pas un. */
function filDe(brut: unknown, conversation: string): Fil | null {
  if (!brut || typeof brut !== 'object') return null;
  const f = brut as Partial<Fil>;
  if (f.v !== 1 || f.conversation !== conversation || !Array.isArray(f.echanges)) return null;
  const echanges = f.echanges.filter(
    (x): x is Echange =>
      !!x &&
      typeof x === 'object' &&
      typeof x.n === 'number' &&
      typeof x.at === 'number' &&
      typeof x.texte === 'string' &&
      (x.de === 'toi' || x.de === 'claude' || x.de === 'decision'),
  );
  const n = Math.max(typeof f.n === 'number' && Number.isFinite(f.n) ? f.n : 0, ...echanges.map((x) => x.n));
  return {
    v: 1,
    conversation,
    depot: typeof f.depot === 'string' ? f.depot : null,
    dossier: typeof f.dossier === 'string' ? f.dossier : null,
    debut: typeof f.debut === 'number' ? f.debut : (echanges[0]?.at ?? 0),
    maj: typeof f.maj === 'number' ? f.maj : 0,
    n,
    echanges,
  };
}

/** Le fil de cette conversation : en mémoire, sinon relu (un mod rechargé, une conversation reprise), sinon neuf. */
async function filCourant(
  $: EngineInterface,
  chemin: string,
  conversation: string,
  maintenant: number,
): Promise<Fil> {
  if (fil && fil.conversation === conversation) return fil;
  let relu: Fil | null = null;
  try {
    relu = filDe(JSON.parse(String(await $.fs.read(chemin))), conversation);
  } catch {
    relu = null;
  }
  if (relu) return (fil = relu);
  let depot: string | null = null;
  try {
    depot = depotDe((await $.session.repo())?.remote);
  } catch {
    // ignore : hors d'un dépôt, pas de dépôt
  }
  const dossier = await dossierDeLaSession($);
  return (fil = {
    v: 1,
    conversation,
    depot,
    dossier,
    debut: maintenant,
    maj: maintenant,
    n: 0,
    echanges: [],
  });
}

/** Les plus anciens partent : 200 échanges au plus, moins de 1 Mo en tout. */
function borner(f: Fil): string {
  if (f.echanges.length > ECHANGES_MAX) f.echanges = f.echanges.slice(-ECHANGES_MAX);
  let texte = JSON.stringify(f);
  while (texte.length > OCTETS_MAX && f.echanges.length > 1) {
    f.echanges = f.echanges.slice(Math.ceil(f.echanges.length / 10));
    texte = JSON.stringify(f);
  }
  return texte + '\n';
}

/** Note des échanges (un seul, ou les questions d'un même AskUserQuestion), à la suite, une écriture à la fois. */
export function noter($: EngineInterface, neufs: Neuf[]): Promise<void> {
  if (!neufs.length) return file;
  file = file
    .then(async () => {
      const dossier = await dossierDe($);
      const conversation = await $.session.id();
      if (!dossier || !ID_SUR.test(conversation)) return;
      const chemin = joindre(dossier, conversation + '.json');
      const maintenant = await $.clock.now();
      const f = await filCourant($, chemin, conversation, maintenant);
      for (const neuf of neufs) f.echanges.push({ ...neuf, n: ++f.n, at: maintenant } as Echange);
      f.maj = maintenant;
      await $.fs.write(chemin, borner(f));
    })
    .catch(() => {
      // ignore : une écriture ratée (disque, droits) attend l'échange suivant, qui réécrit le fil entier
    });
  return file;
}

/** Ce qui vient de TOI : ton Entrée, ton téléphone, l'hôte du SDK, un ping Slack, un lancement confirmé dans l'extension. */
function deToi(
  origin: { kind: string; asUser?: true; name?: string } | undefined,
): { lance: boolean } | null {
  if (!origin) return { lance: false };
  if (['composer', 'bridge', 'sdk', 'slack-ping'].includes(origin.kind)) return { lance: false };
  // CE QUE CE PLUGIN SOUMET LUI-MÊME (un lancement de l'extension) : le moteur ne le repasse pas par ses crochets
  // (mesuré le 20/10 : ton message lancé depuis l'espace n'était pas dans le fil) — `lancer.ts` le note au moment où il le
  // soumet (`noterLancement`). Ignoré ici, il ne serait jamais noté deux fois si le moteur venait à le repasser.
  if (origin.kind === 'plugin' && origin.name === 'feedzy') return null;
  if (origin.kind === 'plugin' && origin.asUser === true) return { lance: true };
  return null;
}

/**
 * UN TEXTE LANCÉ DEPUIS L'EXTENSION, noté dans le fil par le lanceur (`lancer.ts`) au moment où il le soumet : à toi,
 * masqué, en entier (borné), marqué `lance`.
 */
export async function noterLancement($: EngineInterface, texte: string): Promise<void> {
  const t = masquer(String(texte || '')).trim();
  if (t) await noter($, [{ de: 'toi', texte: couper(t, TOI_MAX).texte, lance: true }]);
}

/** Les réponses d'un AskUserQuestion, en décisions déjà répondues ; une question laissée sans réponse ne l'est pas. */
export function decisionsDe(questions: unknown, resultat: unknown): Neuf[] {
  if (!Array.isArray(questions) || !resultat || typeof resultat !== 'object') return [];
  const r = resultat as { answers?: unknown; response?: unknown };
  const reponses = r.answers && typeof r.answers === 'object' ? (r.answers as Record<string, unknown>) : {};
  const libre = typeof r.response === 'string' ? r.response.trim() : '';
  const out: Neuf[] = [];
  for (const q of questions.slice(0, 8)) {
    if (!q || typeof q !== 'object') continue;
    const { question, options, multiSelect } = q as {
      question?: unknown;
      options?: unknown;
      multiSelect?: unknown;
    };
    if (typeof question !== 'string' || !question.trim()) continue;
    const brute = reponses[question];
    const reponse =
      typeof brute === 'string' && brute.trim() ? brute.trim() : questions.length === 1 ? libre : '';
    if (!reponse) continue;
    const libelles = Array.isArray(options)
      ? options
          .map((o) => (o && typeof o === 'object' ? (o as { label?: unknown }).label : null))
          .filter((l): l is string => typeof l === 'string' && !!l.trim())
          .slice(0, OPTIONS_MAX)
          .map((l) => couper(masquer(l), OPTION_MAX).texte)
      : [];
    out.push({
      de: 'decision',
      texte: couper(masquer(question.trim()), TOI_MAX).texte,
      reponse: couper(masquer(reponse), TOI_MAX).texte,
      ...(libelles.length > 0 && { options: libelles }),
      ...(multiSelect === true && { multiple: true as const }),
    });
  }
  return out;
}

/**
 * Branche le fil : tes messages, mes fins de tour, tes réponses à AskUserQuestion. Chaque crochet laisse d'abord passer
 * l'événement (`next`), puis note — et ATTEND l'écriture, locale et courte : le crochet rendu, le fil est écrit ; ce qui suit `next` ne jette jamais — sinon le `.catch` relancerait `next`, et le
 * message partirait deux fois.
 * `surFinDeTour` (cinquième relecture des verrous, G1) : le moteur n'admet qu'UN crochet `turn.complete` sans filtre par
 * plugin — celui-ci dit aussi aux lancements (`lancer.ts`) que le fil principal a fini son tour, avec sa raison et sa
 * réponse ENTIÈRE (FZ-366 : la réponse d'un lancement de Jarvis, que `lancer.ts` masque et borne lui-même) — le fil, lui,
 * n'en garde toujours que le bref (E3).
 */
export function suivreLeFil(
  on: On,
  options: { surFinDeTour?: (fin: { reason: unknown; answer: unknown }) => void } = {},
): void {
  on('prompt.submit', async ($, e, next) => {
    const r = await next(e);
    try {
      if (e.isMeta || e.command || r.drop !== undefined) return r;
      const toi = deToi(e.origin as { kind: string; asUser?: true; name?: string } | undefined);
      const brut = typeof r.text === 'string' ? r.text : e.text;
      const texte = masquer(String(brut ?? '')).trim();
      if (toi && texte) {
        await noter($, [
          { de: 'toi', texte: couper(texte, TOI_MAX).texte, ...(toi.lance && { lance: true as const }) },
        ]);
      }
    } catch {
      // ignore : le fil manque un échange, la conversation ne manque rien
    }
    return r;
  }).catch(($, e, next) => next(e));

  on('turn.complete', async ($, e, next) => {
    const r = await next(e);
    try {
      // Le fil principal a fini son tour, quelle qu'en soit la raison : un lancement qui attendait le repos peut partir.
      if (!e.agentId) options.surFinDeTour?.({ reason: e.reason, answer: e.answer });
      if (e.agentId || e.reason !== 'answer') return r;
      const bref = enBref(e.answer);
      if (bref) await noter($, [bref]);
    } catch {
      // ignore : idem
    }
    return r;
  }).catch(($, e, next) => next(e));

  on('tool.call', { tool: 'AskUserQuestion' }, async ($, e, next) => {
    const r = await next(e);
    try {
      if (r.deny !== undefined || r.isError) return r;
      const decisions = decisionsDe((e as { questions?: unknown }).questions, r.result);
      if (decisions.length) await noter($, decisions);
    } catch {
      // ignore : idem
    }
    return r;
  }).catch(($, e, next) => next(e));
}
