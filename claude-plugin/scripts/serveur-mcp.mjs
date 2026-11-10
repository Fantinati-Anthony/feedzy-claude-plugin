#!/usr/bin/env node
// @ts-check
/**
 * LE SERVEUR MCP DU PLUGIN : LE PAQUET PUBLIÉ CHEZ TOUT LE MONDE, CELUI DU DÉPÔT POUR QUI L'A À CÔTÉ (FZ-271, 5/11/2026).
 *
 * Le manifeste lançait `node ${CLAUDE_PLUGIN_ROOT}/../mcp/src/index.js` : le serveur DU DÉPÔT, à côté du plugin. Ça ne
 * marche que pour un plugin lu EN PLACE (`--plugin-dir`, la place de marché locale) ; une place qui COPIE le plugin dans
 * son cache n'emporte pas `mcp/`, et le serveur échouait chez un inconnu. Une commande fixe ne sait pas choisir : le
 * manifeste lance donc ce fichier, qui choisit.
 *
 *   · `FEEDZY_MCP_SERVEUR` absent ou `auto` : le serveur du dépôt s'il est à côté du plugin, sinon `npx -y @feedzy/mcp` ;
 *   · `npm` : le paquet, même à côté du dépôt — ce que vit un inconnu ;
 *   · `depot` : le serveur du dépôt, ou une erreur qui le dit s'il n'est pas là ;
 *   · un chemin absolu vers un `.js` : ce fichier (un serveur d'un autre dossier de travail).
 *   `FEEDZY_MCP_PAQUET` remplace `@feedzy/mcp` pour npx : une version épinglée, ou une archive de `npm pack` à essayer.
 *
 * Le serveur d'un chemin tourne DANS ce processus (son entrée démarre à l'import) : rien à relayer. Le paquet passe par
 * npx, en enfant qui hérite de stdin, stdout et stderr — le flux MCP ne transite pas par ce fichier. Sous Windows, npx est
 * un `npx.cmd`, que Node ne lance plus sans shell : le shell, avec des arguments que ce fichier écrit lui-même.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import choisirServeur from './choisir-serveur.mjs';

/** Un argument pour le shell de Windows : entre guillemets s'il porte un espace ou un caractère qu'il interprète. */
const pourCmd = (/** @type {string} */ a) => (/[\s&|<>^()"]/.test(a) ? '"' + a.replace(/"/g, '""') + '"' : a);

async function main() {
  const racinePlugin = join(dirname(fileURLToPath(import.meta.url)), '..');
  const choix = choisirServeur({ env: process.env, racinePlugin, existe: existsSync });
  if (choix.type === 'erreur') {
    console.error('[feedzy-mcp] ' + choix.message);
    process.exit(1);
  }
  if (choix.type === 'fichier') {
    await import(pathToFileURL(choix.chemin).href);
    return;
  }
  const windows = process.platform === 'win32';
  const enfant = spawn('npx', windows ? choix.args.map(pourCmd) : choix.args, {
    stdio: 'inherit',
    shell: windows,
    windowsHide: true,
  });
  enfant.on('error', (e) => {
    console.error('[feedzy-mcp] npx introuvable (' + e.message + ') : installe Node.js 20 ou plus récent');
    process.exit(1);
  });
  for (const signal of /** @type {const} */ (['SIGINT', 'SIGTERM']))
    process.on(signal, () => enfant.kill(signal));
  enfant.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
}

await main();
