# Feedzy.ai pour Claude Code

Le plugin de [Feedzy.ai](https://feedzy.ai) pour Claude Code. Il apporte le serveur MCP de Feedzy (`@feedzy/mcp`, lancé
par `npx`), te montre le quota de ton abonnement Claude dans la ligne de Claude Code, lance dans la conversation ce que tu
envoies depuis l'extension Feedzy, montre les sous-agents et les tâches sur le Feed que la conversation traite, et fournit
trois sous-agents (research, build, review) et la commande `/feedzy`.

## L'installer

Dans une session Claude Code :

```
/plugin marketplace add Fantinati-Anthony/feedzy-claude-plugin
/plugin install feedzy@feedzy
```

Il te faut **Node.js 20 ou plus récent** (pour `npx`) et l'extension Feedzy.ai pour Chrome ou Edge. Pose ensuite le jeton
du pont — celui que l'extension affiche dans **Réglages → MCP** — dans `/plugin` → feedzy → « Configure options »
(Claude Code le range dans son magasin de secrets). Sans l'extension, le mode dossier : l'option « Dossier synchronisé ».

## Le mettre à jour

```
/plugin marketplace update feedzy
```

## Ce qui sort de ta machine

Le quota ne la quitte pas. Le serveur MCP parle à l'extension sur la boucle locale (127.0.0.1) ; la vue des agents part
dans le Feed, chiffrée. Le détail : https://feedzy.ai/privacy

---

**English.** The Feedzy.ai plugin for Claude Code. Install it with `/plugin marketplace add Fantinati-Anthony/feedzy-claude-plugin` then
`/plugin install feedzy@feedzy`. It needs Node.js 20+ and the Feedzy.ai browser extension; set the bridge token shown
in the extension (Settings → MCP) in `/plugin` → feedzy → "Configure options".
