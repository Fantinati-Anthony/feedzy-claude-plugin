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
 *   `FEEDZY_MCP_PAQUET` remplace `@feedzy/mcp@<version exacte>` pour npx : une autre version, ou une archive de `npm pack`.
 *
 * NPX NE PART JAMAIS DU DOSSIER DU PROJET (audit de sécurité du 27/11/2026, A) : un dépôt piégé (son `node_modules`, son
 * `.npmrc`) ou une version future du registre prenait la place du vrai serveur, avec la phrase de récupération et le jeton
 * du pont dans son environnement. Le paquet est demandé à sa version EXACTE, depuis `~/.feedzy/npx` (créé s'il manque,
 * avec un `package.json` à lui) en dossier courant et en `--prefix` — `choisir-serveur.mjs` dit pourquoi les deux.
 *
 * Le serveur d'un chemin tourne DANS ce processus (son entrée démarre à l'import) : rien à relayer. Le paquet passe par
 * npx, en enfant qui hérite de stdin, stdout et stderr — le flux MCP ne transite pas par ce fichier. Sous Windows, npx est
 * un `npx.cmd`, que Node ne lance plus sans shell : le shell, avec des arguments que ce fichier écrit lui-même.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import choisirServeur from './choisir-serveur.mjs';

/** Un argument pour le shell de Windows : entre guillemets s'il porte un espace ou un caractère qu'il interprète. */
const pourCmd = (/** @type {string} */ a) => (/[\s&|<>^()"]/.test(a) ? '"' + a.replace(/"/g, '""') + '"' : a);

async function main() {
  const racinePlugin = join(dirname(fileURLToPath(import.meta.url)), '..');
  const choix = choisirServeur({
    env: process.env,
    racinePlugin,
    existe: existsSync,
    maison: homedir(),
    cwd: process.cwd(),
  });
  if (choix.type === 'erreur') {
    console.error('[feedzy-mcp] ' + choix.message);
    process.exit(1);
  }
  if (choix.type === 'fichier') {
    await import(pathToFileURL(choix.chemin).href);
    return;
  }
  // Le dossier privé d'où part npx : sans lui, npm remonterait vers un parent — on s'arrête plutôt que de lancer d'ailleurs.
  try {
    mkdirSync(choix.dossier, { recursive: true, mode: 0o700 }); // audit 27/11 (piste 14) : ~/.feedzy à toi seul
    const paquetJson = join(choix.dossier, 'package.json');
    if (!existsSync(paquetJson))
      writeFileSync(
        paquetJson,
        JSON.stringify(
          { name: 'feedzy-npx', private: true, description: 'Le dossier d’où le plugin Feedzy lance npx.' },
          null,
          2,
        ) + '\n',
      );
  } catch (e) {
    console.error(
      '[feedzy-mcp] ' +
        choix.dossier +
        ' : impossible de le préparer (' +
        (e instanceof Error ? e.message : e) +
        ')',
    );
    process.exit(1);
  }
  const envEnfant = { ...process.env, ...choix.env };
  const windows = process.platform === 'win32';
  const enfant = spawn('npx', windows ? choix.args.map(pourCmd) : choix.args, {
    stdio: 'inherit',
    shell: windows,
    windowsHide: true,
    cwd: choix.dossier,
    // B16-3 : le cmd.exe de `shell: true` ne cherche pas `npx` dans le dossier courant (faux npx.exe à la racine d'un dépôt).
    env: windows ? { ...envEnfant, NoDefaultCurrentDirectoryInExePath: '1' } : envEnfant,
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
