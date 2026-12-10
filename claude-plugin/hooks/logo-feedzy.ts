// Feedzy.ai pour Claude Code — LE VRAI LOGO FEEDZY, en chaîne (9/12/2026) : `brand/feedzy-mark.svg` du dépôt recopié tel quel
// (deux crochets au dégradé violet → cyan, deux tirets et l'étincelle), que la bande dessine à côté du mot « Feedzy » sur le
// bureau, VS Code et le téléphone (`bande.ts`, `dessinerDeux`). Le module de crochets n'a ni disque à lui ni import d'image : la
// source vit ici. Une seule retouche : une feuille `@media (prefers-color-scheme: light)` peint les tirets et l'étincelle comme
// `brand/feedzy-mark-light.svg` (#250126) — blancs, ils disparaîtraient sur un thème clair qui la suit ; sans elle, le dessin
// est celui du fichier, au caractère près. Recopie le fichier ici s'il change (le test vérifie le dégradé et les formes).
export const LOGO_FEEDZY_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="64 0 232 232" role="img" aria-label="Feedzy">' +
  '<style>@media (prefers-color-scheme: light){.fz-d{fill:#250126}}</style>' +
  '<defs><linearGradient id="fz-grad-1" gradientUnits="userSpaceOnUse" x1="82" y1="196" x2="278" y2="74">' +
  '<stop offset="0" stop-color="#7c44fb"/><stop offset=".21" stop-color="#a254fb"/><stop offset=".63" stop-color="#4275fb"/>' +
  '<stop offset="1" stop-color="#01cafa"/></linearGradient></defs>' +
  '<g fill="none" stroke="url(#fz-grad-1)" stroke-width="32" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M152 48H128C108.12 48 92 64.12 92 84V148C92 167.88 108.12 184 128 184H152"/>' +
  '<path d="M208 48H232C251.88 48 268 64.12 268 84V148C268 167.88 251.88 184 232 184H208"/></g>' +
  '<rect class="fz-d" x="118" y="108" width="28" height="16" rx="8" fill="#ffffff"/>' +
  '<rect class="fz-d" x="214" y="108" width="28" height="16" rx="8" fill="#ffffff"/>' +
  '<path class="fz-d" d="M180 90Q183.64 112.36 206 116Q183.64 119.64 180 142Q176.36 119.64 154 116Q176.36 112.36 180 90Z" fill="#ffffff"/>' +
  '</svg>';

/** La taille du logo dans la bande, en pixels CSS : celle d'une ligne de texte. */
export const LOGO_PX = 16;
