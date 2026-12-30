# magpie-quotas

A paseo plugin: a pill above the composer opens a dialog with every magpie account's quota, resets, state and agents at
work, in three views. The plugin sits at the repository root (`paseo-plugin.json`, `index.server.ts`,
`index.client.tsx`, `server/`, `client/`, `shared/`).

## Hard rules

1. **Closed means closed.** No request, timer or subscription while the dialog is closed or the app is hidden, on the
   client or the server. So the pill shows no number: it would have to read for it.
2. **Keys and addresses stay on the server.** `providers.json` holds API keys: only `readGroups` touches it. Vendor texts
   go through `mask`, names through `names`. Log lines carry counts and parts, never accounts.
3. **No guess looks like a reading.** What could not be read is a dash or a line that says so, never 0 or "free".
4. **Only `quotas` is indispensable.** Any other part may fail alone; the board names it in `missing` and the rest shows.
5. **Read only.** The one write is `POST quotas/refresh`, when the user presses the button. Never switch accounts, spend
   resets or edit rules.
6. **One call fits into 30 s**, where the daemon ends a plugin's request. The refresh (18 s) runs beside the agent list,
   then the values it left are read with `quotas?kept=1` (8 s). Without a refresh the quotas get 14 s: magpie itself
   waits up to 12 s for a slow provider. A dialog with no board to show first asks for a `quick` one: the kept quotas,
   without today's use and without the search for the chat's last request. The whole one follows at once. A chat opened
   for the first time borrows the accounts another chat read last (`lastFor`), with their age.
7. **GitHub only.** No `npm publish`, no paseo plugin registry. `package.json` keeps `"private": true`. Push only when
   the owner asks.
8. **Build against the oldest daemon supported** (`requirements.paseo` in `paseo-plugin.json`), not the newest CLI.
9. **Never restart the daemon from a script.** Load with `paseo plugin install <absolute path>`, pick up changes with
   `paseo plugin reload magpie-quotas`, read the output with `paseo plugin logs magpie-quotas`.
10. Everything in this repository is in English. UI strings live in `shared/text.ts`, English and German with the same
    keys. Paseo has no German of its own, so the plugin does not use its translations.
11. **No private data** in tracked files, pictures or commits: no real accounts, folders, agent titles or usage. Examples
    use invented names at `example.com`.

## Checks

`npm test` and `npm run typecheck`. CI (`.github/workflows/ci.yml`) runs both on every push to `main` and on every pull
request. New logic starts with a failing test; it belongs in `shared/` or `server/`, where it can be tested without a
screen.

## Releases

`npm version <patch|minor|major> --no-git-tag-version` sets the version in `package.json` and `package-lock.json`. When
that commit reaches `main`, CI tags it `v<version>` and creates the GitHub release.

## Layout

| Path | Content |
| --- | --- |
| `shared/contracts.ts` | zod schemas and types of the board, the read RPC, the device's settings |
| `shared/windows.ts` | what a window's name says, its reading and tone, the forecast |
| `shared/state.ts` | an account's state, its two shown windows, the order inside a provider, a board for another chat |
| `shared/timeline.ts` | positions, ticks and lanes of the timeline |
| `shared/describe.ts` | an account in words: values, trouble, hint, spoken label, a provider's counts |
| `shared/format.ts`, `shared/text.ts` | dates and numbers, and all UI strings, per language |
| `server/magpie.ts` | magpie's gateway and files, checked at this boundary |
| `server/session.ts` | which account a session is on |
| `server/rules.ts` | magpie's groups and pause rules, and which accounts they keep a chat off; where the file does not settle it, none |
| `server/names.ts` | display names and masking |
| `server/board.ts` | joins all of it into one board |
| `client/poller.ts` | when the dialog reads; no React |
| `client/dialog.tsx` | the dialog: its height, switcher, filter, footer, and what shows when magpie does not answer |
| `client/overview.tsx`, `table.tsx`, `timeline.tsx`, `details.tsx` | the views and an account's details |
| `client/parts.tsx`, `look.ts`, `tint.ts`, `motion.tsx` | shared pieces, colours and movement |
| `client/logos.ts`, `logo-data.ts` | provider logos by magpie's provider id |
| `client/pill.tsx`, `settings.tsx`, `language.ts` | the pill, the settings screen, this device's language and view |
| `test/` | `node --test` tests, one file per module; `fixtures.ts` holds invented data |
