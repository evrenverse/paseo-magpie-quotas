# Magpie quotas for Paseo

Which account still has room, when is the full one back, and which one is this chat on? One click above the composer
answers it, for every account [magpie](https://usemagpie.ai) routes your [Paseo](https://paseo.sh) agents to.

<p>
  <img src="docs/images/overview.png" width="32%" alt="Overview: the chat's own account on top, free accounts as tiles, full ones with the time they are back">
  <img src="docs/images/table.png" width="32%" alt="Table: one row per account with its windows and their resets">
  <img src="docs/images/timeline.png" width="32%" alt="Timeline: every reset of the next 5 hours and the next 7 days">
</p>

The pictures show invented accounts and numbers.

- **Three views** to switch between: overview, table and timeline. The last one you chose comes back.
- **This chat first:** the account it runs on, how full that is, and whether it fills up before its reset at this pace.
- **Agents per account:** how many are at work on each one right now, and which.
- **Your routing rules count:** accounts that magpie's groups or folder rules keep this chat off are listed apart, with
  the reason, and never counted as free.
- **Every provider magpie reads:** subscriptions with their windows, API keys with their balance. Accounts whose
  provider tells no quota are named below them.
- **Live while you look, silent otherwise:** it reads every 15 seconds while the dialog is open. Closed or hidden, it
  sends nothing and runs no timer.

The texts are in English and German.

## Install

```sh
paseo plugin add git:evrenverse/paseo-magpie-quotas
```

You need:

- a Paseo daemon 0.21.1 or newer with plugins switched on; Paseo ships with them off:

  ```sh
  paseo daemon config set pluginsEnabled true
  ```

- magpie on the same computer as the daemon, with its gateway running. The plugin finds the gateway's port in magpie's
  own settings.

To install a release instead of `main`, add its tag, for example `--ref v0.1.0`. The
[releases](https://github.com/evrenverse/paseo-magpie-quotas/releases) list every version. A plain `update` offers
`main` again, so name the release there too.

## Update and remove

```sh
paseo plugin update magpie-quotas                # review and apply what is on main
paseo plugin update magpie-quotas --ref v0.1.0   # switch to a release
paseo plugin remove magpie-quotas
```

## Use

- Press the gauge above an agent's composer, or `Mod+Shift+L`. On a phone the dialog is a bottom sheet.
- Press an account for its details: every window with the time left until its reset, the agents at work, today's requests, when magpie
  last read it, plan and rule.
- **Read all again** asks magpie to read every account at its provider now. magpie does that at most every 30 seconds.
  Without it, magpie re-reads the accounts in use within seconds and idle ones about every ten minutes; "Read at" in the
  details tells how old a value is.
- The language follows your device: German if it is German, else English. **Settings → Quotas** sets it for this device.

### What the words mean

| | |
| --- | --- |
| free | none of its windows is full |
| full | a window is at 98 % or more, which is where magpie stops using an account. Windows that count only one model or purpose do not make an account full, unless it has no others and all of them are; nor do windows with bought credits behind them |
| at this pace full around … | the use so far, spread evenly over the window's time, reaches 98 % before the reset |
| not allowed here | the chat's magpie group does not use the account, or a rule pauses it in the chat's folder |
| no quota to read | accounts whose provider tells magpie no quota, with the agents at work on them |
| not assigned | agents at work whose account magpie has not noted, for example because they do not go through magpie |

## Limits

- Rules that pause an account by anything but the folder (time, agent, amount), and members kept for a rule, are
  mentioned in the account's details and not applied.
- A group that magpie fills by itself, by a pattern or a template for example, can hold more than its file says. For a
  chat in one, no account is shown as not allowed.
- A chat's account is known for about a day after its last request.
- A portable magpie keeps its files elsewhere. The quotas still show if it listens on the default port 3425; the chat's
  account, agents and rules do not.
- It has been used with Claude and ChatGPT subscriptions. The other providers are covered by tests with invented data
  only. If one of yours looks wrong, please [open an issue](https://github.com/evrenverse/paseo-magpie-quotas/issues).

## What it does on your machine

Paseo runs plugins unsandboxed, so here is everything this one touches, and only while the dialog is open:

- It asks magpie's gateway on `127.0.0.1` for quotas, accounts, requests in flight and today's usage, and for a chat
  that magpie's files do not know, for that chat's last requests. These are reads.
- **Read all again** is the one request that makes magpie do something: it reads your accounts at their providers.
- It reads three files in magpie's settings folder (`$XDG_CONFIG_HOME/magpie`, else `~/.config/magpie`):
  `gateway.json` for the port, `affinity.json` for the account each session is on, and `providers.json` for the groups
  and their rules. `providers.json` also holds your API keys; only the groups are kept from it (`readGroups` in
  `server/rules.ts`), and nothing else of it is stored, logged or sent.
- It asks Paseo for its list of agents: title, folder, model, status and session.
- The app gets display names, never whole e-mail addresses. Addresses and keys inside a provider's own messages are
  masked first.
- It writes no files. The chosen view and language are kept by the Paseo app on your device.
- It sends nothing to anyone but your own magpie.

## Development

```sh
npm ci
npm test
npm run typecheck
paseo plugin install "$PWD"          # load this checkout
paseo plugin reload magpie-quotas    # pick up changes
```

Tests run TypeScript directly with `node --test`, so they need Node 22.18 or newer.

## License

[MIT](LICENSE). The provider logos come from [Lobe Icons](https://github.com/lobehub/lobe-icons), see
[THIRD_PARTY.md](THIRD_PARTY.md). This plugin is not affiliated with magpie, Paseo or any provider.
