// LE BANDEAU DU MOD (E4, t-eco-e4, 20/10/2026) — ta décision du 19/10 (lot l-ecosysteme ⑤) : au-dessus de ta saisie dans
// Claude Code, « Mes espaces », « Cette conversation » (son fil dans le tableau de bord, E3) et « 3 à toi », à côté du
// quota déjà là ; un clic ouvre claude.ai.
//
// D'où il sait : le résumé de tes artifacts que Claude Code dépose (`~/.feedzy/espaces.json`, la recette `mes-espaces` ;
// `FEEDZY_ESPACES_FILE` le remplace — la règle du serveur MCP, `mcp/src/espaces.js`). L'espace de CETTE conversation est
// celui dont les `depots` nomment son dossier (`chemins.dossierDeLaSession`) — la règle de l'extension
// (`espaces-artifacts.espaceDuDossier`). Relu au démarrage, puis toutes les minutes : la recette le réécrit après chaque
// compte rendu.
//  · « Mes espaces » : l'accueil (son nom et son adresse, ceux du résumé) ;
//  · « Cette conversation » : l'espace ouvert sur le fil de cette conversation (`#conv:<id>`, modèle d'espace v12.1) ;
//  · « N à toi » : ce qui t'attend dans CET espace — dans tous, si la conversation n'en sert aucun ; rien à 0.
// « N à toi » se dit AUSSI dans la ligne sous ta saisie, après le quota (`ligne.ts`) : là où le bandeau ne se dessine
// pas, il reste ça.
//
// ⚠️ VS CODE LE DESSINE DEPUIS CLAUDE CODE 2.1.304 (la 2.1.301 n'y attachait aucune surface : « no `ui.render` names
// `vscode` today ») ; mesuré chez l'utilisateur le 20/10, qui a cliqué « This conversation ». Pour une version d'avant,
// la commande `/feedzy-espace` dit les mêmes liens, cliquables, dans la conversation.
//
// Rien ne quitte la machine : le mod lit un fichier local, n'appelle aucun réseau. Une adresse n'est gardée que si c'est
// celle d'un ARTIFACT de claude.ai : un fichier piégé ne fait cliquer nulle part ailleurs.
import type { EngineInterface, On } from 'claude-code';
import { langueDe } from './agents.ts';
import { dossierDeLaSession, dossierPersonnel, joindre } from './chemins.ts';
import { poserAToi } from './ligne.ts';

const RELIRE_MS = 60_000;
const ARTIFACT =
  /^https:\/\/claude\.ai\/(?:artifact\/[A-Za-z0-9]{10,64}|code\/artifact\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
const ID_SUR = /^[A-Za-z0-9-]{8,80}$/;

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
export type Bandeau = { accueil: Lien | null; conversation: Lien | null; aToi: Lien | null };

let bandeau: Bandeau | null = null;
let lu = '';
let minuteur: { cancel: () => void } | null = null;

/** Le résumé : `FEEDZY_ESPACES_FILE` s'il est posé, sinon `<dossier personnel>/.feedzy/espaces.json`. */
async function cheminDe($: EngineInterface): Promise<string | null> {
  const force = await $.env.get('FEEDZY_ESPACES_FILE');
  if (force) return force;
  const racine = await dossierPersonnel($);
  return racine ? joindre(racine, '.feedzy', 'espaces.json') : null;
}

const urlSure = (v: unknown): string => (typeof v === 'string' && ARTIFACT.test(v.trim()) ? v.trim() : '');
const nombre = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
const texte = (v: unknown, n: number): string =>
  typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '';

/**
 * LE BANDEAU d'une conversation, depuis le résumé — totale : `null` quand il n'y a rien à montrer (pas de résumé, ni
 * accueil ni espace lisibles). Exportée pour le test qui la confronte à la règle de l'extension.
 */
export function bandeauDe(
  brut: unknown,
  dossier: string | null,
  conversation: string,
  langue: string,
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
      aToi: nombre(e.aToi),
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
  const n = sien ? sien.aToi : espaces.reduce((s, e) => s + e.aToi, 0);
  const lienAToi = sien ? sien.url : accueil ? accueil.url : '';
  const aToi = n > 0 && lienAToi ? { libelle: mots.aToi.replace('{n}', String(n)), url: lienAToi } : null;
  if (!accueil && !conv && !aToi) return null;
  return { accueil, conversation: conv, aToi };
}

/** Relit le résumé ; si le bandeau change, le redessine et redit la ligne. */
async function relire($: EngineInterface): Promise<void> {
  try {
    const chemin = await cheminDe($);
    let brut = '';
    try {
      brut = chemin ? String(await $.fs.read(chemin)) : '';
    } catch {
      brut = '';
    }
    const dossier = await dossierDeLaSession($);
    const conversation = await $.session.id();
    const langue = await langueDe($);
    const cle = brut + '|' + dossier + '|' + conversation + '|' + langue;
    if (cle === lu) return;
    let json: unknown = null;
    try {
      json = brut ? JSON.parse(brut) : null;
    } catch {
      return; // à moitié écrit : le bandeau d'avant reste, et la clé n'est pas retenue
    }
    lu = cle;
    bandeau = bandeauDe(json, dossier, conversation, langue);
    poserAToi($, bandeau && bandeau.aToi ? bandeau.aToi.libelle : null);
    $.ui.invalidate('ui.render');
  } catch {
    // ignore : le bandeau est un à-côté ; la relecture suivante, une minute plus tard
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
  lu = '';
  try {
    await $.command.register({
      name: 'feedzy-espace',
      description: 'Feedzy.ai : les liens de ton espace — Mes espaces, cette conversation, ce qui t’attend',
    });
  } catch {
    // ignore : sans la commande, le bandeau et la ligne restent
  }
  await relire($);
  minuteur = $.clock.every(RELIRE_MS, () => {
    void relire($);
  });
}

/** Le dessin au-dessus de la saisie, et la commande. */
export function suivreLeBandeau(on: On): void {
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey || !bandeau) return next(e);
    const liens = [bandeau.accueil, bandeau.conversation, bandeau.aToi].filter((l): l is Lien => !!l);
    if (!liens.length) return next(e);
    const { Box, Link, Text } = $.ui.resolve(e);
    const enfants: unknown[] = [];
    liens.forEach((l, i) => {
      if (i) enfants.push(h(Text, { key: 'sep-' + i, dimColor: true }, ' · '));
      enfants.push(h(Link, { key: 'lien-' + i, href: l.url, label: l.libelle }));
    });
    return h(Box, { key: 'feedzy-bandeau' }, h(Text, { dimColor: true }, 'Feedzy.ai  '), ...enfants);
  });

  // (le nom écrit EN TOUTES LETTRES, ici et à l'enregistrement : c'est ainsi que le moteur sait qu'elle se répond à elle-même)
  on('command.run', { command: 'feedzy-espace' }, async ($) => {
    await relire($);
    return { text: texteDuBandeau(bandeau) };
  });
}
