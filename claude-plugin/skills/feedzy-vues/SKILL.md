---
name: feedzy-vues
description: Show the human live, structured data on a Feedzy feedback item with the feedzy_view tool (open merge requests and their CI, several sub-agents and their tasks, counts, a timeline) instead of pasting a table in a comment. Use when you work on a Feedzy Feed and have data the human should watch change.
---

# Feedzy live views — send data, Feedzy draws it

When you work on a Feedzy feedback item (a "Feed") and you have **structured data the human should watch while you
work**, call `feedzy_view` instead of writing a Markdown table in `feedzy_comment`:

- the open merge requests and their CI / review state;
- a research run by several sub-agents: what each one found (where each one IS already shows by itself — see « When
  not to »);
- counts (tests passed / total, coverage), a timeline of what happened, a handful of links.

Feedzy draws it: a bubble in the Feed's thread, a `📊 title · summary` badge on its card, the full view in the viewer.

## Update it in place

Call `feedzy_view` **again with the same `key`** every time the data changes: the same bubble is updated, no new
message is posted, and the card follows. An identical view writes nothing, so re-sending is cheap. Use a new `key`
only for a different view (`mr`, `agents`, `tests`…).

## What to send

```json
{
  "id": "dem_…",
  "view": {
    "key": "mr",
    "title": "Open merge requests",
    "summary": "1 failing",
    "blocks": [
      {
        "type": "table",
        "columns": ["MR", "Branch", "CI", "Review"],
        "rows": [
          [
            { "text": "!42 VAT", "link": "https://gitlab.example/…/42" },
            "fix/vat",
            { "text": "pipeline 812", "state": "failed" },
            { "state": "waiting" }
          ],
          ["!43 Cart", "feat/cart", { "state": "ok" }, { "text": "2 approvals", "state": "done" }]
        ]
      }
    ]
  }
}
```

- Blocks: `table`, `list`, `tree` (nodes with `children`, 4 levels), `metrics` (`label`, `value`, `total`, `unit`),
  `timeline` (`when` in milliseconds or ISO, `text`), `text` (plain), `links` (`text`, `url`).
- States are a closed list — `done`, `in_progress`, `waiting`, `blocked`, `error`, `ok`, `failed`, `info` — always
  shown as a word with an icon, never as a bare colour.
- No HTML, no Markdown, no styles: plain text, numbers and `http(s)` links. What was cut (sizes are bounded) comes back
  in `truncated`.
- `summary` is the one line the card shows: keep it short and specific ("1 failing", "7/11 tasks done").

## The Feed's tracking header: a `badges` block

A `badges` block does not draw in the bubble's body: it feeds the Feed's **tracking header**, pinned above its thread
and summed up on its card. Use it for the few facts the human glances at — your **branch**, its **CI**, an **estimated
time left**, one **link** (the MR, the deployed preview):

```json
{
  "key": "mr",
  "title": "fix/vat",
  "blocks": [
    {
      "type": "badges",
      "items": [
        { "kind": "branch", "value": "fix/vat" },
        { "kind": "ci", "value": "pipeline 812", "state": "failed", "link": "https://gitlab.example/…/812" },
        { "kind": "eta", "value": 20 },
        { "kind": "link", "value": "!42", "link": "https://gitlab.example/…/42" }
      ]
    }
  ]
}
```

- Eight closed kinds, ONE badge per kind: `branch`, `ci`, `agents`, `tokens` (a number: % of the human's window),
  `model` ("Opus · high"), `link` (`link` required), `eta` (a number of minutes, shown "≈"), `skill`. The kind picks
  the icon; you never send one. A short `value` (40 characters), an optional `state` from the list above.
- The latest badge of each kind across ALL the Feed's views wins: put a badge in the view that owns the fact (the CI in
  your `mr` view), and update it in place like any view.
- `model`, `tokens`, `skill` and `agents` are posted BY THE PLUGIN, in its own view `tete` ("Claude Code"): do not
  send them, and do not use the key `tete`.

## Say where it comes from: `source`

Showing the **open pull / merge requests and their CI**, or the **latest CI runs**, of a GitHub or GitLab repository?
You may add a read-only `source` — Feedzy shows it under the view as its provenance:

```json
{
  "key": "mr",
  "title": "Open merge requests",
  "source": { "forge": "github", "repo": "acme/shop", "what": "mr" },
  "blocks": []
}
```

`what`: `mr` (open PRs / MRs and their CI) or `ci` (the latest CI runs). `repo`: `owner/name` (GitLab:
`group/subgroup/project`). **Feedzy never re-reads the forge itself** — GitHub and GitLab left the extension on
18/10/2026: `source` is a label, and keeping the view current is your job. **The rule: each time you tick a step of your
plan (`feedzy_plan` with a step's `done` flipped), read the forge again (`gh`, `glab`, or its API) and send every sourced
view you posted again, with the SAME `key`** — the same bubble changes, and an unchanged view writes nothing. Do it once
more before your final report. The Feedzy plugin reminds you after each ticked step, naming the views to send again.
When you stop, the view stays as you left it, and the bubble shows its age ("updated …
ago"). Only you can update it: Feedzy refuses a view of yours rewritten by anyone else.

## Citing a Feed or one of its pieces

`feedzy_get_feedback` returns `lien` for the Feed, and a `libelle` (`📷 #2.3 · …`, the numbering the prompt uses) for
each of its references — its own `refs` and every comment's `refs`.

- **Inside Feedzy, cite a piece by its number** — Feedzy shows that piece's chip right there, one click from it:
  `chip: "2.3"` in a view's table cell, list or timeline item, or tree node (`{ "text": "the Pay button", "chip": "2.3" }`,
  or `{ "chip": "2.3" }` alone; add `feed` for a piece of another Feed); `[#2.3]` in a `feedzy_plan` step or in a
  `feedzy_ask` intro, question, option or why, or in a `feedzy_comment`. A number that matches no piece stays plain text.
- **Outside Feedzy, put a link** — a PR or commit message, an artifact, a doc, your own plan: a Markdown link labelled
  with the `libelle`. The Feed's link is its `lien`; a piece's is `<lien>/<number>~<id>` — its number without the `#`,
  then `~`, then the `id` of the reference itself (one of the Feed's own `refs`) or of the comment that carries it —
  followed, when that reference has an `id` of its own, by `~` and that `id`
  (`[📷 #3.2 · visible](https://app.feedzy.ai/l/#dem-42/3.2~cmt-7f3a~k2m9x4p0q1r7)`). One click opens Feedzy on that exact
  piece — still the same one after a comment is deleted, or a reference removed from it —, on the machine that has the
  Feed, and with Max Cloud in the web dashboard too, on any device, for every teammate who can read it. The link carries
  ids only, in the
  URL fragment: nothing readable leaves.

## Work that runs for minutes, with no Feed linked

A CI, an e2e run, a build in a conversation that works on no Feed: leave `id` out and send `key: "avancement"` anyway
(what runs, done / total, an `eta` badge). With no Feed linked to this conversation, Feedzy draws it under the
conversation's own line in the human's Fil ("At work") — kept in memory, on no Feed — until the work ends, or 15
minutes after your last send. Any other key with no Feed linked is still refused (`no_linked_feed`).

## When not to

- Your own sub-agents and tasks → nothing to do: the Feedzy plugin already shows them by itself, as the view
  `agents-<conversation>` (one per conversation; `agents` when the conversation has no id) on the Feed this conversation
  works on. Do not post that view yourself, and do not use a key that starts with `agents` for another view — the plugin
  would overwrite it. Same for the view `tete` (the tracking header's model, quota, skill and running sub-agents).
- Prose (what you changed, why) → `feedzy_comment`.
- Your own steps → `feedzy_plan`.
- A question the human must answer → `feedzy_ask`.
- A Feed that came from a public form is refused (`feed_widget`).
