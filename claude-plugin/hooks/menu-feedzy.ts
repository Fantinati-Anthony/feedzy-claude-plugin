// Feedzy.ai pour Claude Code — LE CLIC DROIT « ENVOYER À FEEDZY » DANS L'APP DE BUREAU (9/12/2026, maquette validée
// https://claude.ai/artifact/Wo2rsmVQZ2tJ12Y3sA1kVj, partie 3).
//
// Un clic droit dans la conversation (le composant `ContextMenu` des mods : le BUREAU seulement) ajoute deux lignes au menu
// de l'app, quand il y a une PIÈCE à envoyer :
//  · « Envoyer à Feedzy » + la ligne grise « Dans « <titre du Feed lié> » » — SEULEMENT si l'id du Feed lié est connu
//    (`feed-lie.ts`) : `feedzy_comment { id, text: <la phrase « envoyé depuis Claude Code »>, refs: [{ text, code? }] }` ;
//  · « Dans un nouveau Feed » + « Lié à cette conversation » : `feedzy_create_feedback { text, title, refs }` — le serveur lie
//    le Feed neuf à la conversation (`lier(id, null)`), et l'id qu'il rend (`mcp-…`) devient le Feed lié connu d'ici.
// LA PIÈCE, dans cet ordre : le texte SÉLECTIONNÉ, sinon le CODE sous le pointeur (`code: true`), sinon le texte du MESSAGE
// cliqué. Le menu ne donne pas ce dernier : `e.props.row.requestId` le nomme, et des crochets `UserMessage` /
// `AssistantMessage` le notent au passage (une mémoire bornée) en rendant `next(e)` — le dessin de la conversation ne change pas.
// Aucune pièce : `next(e)`, le menu de l'app reste tel quel.
//
// ⭐ LE RENDU EST IMMÉDIAT : le bureau peut ouvrir le menu avant une réponse lente (« those rows are missing ») — aucun appel au
// rendu, rien n'est attendu ; l'appel MCP part dans `onPress`, et un toast dit ce qui s'est passé (envoyé, extension pas
// reliée, ou le refus du serveur tel quel, court). La pièce est bornée à `LIMITE` caractères (coupée proprement, le toast le
// dit). Ce qui part est une DONNÉE que tu as choisie : le serveur la masque (`scrubEgress`) comme le reste.
// Gardé par tests/menu-feedzy.test.ts.
import type { EngineInterface, On } from 'claude-code';
import { langueDuBandeau } from './bandeau';
import { feedLie, retenirFeedNeuf } from './feed-lie';

/** La pièce la plus longue qui part (le contrat de `refs` : 1 à 16 000 caractères). */
export const LIMITE = 16_000;
/** Combien de messages la mémoire garde (les plus récents) : un clic droit vise ce qui est à l'écran. */
export const MEMOIRE_MAX = 200;
/** Le titre d'un Feed neuf : les premiers mots, au plus. */
export const TITRE_MAX = 60;
/** Les noms sous lesquels la session sert Feedzy (comme `agents.ts`) : celui que le plugin apporte, puis celui ajouté à la main. */
const SERVEURS = ['plugin:feedzy:feedzy', 'feedzy'];
/** Le refus d'un serveur que l'extension n'a jamais joint (le même motif que `agents.ts`, `PAS_RACCORDE`). */
const PAS_RACCORDE = /The Feedzy extension hasn't connected yet|Feedzy bridge unavailable/;

type MotsMenu = {
  envoyer: string;
  /** `{titre}` : le titre du Feed lié. */
  dans: string;
  /** Le Feed lié dont on ne sait pas encore le titre. */
  dansLeLie: string;
  nouveau: string;
  lie: string;
  /** Le texte du commentaire (ou du Feed neuf) : la pièce part à côté. */
  depuis: string;
  envoye: string;
  cree: string;
  /** `{n}` : la limite, écrite à la manière de la langue. */
  coupe: string;
  pasRelie: string;
  /** `{raison}` : le refus du serveur, court. */
  refus: string;
};

/** Les mots du menu, sept langues (tutoiement en français) ; l'anglais pour une langue inconnue. */
export const MOTS_MENU: Readonly<Record<string, MotsMenu>> = {
  fr: {
    envoyer: 'Envoyer à Feedzy',
    dans: 'Dans « {titre} »',
    dansLeLie: 'Dans le Feed de cette conversation',
    nouveau: 'Dans un nouveau Feed',
    lie: 'Lié à cette conversation',
    depuis: 'Envoyé depuis Claude Code.',
    envoye: 'Envoyé à Feedzy.',
    cree: 'Nouveau Feed créé, lié à cette conversation.',
    coupe: ' Coupé à {n} caractères.',
    pasRelie: "L'extension Feedzy n'est pas reliée : ouvre son panneau, puis réessaie.",
    refus: 'Feedzy a refusé : {raison}',
  },
  en: {
    envoyer: 'Send to Feedzy',
    dans: 'In “{titre}”',
    dansLeLie: 'In the Feed of this conversation',
    nouveau: 'In a new Feed',
    lie: 'Linked to this conversation',
    depuis: 'Sent from Claude Code.',
    envoye: 'Sent to Feedzy.',
    cree: 'New Feed created, linked to this conversation.',
    coupe: ' Cut at {n} characters.',
    pasRelie: 'The Feedzy extension is not connected: open its panel, then try again.',
    refus: 'Feedzy refused: {raison}',
  },
  es: {
    envoyer: 'Enviar a Feedzy',
    dans: 'En «{titre}»',
    dansLeLie: 'En el Feed de esta conversación',
    nouveau: 'En un Feed nuevo',
    lie: 'Vinculado a esta conversación',
    depuis: 'Enviado desde Claude Code.',
    envoye: 'Enviado a Feedzy.',
    cree: 'Feed nuevo creado, vinculado a esta conversación.',
    coupe: ' Cortado a {n} caracteres.',
    pasRelie: 'La extensión Feedzy no está conectada: abre su panel y vuelve a intentarlo.',
    refus: 'Feedzy lo rechazó: {raison}',
  },
  de: {
    envoyer: 'An Feedzy senden',
    dans: 'In „{titre}“',
    dansLeLie: 'Im Feed dieser Unterhaltung',
    nouveau: 'In einem neuen Feed',
    lie: 'Mit dieser Unterhaltung verknüpft',
    depuis: 'Aus Claude Code gesendet.',
    envoye: 'An Feedzy gesendet.',
    cree: 'Neuer Feed erstellt, mit dieser Unterhaltung verknüpft.',
    coupe: ' Bei {n} Zeichen gekürzt.',
    pasRelie: 'Die Feedzy-Erweiterung ist nicht verbunden: Öffne ihr Panel und versuch es erneut.',
    refus: 'Feedzy hat abgelehnt: {raison}',
  },
  it: {
    envoyer: 'Invia a Feedzy',
    dans: 'In «{titre}»',
    dansLeLie: 'Nel Feed di questa conversazione',
    nouveau: 'In un nuovo Feed',
    lie: 'Collegato a questa conversazione',
    depuis: 'Inviato da Claude Code.',
    envoye: 'Inviato a Feedzy.',
    cree: 'Nuovo Feed creato, collegato a questa conversazione.',
    coupe: ' Tagliato a {n} caratteri.',
    pasRelie: "L'estensione Feedzy non è collegata: apri il suo pannello, poi riprova.",
    refus: 'Feedzy ha rifiutato: {raison}',
  },
  pt: {
    envoyer: 'Enviar para o Feedzy',
    dans: 'Em «{titre}»',
    dansLeLie: 'No Feed desta conversa',
    nouveau: 'Num novo Feed',
    lie: 'Ligado a esta conversa',
    depuis: 'Enviado do Claude Code.',
    envoye: 'Enviado para o Feedzy.',
    cree: 'Novo Feed criado, ligado a esta conversa.',
    coupe: ' Cortado em {n} caracteres.',
    pasRelie: 'A extensão Feedzy não está ligada: abre o painel dela e tenta de novo.',
    refus: 'O Feedzy recusou: {raison}',
  },
  nl: {
    envoyer: 'Naar Feedzy sturen',
    dans: 'In ‘{titre}’',
    dansLeLie: 'In de Feed van dit gesprek',
    nouveau: 'In een nieuwe Feed',
    lie: 'Gekoppeld aan dit gesprek',
    depuis: 'Verstuurd vanuit Claude Code.',
    envoye: 'Naar Feedzy gestuurd.',
    cree: 'Nieuwe Feed gemaakt, gekoppeld aan dit gesprek.',
    coupe: ' Ingekort tot {n} tekens.',
    pasRelie: 'De Feedzy-extensie is niet verbonden: open het paneel en probeer het opnieuw.',
    refus: 'Feedzy weigerde: {raison}',
  },
};

export const motsDuMenu = (langue: string): MotsMenu => MOTS_MENU[langue] ?? MOTS_MENU.en!;

/** Un nombre à la manière de la langue (16 000, 16,000, 16.000). */
const nombre = (n: number, langue: string): string => {
  const sep = langue === 'en' ? ',' : langue === 'fr' ? ' ' : '.';
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, sep);
};

/** LA MÉMOIRE DES MESSAGES : `requestId` → leur texte (au plus `LIMITE + 1` caractères : assez pour savoir qu'on coupe). */
const messages = new Map<string, string>();
/**
 * LES MESSAGES QU'UNE RÉPONSE DU MENU A LUS (relecture du 9/12, n° 4) : le moteur GARDE la réponse d'un `ui.render` pour les
 * mêmes props, jusqu'à `$.ui.invalidate('ui.render')` — un clic droit sur un message encore en cours d'écriture ressert
 * sinon le texte partiel. Un message lu là, dont le texte change ensuite, demande UNE invalidation (puis il sort d'ici :
 * le menu redessiné le relira) ; un message que le menu n'a pas lu n'en demande aucune — un flux ne repeint rien.
 */
const lusParLeMenu = new Set<string>();
/** Note le texte d'un message ; rend `true` quand une réponse du menu l'a lu et qu'il a changé depuis : à invalider. */
export function noterMessage(requestId: unknown, texte: unknown): boolean {
  if (typeof requestId !== 'string' || !requestId || typeof texte !== 'string' || !texte.trim()) return false;
  const avant = messages.get(requestId);
  const neuf = texte.slice(0, LIMITE + 1);
  messages.delete(requestId); // le plus récent en dernier
  messages.set(requestId, neuf);
  while (messages.size > MEMOIRE_MAX) {
    const plusVieux = messages.keys().next().value;
    if (plusVieux === undefined) break;
    messages.delete(plusVieux);
  }
  if (neuf === avant || !lusParLeMenu.has(requestId)) return false;
  lusParLeMenu.delete(requestId);
  return true;
}
export const messageNote = (requestId: string): string => messages.get(requestId) ?? '';
export function oublierLesMessages(): void {
  messages.clear();
  lusParLeMenu.clear();
}

export type Piece = { text: string; code?: true; coupee: boolean };

/** Une pièce bornée à `LIMITE` : coupée à la dernière fin de ligne (ou espace) des 500 derniers caractères, jamais au milieu d'une paire. */
export function borner(brut: string): { text: string; coupee: boolean } {
  if (brut.length <= LIMITE) return { text: brut, coupee: false };
  let fin = LIMITE;
  const code = brut.charCodeAt(fin - 1);
  if (code >= 0xd800 && code <= 0xdbff) fin--; // une moitié de paire ne part pas seule
  const tete = brut.slice(0, fin);
  const ligne = tete.lastIndexOf('\n');
  const espace = tete.lastIndexOf(' ');
  const coupe = ligne >= fin - 500 ? ligne : espace >= fin - 500 ? espace : fin;
  return { text: tete.slice(0, coupe).trimEnd() || tete, coupee: true };
}

/** La pièce du menu : la sélection, sinon le code sous le pointeur, sinon le message cliqué ; rien : `null`. */
export function pieceDu(props: {
  selection?: { text?: unknown } | undefined;
  code?: { text?: unknown } | undefined;
  row?: { requestId?: unknown } | undefined;
}): Piece | null {
  const sel = typeof props.selection?.text === 'string' ? props.selection.text : '';
  if (sel.trim()) return { ...borner(sel) };
  const code = typeof props.code?.text === 'string' ? props.code.text : '';
  if (code.trim()) return { ...borner(code), code: true };
  const id = typeof props.row?.requestId === 'string' ? props.row.requestId : '';
  // lu (même encore vide : le menu sans ligne est gardé aussi) — son texte qui change invalidera cette réponse
  if (id) lusParLeMenu.add(id);
  const msg = id ? messageNote(id) : '';
  if (msg.trim()) return { ...borner(msg) };
  return null;
}

/** Le titre d'un Feed neuf : la première ligne non vide, espaces resserrés, coupée au dernier mot avant `TITRE_MAX`. */
export function titreDuFeedNeuf(text: string): string {
  const ligne = (text.split('\n').find((l) => l.trim()) ?? '').replace(/\s+/g, ' ').trim();
  if (ligne.length <= TITRE_MAX) return ligne;
  const tete = ligne.slice(0, TITRE_MAX - 1);
  const mot = tete.lastIndexOf(' ');
  return (mot > TITRE_MAX / 2 ? tete.slice(0, mot) : tete).trimEnd() + '…';
}

type Resultat = { isError?: boolean; content?: { type?: string; text?: string }[] } | null | undefined;

/** Le texte d'une réponse d'outil (ses blocs texte, mis bout à bout). */
function texteDe(r: Resultat): string {
  if (!r || !Array.isArray(r.content)) return '';
  return r.content
    .filter((c) => c && c.type === 'text' && typeof c.text === 'string')
    .map((c) => String(c.text))
    .join('\n');
}

/**
 * L'id du Feed neuf, lu dans « ✓ feedback queued: mcp-… » (mode pont, `mcp/src/bridge.js`, `create`) ou « ✓ feedback
 * created: mcp-… » (mode dossier, `mcp/src/folder.js`) ; sinon ''.
 */
export function idDuFeedNeuf(r: unknown): string {
  return /feedback (?:queued|created): (mcp-[0-9A-Za-z-]+)/.exec(texteDe(r as Resultat))?.[1] ?? '';
}

/** Un refus du serveur, court : sa première ligne, sans « Error: », au plus 160 caractères. */
export function raisonCourte(r: unknown): string {
  const t = (texteDe(r as Resultat).split('\n')[0] ?? '').replace(/^Error:\s*/, '').trim();
  return t.length > 160 ? t.slice(0, 159).trimEnd() + '…' : t;
}

/**
 * L'APPEL, dans `onPress` : les serveurs l'un après l'autre (le plugin, puis celui ajouté à la main) ; un serveur absent, ou
 * que l'extension n'a jamais joint, cède au suivant. Rend la réponse de celui qui a répondu (un refus compris), ou `null`
 * quand aucun ne l'a fait — l'extension n'est pas reliée. (Une DÉCLARATION de fonction : `$` ne se suit pas dans une flèche.)
 */
export async function appeler(
  $: EngineInterface,
  outil: string,
  args: Record<string, unknown>,
): Promise<Resultat | null> {
  for (const nom of SERVEURS) {
    let r: Resultat;
    try {
      r = (await $.mcp.call(nom, outil, args)) as Resultat;
    } catch {
      continue; // ce serveur n'est pas là
    }
    if (r && r.isError === true && PAS_RACCORDE.test(texteDe(r))) continue;
    return r ?? {};
  }
  return null;
}

/** « Envoyer à Feedzy » : la pièce part en commentaire sur le Feed lié. */
export async function envoyerAuFeedLie(
  $: EngineInterface,
  id: string,
  piece: Piece,
  langue: string,
): Promise<void> {
  const m = motsDuMenu(langue);
  const r = await appeler($, 'feedzy_comment', {
    id,
    text: m.depuis,
    refs: [{ text: piece.text, ...(piece.code ? { code: true } : {}) }],
  });
  $.ui.toast(direLeResultat(r, m.envoye, piece, langue));
}

/** « Dans un nouveau Feed » : un Feed neuf, lié à la conversation, la pièce en #1 ; son id devient le Feed lié connu. */
export async function envoyerDansUnNouveauFeed(
  $: EngineInterface,
  piece: Piece,
  langue: string,
): Promise<void> {
  const m = motsDuMenu(langue);
  const title = titreDuFeedNeuf(piece.text);
  const r = await appeler($, 'feedzy_create_feedback', {
    text: m.depuis,
    ...(title ? { title } : {}),
    refs: [{ text: piece.text, ...(piece.code ? { code: true } : {}) }],
  });
  const id = r && r.isError !== true ? idDuFeedNeuf(r) : '';
  if (id) {
    retenirFeedNeuf(id, title);
    // le menu garde sa dernière réponse tant que rien ne l'invalide : la ligne « Envoyer à Feedzy » paraît au prochain clic
    $.ui.invalidate('ui.render');
  }
  $.ui.toast(direLeResultat(r, m.cree, piece, langue));
}

function direLeResultat(r: Resultat | null, ok: string, piece: Piece, langue: string): string {
  const m = motsDuMenu(langue);
  if (!r) return m.pasRelie;
  if (r.isError === true) return m.refus.replace('{raison}', raisonCourte(r) || '?');
  return ok + (piece.coupee ? m.coupe.replace('{n}', nombre(LIMITE, langue)) : '');
}

/** Les crochets : la mémoire des messages (bureau), puis le menu. */
export function envoyerDepuisLeMenu(on: On): void {
  // LA MÉMOIRE : chaque message dessiné sur le bureau note son texte, puis passe (`next(e)` : le dessin ne change pas).
  // `plugin: '*'` : un `e` sans `plugin` (un message n'est à aucun plugin) n'est entendu qu'ainsi (`bandeau.ts`, AbovePromptList).
  try {
    on('ui.render', { component: 'UserMessage', surface: 'desktop', plugin: '*' }, ($, e, next) => {
      if (noterMessage(e.requestId, e.props.text)) $.ui.invalidate('ui.render'); // le menu qui l'a lu se redessine
      return next(e);
    }).catch(($, e, next) => next(e));
    on('ui.render', { component: 'AssistantMessage', surface: 'desktop', plugin: '*' }, ($, e, next) => {
      if (noterMessage(e.requestId, e.props.text)) $.ui.invalidate('ui.render'); // le menu qui l'a lu se redessine
      return next(e);
    }).catch(($, e, next) => next(e));
  } catch {
    // un Claude Code d'avant qui ne les connaît pas : pas de message cliqué, la sélection et le code restent
  }

  // LE MENU (le bureau seul) : rapide, sans appel ; `.catch` : une erreur laisse le menu de l'app tel quel.
  try {
    on('ui.render', { component: 'ContextMenu' }, ($, e, next) => {
      const piece = pieceDu(e.props);
      if (!piece) return next(e);
      const langue = langueDuBandeau();
      const m = motsDuMenu(langue);
      const { Box, Button, Text } = $.ui.resolve(e);
      const lie = feedLie();
      const idLie = lie && lie.id ? lie.id : '';
      const titre = lie && lie.titre ? lie.titre : '';
      const el = h(
        Box,
        { flexDirection: 'column' },
        idLie
          ? h(
              Button,
              { key: 'feedzy-envoyer', onPress: () => envoyerAuFeedLie($, idLie, piece, langue) },
              m.envoyer,
              ' ',
              h(Text, { dimColor: true }, titre ? m.dans.replace('{titre}', titre) : m.dansLeLie),
            )
          : null,
        h(
          Button,
          { key: 'feedzy-nouveau', onPress: () => envoyerDansUnNouveauFeed($, piece, langue) },
          m.nouveau,
          ' ',
          h(Text, { dimColor: true }, m.lie),
        ),
      );
      // `h` rend un RenderNode (ou rien) : jamais un texte nu
      return el !== null && typeof el === 'object' ? el : next(e);
    }).catch(($, e, next) => next(e));
  } catch {
    // un Claude Code d'avant qui ne connaît pas `ContextMenu` : pas de clic droit, le reste du plugin vit
  }
}
