---
name: feedzy
description: Work through your Feedzy.ai queue. Use when the user types /feedzy or asks what Feedzy has waiting for them — reads the Feeds that wait on the agent, proposes the next one, and says how to reconnect the extension bridge when it does not answer.
---

# /feedzy — ta file Feedzy

Tu parles à quelqu'un qui a installé le plugin Feedzy.ai, pas à quelqu'un qui le code. Réponds dans sa langue, simplement.

1. **Lis la file.** Appelle `feedzy_list_feedback` avec `awaiting: "agent"` : ce sont les Feeds où l'utilisateur a parlé en
   dernier et attend ta réponse.
2. **Propose le suivant.** Montre en quelques lignes (titre, une phrase de contexte) les Feeds trouvés et recommande-en
   UN, le plus ancien ou le plus urgent. Ne commence pas sans son accord, sauf s'il n'y en a qu'un et qu'il l'a demandé.
3. **Travaille-le** : `feedzy_get_feedback`, puis `feedzy_plan` avant de commencer, `feedzy_comment` et `feedzy_resolve` à la fin.
   Un Feed à chips élément : une fois corrigé, `feedzy_revoir` AVANT `feedzy_resolve` (« shipped ») ; poste la comparaison avec `feedzy_comment` (images légendées `#2 ✓` / `#2 ✗ pourquoi`, l'humain les voit en paires Avant | Après) ; un ✗ = pas livré.
4. **La file est vide ?** Dis-le en une phrase ; propose `feedzy_list_feedback` sans filtre pour voir les autres Feeds.

## Si l'extension ne répond pas

Les outils `feedzy_*` échouent, ou la liste reste vide alors que l'extension montre des Feeds : le pont n'est pas relié.

- Dans l'extension Feedzy, ouvre **Réglages › Claude Code et envoi › Brancher Claude Code** et copie le **jeton du pont** (« Copier le jeton »).
- Colle-le dans l'option `bridge_token` du plugin : `/plugin` → Feedzy → configurer ; ou, avant de lancer Claude Code,
  la variable d'environnement `FEEDZY_BRIDGE_TOKEN`.
- Redémarre Claude Code (le serveur ne relit pas le jeton en route), puis retape `/feedzy`.

Les montrer vivants : `feedzy-vues`.
