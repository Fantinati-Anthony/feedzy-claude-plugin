// LA BANDE « L'ÉTAT EN COULEUR » (lot « La bande de Claude Code », 23/11/2026) — ses choix dans l'artifact du lot
// (`choix/barres` = une, `choix/blocs` = etat) : au-dessus de ta saisie, UN bandeau par sujet (Ce Feed, À toi, Claude,
// Machine, Pilote), teinté de la couleur de son PIRE état (vert ça va, bleu en cours, ambre attention, rouge alerte),
// triés du pire au meilleur ; la tête du bandeau = le picto du sujet et son nom (petit, teinté) ; chaque info avec SON
// picto, la valeur en gras et en couleur d'état, le mot court atténué ; deux infos par rangée quand la place le permet ;
// en volet étroit, les infos passent sous la tête. La ligne d'état du plugin se TAIT (plus de `$.ui.status`).
//
// Ce module est le MODÈLE et le DESSIN, sans lecture : `bandeau.ts` lit le monde (le résumé de tes espaces, la session,
// le fil, les sous-agents, `bande.json`) et lui passe des `Sources`. Tout est exporté pour `tests/bande.test.ts`.
//
// Les règles qu'on ne contourne pas :
//  · UNE INFO QU'ON NE SAIT PAS LIRE NE S'AFFICHE PAS — jamais « 0 », « ? » ni une valeur inventée : chaque info a son
//    constructeur, qui rend `null` faute de source lisible ; un bloc sans info lisible DISPARAÎT ;
//  · LE LISERÉ, LE DÉFAUT (23/11 matin, « la bande fidèle ») : le `.d.ts` du moteur (2.1.330, `BoxProps` l.1281) n'a
//    AUCUNE bordure d'un seul côté ; le liseré est donc une `Box` d'une case de large PEINTE (`width: 1` +
//    `backgroundColor` = la couleur du pire état), étirée sur la hauteur du bandeau (`alignItems: 'stretch'` du parent),
//    SANS cadre, comme la maquette (`.bd` : `border-left` seul). Deux variantes derrière `forme` dans `bande.json` :
//    `'tuile'` (le cadre complet teinté, l'ancien défaut ; il coupait presque tout, en comptant deux rangées de cadre par
//    sujet) et `'glyphe'` (un `▎` coloré par rangée, si une Box peinte ne se voyait pas) ;
//  · LES PICTOS DESSINÉS (`Svg`, ceux de la maquette) là où la surface a `Svg` (VS Code, le bureau, le téléphone) ; au
//    terminal (`e.surface === 'terminal'` : `bandeau.ts` lui retire `Svg`), les caractères ; `pictos: 'car'` force les
//    caractères partout ;
//  · LE PLAFOND : la bande ne prend jamais plus de `min(maxRows, PLAFOND)` rangées ; au-delà, les infos les MOINS graves
//    partent d'abord, et la bande dit « + n » en atténué ;
//  · SEPT LANGUES : aucun mot en dur hors de `MOTS_BANDE` (l'anglais pour une langue inconnue).
import type {
  BoxProps,
  ElementConstructor,
  LinkProps,
  MarkdownProps,
  ProgressProps,
  RasterProps,
  RenderNode,
  SvgProps,
  TextProps,
} from 'claude-code';
import { nomDuModele } from './agents';
import { MOTS as MOTS_QUOTA, pourcent } from './ligne-quota';
import { LOGO_FEEDZY_SVG, LOGO_PX } from './logo-feedzy';

export const BLOCS = ['feed', 'toi', 'claude', 'machine', 'pilote'] as const;
export type BlocId = (typeof BLOCS)[number];
export type Etat = 'neutre' | 'lien' | 'ok' | 'cours' | 'att' | 'rouge';
/** Le rang d'un état (la maquette, `RANG`) : le pire d'un bloc décide de sa couleur et de sa place. */
export const RANG: Readonly<Record<Etat, number>> = { neutre: 0, lien: 0, ok: 1, cours: 2, att: 3, rouge: 4 };

export type Info = {
  id: string;
  picto: string;
  valeur: string;
  mot: string;
  /** Le mot COURT du format réduit (`MOTS_COURTS`, posé par `lignesDe`) : un mot naturel, jamais une coupe. */
  court?: string;
  etat: Etat;
  lien?: string;
  pct?: number;
  /** Une mesure trop vieille (Machine, plus de 2 min) : la valeur s'atténue, l'état reste neutre. */
  estompe?: boolean;
};
export type Bloc = { id: BlocId; picto: string; nom: string; infos: Info[] };

/** Seuils d'état d'un pourcentage qui se remplit (quota, contexte) — plan §4 : ok < 70, ambre 70-89, rouge ≥ 90. */
export const SEUIL_ATT = 70;
export const SEUIL_ROUGE = 90;
/** Le plus de rangées que la bande prend, même quand le moteur en offre plus. */
export const PLAFOND = 12;
/** Les largeurs (en cases) : la tête en ligne, une info. */
export const TETE = 14;
export const CASE_INFO = 24;

/** Les pictos : un caractère (le défaut) et un dessin Svg (grille 16, trait 1,5 — ceux de la maquette). */
export const PICTOS: Readonly<Record<string, { c: string; s: string }>> = {
  'b-feed': { c: '▤', s: '<path d="M3.75 1.75h5.5l3 3v9.5h-8.5z"/><path d="M9.25 1.75v3h3"/>' },
  'b-toi': { c: '⚑', s: '<path d="M3.5 14.25V2"/><path d="M3.5 2.75h8.25l-1.75 3 1.75 3H3.5"/>' },
  'b-claude': { c: '✻', s: '<path d="M8 2v12M2.8 5l10.4 6M13.2 5 2.8 11"/>' },
  'b-machine': {
    c: '▣',
    s: '<rect x="1.75" y="2.5" width="12.5" height="8.5" rx="1.25"/><path d="M5.5 14h5M8 11v3"/>',
  },
  'b-pilote': { c: '➤', s: '<path d="M14 2 2 7.25l5 1.5 1.5 5z"/>' },
  'titre': { c: '≡', s: '<path d="M2.5 4h11M2.5 8h11M2.5 12h7"/>' },
  'etape': { c: '▸', s: '<path d="M5 2.5 11.5 8 5 13.5z"/>' },
  'eta': { c: '◔', s: '<circle cx="8" cy="8" r="6"/><path d="M8 4.5V8l2.5 1.5"/>' },
  'conseil': {
    c: '✧',
    s: '<path d="M8 1.75v2M8 12.25v2M1.75 8h2M12.25 8h2M4 4l1.2 1.2M10.8 10.8 12 12M12 4l-1.2 1.2M5.2 10.8 4 12"/>',
  },
  'pont': { c: '⇄', s: '<path d="M2 5.5h10.5M10 3l2.5 2.5L10 8M14 10.5H3.5M6 8l-2.5 2.5L6 13"/>' },
  'suivante': { c: '»', s: '<path d="M3 3.5 7.5 8 3 12.5M8.5 3.5 13 8l-4.5 4.5"/>' },
  'file': { c: '☰', s: '<path d="M2.5 3.5h11M2.5 8h11M2.5 12.5h11"/>' },
  // le lien Réglages de la forme `deux` : un engrenage à huit dents, un trou carré (jamais de rond)
  'reglages': {
    c: '⚙',
    s: '<path d="M12.51 7.1L14.56 7.28L14.56 8.72L12.51 8.9L11.82 10.56L13.15 12.13L12.13 13.15L10.56 11.82L8.9 12.51L8.72 14.56L7.28 14.56L7.1 12.51L5.44 11.82L3.87 13.15L2.85 12.13L4.18 10.56L3.49 8.9L1.44 8.72L1.44 7.28L3.49 7.1L4.18 5.44L2.85 3.87L3.87 2.85L5.44 4.18L7.1 3.49L7.28 1.44L8.72 1.44L8.9 3.49L10.56 4.18L12.13 2.85L13.15 3.87L11.82 5.44z"/><path d="M6.5 6.5h3v3h-3z"/>',
  },
  // le lien « Ouvrir dans Feedzy » de la forme `deux` AU TERMINAL : le texte `[+]` (le tracé : le logo au trait). Ailleurs, le VRAI
  // logo (`logo-feedzy.ts`) collé au mot « Feedzy », qui est le lien : un `Svg` ne va ni dans un `Link` ni dans un `Button`.
  'ouvrir': {
    c: '[+]',
    s: '<path d="M6.1 3H4.5C3.1 3 2 4.1 2 5.5v5C2 11.9 3.1 13 4.5 13H6.1M9.9 3h1.6C12.9 3 14 4.1 14 5.5v5c0 1.4-1.1 2.5-2.5 2.5H9.9"/><path d="M4.4 8h.9M10.7 8h.9"/><path d="M8 6.3Q8.2 7.8 9.7 8Q8.2 8.2 8 9.7Q7.8 8.2 6.3 8Q7.8 7.8 8 6.3Z"/>',
  },
  'agents': {
    c: '⚙',
    s: '<rect x="2.25" y="4.75" width="11.5" height="8.5" rx="1.5"/><path d="M8 4.75V2.25M5.75 8.5v.01M10.25 8.5v.01M6 11h4"/>',
  },
  'atoi': {
    c: '✉',
    s: '<path d="M2 9.5 4 3.25h8L14 9.5v4H2z"/><path d="M2 9.5h3.5l1 1.5h3l1-1.5H14"/>',
  },
  'trancher': { c: '⑂', s: '<path d="M8 14V8.5M8 8.5C8 6 4 6 4 2.5M8 8.5C8 6 12 6 12 2.5"/>' },
  'semaine': {
    c: '▥',
    s: '<rect x="2.25" y="3.25" width="11.5" height="10.5" rx="1.5"/><path d="M2.25 7h11.5M5.5 1.75v3M10.5 1.75v3"/>',
  },
  'contexte': { c: '◧', s: '<rect x="1.75" y="4.5" width="12.5" height="7" rx="1.5"/><path d="M4.5 8h4"/>' },
  'modele': { c: '✦', s: '<path d="M8 1.75 9.6 6.4l4.65 1.6-4.65 1.6L8 14.25 6.4 9.6 1.75 8l4.65-1.6z"/>' },
  // Machine (É4, `bande-machine.ts`) : processeur, mémoire, CI de la maquette ; carte graphique et mémoire vidéo ajoutées.
  'cpu': {
    c: '▩',
    s: '<rect x="4.25" y="4.25" width="7.5" height="7.5" rx="1"/><path d="M6.5 1.75v2.5M9.5 1.75v2.5M6.5 11.75v2.5M9.5 11.75v2.5M1.75 6.5h2.5M1.75 9.5h2.5M11.75 6.5h2.5M11.75 9.5h2.5"/>',
  },
  'ram': {
    c: '▬',
    s: '<rect x="1.75" y="4.25" width="12.5" height="6.5" rx="1"/><path d="M4.5 10.75v3M8 10.75v3M11.5 10.75v3M4.5 7.5h2M9.5 7.5h2"/>',
  },
  'gpu': {
    c: '▦',
    s: '<rect x="1.75" y="3.75" width="12.5" height="7.5" rx="1"/><rect x="8" y="5.75" width="4" height="3.5" rx=".75"/><path d="M3.75 11.25v2M6.25 11.25v2"/>',
  },
  'vram': {
    c: '▭',
    s: '<rect x="2.75" y="2.25" width="10.5" height="11.5" rx="1"/><path d="M5.5 5h5M5.5 8h5M5.5 11h3"/>',
  },
  // la forme `deux` : le lien du Feed (une chaîne)
  'lien': {
    c: '↗',
    s: '<path d="M6.5 9.5 9.5 6.5M7.25 4.5l1-1a2.6 2.6 0 0 1 3.7 3.7l-1 1M8.75 11.5l-1 1a2.6 2.6 0 0 1-3.7-3.7l1-1"/>',
  },
  'ci': { c: '✓', s: '<path d="M2.5 4.5 4 6l2.75-3M2.5 11 4 12.5l2.75-3M9.25 4.75h4M9.25 11.25h4"/>' },
};

type MotsCatalogue = Record<(typeof CLES_MOTS_CAT)[number], string>;
/** Les clés des mots du catalogue. */
export const CLES_MOTS_CAT = [
  'titre',
  'exemple',
  'texte',
  'gras',
  'attenue',
  'etat',
  'quatre',
  'italique',
  'souligne',
  'barre',
  'inverse',
  'petit',
  'grand',
  'chasse',
  'chiffres',
  'fond',
  'miniBloc',
  'barreSvg',
  'jauge',
  'courbe',
  'chaleur',
  'tableau',
  'liste',
  'ok',
  'cours',
  'att',
  'rouge',
  'cpu',
  'ram',
] as const;

type Mots = {
  blocs: Record<BlocId, string>;
  trancher: string;
  semaine: string;
  contexte: string;
  agent: string;
  agents: string;
  etape: string;
  restant: string;
  conseille: string;
  suivante: string;
  file: string;
  pont: string;
  /** Le lien de la forme `deux` vers les Réglages de la bande (`LIEN_REGLAGES`). */
  reglages: string;
  /** Le lien de la forme `deux` qui ouvre la conversation dans Feedzy (`lienDeLaConversation`). */
  ouvrir: string;
  joignable: string;
  injoignable: string;
  plus: string;
  jours: readonly [string, string, string, string, string, string, string];
  /** L'heure de reprise : `{h}` l'heure, `{mm}` les minutes ; `heureRonde` quand les minutes sont 00. */
  heure: string;
  heureRonde: string;
  /** Les mots du catalogue (`forme: 'catalogue'`) : les noms courts des rangées, dans la langue. */
  cat: MotsCatalogue;
};

/** Les mots de la bande, sept langues ; « à toi » vient de `MOTS_BANDEAU` (le mot du panneau, confronté à la racine). */
export const MOTS_BANDE: Readonly<Record<string, Mots>> = {
  fr: {
    blocs: { feed: 'Ce Feed', toi: 'À toi', claude: 'Claude', machine: 'Machine', pilote: 'Pilote' },
    trancher: 'à trancher',
    semaine: 'semaine',
    contexte: 'contexte',
    agent: 'agent',
    agents: 'agents',
    etape: 'étape',
    restant: 'restant',
    conseille: 'conseillé',
    suivante: 'suivante',
    file: 'à lancer',
    pont: 'pont',
    reglages: 'Réglages',
    ouvrir: 'Ouvrir dans Feedzy',
    joignable: 'joignable',
    injoignable: 'injoignable',
    plus: '+ {n}',
    jours: ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'],
    heure: '{h} h {mm}',
    heureRonde: '{h} h',
    cat: {
      titre: 'catalogue',
      exemple: 'exemple',
      texte: 'texte',
      gras: 'gras',
      attenue: 'atténué',
      etat: "couleur d'état",
      quatre: 'quatre états',
      italique: 'italique',
      souligne: 'souligné',
      barre: 'barré',
      inverse: 'inversé',
      petit: 'petit',
      grand: 'grand',
      chasse: 'chasse fixe',
      chiffres: 'chiffres fixes',
      fond: 'fond teinté',
      miniBloc: 'mini bloc',
      barreSvg: 'barre',
      jauge: 'jauge',
      courbe: 'courbe',
      chaleur: 'chaleur',
      tableau: 'tableau',
      liste: 'liste',
      ok: 'ça va',
      cours: 'en cours',
      att: 'attention',
      rouge: 'alerte',
      cpu: 'processeur',
      ram: 'mémoire',
    },
  },
  en: {
    blocs: { feed: 'This Feed', toi: 'For you', claude: 'Claude', machine: 'Machine', pilote: 'Pilot' },
    trancher: 'to decide',
    semaine: 'week',
    contexte: 'context',
    agent: 'agent',
    agents: 'agents',
    etape: 'step',
    restant: 'left',
    conseille: 'advised',
    suivante: 'next',
    file: 'to launch',
    pont: 'bridge',
    reglages: 'Settings',
    ouvrir: 'Open in Feedzy',
    joignable: 'reachable',
    injoignable: 'unreachable',
    plus: '+ {n}',
    jours: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    heure: '{h}:{mm}',
    heureRonde: '{h}:00',
    cat: {
      titre: 'catalogue',
      exemple: 'example',
      texte: 'text',
      gras: 'bold',
      attenue: 'dim',
      etat: 'state color',
      quatre: 'four states',
      italique: 'italic',
      souligne: 'underline',
      barre: 'strikethrough',
      inverse: 'inverse',
      petit: 'small',
      grand: 'large',
      chasse: 'monospace',
      chiffres: 'tabular digits',
      fond: 'tinted background',
      miniBloc: 'mini block',
      barreSvg: 'bar',
      jauge: 'gauge',
      courbe: 'curve',
      chaleur: 'heat',
      tableau: 'table',
      liste: 'list',
      ok: 'fine',
      cours: 'in progress',
      att: 'warning',
      rouge: 'alert',
      cpu: 'processor',
      ram: 'memory',
    },
  },
  es: {
    blocs: { feed: 'Este Feed', toi: 'Para ti', claude: 'Claude', machine: 'Máquina', pilote: 'Piloto' },
    trancher: 'por decidir',
    semaine: 'semana',
    contexte: 'contexto',
    agent: 'agente',
    agents: 'agentes',
    etape: 'paso',
    restant: 'restante',
    conseille: 'aconsejado',
    suivante: 'siguiente',
    file: 'por lanzar',
    pont: 'puente',
    reglages: 'Ajustes',
    ouvrir: 'Abrir en Feedzy',
    joignable: 'accesible',
    injoignable: 'inaccesible',
    plus: '+ {n}',
    jours: ['dom.', 'lun.', 'mar.', 'mié.', 'jue.', 'vie.', 'sáb.'],
    heure: '{h}:{mm}',
    heureRonde: '{h}:00',
    cat: {
      titre: 'catálogo',
      exemple: 'ejemplo',
      texte: 'texto',
      gras: 'negrita',
      attenue: 'atenuado',
      etat: 'color de estado',
      quatre: 'cuatro estados',
      italique: 'cursiva',
      souligne: 'subrayado',
      barre: 'tachado',
      inverse: 'invertido',
      petit: 'pequeño',
      grand: 'grande',
      chasse: 'monoespaciado',
      chiffres: 'cifras fijas',
      fond: 'fondo teñido',
      miniBloc: 'mini bloque',
      barreSvg: 'barra',
      jauge: 'indicador',
      courbe: 'curva',
      chaleur: 'calor',
      tableau: 'tabla',
      liste: 'lista',
      ok: 'bien',
      cours: 'en curso',
      att: 'atención',
      rouge: 'alerta',
      cpu: 'procesador',
      ram: 'memoria',
    },
  },
  de: {
    blocs: { feed: 'Dieser Feed', toi: 'Für dich', claude: 'Claude', machine: 'Rechner', pilote: 'Pilot' },
    trancher: 'zu entscheiden',
    semaine: 'Woche',
    contexte: 'Kontext',
    agent: 'Agent',
    agents: 'Agenten',
    etape: 'Schritt',
    restant: 'übrig',
    conseille: 'empfohlen',
    suivante: 'nächste',
    file: 'zu starten',
    pont: 'Brücke',
    reglages: 'Einstellungen',
    ouvrir: 'In Feedzy öffnen',
    joignable: 'erreichbar',
    injoignable: 'nicht erreichbar',
    plus: '+ {n}',
    jours: ['So.', 'Mo.', 'Di.', 'Mi.', 'Do.', 'Fr.', 'Sa.'],
    heure: '{h}:{mm} Uhr',
    heureRonde: '{h} Uhr',
    cat: {
      titre: 'Katalog',
      exemple: 'Beispiel',
      texte: 'Text',
      gras: 'fett',
      attenue: 'gedimmt',
      etat: 'Zustandsfarbe',
      quatre: 'vier Zustände',
      italique: 'kursiv',
      souligne: 'unterstrichen',
      barre: 'durchgestrichen',
      inverse: 'invertiert',
      petit: 'klein',
      grand: 'groß',
      chasse: 'Festbreite',
      chiffres: 'feste Ziffern',
      fond: 'getönter Hintergrund',
      miniBloc: 'Mini-Block',
      barreSvg: 'Balken',
      jauge: 'Anzeige',
      courbe: 'Kurve',
      chaleur: 'Hitze',
      tableau: 'Tabelle',
      liste: 'Liste',
      ok: 'läuft',
      cours: 'in Arbeit',
      att: 'Achtung',
      rouge: 'Alarm',
      cpu: 'Prozessor',
      ram: 'Arbeitsspeicher',
    },
  },
  it: {
    blocs: { feed: 'Questo Feed', toi: 'Per te', claude: 'Claude', machine: 'Macchina', pilote: 'Pilota' },
    trancher: 'da decidere',
    semaine: 'settimana',
    contexte: 'contesto',
    agent: 'agente',
    agents: 'agenti',
    etape: 'passo',
    restant: 'rimasto',
    conseille: 'consigliato',
    suivante: 'prossima',
    file: 'da avviare',
    pont: 'ponte',
    reglages: 'Impostazioni',
    ouvrir: 'Apri in Feedzy',
    joignable: 'raggiungibile',
    injoignable: 'irraggiungibile',
    plus: '+ {n}',
    jours: ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'],
    heure: '{h}:{mm}',
    heureRonde: '{h}:00',
    cat: {
      titre: 'catalogo',
      exemple: 'esempio',
      texte: 'testo',
      gras: 'grassetto',
      attenue: 'attenuato',
      etat: 'colore di stato',
      quatre: 'quattro stati',
      italique: 'corsivo',
      souligne: 'sottolineato',
      barre: 'barrato',
      inverse: 'invertito',
      petit: 'piccolo',
      grand: 'grande',
      chasse: 'monospazio',
      chiffres: 'cifre fisse',
      fond: 'sfondo colorato',
      miniBloc: 'mini blocco',
      barreSvg: 'barra',
      jauge: 'indicatore',
      courbe: 'curva',
      chaleur: 'calore',
      tableau: 'tabella',
      liste: 'elenco',
      ok: 'tutto bene',
      cours: 'in corso',
      att: 'attenzione',
      rouge: 'allarme',
      cpu: 'processore',
      ram: 'memoria',
    },
  },
  pt: {
    blocs: { feed: 'Este Feed', toi: 'Para ti', claude: 'Claude', machine: 'Máquina', pilote: 'Piloto' },
    trancher: 'por decidir',
    semaine: 'semana',
    contexte: 'contexto',
    agent: 'agente',
    agents: 'agentes',
    etape: 'passo',
    restant: 'restante',
    conseille: 'aconselhado',
    suivante: 'seguinte',
    file: 'por lançar',
    pont: 'ponte',
    reglages: 'Definições',
    ouvrir: 'Abrir no Feedzy',
    joignable: 'alcançável',
    injoignable: 'inacessível',
    plus: '+ {n}',
    jours: ['dom.', 'seg.', 'ter.', 'qua.', 'qui.', 'sex.', 'sáb.'],
    heure: '{h}h{mm}',
    heureRonde: '{h}h',
    cat: {
      titre: 'catálogo',
      exemple: 'exemplo',
      texte: 'texto',
      gras: 'negrito',
      attenue: 'esmaecido',
      etat: 'cor de estado',
      quatre: 'quatro estados',
      italique: 'itálico',
      souligne: 'sublinhado',
      barre: 'riscado',
      inverse: 'invertido',
      petit: 'pequeno',
      grand: 'grande',
      chasse: 'monoespaçado',
      chiffres: 'dígitos fixos',
      fond: 'fundo colorido',
      miniBloc: 'mini bloco',
      barreSvg: 'barra',
      jauge: 'indicador',
      courbe: 'curva',
      chaleur: 'calor',
      tableau: 'tabela',
      liste: 'lista',
      ok: 'tudo bem',
      cours: 'em curso',
      att: 'atenção',
      rouge: 'alerta',
      cpu: 'processador',
      ram: 'memória',
    },
  },
  nl: {
    blocs: { feed: 'Deze Feed', toi: 'Voor jou', claude: 'Claude', machine: 'Machine', pilote: 'Piloot' },
    trancher: 'te beslissen',
    semaine: 'week',
    contexte: 'context',
    agent: 'agent',
    agents: 'agents',
    etape: 'stap',
    restant: 'resterend',
    conseille: 'geadviseerd',
    suivante: 'volgende',
    file: 'te starten',
    pont: 'brug',
    reglages: 'Instellingen',
    ouvrir: 'Openen in Feedzy',
    joignable: 'bereikbaar',
    injoignable: 'onbereikbaar',
    plus: '+ {n}',
    jours: ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'],
    heure: '{h}:{mm}',
    heureRonde: '{h}:00',
    cat: {
      titre: 'catalogus',
      exemple: 'voorbeeld',
      texte: 'tekst',
      gras: 'vet',
      attenue: 'gedimd',
      etat: 'statuskleur',
      quatre: 'vier statussen',
      italique: 'cursief',
      souligne: 'onderstreept',
      barre: 'doorgestreept',
      inverse: 'omgekeerd',
      petit: 'klein',
      grand: 'groot',
      chasse: 'vaste breedte',
      chiffres: 'vaste cijfers',
      fond: 'gekleurde achtergrond',
      miniBloc: 'mini-blok',
      barreSvg: 'balk',
      jauge: 'meter',
      courbe: 'curve',
      chaleur: 'hitte',
      tableau: 'tabel',
      liste: 'lijst',
      ok: 'goed',
      cours: 'bezig',
      att: 'let op',
      rouge: 'alarm',
      cpu: 'processor',
      ram: 'geheugen',
    },
  },
};

export const motsDe = (langue: string): Mots => MOTS_BANDE[langue] ?? MOTS_BANDE.en!;

/** Ce que `bandeau.ts` a lu ; un champ absent = on ne sait pas, et l'info se tait. */
export type Sources = {
  /** Ce qui t'attend (`espaces.json`) et l'espace où le lire. */
  aToi?: { n: number; mot: string; url?: string };
  aTrancher?: number;
  /** La semaine de quota (`seven_day`) : son pourcentage et sa reprise (ISO 8601). */
  semaine?: { pct: number; resetsAt?: string };
  /** Le contexte rempli, 0-100 (`session.usage().context.percent`). */
  contexte?: number;
  /** Le modèle du fil principal, tel que le moteur l'a résolu, et son niveau d'effort ('' : aucun). */
  modele?: { id: string; effort: string };
  /** Les sous-agents qui tournent encore : leurs modèles résolus ('' : pas encore dit). */
  agents?: { modeles: string[] };
  /** Maintenant (horloge du moteur) : une reprise passée se tait. */
  maintenant?: number;
  /** L'id de cette conversation (`$.session.id()`) : le lien « Ouvrir dans Feedzy » quand aucun Feed ne lui est lié. */
  conversation?: string;
  /**
   * Le Feed lié à cette conversation, tel que la session l'a vu passer (`feed-lie.ts`) : son titre, son lien (l'id), l'étape
   * du plan en cours (`fait` cochées sur `total`) et le temps restant (minutes) de sa vue `avancement`.
   */
  feed?: {
    id?: string;
    titre?: string;
    etape?: { fait: number; total: number };
    eta?: number;
  };
  /** Le modèle CONSEILLÉ pour l'étape en cours (famille : haiku, sonnet, opus, fable) et ce qui tourne (familles). */
  conseil?: { modele: string; principal: string; enCours: string[] };
  /** Le Pilote (`~/.feedzy/file.d/<espace>.json`) : la prochaine tâche prête (son titre) et le nombre de tâches prêtes. */
  pilote?: { suivante?: string; prets?: number };
  /** Le pont : l'extension répond (true) ou ne répond pas (false) ; absent : on ne sait pas. */
  pont?: boolean;
  /** Le bloc Machine, déjà fait par `bande-machine.ts` depuis `charge.json` (É4). */
  machine?: Info[];
};

/** L'adresse d'un Feed (`docs/claude/liens-de-chips.md`) : `https://app.feedzy.ai/l/#<feed>`, l'id d'un Feed seulement. */
const ID_FEED = /^[A-Za-z0-9_-]{8,80}$/;
export const lienDuFeed = (id: unknown): string =>
  typeof id === 'string' && ID_FEED.test(id) ? 'https://app.feedzy.ai/l/#' + id : '';

/** L'id d'une session de Claude Code : un UUID en minuscules (la même règle que `background/lien-conversation.js`, côté extension). */
const ID_SESSION = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/**
 * Le lien « Ouvrir dans Feedzy » : celui du FEED de la conversation quand la session en a vu un (`https://app.feedzy.ai/l/#<feed>`),
 * sinon `https://app.feedzy.ai/l/#conversation/<id de session>` — l'extension y ouvre le Feed le plus récent que la conversation a
 * touché (`background/lien-conversation.js`) ; aucun Feed ne la nomme, la page dit « inconnu ». Rien sans id valide : ''.
 * Le fragment d'une adresse ne part jamais au serveur ; l'id n'est lu que par la page `/l` et l'extension, sur CETTE machine.
 */
export function lienDeLaConversation(s: Sources): string {
  const feed = lienDuFeed(s.feed?.id);
  if (feed) return feed;
  return typeof s.conversation === 'string' && ID_SESSION.test(s.conversation)
    ? 'https://app.feedzy.ai/l/#conversation/' + s.conversation
    : '';
}

/** Le temps restant, dit court : « ≈ 20 min », « ≈ 1 h 20 ». */
export function dureeDe(minutes: number): string {
  const n = Math.round(minutes);
  if (n < 60) return '≈ ' + n + ' min';
  const h = Math.floor(n / 60);
  const mm = n % 60;
  return '≈ ' + h + ' h' + (mm ? ' ' + deux(mm) : '');
}
const tronquer = (t: string, n: number): string => {
  const x = t.replace(/\s+/g, ' ').trim();
  return x.length > n ? x.slice(0, n - 1) + '…' : x;
};

const entier = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : null;
const pctLisible = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;

/** L'état d'un pourcentage qui se remplit. */
export function etatPct(p: number): Etat {
  const n = pourcent(p);
  return n >= SEUIL_ROUGE ? 'rouge' : n >= SEUIL_ATT ? 'att' : 'ok';
}

const deux = (n: number): string => (n < 10 ? '0' : '') + n;

/** « jeu. 22 h » : le jour et l'heure de la reprise, à l'heure de cette machine ; '' si illisible ou passée. */
export function repriseDe(iso: string | undefined, langue: string, maintenant?: number): string {
  if (typeof iso !== 'string' || !iso) return '';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  if (typeof maintenant === 'number' && t <= maintenant) return '';
  const d = new Date(t);
  const m = motsDe(langue);
  const mm = d.getMinutes();
  const heure = (mm === 0 ? m.heureRonde : m.heure)
    .replace('{h}', String(d.getHours()))
    .replace('{mm}', deux(mm));
  return m.jours[d.getDay()] + ' ' + heure;
}

/** « 79 % » ou « 79% » : le format du pied du panneau (`quota.pct`, par `ligne-quota.ts`). */
const pct = (n: number, langue: string): string =>
  (MOTS_QUOTA[langue] ?? MOTS_QUOTA.en!).pct.replace('{n}', String(n));

/** Les infos lisibles d'un bloc, dans l'ordre de la maquette ; une info illisible n'y est pas. */
export function infosDe(id: BlocId, s: Sources, langue: string): Info[] {
  const m = motsDe(langue);
  const out: (Info | null)[] = [];
  if (id === 'feed') {
    const f = s.feed;
    const titre = f && typeof f.titre === 'string' ? tronquer(f.titre, 44) : '';
    if (titre) {
      const lien = lienDuFeed(f!.id);
      out.push({
        id: 'titre',
        picto: 'titre',
        valeur: titre,
        mot: '',
        etat: lien ? 'lien' : 'neutre',
        ...(lien ? { lien } : {}),
      });
    }
    const e = f && f.etape ? f.etape : null;
    const total = e ? entier(e.total) : null;
    if (
      e &&
      total !== null &&
      typeof e.fait === 'number' &&
      Number.isFinite(e.fait) &&
      e.fait >= 0 &&
      e.fait <= total
    ) {
      const fini = e.fait === total;
      out.push({
        id: 'etape',
        picto: 'etape',
        valeur: (fini ? total : e.fait + 1) + '/' + total,
        mot: m.etape,
        etat: fini ? 'ok' : 'cours',
        // la part des étapes COCHÉES (la barre de la forme `deux`) : « 2/3 » en cours = 1 cochée sur 3
        pct: Math.round((e.fait / total) * 100),
      });
    }
    const eta = f ? entier(f.eta) : null;
    if (eta !== null && eta < 6000)
      out.push({ id: 'eta', picto: 'eta', valeur: dureeDe(eta), mot: m.restant, etat: 'cours' });
    const modeles = s.agents && Array.isArray(s.agents.modeles) ? s.agents.modeles : null;
    const n = modeles ? modeles.length : 0;
    if (modeles && n > 0) {
      const noms = [...new Set(modeles.filter((x) => typeof x === 'string' && x).map(nomDuModele))];
      out.push({
        id: 'agents',
        picto: 'agents',
        valeur: String(n),
        mot: (n === 1 ? m.agent : m.agents) + (noms.length ? ' · ' + noms.join(', ') : ''),
        etat: 'cours',
      });
    }
  } else if (id === 'toi') {
    const n = s.aToi ? entier(s.aToi.n) : null;
    if (s.aToi && n !== null)
      out.push({
        id: 'atoi',
        picto: 'atoi',
        valeur: String(n),
        mot: s.aToi.mot,
        etat: 'neutre',
        ...(s.aToi.url ? { lien: s.aToi.url } : {}),
      });
    const t = entier(s.aTrancher);
    if (t !== null)
      out.push({ id: 'trancher', picto: 'trancher', valeur: String(t), mot: m.trancher, etat: 'att' });
  } else if (id === 'claude') {
    const p = s.semaine ? pctLisible(s.semaine.pct) : null;
    if (s.semaine && p !== null) {
      const reprise = repriseDe(s.semaine.resetsAt, langue, s.maintenant);
      out.push({
        id: 'semaine',
        picto: 'semaine',
        valeur: pct(pourcent(p), langue),
        mot: m.semaine + (reprise ? ' · ' + reprise : ''),
        etat: etatPct(p),
        pct: pourcent(p),
      });
    }
    const c = pctLisible(s.contexte);
    // Un contexte à 0 % n'a encore rien dit (avant la première réponse) : il se tait.
    if (c !== null && c > 0)
      out.push({
        id: 'contexte',
        picto: 'contexte',
        valeur: pct(pourcent(c), langue),
        mot: m.contexte,
        etat: etatPct(c),
        pct: pourcent(c),
      });
    if (s.modele && typeof s.modele.id === 'string' && s.modele.id.trim()) {
      const effort = /^(low|medium|high|xhigh|max)$/.test(s.modele.effort) ? s.modele.effort : '';
      out.push({
        id: 'modele',
        picto: 'modele',
        valeur: nomDuModele(s.modele.id),
        mot: effort,
        etat: 'neutre',
      });
    }
    // Le conseil : le modèle conseillé pour l'étape en cours. Ambre quand ni le fil principal ni un sous-agent qui tourne
    // n'est de cette famille ; vert sinon.
    const cs = s.conseil;
    if (cs && /^(haiku|sonnet|opus|fable)$/.test(cs.modele)) {
      const suivi =
        cs.principal === cs.modele || (Array.isArray(cs.enCours) && cs.enCours.includes(cs.modele));
      out.push({
        id: 'conseil',
        picto: 'conseil',
        valeur: cs.modele.charAt(0).toUpperCase() + cs.modele.slice(1),
        mot: m.conseille,
        etat: suivi ? 'ok' : 'att',
      });
    }
  } else if (id === 'machine') {
    // Les mesures (processeur, mémoire, carte graphique, mémoire vidéo, CI) : `bande-machine.ts` (É4) les a faites depuis
    // `charge.json`. Le pont : l'extension répond ou non (injoignable = rouge), à côté des mesures.
    if (Array.isArray(s.machine)) out.push(...s.machine);
    if (typeof s.pont === 'boolean')
      out.push({
        id: 'pont',
        picto: 'pont',
        valeur: s.pont ? m.joignable : m.injoignable,
        mot: m.pont,
        etat: s.pont ? 'ok' : 'rouge',
      });
  } else if (id === 'pilote') {
    const p = s.pilote;
    const suivante = p && typeof p.suivante === 'string' ? tronquer(p.suivante, 40) : '';
    if (suivante)
      out.push({ id: 'suivante', picto: 'suivante', valeur: suivante, mot: m.suivante, etat: 'neutre' });
    const n = p ? entier(p.prets) : null;
    // Une file qui attend, non vide : « en cours » (bleu) ; vide, elle se tait.
    if (n !== null) out.push({ id: 'file', picto: 'file', valeur: String(n), mot: m.file, etat: 'cours' });
  }
  return out.filter((x): x is Info => !!x);
}

/** Le pire état d'un bloc ; un bloc sans info est neutre. */
export function pireEtat(b: { infos: readonly { etat: Etat }[] }): Etat {
  let pire: Etat = 'neutre';
  for (const i of b.infos) if (RANG[i.etat] > RANG[pire]) pire = i.etat;
  return pire;
}

/** Du pire au meilleur ; à état égal, l'ordre des blocs (Ce Feed, À toi, Claude, Machine, Pilote). */
export function trier<B extends { id: BlocId; infos: readonly { etat: Etat }[] }>(blocs: readonly B[]): B[] {
  return blocs
    .map((b, ix) => ({ b, ix, r: RANG[pireEtat(b)] }))
    .sort((a, z) => z.r - a.r || a.ix - z.ix)
    .map((x) => x.b);
}

/** Les blocs allumés dont au moins une info se lit, triés du pire au meilleur. */
export function blocsDe(s: Sources, allumes: ReadonlySet<BlocId>, langue: string): Bloc[] {
  const m = motsDe(langue);
  const blocs = BLOCS.filter((id) => allumes.has(id))
    .map((id) => ({ id, picto: 'b-' + id, nom: m.blocs[id], infos: infosDe(id, s, langue) }))
    .filter((b) => b.infos.length > 0);
  return trier(blocs);
}

/**
 * Les formes (`forme` dans `bande.json`) : `lisere` le défaut, `tuile` et `glyphe` (références), et les propositions
 * « réalistes » du 23/11 après-midi (« en ligne ou en mini bloc séparé par information ») : `ligne` (une ligne par sujet),
 * `ruban` (tout à la suite, les sujets séparés par « │ »), `blocs` (un mini bloc encadré par info, teinté de SON état),
 * `blocs-sujet` (une rangée par sujet : la tête puis ses mini blocs), `chiffre` (mini blocs sans le mot).
 */
export const FORMES = [
  'deux',
  'lisere',
  'tuile',
  'glyphe',
  'catalogue',
  'ligne',
  'ruban',
  'blocs',
  'blocs-sujet',
  'chiffre',
] as const;
export type Forme = (typeof FORMES)[number];
/** Les formes qui COULENT (`flexWrap`) : leurs rangées dépendent de la largeur, pas seulement du nombre d'infos. */
export const EN_FLUX: ReadonlySet<Forme> = new Set<Forme>([
  'ligne',
  'ruban',
  'blocs',
  'blocs-sujet',
  'chiffre',
]);
/** Ce que la place coûte : la largeur en cases (`bodyColumns`, 0 = inconnue) et les rangées d'un cadre (2 au terminal). */
export type Place = { colonnes?: number; cadre?: number; surface?: SurfaceBande };
export type Disposition = { enLigne: boolean; parRangee: 1 | 2 };

/**
 * La disposition selon la largeur que le moteur donne (`bodyColumns`) : en large, la tête à gauche et deux infos par
 * rangée ; en volet, la tête au-dessus, deux infos par rangée tant qu'elles tiennent, une sinon. Sans largeur lisible :
 * le plus sûr, la tête au-dessus et une info par rangée.
 */
export function dispositionDe(bodyColumns: unknown): Disposition {
  const c =
    typeof bodyColumns === 'number' && Number.isFinite(bodyColumns) && bodyColumns > 0 ? bodyColumns : 0;
  if (c >= TETE + 2 * CASE_INFO + 6) return { enLigne: true, parRangee: 2 };
  if (c >= 2 * CASE_INFO + 4) return { enLigne: false, parRangee: 2 };
  return { enLigne: false, parRangee: 1 };
}

/** Les rangées d'un bloc : son contenu, plus le cadre (deux) pour une tuile ; le liseré et le glyphe n'en coûtent aucune. */
export function rangeesDe(n: number, d: Disposition, forme: Forme, cadre = 2): number {
  const lignes = Math.ceil(n / d.parRangee);
  const contenu = d.enLigne ? Math.max(1, lignes) : 1 + lignes;
  return contenu + (forme === 'tuile' ? cadre : 0);
}

/** Les rangées de toute la bande, la ligne « + n » comprise. */
export function rangeesDeLaBande(
  blocs: readonly Bloc[],
  d: Disposition,
  forme: Forme,
  coupees: number,
  place: Place = {},
): number {
  const cadre = typeof place.cadre === 'number' && place.cadre >= 0 ? place.cadre : 2;
  if (forme === 'catalogue')
    return rangeesDuCatalogue(
      infosDuCatalogue(blocs, 'en').infos.length,
      place.surface ?? (cadre > 0 ? 'terminal' : 'vscode'),
    );
  const corps = EN_FLUX.has(forme)
    ? rangeesEnFlux(blocs, forme, place.colonnes, cadre)
    : blocs.reduce((s, b) => s + rangeesDe(b.infos.length, d, forme, cadre), 0);
  return corps + (coupees > 0 ? 1 : 0);
}

/** La largeur d'un picto (un caractère et son espace ; un Svg de 14 px et son espace ≈ 2 cases). */
const L_PICTO = 2;
/** La valeur d'un mini bloc `chiffre` : courte. */
const L_CHIFFRE = 14;
/** Une largeur inconnue : la plus prudente (le volet le plus étroit qu'on dessine). */
const COLONNES_PRUDENTES = 40;

/** Les lignes que prennent des éléments de largeurs données qui coulent dans `colonnes` cases, `ecart` entre eux. */
export function lignesDeFlux(largeurs: readonly number[], colonnes: number, ecart: number): number {
  if (!largeurs.length) return 0;
  let lignes = 1;
  let x = 0;
  for (const brute of largeurs) {
    const l = Math.min(brute, colonnes);
    if (x > 0 && x + ecart + l > colonnes) {
      lignes++;
      x = l;
    } else x += (x > 0 ? ecart : 0) + l;
  }
  return lignes;
}

/** Les cases d'une info : son picto (sauf `ruban`), sa valeur, son mot (sauf `chiffre`), son cadre (mini blocs). */
export function largeurInfo(i: Info, forme: Forme): number {
  const valeur = forme === 'chiffre' ? tronquer(i.valeur, L_CHIFFRE) : i.valeur;
  const picto = forme === 'ruban' ? 0 : L_PICTO;
  const mot = forme === 'chiffre' || !i.mot ? 0 : 1 + i.mot.length;
  const cadre = forme === 'blocs' || forme === 'blocs-sujet' || forme === 'chiffre' ? 4 : 0;
  return picto + valeur.length + mot + cadre;
}
const largeurTete = (b: Bloc): number => L_PICTO + b.nom.length;

/** Les rangées d'une forme qui coule : chaque ligne qui porte des mini blocs coûte en plus les rangées de leur cadre. */
export function rangeesEnFlux(
  blocs: readonly Bloc[],
  forme: Forme,
  colonnes: unknown,
  cadre: number,
): number {
  const c =
    typeof colonnes === 'number' && Number.isFinite(colonnes) && colonnes > 0
      ? Math.floor(colonnes)
      : COLONNES_PRUDENTES;
  const infos = (b: Bloc) => b.infos.map((i) => largeurInfo(i, forme));
  if (forme === 'ruban')
    return lignesDeFlux(
      blocs.flatMap((b, x) => [...(x > 0 ? [1] : []), largeurTete(b), ...infos(b)]),
      c,
      1,
    );
  if (forme === 'blocs' || forme === 'chiffre')
    return (
      (1 + cadre) *
      lignesDeFlux(
        blocs.flatMap((b) => [L_PICTO, ...infos(b)]),
        c,
        1,
      )
    );
  if (forme === 'blocs-sujet')
    return blocs.reduce(
      (s, b) => s + (1 + cadre) * lignesDeFlux([Math.max(TETE, largeurTete(b)), ...infos(b)], c, 1),
      0,
    );
  return blocs.reduce((s, b) => s + lignesDeFlux([largeurTete(b), ...infos(b)], c, 2), 0);
}

/** La limite : `min(maxRows, PLAFOND)` ; un `maxRows` illisible vaut le plafond. */
export function limiteDe(maxRows: unknown): number {
  const m =
    typeof maxRows === 'number' && Number.isFinite(maxRows) && maxRows > 0 ? Math.floor(maxRows) : PLAFOND;
  return Math.min(m, PLAFOND);
}

/** L'info qui ne part JAMAIS tant qu'il reste autre chose à couper : `titre`, qui porte le LIEN du Feed (relecture I3). */
const PROTEGEE = 'titre';

/**
 * Le plafond : tant que la bande dépasse la limite, l'info la MOINS grave part (à gravité égale, celle du bloc le plus
 * bas, puis la dernière de son bloc) ; un bloc vidé disparaît. Le lien du Feed (`titre`) est PROTÉGÉ : il ne part qu'en
 * tout dernier, quand plus rien d'autre ne peut partir — jamais avant l'étape ou le temps restant. Rend les blocs gardés
 * (dans leur ordre) et le compte des infos parties. Rien ne tient : aucun bloc.
 */
export function plafonner(
  blocs: readonly Bloc[],
  d: Disposition,
  forme: Forme,
  limite: number,
  place: Place = {},
): { blocs: Bloc[]; coupees: number } {
  // le catalogue défile (`maxRows`) : le plafond de la bande ne s'y applique pas
  if (forme === 'catalogue' || forme === 'deux')
    return { blocs: blocs.map((b) => ({ ...b, infos: [...b.infos] })), coupees: 0 };
  let gardes = blocs.map((b) => ({ ...b, infos: [...b.infos] }));
  let coupees = 0;
  while (gardes.length && rangeesDeLaBande(gardes, d, forme, coupees, place) > limite) {
    let bi = -1;
    let ii = -1;
    let rang = Infinity;
    // Les infos protégées ne sont candidates que si TOUT le reste est déjà parti (sinon la boucle ne finirait pas).
    const reste = gardes.some((b) => b.infos.some((i) => i.id !== PROTEGEE));
    gardes.forEach((b, x) =>
      b.infos.forEach((i, y) => {
        if (reste && i.id === PROTEGEE) return;
        if (RANG[i.etat] <= rang) {
          rang = RANG[i.etat];
          bi = x;
          ii = y;
        }
      }),
    );
    gardes[bi]!.infos.splice(ii, 1);
    coupees++;
    gardes = gardes.filter((b) => b.infos.length > 0);
  }
  return { blocs: gardes, coupees: gardes.length ? coupees : 0 };
}

// ——— LA FORME `deux` (23/11/2026, son choix : « le liseré, mais 2 par ligne, et on active les lignes que l'on veut ») ———
//
// Des LIGNES nommées, chacune une paire d'infos fixe, que la personne allume ou éteint (`lignes` dans `bande.json`, la
// liste ORDONNÉE de leurs clés ; absente : `LIGNES_DEFAUT`). Chaque rangée : le liseré (la case peinte du PIRE état de ses
// deux infos), puis deux colonnes alignées d'une rangée à l'autre. Pas de tête de sujet, aucun « + n » (la bande défile).

export const LIGNES = [
  'nom',
  'attend',
  'claude',
  'cpu',
  'gpu',
  'ci',
  'modele',
  'etape',
  'agents',
  'pilote',
] as const;
export type LigneId = (typeof LIGNES)[number];
/** Allumées sans rien dire, dans CET ordre ; les autres sont éteintes tant qu'on ne les liste pas. */
export const LIGNES_DEFAUT: readonly LigneId[] = ['nom', 'attend', 'claude', 'cpu', 'gpu', 'ci'];
/**
 * Chaque ligne : le bloc dont elle vit (un bloc éteint dans `blocs` éteint ses lignes) et ses deux infos (l'id d'une info
 * de `infosDe`, ou `lien` : le lien Feedzy du Feed, tiré de `titre`). Une ligne n'a qu'une info, ou la seconde manque :
 * la case reste vide, l'alignement tient.
 */
export const LIGNE: Readonly<Record<LigneId, { bloc: BlocId; infos: readonly [string, string?] }>> = {
  nom: { bloc: 'feed', infos: ['titre', 'lien'] },
  attend: { bloc: 'toi', infos: ['trancher', 'atoi'] },
  claude: { bloc: 'claude', infos: ['semaine', 'contexte'] },
  cpu: { bloc: 'machine', infos: ['cpu', 'ram'] },
  gpu: { bloc: 'machine', infos: ['gpu', 'vram'] },
  ci: { bloc: 'machine', infos: ['ci', 'pont'] },
  modele: { bloc: 'claude', infos: ['modele', 'conseil'] },
  etape: { bloc: 'feed', infos: ['etape', 'eta'] },
  agents: { bloc: 'feed', infos: ['agents'] },
  pilote: { bloc: 'pilote', infos: ['suivante', 'file'] },
};
/**
 * Les dessins de la barre : `boites` (des `Box` peintes, partout), `traits` (du texte `━` / `─`, en chasse fixe : le terminal) et
 * `svg` (deux rectangles, là où la surface a `Svg` : VS Code, le bureau, le téléphone). Sans `barre` dans `bande.json`, la forme
 * `deux` prend le meilleur de la surface (`barreDeLaSurface`).
 */
export const BARRES = ['boites', 'traits', 'svg'] as const;
export type Barre = (typeof BARRES)[number];

/** `lignes` de `bande.json` : une liste de clés (l'ordre est celui de l'affichage) ; une clé inconnue ou répétée est jetée ; autre chose : le défaut. */
export function lignesLues(brut: unknown): readonly LigneId[] {
  if (!Array.isArray(brut)) return LIGNES_DEFAUT;
  const vues = new Set<LigneId>();
  for (const k of brut) if ((LIGNES as readonly unknown[]).includes(k)) vues.add(k as LigneId);
  return [...vues];
}

export type Ligne = { id: LigneId; infos: readonly [Info | null, Info | null] };

/** Les lignes à dessiner : celles qui sont allumées (dans leur ordre), dont le bloc est allumé et dont une info au moins se lit. */
export function lignesDe(
  s: Sources,
  r: { blocs: ReadonlySet<BlocId>; lignes: readonly LigneId[] },
  langue: string,
): Ligne[] {
  const cache = new Map<BlocId, Info[]>();
  const de = (b: BlocId): Info[] => {
    let v = cache.get(b);
    if (!v) cache.set(b, (v = infosDe(b, s, langue)));
    return v;
  };
  const out: Ligne[] = [];
  for (const id of r.lignes) {
    const def = LIGNE[id];
    if (!r.blocs.has(def.bloc)) continue;
    const trouve = (iid: string | undefined): Info | null => {
      if (!iid) return null;
      if (iid === 'lien') {
        const t = de('feed').find((i) => i.id === 'titre');
        return t && t.lien
          ? { id: 'lien', picto: 'lien', valeur: 'Feedzy', mot: '', etat: 'lien', lien: t.lien }
          : null;
      }
      const i0 = de(def.bloc).find((x) => x.id === iid) ?? null;
      const court = (MOTS_COURTS[langue] ?? MOTS_COURTS.en!)[iid];
      const i = i0 && court ? { ...i0, court } : i0;
      // le NOM du Feed est du texte : son lien est l'info d'à côté
      if (i && id === 'nom' && iid === 'titre') {
        const { lien: _l, ...sans } = i;
        return { ...sans, etat: 'neutre' };
      }
      // la mémoire vidéo en % (comme la RAM) quand le % se lit : les Go restent aux autres formes
      if (i && iid === 'vram' && i.pct !== undefined) return { ...i, valeur: pct(i.pct, langue) };
      return i;
    };
    const a = trouve(def.infos[0]);
    const b = trouve(def.infos[1]);
    // une PAIRE : une info illisible, l'autre prend la première place ; la seconde reste vide
    if (a || b) out.push({ id, infos: a ? [a, b] : [b, null] });
  }
  return out;
}

/** Les réglages de la bande (`~/.feedzy/bande.json`, écrit par le serveur MCP d'après Réglages). */
export type Reglages = {
  blocs: ReadonlySet<BlocId>;
  forme: Forme;
  pictos: 'car' | 'svg';
  /** Les lignes de la forme `deux`, dans l'ordre où elles s'affichent. */
  lignes: readonly LigneId[];
  /** La barre des infos chiffrées de la forme `deux` ; absente : le meilleur dessin de la surface. */
  barre: Barre | undefined;
};
export const DEFAUT: Reglages = {
  blocs: new Set(BLOCS),
  forme: 'deux',
  pictos: 'svg',
  lignes: LIGNES_DEFAUT,
  barre: undefined,
};

/**
 * Le fichier, lu avec indulgence : `{ v: 1, blocs }` où `blocs` est la LISTE des blocs allumés (`['feed', 'claude']`)
 * ou un objet par bloc (`{ feed: { on: false } }`, `{ feed: false }` — un bloc absent garde le défaut, allumé) ; un id
 * inconnu est jeté. `forme` (`deux` le défaut, `lisere`, `tuile`, `glyphe`…), `pictos` (`svg` le défaut, `car`),
 * `lignes` (la forme `deux` : la liste ordonnée de ses lignes allumées) et `barre` (`boites` le défaut, `traits`) sont
 * facultatifs. Absent, illisible, une autre version : le défaut, les cinq blocs.
 */
export function reglagesDe(brut: unknown): Reglages {
  if (!brut || typeof brut !== 'object' || (brut as { v?: unknown }).v !== 1) return DEFAUT;
  const r = brut as { blocs?: unknown; forme?: unknown; pictos?: unknown; lignes?: unknown; barre?: unknown };
  let blocs: Set<BlocId>;
  if (Array.isArray(r.blocs)) {
    blocs = new Set(BLOCS.filter((id) => (r.blocs as unknown[]).includes(id)));
  } else if (r.blocs && typeof r.blocs === 'object') {
    const o = r.blocs as Record<string, unknown>;
    blocs = new Set(
      BLOCS.filter((id) => {
        const v = o[id];
        if (v === undefined) return true;
        if (typeof v === 'boolean') return v;
        if (v && typeof v === 'object' && typeof (v as { on?: unknown }).on === 'boolean')
          return (v as { on: boolean }).on;
        return true;
      }),
    );
  } else {
    blocs = new Set(BLOCS);
  }
  return {
    blocs,
    forme: (FORMES as readonly unknown[]).includes(r.forme) ? (r.forme as Forme) : 'deux',
    pictos: r.pictos === 'car' ? 'car' : 'svg',
    lignes: lignesLues(r.lignes),
    barre: (BARRES as readonly unknown[]).includes(r.barre) ? (r.barre as Barre) : undefined,
  };
}

/**
 * Les couleurs d'état AU TERMINAL : des clés du thème (elles suivent le thème de la personne).
 * Hors terminal, voir `COULEUR_FIXE`.
 */
export const COULEUR: Readonly<Record<Etat, string | undefined>> = {
  neutre: undefined,
  lien: undefined,
  ok: 'success',
  cours: 'suggestion',
  att: 'warning',
  rouge: 'error',
};
/**
 * Les couleurs d'état HORS TERMINAL (VS Code, le bureau, le téléphone) — UNE table, 23/11/2026 : MESURÉ sur sa capture,
 * la clé `warning` y est peinte `#cccccc`, comme le texte (l'ambre ne se voyait pas : cadre et valeur blancs). Les quatre
 * états y sont donc des couleurs FIXES : ok et cours = les valeurs mesurées sur sa capture, attention = l'ambre des
 * pictos dessinés, alerte = le rouge d'erreur de VS Code sombre. Au terminal, les clés du thème restent.
 */
export const COULEUR_FIXE: Readonly<Record<Etat, string | undefined>> = {
  neutre: undefined,
  lien: undefined,
  ok: '#81b88b',
  cours: '#0078d4',
  att: '#d29922',
  rouge: '#f14c4c',
};
type Couleurs = Readonly<Record<Etat, string | undefined>>;
/** La table de couleurs d'une surface (`terminal` : les clés du thème ; sinon les couleurs fixes). */
export const couleursDe = (terminal: boolean | undefined): Couleurs => (terminal ? COULEUR : COULEUR_FIXE);
/** La couleur d'un cadre ou d'un liseré : le pire état ; un bloc neutre, discret. */
const couleurDuBloc = (e: Etat, coul: Couleurs): string => coul[e] ?? 'inactive';
/** Le trait d'un Svg (une image : `currentColor` n'y hérite de rien), par état. */
const TRAIT: Readonly<Record<Etat, string>> = {
  neutre: '#8b949e',
  lien: '#4fa3ff',
  ok: '#3fb950',
  cours: '#4fa3ff',
  att: '#d29922',
  rouge: '#f85149',
};
/**
 * La tête : petite, en capitales, grasse, teintée du violet de la maquette (`--vs-violet`) : la clé violette du thème,
 * et son trait pour un Svg (le violet sombre de la maquette, `#b392ff`).
 */
export const TEINTE_TETE = 'merged';
const TRAIT_TETE = '#b392ff';
/** Le liseré dessiné en texte (`forme: 'glyphe'`), un par rangée. */
export const GLYPHE = '▎';

/** Le nom d'un sujet en capitales (`.tp-h` : `text-transform: uppercase`), à la manière de sa langue. */
export function capitales(nom: string, langue: string): string {
  try {
    return nom.toLocaleUpperCase(langue);
  } catch {
    return nom.toUpperCase();
  }
}

/** Ce que `h` rend : un nœud, ou rien. */
type Noeud = RenderNode | null | undefined;

export type Table = {
  Box: ElementConstructor<BoxProps>;
  Text: ElementConstructor<TextProps>;
  Link: ElementConstructor<LinkProps>;
  Svg?: ElementConstructor<SvgProps>;
  /** Le catalogue seul (`forme: 'catalogue'`) : les éléments que SA surface a, jamais celle d'une autre. */
  Progress?: ElementConstructor<ProgressProps>;
  Markdown?: ElementConstructor<MarkdownProps>;
  Raster?: ElementConstructor<RasterProps>;
};

/** Le dessin de la bande, ou null s'il n'y a rien à dessiner. */
export function dessinerLaBande(
  t: Table,
  blocs: readonly Bloc[],
  o: {
    disposition: Disposition;
    forme: Forme;
    pictos: 'car' | 'svg';
    coupees: number;
    langue: string;
    terminal?: boolean;
    /** Le catalogue la veut : la surface EXACTE (sans elle, `terminal` ou `vscode` d'après le drapeau). */
    surface?: SurfaceBande;
    /** La forme `deux` : ses lignes (`lignesDe`), la largeur que le moteur donne (`bodyColumns`) et sa barre. */
    lignes?: readonly Ligne[];
    colonnes?: unknown;
    barre?: Barre | undefined;
    /** La forme `deux` : l'adresse du lien « Ouvrir dans Feedzy » (`lienDeLaConversation`) ; vide : pas de lien. */
    lienOuvrir?: string;
  },
): RenderNode | null {
  if (o.forme === 'deux')
    return dessinerDeux(t, o.lignes ?? [], {
      colonnes: o.colonnes,
      barre: o.barre,
      pictos: o.pictos,
      terminal: o.terminal,
      lienOuvrir: o.lienOuvrir,
    });
  if (o.forme === 'catalogue') {
    const c = infosDuCatalogue(blocs, o.langue);
    return dessinerCatalogue(t, c.infos, {
      surface: o.surface ?? (o.terminal ? 'terminal' : 'vscode'),
      langue: o.langue,
      exemple: c.exemple,
    });
  }
  if (!blocs.length) return null;
  if (EN_FLUX.has(o.forme)) return dessinerEnFlux(t, blocs, o);
  const { Box, Text, Link, Svg } = t;
  const d = o.disposition;
  const coul = couleursDe(o.terminal);
  const enSvg = o.pictos === 'svg' && typeof Svg === 'function';
  const picto = (id: string, etat: Etat, cle: string, teteDe = false): Noeud => {
    const p = PICTOS[id];
    if (!p) return null;
    const trait = teteDe ? TRAIT_TETE : TRAIT[etat];
    // le dessin PUIS une case de vide (l'espace des caractères, `p.c + ' '`, et des formes qui coulent) : sans elle, « ⚑À TOI ».
    // Une case de marge et non un Text ' ' : le texte d'une info ne gagne pas d'espace en tête (les essais le lisent).
    if (enSvg)
      return h(
        Box,
        { key: cle, flexShrink: 0, paddingRight: 1 },
        h(Svg!, {
          alt: p.c,
          width: 14,
          height: 14,
          source: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="${trait}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${p.s}</svg>`,
        }),
      );
    if (teteDe) return h(Text, { color: TEINTE_TETE, weight: 'bold' }, p.c + ' ');
    return h(Text, { dimColor: etat === 'neutre' || etat === 'lien', color: coul[etat] }, p.c + ' ');
  };
  const caseDe = (i: Info): Noeud =>
    h(
      Box,
      {
        key: 'info-' + i.id,
        flexDirection: 'row',
        flexShrink: 1,
        ...(d.parRangee === 2 ? { width: '50%' } : {}),
      },
      picto(i.picto, 'neutre', 'picto-' + i.id),
      i.lien
        ? h(Link, { href: i.lien, label: i.valeur })
        : h(
            Text,
            { weight: 'bold', color: coul[i.etat], dimColor: !!i.estompe, wrap: 'truncate-end' },
            i.valeur,
          ),
      i.mot ? h(Text, { dimColor: true, wrap: 'truncate-end' }, ' ' + i.mot) : null,
    );
  const dessinBloc = (b: Bloc): Noeud => {
    const pire = pireEtat(b);
    const tete = h(
      Box,
      { key: 'tete-' + b.id, flexShrink: 0, ...(d.enLigne ? { width: TETE } : {}) },
      picto(b.picto, 'neutre', 'picto-b-' + b.id, true),
      h(
        Text,
        { size: 'caption', weight: 'bold', color: TEINTE_TETE, wrap: 'truncate-end' },
        capitales(b.nom, o.langue),
      ),
    );
    const rangees: Noeud[] = [];
    for (let x = 0; x < b.infos.length; x += d.parRangee)
      rangees.push(
        h(
          Box,
          { key: 'rangee-' + b.id + '-' + x, flexDirection: 'row' },
          ...b.infos.slice(x, x + d.parRangee).map(caseDe),
        ),
      );
    const corps = h(Box, { key: 'corps-' + b.id, flexDirection: 'column', flexGrow: 1 }, ...rangees);
    const contenu = h(
      Box,
      { key: 'contenu-' + b.id, flexDirection: d.enLigne ? 'row' : 'column', flexGrow: 1 },
      tete,
      corps,
    );
    if (o.forme === 'lisere' || o.forme === 'glyphe') {
      const lisere =
        o.forme === 'lisere'
          ? h(Box, {
              key: 'lisere-' + b.id,
              width: 1,
              flexShrink: 0,
              backgroundColor: couleurDuBloc(pire, coul),
            })
          : h(
              Box,
              { key: 'lisere-' + b.id, width: 1, flexShrink: 0, flexDirection: 'column' },
              ...Array.from({ length: rangeesDe(b.infos.length, d, 'glyphe') }, (_, x) =>
                h(Text, { key: 'glyphe-' + b.id + '-' + x, color: couleurDuBloc(pire, coul) }, GLYPHE),
              ),
            );
      return h(
        Box,
        { key: 'bloc-' + b.id, flexDirection: 'row', alignItems: 'stretch' },
        lisere,
        h(Box, { key: 'marge-' + b.id, paddingLeft: 1, flexGrow: 1 }, contenu),
      );
    }
    return h(
      Box,
      { key: 'bloc-' + b.id, borderStyle: 'round', borderColor: couleurDuBloc(pire, coul), paddingX: 1 },
      contenu,
    );
  };
  const enfants: Noeud[] = blocs.map(dessinBloc);
  if (o.coupees > 0)
    enfants.push(
      h(
        Box,
        { key: 'bande-plus' },
        h(Text, { dimColor: true }, motsDe(o.langue).plus.replace('{n}', String(o.coupees))),
      ),
    );
  const el = h(Box, { key: 'feedzy-bande', flexDirection: 'column' }, ...enfants);
  return typeof el === 'object' && el !== null ? el : null;
}

/**
 * Les formes qui COULENT (23/11 après-midi, « réaliste ») : rien que ce que VS Code peint tel quel — du texte gras ou
 * atténué, des cadres arrondis complets (`borderStyle`), `flexWrap`. Clés : `tete-<sujet>`, `info-<info>`, `bloc-<sujet>`
 * (ligne, blocs-sujet), `sep-<sujet>` (ruban), `bande-plus`.
 */
export function dessinerEnFlux(
  t: Table,
  blocs: readonly Bloc[],
  o: {
    disposition: Disposition;
    forme: Forme;
    pictos: 'car' | 'svg';
    coupees: number;
    langue: string;
    terminal?: boolean;
  },
): RenderNode | null {
  const { Box, Text, Link, Svg } = t;
  const f = o.forme;
  const coul = couleursDe(o.terminal);
  const enSvg = o.pictos === 'svg' && typeof Svg === 'function';
  const encadre = f === 'blocs' || f === 'blocs-sujet' || f === 'chiffre';
  /** Un picto suivi d'une espace, teinté de son état (un neutre s'atténue). */
  const picto = (id: string, etat: Etat, cle: string): Noeud => {
    const p = PICTOS[id];
    if (!p) return null;
    if (enSvg)
      return h(
        Box,
        { key: cle, flexShrink: 0 },
        h(Svg!, {
          alt: p.c,
          width: 14,
          height: 14,
          source: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="${TRAIT[etat]}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${p.s}</svg>`,
        }),
        h(Text, {}, ' '),
      );
    return h(
      Text,
      { key: cle, dimColor: etat === 'neutre' || etat === 'lien', color: coul[etat] },
      p.c + ' ',
    );
  };
  /** La tête : le picto et le nom du sujet, teintés de son PIRE état (un sujet neutre reste au texte). */
  const tete = (b: Bloc, large: boolean): Noeud => {
    const pire = pireEtat(b);
    return h(
      Box,
      {
        key: 'tete-' + b.id,
        flexShrink: 0,
        ...(large ? { width: TETE } : {}),
        ...(encadre ? { alignSelf: 'center' as const } : {}),
      },
      picto(b.picto, pire, 'picto-b-' + b.id),
      f === 'blocs' || f === 'chiffre'
        ? null
        : h(Text, { weight: 'bold', color: coul[pire], wrap: 'truncate-end' }, b.nom),
    );
  };
  const info = (i: Info): Noeud => {
    const valeur = f === 'chiffre' ? tronquer(i.valeur, L_CHIFFRE) : i.valeur;
    return h(
      Box,
      {
        key: 'info-' + i.id,
        flexDirection: 'row',
        flexShrink: 0,
        ...(encadre ? { borderStyle: 'round', borderColor: couleurDuBloc(i.etat, coul), paddingX: 1 } : {}),
      },
      f === 'ruban' ? null : picto(i.picto, 'neutre', 'picto-' + i.id),
      i.lien
        ? h(Link, { href: i.lien, label: valeur })
        : h(
            Text,
            { weight: 'bold', color: coul[i.etat], dimColor: !!i.estompe, wrap: 'truncate-end' },
            valeur,
          ),
      f !== 'chiffre' && i.mot ? h(Text, { dimColor: true, wrap: 'truncate-end' }, ' ' + i.mot) : null,
    );
  };
  const coule = (cle: string, ecart: number, enfants: Noeud[]): Noeud =>
    h(
      Box,
      { key: cle, flexDirection: 'row', flexWrap: 'wrap', columnGap: ecart, alignItems: 'center' },
      ...enfants,
    );
  let enfants: Noeud[];
  if (f === 'ruban')
    enfants = [
      coule(
        'ruban',
        1,
        blocs.flatMap((b, x) => [
          x > 0 ? h(Text, { key: 'sep-' + b.id, dimColor: true }, '│') : null,
          tete(b, false),
          ...b.infos.map(info),
        ]),
      ),
    ];
  else if (f === 'blocs' || f === 'chiffre')
    enfants = [
      coule(
        'blocs',
        1,
        // le picto d'un sujet SEUL (blocs, chiffre : pas de nom) tient avec son premier bloc dans une boîte qui ne se coupe
        // pas (`flexShrink: 0`, un seul élément du flux) : jamais en bout de ligne, orphelin
        blocs.flatMap((b) => {
          const [premiere, ...suite] = b.infos;
          return [
            premiere
              ? h(
                  Box,
                  {
                    key: 'groupe-' + b.id,
                    flexDirection: 'row',
                    flexShrink: 0,
                    alignItems: 'center',
                    columnGap: 1,
                  },
                  tete(b, false),
                  info(premiere),
                )
              : tete(b, false),
            ...suite.map(info),
          ];
        }),
      ),
    ];
  else
    enfants = blocs.map((b) =>
      coule('bloc-' + b.id, f === 'ligne' ? 2 : 1, [
        tete(b, f === 'blocs-sujet' && o.disposition.enLigne),
        ...b.infos.map(info),
      ]),
    );
  if (o.coupees > 0)
    enfants.push(
      h(
        Box,
        { key: 'bande-plus' },
        h(Text, { dimColor: true }, motsDe(o.langue).plus.replace('{n}', String(o.coupees))),
      ),
    );
  const el = h(Box, { key: 'feedzy-bande', flexDirection: 'column' }, ...enfants);
  return typeof el === 'object' && el !== null ? el : null;
}

// ——— le dessin de la forme `deux` ———

/** Un picto : un Svg de 14 px (deux cases) ou un caractère, dans une boîte de trois cases (une de marge). */
export const PICTO_DEUX = 3;
/** L'écart entre deux colonnes d'infos. */
export const GOUTTIERE = 2;
/** La barre : 8 cases en une ou deux colonnes quand elles tiennent ainsi (estimation prudente), 5 sinon et en quatre colonnes. */
export const BARRE_LARGE = 8;
export const BARRE_VOLET = 5;
/** Le format RÉDUIT (trois infos par rangée) : le mot s'arrête avant « · » et tient en `MOT_COURT` cases, la valeur en `VALEUR_COURTE`. */
export const MOT_COURT = 10;
export const VALEUR_COURTE = 16;
/** Les pixels d'une case, pour la barre `svg` (un picto de 14 px tient dans deux cases : 7 px la case). */
export const CASE_PX = 7;
/**
 * Le dessin de la barre d'après la surface : le terminal (chasse fixe, pas de `Svg`) trace en texte (`traits`, `━` et `─` s'y
 * joignent) ; ailleurs, où le texte tombe dans une police de secours à chasse variable, deux rectangles (`svg`). Un `barre` de
 * `bande.json` force un dessin partout, sauf `svg` là où il n'y a pas de `Svg` (traits au terminal, boîtes ailleurs).
 */
export function barreDeLaSurface(voulu: Barre | undefined, terminal: boolean, aSvg: boolean): Barre {
  if (voulu === 'svg' && !aSvg) return terminal ? 'traits' : 'boites';
  if (voulu) return voulu;
  return terminal ? 'traits' : aSvg ? 'svg' : 'boites';
}
/** Le fond de piste d'une barre : hors terminal une couleur fixe discrète, au terminal une clé du thème. */
export const PISTE_FIXE = '#3c3c3c';
export const PISTE_TERMINAL = 'subtle';

/** Coupe à `n` cases, un « … » en fin ; jamais un séparateur resté seul devant lui (« semaine ·… »). */
const couper = (t: string, n: number): string =>
  n <= 0 ? '' : t.length <= n ? t : n === 1 ? '…' : t.slice(0, n - 1).replace(/[s·,/:-]+$/, '') + '…';

/**
 * L'ESTIMATION PRUDENTE des cases d'un texte, qui ne sert qu'à CHOISIR 4, 2 ou 1 colonnes (la largeur dessinée est celle que
 * le moteur mesure). Hors terminal, la chasse est proportionnelle. RECALÉE le 23/11 soir sur SA capture et sur Segoe UI 13 px
 * mesuré dans Edge (une case = 7,02 px CSS ; « 69% » gras 3,74 cases, « rouge il y a 1 h » gras 12,91 soit 0,81 par caractère,
 * « injoignable » 9,77, « RAM » 3,97 et « VRAM » 5,12 normaux, une espace 0,51, un « m » 1,6, un « i » 0,45 ; la colonne mesurée
 * du CPU, 18,1 cases, contre 21 estimés avant : trop prudent, d'où une paire de moins que la place permettait). On compte
 * donc 1,35 la capitale, 1,1 un chiffre gras (1 sinon), 1,65 le « % », 0,55 l'espace et 1 tout le reste (une minuscule, grasse
 * ou non : de 0,45 à 1,7, 0,8 à 1,0 en moyenne dans un mot) : toujours AU-DESSUS du vrai, de 3 à 15 % (un essai le garde, sur
 * les textes mesurés). « 62% RAM » + barre de 5 + picto : 17,45 cases, 18 comptées ; vrai 17,2. Au terminal (chasse fixe), une
 * case par caractère, exactement.
 */
export const CASE_CAPITALE = 1.35;
export const CASE_CHIFFRE_GRAS = 1.1;
export const CASE_POURCENT = 1.65;
export const CASE_ESPACE = 0.55;
export function casesDuTexte(t: string, gras: boolean, fixe = false): number {
  if (fixe) return t.length;
  let n = 0;
  for (const ch of t)
    n +=
      ch === '%'
        ? CASE_POURCENT
        : ch === ' '
          ? CASE_ESPACE
          : /[0-9]/.test(ch)
            ? gras
              ? CASE_CHIFFRE_GRAS
              : 1
            : /[A-ZÀ-ÖØ-Þ]/.test(ch)
              ? CASE_CAPITALE
              : 1;
  return n;
}

/** Les cases (estimées) d'une info : le picto, sa barre et une case (si elle est chiffrée), la valeur en gras, un espace et le mot. */
export function largeurDeux(i: Info, barre: number, fixe = false): number {
  return Math.ceil(
    PICTO_DEUX +
      (i.pct !== undefined ? barre + 1 : 0) +
      casesDuTexte(i.valeur, !i.lien, fixe) +
      (i.mot ? casesDuTexte(' ' + i.mot, false, fixe) : 0),
  );
}

/** La part pleine d'une barre de `cases` cases : le pourcentage arrondi à la case, une case au moins dès que ça se remplit. */
export function casesPleines(pct: number, cases: number): number {
  const p = Math.min(100, Math.max(0, pct));
  return p > 0 ? Math.min(cases, Math.max(1, Math.round((p / 100) * cases))) : 0;
}

/**
 * Les MOTS COURTS du format réduit (trois infos par rangée), par id d'info et par langue : un mot naturel de `MOT_COURT` cases
 * au plus, jamais une coupe (« CPU », « RAM », « GPU », « VRAM », « CI » sont les mêmes partout). Une info sans mot (le nom du
 * Feed, son lien) ou dont le mot est déjà court (l'effort du modèle) n'en a pas ; toute autre info de la forme `deux` a le sien
 * dans les sept langues (un essai le garde).
 */
export const MOTS_COURTS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  fr: {
    atoi: 'à toi',
    trancher: 'à trancher',
    semaine: 'semaine',
    contexte: 'contexte',
    conseil: 'conseillé',
    etape: 'étape',
    eta: 'restant',
    agents: 'agents',
    cpu: 'CPU',
    ram: 'RAM',
    gpu: 'GPU',
    vram: 'VRAM',
    ci: 'CI',
    pont: 'pont',
    suivante: 'suivante',
    file: 'à lancer',
  },
  en: {
    atoi: 'for you',
    trancher: 'to decide',
    semaine: 'week',
    contexte: 'context',
    conseil: 'advised',
    etape: 'step',
    eta: 'left',
    agents: 'agents',
    cpu: 'CPU',
    ram: 'RAM',
    gpu: 'GPU',
    vram: 'VRAM',
    ci: 'CI',
    pont: 'bridge',
    suivante: 'next',
    file: 'to launch',
  },
  es: {
    atoi: 'para ti',
    trancher: 'decidir',
    semaine: 'semana',
    contexte: 'contexto',
    conseil: 'aconsejado',
    etape: 'paso',
    eta: 'queda',
    agents: 'agentes',
    cpu: 'CPU',
    ram: 'RAM',
    gpu: 'GPU',
    vram: 'VRAM',
    ci: 'CI',
    pont: 'puente',
    suivante: 'siguiente',
    file: 'a lanzar',
  },
  de: {
    atoi: 'für dich',
    trancher: 'klären',
    semaine: 'Woche',
    contexte: 'Kontext',
    conseil: 'empfohlen',
    etape: 'Schritt',
    eta: 'übrig',
    agents: 'Agenten',
    cpu: 'CPU',
    ram: 'RAM',
    gpu: 'GPU',
    vram: 'VRAM',
    ci: 'CI',
    pont: 'Brücke',
    suivante: 'nächste',
    file: 'zu starten',
  },
  it: {
    atoi: 'per te',
    trancher: 'decidere',
    semaine: 'settimana',
    contexte: 'contesto',
    conseil: 'suggerito',
    etape: 'passo',
    eta: 'resta',
    agents: 'agenti',
    cpu: 'CPU',
    ram: 'RAM',
    gpu: 'GPU',
    vram: 'VRAM',
    ci: 'CI',
    pont: 'ponte',
    suivante: 'prossima',
    file: 'in coda',
  },
  pt: {
    atoi: 'para ti',
    trancher: 'decidir',
    semaine: 'semana',
    contexte: 'contexto',
    conseil: 'sugerido',
    etape: 'passo',
    eta: 'resta',
    agents: 'agentes',
    cpu: 'CPU',
    ram: 'RAM',
    gpu: 'GPU',
    vram: 'VRAM',
    ci: 'CI',
    pont: 'ponte',
    suivante: 'seguinte',
    file: 'a lançar',
  },
  nl: {
    atoi: 'voor jou',
    trancher: 'beslissen',
    semaine: 'week',
    contexte: 'context',
    conseil: 'advies',
    etape: 'stap',
    eta: 'rest',
    agents: 'agenten',
    cpu: 'CPU',
    ram: 'RAM',
    gpu: 'GPU',
    vram: 'VRAM',
    ci: 'CI',
    pont: 'brug',
    suivante: 'volgende',
    file: 'te starten',
  },
};
/** Les seules valeurs en texte libre, qui peuvent finir en « … » : le nom du Feed, la suivante du Pilote et — depuis le 23/11 soir — la CI (« rouge il y a 1 h » : 13 cases pour un mot d'état, qui cède avant qu'une paire ne passe à la ligne). */
const VALEUR_LIBRE: ReadonlySet<string> = new Set(['titre', 'suivante', 'ci']);

/**
 * L'info en FORMAT RÉDUIT : « 42 % » devient « 42% », « 4,3 / 15,9 Go » « 4,3/15,9 Go » ; le mot est le MOT COURT (`court`), sinon
 * le mot avant « · » tel quel s'il tient (l'effort), et seulement en dernier recours une coupe ; une valeur chiffrée n'est
 * jamais coupée, seul un texte libre (le nom du Feed, la suivante) finit en « … ».
 */
export function reduite(i: Info): Info {
  const valeur = i.valeur.replace(/\s+%/g, '%').replace(/\s*\/\s*/g, '/');
  const mot = (i.mot.split(' · ')[0] ?? '').trim();
  return {
    ...i,
    valeur: VALEUR_LIBRE.has(i.id) ? couper(valeur, VALEUR_COURTE) : valeur,
    mot: i.court ?? (mot.length <= MOT_COURT ? mot : couper(mot, MOT_COURT)),
  };
}

export type RangeeDeux = { id: string; infos: readonly (Info | null)[] };
export type DispositionDeux = {
  /** Les colonnes d'infos : `2 × paires` (des paires par rangée), ou 1 (une info par rangée, la place manque). */
  n: number;
  /** Les PAIRES par rangée (1, 2, 3, 4…) ; 0 quand chaque rangée n'a qu'une info (`n` = 1). */
  paires: number;
  barre: number;
  /** Les largeurs ESTIMÉES (`largeurDeux`) des colonnes : elles décident de `n`, jamais de la largeur dessinée. */
  largeurs: readonly number[];
  /** Chaque rangée a EXACTEMENT `n` cases (une case vide est `null`) : les colonnes restent alignées. */
  rangees: readonly RangeeDeux[];
};

/**
 * L'écart (au moins) ENTRE deux paires d'une rangée : plus grand que la gouttière À L'INTÉRIEUR d'une paire (`GOUTTIERE`), pour
 * qu'on lise les paires ; la place qui reste s'y ajoute (chaque paire s'étire, `flexGrow`, son contenu calé à gauche).
 */
export const ECART_PAIRES = 3;
/** Les points de pourcentage retirés à `100 / N` pour le `minWidth` d'une paire : la place des écarts entre paires. */
export const PART_ECART = 3;
/** L'optimisme de l'estimation hors terminal (la place est comptée `OPTIMISME` fois) : le moteur décide à la fin, l'estimation ne choisit que `N`. */
export const OPTIMISME = 1.1;
/**
 * Le lien vers les Réglages de la bande : l'extension ouvre ses Réglages sur la section de la bande (le côté extension est fait
 * ailleurs ; l'adresse est EXACTEMENT celle-ci). Une adresse `https:` : VS Code, le terminal et l'app l'ouvrent.
 */
export const LIEN_REGLAGES = 'https://app.feedzy.ai/l/#reglages/bande';

/**
 * Les cases qu'un TEXTE LIBRE (le nom du Feed, la suivante du Pilote) compte au plus dans l'estimation : sa colonne peut
 * rétrécir (« … ») quand la place manque, alors il ne coûte pas une paire de plus ; s'il y a de la place, il s'étale en entier.
 */
export const LIBRE_MIN = 8;
const largeurEstimee = (i: Info, barre: number, fixe: boolean): number =>
  largeurDeux(VALEUR_LIBRE.has(i.id) ? { ...i, valeur: couper(i.valeur, LIBRE_MIN) } : i, barre, fixe);
const colonnesMax = (rangees: readonly RangeeDeux[], n: number, barre: number, fixe: boolean): number[] =>
  Array.from({ length: n }, (_, k) =>
    rangees.reduce((m, r) => Math.max(m, r.infos[k] ? largeurEstimee(r.infos[k]!, barre, fixe) : 0), 0),
  );
/**
 * La place estimée d'une rangée. Plusieurs paires : chaque paire a DEUX MOITIÉS ÉGALES (, la 2ᵉ info s'aligne d'une
 * rangée à l'autre), donc chacune coûte deux fois la plus large des colonnes (la moitié qui reste la moins pleine ne rend rien),
 * une gouttière, et un écart entre deux paires. Une info par rangée : ses colonnes et leurs gouttières.
 */
const tient = (largeurs: readonly number[], paires: number, dispo: number): boolean =>
  (paires > 0
    ? paires * (2 * Math.max(0, ...largeurs) + GOUTTIERE) + (paires - 1) * ECART_PAIRES
    : largeurs.reduce((a, b) => a + b, 0) + (largeurs.length - 1) * GOUTTIERE) <= dispo;

/**
 * Le nombre de PAIRES par rangée, d'après la largeur (`bodyColumns`, inconnue : la plus étroite qu'on dessine) et l'ESTIMATION
 * prudente de chaque info (`largeurDeux` ; au terminal, exacte ; un texte libre compté à `LIBRE_MIN`). Chaque ligne allumée
 * est une PAIRE qui reste ensemble (CPU et RAM, GPU et VRAM…). Autant de paires par rangée qu'il en TIENT avec la barre de 5,
 * dans leur ordre, rangée après rangée — réparties au plus juste (six lignes à « quatre par rangée » font deux rangées de
 * trois) ; sinon une paire par rangée, barre de 8 si elle tient, sinon de 5 ; sinon UNE info par rangée. Toujours le format
 * court (« 62% », le mot court). Le liseré et sa marge prennent deux cases. LES LIENS (Réglages, Ouvrir dans Feedzy) ne
 * réservent RIEN : deux pictos seuls, le dernier enfant de la grille — au bout de la dernière rangée, ou sur une rangée à eux
 * quand elle est pleine ; sous-estimer `N` laisse du vide, le surestimer ne coûte rien (le moteur passe à la ligne).
 */
export function disposerDeux(lignes: readonly Ligne[], colonnes: unknown, fixe = false): DispositionDeux {
  const c =
    typeof colonnes === 'number' && Number.isFinite(colonnes) && colonnes > 0
      ? Math.floor(colonnes)
      : COLONNES_PRUDENTES;
  // OPTIMISTE hors terminal : la chasse est proportionnelle, l'estimation reste au-dessus du vrai ; une paire de trop ne coûte
  // rien, le moteur la passe à la rangée suivante (`flexWrap`) — une paire de moins laissait du vide
  const dispo = Math.floor((c - 2) * (fixe ? 1 : OPTIMISME));
  const paires = lignes.map((l) => ({
    id: l.id,
    infos: [l.infos[0] ? reduite(l.infos[0]) : null, l.infos[1] ? reduite(l.infos[1]) : null],
  }));
  for (let p = paires.length; p >= 2; p--) {
    // réparties au plus juste : le même nombre de rangées, le moins de cases vides
    const q = Math.ceil(paires.length / Math.ceil(paires.length / p));
    if (q !== p) continue;
    const rangees: RangeeDeux[] = [];
    for (let x = 0; x < paires.length; x += q) {
      const lot = paires.slice(x, x + q);
      rangees.push({
        id: lot.map((l) => l.id).join('-'),
        infos: Array.from({ length: q }, (_, k) => lot[k]?.infos ?? [null, null]).flat(),
      });
    }
    const largeurs = colonnesMax(rangees, 2 * q, BARRE_VOLET, fixe);
    if (tient(largeurs, q, dispo)) return { n: 2 * q, paires: q, barre: BARRE_VOLET, largeurs, rangees };
  }
  // une paire par rangée : la barre de 8 si elle tient
  for (const barre of [BARRE_LARGE, BARRE_VOLET]) {
    const largeurs = colonnesMax(paires, 2, barre, fixe);
    if (paires.length && tient(largeurs, 1, dispo)) return { n: 2, paires: 1, barre, largeurs, rangees: paires };
  }
  const rangees = paires.flatMap((p) =>
    p.infos.filter((i): i is Info => !!i).map((i) => ({ id: '1-' + i.id, infos: [i] })),
  );
  const barre = tient(colonnesMax(rangees, 1, BARRE_LARGE, fixe), 0, dispo) ? BARRE_LARGE : BARRE_VOLET;
  return { n: 1, paires: 0, barre, largeurs: colonnesMax(rangees, 1, barre, fixe), rangees };
}

/** Les rangées de la forme `deux` : celles de sa disposition (des paires, une paire ou une info chacune), sans la rangée des liens. */
export function rangeesDeDeux(lignes: readonly Ligne[], colonnes: unknown, fixe = false): number {
  return disposerDeux(lignes, colonnes, fixe).rangees.length;
}

/** Le dessin de la forme `deux`, ou null sans ligne. */
export function dessinerDeux(
  t: Table,
  lignes: readonly Ligne[],
  o: {
    colonnes: unknown;
    barre?: Barre | undefined;
    pictos: 'car' | 'svg';
    terminal?: boolean;
    /** L'adresse du lien « Ouvrir dans Feedzy » (`lienDeLaConversation`) ; vide ou absente : pas de lien. */
    lienOuvrir?: string;
  },
): RenderNode | null {
  if (!lignes.length) return null;
  const { Box, Text, Link, Svg } = t;
  const coul = couleursDe(o.terminal);
  const piste = o.terminal ? PISTE_TERMINAL : PISTE_FIXE;
  const enSvg = o.pictos === 'svg' && typeof Svg === 'function';
  const lienOuvrir = typeof o.lienOuvrir === 'string' ? o.lienOuvrir : '';
  const g = disposerDeux(lignes, o.colonnes, !!o.terminal);
  const dessinBarre = barreDeLaSurface(o.barre, !!o.terminal, typeof Svg === 'function');
  const picto = (id: string, cle: string): Noeud => {
    const p = PICTOS[id];
    if (!p) return null;
    return h(
      Box,
      { key: cle, width: PICTO_DEUX, flexShrink: 0 },
      enSvg
        ? h(Svg!, {
            alt: p.c,
            width: 14,
            height: 14,
            source: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="${TRAIT.neutre}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${p.s}</svg>`,
          })
        : h(Text, { dimColor: true, wrap: 'truncate-end' }, p.c),
    );
  };
  const barreDe = (i: Info): Noeud => {
    const pleines = casesPleines(i.pct!, g.barre);
    if (dessinBarre === 'svg') {
      const l = g.barre * CASE_PX;
      return h(
        Box,
        { key: 'barre-' + i.id, width: g.barre, height: 1, flexShrink: 0, marginRight: 1 },
        h(Svg!, {
          alt: i.valeur,
          width: l,
          height: 14,
          source:
            `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${l} 14" width="${l}" height="14">` +
            `<rect x="0" y="3" width="${l}" height="8" fill="${PISTE_FIXE}"/>` +
            (pleines
              ? `<rect x="0" y="3" width="${pleines * CASE_PX}" height="8" fill="${COULEUR_FIXE[i.etat] ?? TRAIT.neutre}"/>`
              : '') +
            '</svg>',
        }),
      );
    }
    if (dessinBarre === 'traits')
      return h(
        Box,
        {
          key: 'barre-' + i.id,
          width: g.barre,
          flexShrink: 0,
          flexDirection: 'row',
          flexWrap: 'nowrap',
          marginRight: 1,
        },
        // `mono` : une chasse fixe hors terminal, pour que chaque trait fasse UNE case (sinon la barre déborde)
        pleines
          ? h(
              Text,
              { mono: true, color: couleurDuBloc(i.etat, coul), wrap: 'truncate-end' },
              '━'.repeat(pleines),
            )
          : null,
        pleines < g.barre
          ? h(Text, { mono: true, dimColor: true, wrap: 'truncate-end' }, '─'.repeat(g.barre - pleines))
          : null,
      );
    return h(
      Box,
      {
        key: 'barre-' + i.id,
        width: g.barre,
        height: 1,
        flexShrink: 0,
        flexDirection: 'row',
        flexWrap: 'nowrap',
        marginRight: 1,
      },
      pleines
        ? h(Box, {
            key: 'plein-' + i.id,
            width: pleines,
            height: 1,
            backgroundColor: couleurDuBloc(i.etat, coul),
          })
        : null,
      pleines < g.barre
        ? h(Box, { key: 'piste-' + i.id, width: g.barre - pleines, height: 1, backgroundColor: piste })
        : null,
    );
  };
  // UNE case d'info : une rangée de haut, jamais à la ligne (`wrap: 'truncate-end'` sur chaque Text), SANS largeur en cases — la
  // moitié de sa paire (un `width` en pourcentage, posé par la paire) la contient, son texte finit en « … » quand elle manque.
  const caseInfo = (i: Info): Noeud =>
    h(
      Box,
      { key: 'info-' + i.id, flexDirection: 'row', flexWrap: 'nowrap', flexShrink: 1, height: 1 },
      picto(i.picto, 'picto-' + i.id),
      i.pct !== undefined ? barreDe(i) : null,
      h(
        Text,
        { key: 'texte-' + i.id, wrap: 'truncate-end' },
        i.lien
          ? h(Link, { href: i.lien, label: i.valeur })
          : h(
              Text,
              { weight: 'bold', color: coul[i.etat], dimColor: !!i.estompe, wrap: 'truncate-end' },
              i.valeur,
            ),
        i.mot ? h(Text, { dimColor: true, wrap: 'truncate-end' }, ' ' + i.mot) : null,
      ),
    );
  const pire = (r: { infos: readonly (Info | null)[] }): Etat =>
    r.infos.reduce<Etat>((p, i) => (i && RANG[i.etat] > RANG[p] ? i.etat : p), 'neutre');
  // LES PAIRES COULENT (« Paires en flux », 23/11 soir) : la grille est UNE rangée qui passe à la ligne (`flexWrap: 'wrap'`) et
  // chaque PAIRE est un enfant — son liseré (une case peinte, le pire état de SA paire), puis ses deux infos côte à côte, chacune
  // la moitié de la paire (`width: '50%'`, la 2ᵉ s'aligne d'une rangée à l'autre), chaque `Text` en `truncate-end`. La paire a
  // `flexShrink: 0`, `flexGrow: 1` et un `minWidth` en POURCENTAGE (la part d'une paire quand `N` tiennent, un peu sous
  // `100 / N` pour les écarts) : c'est le MOTEUR qui mesure ; si une paire ne tient pas VRAIMENT, il la passe à la rangée suivante
  // (l'estimation ne décide plus que de `N`). Les cases qui manquent à la dernière rangée n'ont plus d'enfant vide : les LIENS
  // (dernier enfant de la grille) en prennent la place.
  const parPaire = g.paires > 0 ? 2 : 1;
  const parRangee = Math.max(1, g.paires);
  const part = parRangee === 1 ? 100 : Math.floor(100 / parRangee) - PART_ECART;
  const unites = g.rangees.flatMap((r) =>
    Array.from({ length: Math.ceil(r.infos.length / parPaire) }, (_, x) =>
      r.infos.slice(x * parPaire, x * parPaire + parPaire),
    ),
  );
  const pleines = unites.filter((infos) => infos.some(Boolean));
  const paires = pleines.map((infos, j) =>
    h(
          Box,
          {
            key: 'paire-' + j,
            flexDirection: 'row',
            flexWrap: 'nowrap',
            flexGrow: 1,
            flexShrink: 0,
            minWidth: part + '%',
          },
          h(Box, {
            key: 'lisere-' + j,
            width: 1,
            height: 1,
            flexShrink: 0,
            marginRight: 1,
            backgroundColor: couleurDuBloc(pire({ infos }), coul),
          }),
          h(
            Box,
            {
              key: 'infos-' + j,
              flexDirection: 'row',
              flexWrap: 'nowrap',
              flexGrow: 1,
              flexShrink: 1,
              columnGap: GOUTTIERE,
            },
            // une paire dont la seconde info manque n'a qu'UNE moitié, toute la paire : sa première info ne se coupe pas
            ...infos
              .filter((i, k) => k === 0 || i)
              .map((i, k, vues) =>
                h(
                  Box,
                  {
                    key: 'moitie-' + j + '-' + k,
                    width: parPaire === 2 && vues.length === 2 ? '50%' : '100%',
                    flexShrink: 1,
                    height: 1,
                  },
                  i ? caseInfo(i) : null,
                ),
              ),
          ),
        ),
  );
  // LES LIENS : « Réglages » = la roue dentée seule (jamais le mot), « Ouvrir dans Feedzy » = le logo Feedzy et le mot « Feedzy »
  // (au terminal : `[+]`), atténués, cliquables : un `Link` dont le libellé est le caractère, ou le mot. Le dernier enfant de la GRILLE : au bout à droite
  // de la dernière rangée quand elle a des cases vides (`k` : il en prend la place, `flexGrow: k` et `minWidth` en % de ces
  // `k` parts — les paires de cette rangée gardent la largeur des autres), sinon sur une rangée à eux (`flexGrow: 1`, calés à
  // droite). Un `Svg` ne peut pas être cliqué : l'API des mods ne le laisse ni dans un `Button` (des chaînes et des `Text`
  // seulement) ni dans un `Link` (le moteur de VS Code l'en retire). La roue dentée reste donc un caractère.
  // « OUVRIR DANS FEEDZY » (9/12/2026, maquette validée) : sur le bureau, VS Code et le téléphone, le VRAI logo (`logo-feedzy.ts`,
  // `brand/feedzy-mark.svg`, 16 px) COLLÉ au mot « Feedzy » — et c'est le MOT qui est le lien (même adresse) : le dessin, muet,
  // est à côté. Au terminal (pas de `Svg`), le caractère `[+]`. Les mots longs (`MOTS_BANDE.ouvrir`) ne sont pas affichés.
  const lienPicto = (id: 'reglages' | 'ouvrir', href: string): Noeud =>
    id === 'ouvrir' && !o.terminal && typeof Svg === 'function'
      ? h(
          Box,
          { key: 'ouvrir-lien', flexDirection: 'row', flexWrap: 'nowrap', alignItems: 'center', height: 1, flexShrink: 0 },
          h(Svg, { key: 'logo-feedzy', alt: 'Feedzy', width: LOGO_PX, height: LOGO_PX, source: LOGO_FEEDZY_SVG }),
          h(Text, { key: 'texte-ouvrir', dimColor: true, wrap: 'truncate-end' }, h(Link, { href, label: 'Feedzy' })),
        )
      : h(
          Box,
          { key: id + '-lien', flexDirection: 'row', flexWrap: 'nowrap', height: 1, flexShrink: 0 },
          h(Text, { key: 'texte-' + id, dimColor: true, wrap: 'truncate-end' }, h(Link, { href, label: PICTOS[id]!.c })),
        );
  const vides = unites.length - paires.length;
  const liens = h(
    Box,
    {
      key: 'liens',
      flexDirection: 'row',
      flexWrap: 'nowrap',
      flexGrow: Math.max(1, vides),
      flexShrink: 0,
      justifyContent: 'flex-end',
      columnGap: GOUTTIERE,
      ...(vides > 0 ? { minWidth: vides * part + '%' } : {}),
    },
    lienPicto('reglages', LIEN_REGLAGES),
    lienOuvrir ? lienPicto('ouvrir', lienOuvrir) : null,
  );
  // la racine (sa clé identifie la bande) ne porte que la grille : les paires, puis les liens
  const el = h(
    Box,
    { key: 'feedzy-bande', flexDirection: 'row', flexWrap: 'nowrap' },
    h(
      Box,
      {
        key: 'grille',
        flexDirection: 'row',
        flexWrap: 'wrap',
        columnGap: ECART_PAIRES,
        flexGrow: 1,
        flexShrink: 1,
      },
      ...paires,
      liens,
    ),
  );
  return typeof el === 'object' && el !== null ? el : null;
}

// ——— LE CATALOGUE (`forme: 'catalogue'`, 23/11/2026) : toutes les mises en forme d'une info, une par rangée ———
//
// Sa demande : « toutes les mises en forme possibles avec VS Code… terminal, et pour Claude Code desktop ou online ».
// La leçon des deux fois où il a vu autre chose que la page promettait : RIEN n'est inventé. Le catalogue est le VRAI
// code du plugin : pour UNE info (le processeur, la valeur réelle de la bande) puis la mémoire, chaque mise en forme
// que LA SURFACE admet, une rangée chacune, précédée de son nom court. Ce que la surface refuse n'est pas dessiné (un
// arbre invalide fait sauter TOUTE la bande) : chaque élément est derrière `surface` ET derrière sa présence dans la
// table. Le plafond de rangées ne s'applique pas (la bande défile : `maxRows`, `.d.ts` l. 13576). Jamais le défaut :
// `"forme": "catalogue"` dans `bande.json`, pour le regarder en vrai dans sa bande, surface par surface.
//
// Les éléments par surface (`Elements`, `.d.ts` l. 4803-4896) : Box, Text, Link, Markdown, Progress partout ; Svg sur
// desktop, mobile et vscode (« le terminal n'a pas de Svg ») ; Raster et Image sur le terminal SEUL (`RasterProps` l. 12422 :
// « Terminal only for now »). Les dix cadres : `borderStyle` n'est qu'un `string` dans le `.d.ts` (l. 1370) ; les dix noms
// sont ceux d'Ink, dont le catalogue dit ce que chaque surface en a dessiné.

export const SURFACES = ['terminal', 'desktop', 'vscode', 'mobile'] as const;
export type SurfaceBande = (typeof SURFACES)[number];
/** Les dix cadres d'Ink (`borderStyle`) : le catalogue en dessine un mini bloc chacun. */
export const CADRES = [
  'single',
  'double',
  'round',
  'bold',
  'singleDouble',
  'doubleSingle',
  'classic',
  'arrow',
  'dashed',
  'quote',
] as const;
/** Les éléments que le catalogue emploie, par surface (jamais un autre : `Svg` ni `Raster` hors de leur surface). */
export const ELEMENTS_DU_CATALOGUE: Readonly<Record<SurfaceBande, readonly string[]>> = {
  terminal: ['Box', 'Text', 'Progress', 'Markdown', 'Raster'],
  desktop: ['Box', 'Text', 'Progress', 'Markdown', 'Svg'],
  vscode: ['Box', 'Text', 'Progress', 'Markdown', 'Svg'],
  mobile: ['Box', 'Text', 'Progress', 'Markdown', 'Svg'],
};
/** Les cases du nom, devant chaque rangée. */
const NOM_CAT = 28;
/** Les cases d'une courbe ou d'une chaleur (Raster). */
const COLONNES_RASTER = 24;
/** Une courbe d'exemple (0-100) : le processeur n'a pas d'historique, `charge.json` n'en porte qu'un point. */
const COURBE_EXEMPLE = [
  22, 25, 24, 30, 34, 31, 38, 44, 41, 36, 40, 47, 52, 49, 45, 50, 58, 55, 51, 47, 44, 46, 43, 42,
] as const;

/** Les rangées du catalogue d'une surface, dans l'ordre, et leur hauteur en lignes (comptée : un cadre = 3 au terminal). */
export function lignesDuCatalogue(surface: SurfaceBande): { cle: string; hauteur: number }[] {
  const terminal = surface === 'terminal';
  const l = (cle: string, hauteur = 1) => ({ cle, hauteur });
  return [
    l('texte'),
    l('gras'),
    l('attenue'),
    l('etat'),
    l('quatre'),
    l('italique'),
    l('souligne'),
    l('barre'),
    l('inverse'),
    // la taille, la chasse et les chiffres fixes : le terminal les ignore (`TextProps` : « The terminal … ignores it »)
    ...(terminal ? [] : [l('petit'), l('grand'), l('chasse'), l('chiffres')]),
    l('fond'),
    ...CADRES.map((c) => l('cadre-' + c, terminal ? 3 : 1)),
    l('progress'),
    ...(terminal ? [l('raster-courbe', 2), l('raster-chaleur')] : [l('svg-barre'), l('svg-jauge')]),
    l('md-tableau', 3),
    l('md-liste', 3),
  ];
}

/** Les rangées (lignes) du catalogue pour `n` infos : un titre de section et les rangées de la surface, par info. */
export function rangeesDuCatalogue(n: number, surface: SurfaceBande): number {
  const par = 1 + lignesDuCatalogue(surface).reduce((s, x) => s + x.hauteur, 0);
  return n * par;
}

/** Le dernier recours : sans processeur ni mémoire lisibles, deux infos d'EXEMPLE (le titre le dit). */
const exemplesDe = (langue: string): Info[] => {
  const m = motsDe(langue);
  return [
    { id: 'cpu', picto: 'cpu', valeur: pct(42, langue), mot: m.cat.cpu, etat: etatPct(42), pct: 42 },
    { id: 'ram', picto: 'ram', valeur: pct(61, langue), mot: m.cat.ram, etat: etatPct(61), pct: 61 },
  ];
};

/**
 * Les deux infos du catalogue : le processeur puis la mémoire (valeurs RÉELLES de la bande) ; à défaut, les deux premières
 * infos chiffrées lisibles ; à défaut, des exemples (`exemple: true`, dit dans le titre).
 */
export function infosDuCatalogue(
  blocs: readonly Bloc[],
  langue: string,
): { infos: Info[]; exemple: boolean } {
  const toutes = blocs.flatMap((b) => b.infos);
  const machine = ['cpu', 'ram'].map((id) => toutes.find((i) => i.id === id)).filter((i): i is Info => !!i);
  if (machine.length) return { infos: machine, exemple: false };
  const chiffrees = toutes.filter((i) => typeof i.pct === 'number').slice(0, 2);
  if (chiffrees.length) return { infos: chiffrees, exemple: false };
  return { infos: exemplesDe(langue), exemple: true };
}

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
/** Du base64 standard, avec bourrage (le moteur n'a ni Node ni `Buffer`). */
export function base64De(octets: readonly number[]): string {
  let sortie = '';
  for (let x = 0; x < octets.length; x += 3) {
    const a = octets[x]!;
    const b = octets[x + 1];
    const c = octets[x + 2];
    sortie += BASE64[a >> 2]! + BASE64[((a & 3) << 4) | ((b ?? 0) >> 4)]!;
    sortie += b === undefined ? '=' : BASE64[((b & 15) << 2) | ((c ?? 0) >> 6)]!;
    sortie += c === undefined ? '=' : BASE64[c & 63]!;
  }
  return sortie;
}
const FOND_DEFAUT = 0x01000000;
const hexVersNombre = (c: string): number => parseInt(c.slice(1), 16);
/** Les cellules d'un Raster : `[point de code, premier plan, fond]`, trois u32 petit-boutistes (`RasterProps.cells`). */
export function cellulesDe(cases: readonly (readonly [number, number, number])[]): string {
  const octets: number[] = [];
  for (const [cp, av, ar] of cases)
    for (const v of [cp, av, ar]) octets.push(v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255);
  return base64De(octets);
}
const MARCHES = ['▁', '▂', '▃', '▄', '▅', '▆', '▇', '█'] as const;

/** Une courbe sur deux rangées de blocs (16 niveaux), la dernière valeur = la vraie. */
function courbeRaster(pctVrai: number, etat: Etat): string {
  const valeurs = [...COURBE_EXEMPLE.slice(0, COLONNES_RASTER - 1), Math.min(100, Math.max(0, pctVrai))];
  const trait = hexVersNombre(TRAIT[etat]);
  const niveau = valeurs.map((v) => Math.round((v / 100) * 16));
  const car = (n: number): number => (n <= 0 ? 0x20 : MARCHES[Math.min(n, 8) - 1]!.codePointAt(0)!);
  const haut = niveau.map((n) => [car(Math.max(0, n - 8)), trait, FOND_DEFAUT] as const);
  const bas = niveau.map((n) => [car(Math.min(n, 8)), trait, FOND_DEFAUT] as const);
  return cellulesDe([...haut, ...bas]);
}
/** Une règle de chaleur d'une rangée : vert, ambre, rouge ; un trait marque la valeur. */
function chaleurRaster(pctVrai: number): string {
  const [v, a, r] = [0x3fb950, 0xd29922, 0xf85149] as const;
  const mix = (de: number, vers: number, t: number): number => {
    const ch = (k: number) => Math.round(((de >> k) & 255) * (1 - t) + ((vers >> k) & 255) * t);
    return (ch(16) << 16) | (ch(8) << 8) | ch(0);
  };
  const marque = Math.round((Math.min(100, Math.max(0, pctVrai)) / 100) * (COLONNES_RASTER - 1));
  return cellulesDe(
    Array.from({ length: COLONNES_RASTER }, (_, k) => {
      const t = k / (COLONNES_RASTER - 1);
      const fond = t < 0.5 ? mix(v, a, t * 2) : mix(a, r, (t - 0.5) * 2);
      return [k === marque ? 0x2502 : 0x20, 0xffffff, fond] as const;
    }),
  );
}

const SVG_L = 160;
const SVG_H = 14;
const PISTE = '#555a60';
/** Une barre : une piste et son remplissage, DEUX rectangles — jamais un rond. */
function svgBarre(p: number, etat: Etat): string {
  const plein = Math.round((SVG_L * Math.min(100, Math.max(0, p))) / 100);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SVG_L} ${SVG_H}" width="${SVG_L}" height="${SVG_H}">` +
    `<rect x="0" y="3" width="${SVG_L}" height="8" fill="${PISTE}"/>` +
    `<rect x="0" y="3" width="${plein}" height="8" fill="${TRAIT[etat]}"/></svg>`
  );
}
/** Une jauge : dix rectangles, autant de pleins que de dixièmes. */
function svgJauge(p: number, etat: Etat): string {
  const pleins = Math.round(Math.min(100, Math.max(0, p)) / 10);
  const cases = Array.from(
    { length: 10 },
    (_, k) => `<rect x="${k * 16}" y="2" width="14" height="10" fill="${k < pleins ? TRAIT[etat] : PISTE}"/>`,
  ).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SVG_L} ${SVG_H}" width="${SVG_L}" height="${SVG_H}">${cases}</svg>`;
}

/** Le catalogue : pour chaque info, un titre de section puis une rangée par mise en forme que la surface admet. */
export function dessinerCatalogue(
  t: Table,
  infos: readonly Info[],
  o: { surface: SurfaceBande; langue: string; exemple?: boolean },
): RenderNode | null {
  const { Box, Text, Svg, Progress, Markdown, Raster } = t;
  const terminal = o.surface === 'terminal';
  const coul = couleursDe(terminal);
  const c = motsDe(o.langue).cat;
  const noms = (cle: string): string => {
    const t0 = (adj: string) => `${c.texte} · ${adj}`;
    const tableau: Record<string, string> = {
      'texte': c.texte,
      'gras': t0(c.gras),
      'attenue': t0(c.attenue),
      'etat': t0(c.etat),
      'quatre': t0(c.quatre),
      'italique': t0(c.italique),
      'souligne': t0(c.souligne),
      'barre': t0(c.barre),
      'inverse': t0(c.inverse),
      'petit': t0(c.petit),
      'grand': t0(c.grand),
      'chasse': t0(c.chasse),
      'chiffres': t0(c.chiffres),
      'fond': c.fond,
      'progress': 'Progress',
      'svg-barre': `Svg · ${c.barreSvg}`,
      'svg-jauge': `Svg · ${c.jauge}`,
      'raster-courbe': `Raster · ${c.courbe} · ${c.exemple}`,
      'raster-chaleur': `Raster · ${c.chaleur}`,
      'md-tableau': `Markdown · ${c.tableau}`,
      'md-liste': `Markdown · ${c.liste}`,
    };
    return cle.startsWith('cadre-') ? `${c.miniBloc} · ${cle.slice(6)}` : (tableau[cle] ?? cle);
  };
  const motDEtat = (e: Etat): string =>
    e === 'ok' ? c.ok : e === 'cours' ? c.cours : e === 'att' ? c.att : e === 'rouge' ? c.rouge : '—';

  /** L'échantillon d'une rangée, ou rien : la surface ne l'admet pas, ou n'a pas la matière (pas de pourcentage). */
  const echantillon = (cle: string, i: Info): Noeud => {
    const dit = `${i.valeur} ${i.mot}`;
    const teinte = couleurDuBloc(i.etat, coul);
    const p = typeof i.pct === 'number' ? i.pct : null;
    if (cle.startsWith('cadre-'))
      return h(
        Box,
        { flexShrink: 0, borderStyle: cle.slice(6), borderColor: teinte, paddingX: 1 },
        h(Text, {}, dit),
      );
    switch (cle) {
      case 'texte':
        return h(Text, {}, dit);
      case 'gras':
        return h(Text, { weight: 'bold' }, dit);
      case 'attenue':
        return h(Text, { dimColor: true }, dit);
      case 'etat':
        return h(Text, { color: coul[i.etat] }, dit);
      case 'quatre':
        return h(
          Box,
          { flexDirection: 'row', flexWrap: 'wrap', columnGap: 2 },
          ...(['ok', 'cours', 'att', 'rouge'] as const).map((e) =>
            h(Text, { key: 'etat-' + e, color: coul[e], weight: 'bold' }, motDEtat(e)),
          ),
        );
      case 'italique':
        return h(Text, { italic: true }, dit);
      case 'souligne':
        return h(Text, { underline: true }, dit);
      case 'barre':
        return h(Text, { strikethrough: true }, dit);
      case 'inverse':
        return h(Text, { inverse: true }, dit);
      case 'petit':
        return terminal ? null : h(Text, { size: 'caption' }, dit);
      case 'grand':
        return terminal ? null : h(Text, { size: 'heading' }, dit);
      case 'chasse':
        return terminal ? null : h(Text, { mono: true }, dit);
      case 'chiffres':
        return terminal ? null : h(Text, { tabular: true }, dit);
      case 'fond':
        return h(Box, { flexShrink: 0, paddingX: 1, backgroundColor: teinte }, h(Text, {}, dit));
      case 'progress':
        return p !== null && typeof Progress === 'function'
          ? h(Progress, {
              label: i.mot,
              value: Math.min(1, Math.max(0, p / 100)),
              valueText: i.valeur,
              ...(coul[i.etat] ? { color: coul[i.etat] } : {}),
            })
          : null;
      case 'svg-barre':
      case 'svg-jauge':
        return !terminal && p !== null && typeof Svg === 'function'
          ? h(Svg, {
              alt: dit,
              width: SVG_L,
              height: SVG_H,
              source: cle === 'svg-barre' ? svgBarre(p, i.etat) : svgJauge(p, i.etat),
            })
          : null;
      case 'raster-courbe':
        return terminal && p !== null && typeof Raster === 'function'
          ? h(Raster, {
              key: 'courbe-' + i.id,
              columns: COLONNES_RASTER,
              rows: 2,
              cells: courbeRaster(p, i.etat),
            })
          : null;
      case 'raster-chaleur':
        return terminal && p !== null && typeof Raster === 'function'
          ? h(Raster, {
              key: 'chaleur-' + i.id,
              columns: COLONNES_RASTER,
              rows: 1,
              cells: chaleurRaster(p),
            })
          : null;
      case 'md-tableau':
        return typeof Markdown === 'function'
          ? h(Markdown, { text: `| ${i.mot} |\n| --- |\n| ${i.valeur} |` })
          : null;
      case 'md-liste':
        return typeof Markdown === 'function'
          ? h(Markdown, { text: `- **${i.valeur}** ${i.mot}\n- *${motDEtat(i.etat)}*` })
          : null;
      default:
        return null;
    }
  };

  const sections: Noeud[] = [];
  for (const i of infos) {
    sections.push(
      h(
        Box,
        { key: 'cat-titre-' + i.id },
        h(
          Text,
          { weight: 'bold', color: TEINTE_TETE },
          capitales(`${c.titre} · ${i.mot}`, o.langue) + (o.exemple ? ' · ' + c.exemple : ''),
        ),
      ),
    );
    for (const { cle } of lignesDuCatalogue(o.surface)) {
      const ech = echantillon(cle, i);
      if (!ech) continue;
      sections.push(
        h(
          Box,
          { key: `cat-${i.id}-${cle}`, flexDirection: 'row', alignItems: 'center', columnGap: 1 },
          h(
            Box,
            { key: `nom-${i.id}-${cle}`, width: NOM_CAT, flexShrink: 0 },
            h(Text, { dimColor: true, wrap: 'truncate-end' }, noms(cle)),
          ),
          ech,
        ),
      );
    }
  }
  const el = h(Box, { key: 'feedzy-bande', flexDirection: 'column' }, ...sections);
  return typeof el === 'object' && el !== null ? el : null;
}
