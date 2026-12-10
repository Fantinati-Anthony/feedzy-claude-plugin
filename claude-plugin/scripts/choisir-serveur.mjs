// @ts-check
/**
 * CE QUE LE PLUGIN LANCE COMME SERVEUR MCP, DÉCIDÉ SANS RIEN LANCER (FZ-271, 5/11/2026) — l'entrée est `serveur-mcp.mjs`,
 * qui dit pourquoi et les valeurs de `FEEDZY_MCP_SERVEUR`. Séparé d'elle pour que les tests l'importent sans démarrer
 * de serveur.
 */
import { isAbsolute, join, resolve } from 'node:path';

/** Le binaire du paquet (`bin` de `mcp/package.json`) : `npx --package` le demande par son nom. */
const BINAIRE = 'feedzy-mcp';

/**
 * LA VERSION EXACTE DU SERVEUR QUE LE PLUGIN DEMANDE À NPX (audit de sécurité du 27/11/2026, A) — celle de
 * `mcp/package.json`, que `tests/claude-plugin-serveur.test.js` tient égale : la copie d'une place n'emporte pas `mcp/`,
 * le lanceur ne peut pas la lire là. Un nom nu (`@feedzy/mcp`, la plage `*`) laissait le registre du moment — ou tout
 * `@feedzy/mcp` trouvé dans l'arbre du dossier courant — décider quel code reçoit la phrase de récupération et le jeton
 * du pont. Chaque publication de `@feedzy/mcp` doit monter ce chiffre (`mcp/PUBLISHING.md`, « Publier une correction »).
 */
const VERSION = '0.3.6';

/**
 * Ce que le plugin lance, décidé sans rien lancer.
 *
 * NPX PART D'UN DOSSIER PRIVÉ DU PLUGIN (audit du 27/11/2026, A) : `<dossier personnel>/.feedzy/npx` (`dossier`, que le
 * lanceur crée avec un `package.json` à lui), en dossier courant ET en `--prefix` — jamais le dossier du projet ouvert,
 * dont npm lisait l'arbre (`node_modules` à toute profondeur, `.bin`, `.npmrc`) avant le registre. `--prefix` fixe la
 * racine locale de npm (ni remontée vers un parent, ni racine de workspaces) et lui fait sauter l'arbre global. Le serveur,
 * lui, lit son dossier de travail dans `CLAUDE_PROJECT_DIR` sinon son dossier courant (`mcp/src/session.js`) : `env`
 * (ajouté à l'environnement de l'enfant) y pose le dossier courant du lanceur quand Claude Code ne l'a pas posé, et rend
 * absolus les chemins relatifs qu'il résolvait contre lui (le dossier des options, une archive de `npm pack`).
 * @param {{ env: Record<string, string | undefined>, racinePlugin: string, existe: (chemin: string) => boolean,
 *   maison: string, cwd: string }} p — `maison` : le dossier personnel ; `cwd` : le dossier courant du lanceur.
 * @returns {{ type: 'fichier', chemin: string }
 *   | { type: 'npx', args: string[], dossier: string, env: Record<string, string> }
 *   | { type: 'erreur', message: string }}
 */
export default function choisirServeur({ env, racinePlugin, existe, maison, cwd }) {
  const reglage = String(env.FEEDZY_MCP_SERVEUR || '').trim() || 'auto';
  const depot = resolve(racinePlugin, '..', 'mcp', 'src', 'index.js');
  let paquet = String(env.FEEDZY_MCP_PAQUET || '').trim() || '@feedzy/mcp@' + VERSION;
  if (/\.(tgz|tar\.gz)$/i.test(paquet) && !isAbsolute(paquet)) paquet = resolve(cwd, paquet);
  const dossier = join(maison, '.feedzy', 'npx');
  /** @type {Record<string, string>} */
  const complement = {};
  if (!String(env.CLAUDE_PROJECT_DIR || '').trim()) complement.CLAUDE_PROJECT_DIR = cwd;
  for (const cle of ['FEEDZY_PLUGIN_FOLDER', 'FEEDZY_FOLDER']) {
    const v = String(env[cle] || '').trim();
    if (v && !isAbsolute(v)) complement[cle] = resolve(cwd, v);
  }
  const npx = {
    type: /** @type {const} */ ('npx'),
    args: ['-y', '--prefix=' + dossier, '--package=' + paquet, '--', BINAIRE],
    dossier,
    env: complement,
  };
  if (reglage === 'npm') return npx;
  if (reglage === 'auto') return existe(depot) ? { type: 'fichier', chemin: depot } : npx;
  const chemin = reglage === 'depot' ? depot : reglage;
  if (reglage !== 'depot' && !isAbsolute(chemin))
    return {
      type: 'erreur',
      message: `FEEDZY_MCP_SERVEUR vaut « ${reglage} » : attendu auto, npm, depot ou un chemin absolu vers un .js`,
    };
  if (!existe(chemin))
    return {
      type: 'erreur',
      message:
        `FEEDZY_MCP_SERVEUR=${reglage} : ${chemin} n'existe pas` +
        (reglage === 'depot' ? ' (pas de dépôt à côté du plugin)' : ''),
    };
  return { type: 'fichier', chemin };
}
