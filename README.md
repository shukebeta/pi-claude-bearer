# pi-claude-bearer

[![npm version](https://img.shields.io/npm/v/pi-claude-bearer?style=flat&logo=npm&logoColor=white)](https://www.npmjs.com/package/pi-claude-bearer)
[![CI](https://img.shields.io/github/actions/workflow/status/shukebeta/pi-claude-bearer/ci.yml?style=flat&logo=github&label=CI)](https://github.com/shukebeta/pi-claude-bearer/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=flat)](https://opensource.org/licenses/MIT)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?style=flat&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![pnpm](https://img.shields.io/badge/pnpm-%3E%3D10-F69220?style=flat&logo=pnpm&logoColor=white)](https://pnpm.io/)
[![Pi Package](https://img.shields.io/badge/Pi-Package-6366F1?style=flat)](https://pi.mariozechner.at/)

A [Pi](https://pi.mariozechner.at/) extension that improves compatibility with Claude bearer tokens, local proxy gateways, and other Anthropic-compatible upstreams while preserving Pi's normal Anthropic behavior.

## What It Does

Pi works great with Anthropic API keys out of the box.
This extension fills in the gaps for users who want to use Claude bearer tokens, local proxies, or third-party Claude-compatible vendors instead.

It keeps everything you'd expect — the built-in `anthropic` provider, the full model list, and the native `/login anthropic` flow — and layers on the compatibility fixes needed to make proxy-backed Claude sessions work reliably.

Shaping runs in a thin transport wrapper around Pi's own Anthropic transport, so it applies to every call path — the interactive loop, compaction, and any background-agent work — not just the main turn.
See [docs/architecture.md](docs/architecture.md) for how this works.

## Install

```bash
pi install npm:pi-claude-bearer
```

To try it without permanently installing:

```bash
pi -e npm:pi-claude-bearer
```

## Usage

The extension owns **only** request shaping. Auth and routing are configured
through pi-native `~/.pi/agent/models.json`, so **no `/login` is required** for
either supported deployment:

- **Native** — a real Anthropic base URL plus a real `sk-ant-oat` token
  (including a long-lived `claude setup-token` token). Pi's built-in provider
  sends the Bearer token and the Claude Code identity headers; the extension
  de-fingerprints the system prompt.
- **Gateway / proxy** — your gateway's base URL plus an opaque lookup token (a
  "nick") sent as `x-api-key`. The gateway performs the real Bearer auth and
  Claude Code disguise upstream; the extension only de-fingerprints the system
  prompt.

Both set the token (and, for the gateway, the base URL) via the provider's
`apiKey`/`baseUrl` in `models.json`. Values support `$ENV` interpolation
(`$VAR` or `${VAR}`). Every request routed through the `anthropic` provider is
shaped (billing header, system-prompt normalisation, message ordering),
regardless of token format.

### Native (`sk-ant-oat` token)

Mint a long-lived token with `claude setup-token`, expose it as an environment
variable — the conventional name is `CLAUDE_CODE_OAUTH_TOKEN` — and reference it
from `models.json`:

```bash
export CLAUDE_CODE_OAUTH_TOKEN=sk-ant-oat01-...
```

```json
{
  "providers": {
    "anthropic": {
      "apiKey": "$CLAUDE_CODE_OAUTH_TOKEN"
    }
  }
}
```

Pi resolves `$CLAUDE_CODE_OAUTH_TOKEN` at launch, sends it as a Bearer token with
the Claude Code identity headers, and the model is usable without `/login`.
Relaunch pi to pick up a rotated token.

### Gateway / rotating proxy

Routing Anthropic requests through a local gateway lets you spread load across
multiple Claude Pro/Max accounts, so one account's 5-hour usage window expiring
mid-session doesn't interrupt your work. It is designed to work with
[shukebeta/agent-quota-gateway](https://github.com/shukebeta/agent-quota-gateway),
a gateway that rotates across multiple Anthropic accounts automatically, and
also works with other Anthropic-compatible gateways that expose an Anthropic
Messages API.

Point the provider at the gateway and pass the gateway's lookup nick as
`apiKey`. Because the nick is not an `sk-ant-oat` token, Pi sends it as
`x-api-key` (not Bearer) and skips its own Claude Code disguise; the gateway
uses the nick to look up the real upstream token, swaps in the real URL and
Bearer token, and forwards to Anthropic:

```json
{
  "providers": {
    "anthropic": {
      "baseUrl": "http://your-gateway-host:port",
      "apiKey": "your-nick"
    }
  }
}
```

You can also interpolate the nick from the environment with
`"apiKey": "$YOUR_NICK_ENV"`. No `/login` and no stored `oauth` credential are
required. Since Pi skips its disguise in this mode, the extension's
unconditional system-prompt de-fingerprinting is what keeps the pass-through
body clean for the gateway to forward.

### Browser login

Pi's native `/login anthropic` browser flow still works for interactive Claude
Pro/Max sessions. The extension keeps a minimal `oauth` override whose only
divergence from Pi's built-in is hardening against refresh-token loss.

## Development

### Requirements

- `pnpm`
- a local `pi` installation
- Anthropic OAuth credentials configured through Pi

### Commands

```bash
pnpm install      # install dependencies
pnpm run check    # typecheck
pnpm test         # run tests
pnpm run lint     # lint
```

### Load the Local Extension

```bash
pi -e /absolute/path/to/pi-claude-bearer/src/index.ts
```

### Debug Logging

Set `PI_ANTHROPIC_AUTH_DEBUG` to enable structured debug logs from the shaping layer.

Modes:

- `PI_ANTHROPIC_AUTH_DEBUG=all` — log all Anthropic OAuth shaping events
- `PI_ANTHROPIC_AUTH_DEBUG=tool-use` — log only requests that include `tool_use`

Example:

```bash
PI_ANTHROPIC_AUTH_DEBUG=tool-use \
pi \
  --model anthropic/claude-haiku-4-5 \
  --no-session \
  --tools read,grep,find,ls \
  -e /absolute/path/to/pi-claude-bearer/src/index.ts \
  -p "How many lines are in @AGENTS.md ?"
```

## Similar Projects

- [opencode-anthropic-auth](https://github.com/ex-machina-co/opencode-anthropic-auth/) — Anthropic OAuth compatibility work for [OpenCode](https://opencode.ai/).
- [pi-anthropic-oauth](https://github.com/leohenon/pi-anthropic-oauth) — a Pi extension that takes a fuller provider-override approach.

For notes on how this project compares to similar work, see [docs/comparison-to-similar-projects.md](docs/comparison-to-similar-projects.md).

## Acknowledgments

This project was inspired by [opencode-anthropic-auth](https://github.com/ex-machina-co/opencode-anthropic-auth/), which solved the same Anthropic OAuth compatibility problem for [OpenCode](https://opencode.ai/).

## License

MIT
