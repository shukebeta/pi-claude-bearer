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

1. Run `/login anthropic` as usual — Pi's native Anthropic login flow is preserved.
2. Select a Claude bearer or proxy-backed model and start chatting. The extension handles compatibility transparently.
3. Anything routed through `anthropic` gets the same shaping, which is intended for bearer-token and gateway-backed setups.

### Claude Bearer Token

If you have a long-lived Claude bearer token, you can skip the browser login flow entirely.

Set the token in your environment before launching pi:

```bash
export ANTHROPIC_OAUTH_TOKEN=sk-ant-oat01-...
```

Then run `/login anthropic` once.
The extension detects the environment variable, stores the token as credentials, and skips the browser flow.
Subsequent requests use the token directly — no refresh is attempted as long as the token remains valid.

Once the token is stored, you can unset the environment variable; pi re-uses the stored credentials on future launches.

### Using with a Rotating Proxy

This project adds support for routing all Anthropic requests through a local proxy — useful when you want to spread load across multiple Claude Pro/Max accounts so that one account's 5-hour usage window expiring mid-session doesn't interrupt your work.

It is designed to work with [shukebeta/agent-quota-gateway](https://github.com/shukebeta/agent-quota-gateway), a gateway that rotates across multiple Anthropic accounts automatically.
It also works with other Anthropic-compatible vendors and gateways that expose an Anthropic Messages API.

Configure `~/.pi/agent/models.json`:

```json
{
  "providers": {
    "anthropic": {
      "baseUrl": "http://your-proxy-host:port"
    }
  }
}
```

Then store any non-empty string as the access token in `~/.pi/agent/auth.json` (the proxy handles real authentication):

```json
{
  "anthropic": {
    "type": "oauth",
    "access": "your-proxy-token",
    "refresh": "",
    "expires": 1813218019502
  }
}
```

Or use the `ANTHROPIC_OAUTH_TOKEN` environment variable and run `/login anthropic` once to populate `auth.json` automatically.

All Claude Code request shaping (billing headers, system prompt normalisation, message ordering) applies normally, because the extension shapes every request to the `anthropic` provider.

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
pnpm run build    # compile
```

### Load a Local Build

```bash
pi -e /absolute/path/to/pi-claude-bearer/dist/index.js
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
