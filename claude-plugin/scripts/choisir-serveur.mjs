// @ts-check
/**
 * CE QUE LE PLUGIN LANCE COMME SERVEUR MCP, DÉCIDÉ SANS RIEN LANCER (FZ-271, 5/11/2026) — l'entrée est `serveur-mcp.mjs`,
 * qui dit pourquoi et les valeurs de `FEEDZY_MCP_SERVEUR`. Séparé d'elle pour que les tests l'importent sans démarrer
 * de serveur.
 */
import { isAbsolute, resolve } from 'node:path';

/** Le binaire du paquet (`bin` de `mcp/package.json`) : `npx --package` le demande par son nom. */
const BINAIRE = 'feedzy-mcp';

/**
 * Ce que le plugin lance, décidé sans rien lancer.
 * @param {{ env: Record<string, string | undefined>, racinePlugin: string, existe: (chemin: string) => boolean }} p
 * @returns {{ type: 'fichier', chemin: string } | { type: 'npx', args: string[] } | { type: 'erreur', message: string }}
 */
export default function choisirServeur({ env, racinePlugin, existe }) {
  const reglage = String(env.FEEDZY_MCP_SERVEUR || '').trim() || 'auto';
  const depot = resolve(racinePlugin, '..', 'mcp', 'src', 'index.js');
  const paquet = String(env.FEEDZY_MCP_PAQUET || '').trim() || '@feedzy/mcp';
  const npx = { type: /** @type {const} */ ('npx'), args: ['-y', '--package=' + paquet, '--', BINAIRE] };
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
