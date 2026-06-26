# Architecture

This document explains how `pi-claude-bearer` applies Claude bearer-token and proxy compatibility shaping, and why it does so at Pi's transport layer rather than through an event hook.

## Overview

The extension re-registers Pi's built-in `anthropic` provider with two things:

1. an `oauth` override that reuses Pi's native Anthropic login and hardens token refresh, and
2. a thin `streamSimple` transport wrapper that shapes outgoing requests.

The wrapper is the single shaping point.
It delegates to Pi's own `streamSimpleAnthropic` and only injects an `onPayload` step, so it does not reimplement Pi's Anthropic transport.

## The problem: a hook-coverage gap

Earlier versions shaped requests in a `before_provider_request` handler.
That hook is threaded into the interactive agent loop's `streamFn` only.

Auxiliary Anthropic OAuth calls bypass it:

- Pi's built-in compaction/summarization issues `completeSimple` without an `onPayload`.
- Third-party background agents (for example pi-observational-memory's observer, reflector, and dropper) run via `agentLoop`, which defaults to pi-ai's bare `streamSimple`.

Those requests reached Anthropic carrying an OAuth token but no Claude Code billing header.
Anthropic then classified them as third-party app usage and returned the misleading `You're out of extra usage.` HTTP 400 reported in Issue #18 with `pi-fork` and `pi-observational-memory`.

## The seam: a `streamSimple` transport wrapper

Pi's `registerProvider({ api, streamSimple })` routes through pi-ai's singleton API registry (`registerApiProvider`).
Every Anthropic request resolves its transport from that registry via `getApiProvider("anthropic-messages")`, regardless of which code path issued it.

Registering a `streamSimple` wrapper therefore intercepts all of them in-process:

```mermaid
flowchart TD
    A["Main agent loop"] --> R
    B["Compaction (completeSimple)"] --> R
    C["Background agents (agentLoop)"] --> R
    R["pi-ai API registry (anthropic-messages)"] --> W["streamSimple wrapper"]
    W --> S["Inject onPayload shaping"]
    S --> G["streamSimpleAnthropic delegate"]
    G --> AN["Anthropic /v1/messages"]
```

The wrapper is registered only for the `anthropic` provider, so anything routed through that provider is shaped regardless of token format.

The wrapper must capture the built-in transport via `getApiProvider("anthropic-messages")` **before** registering itself.
Delegating to the registered wrapper instead of the captured built-in would recurse infinitely.

## Provider-scoped shaping

Shaping is scoped to Pi's built-in `anthropic` provider, not to token shape.
That makes bearer tokens, proxy-managed credentials, and other Anthropic-compatible upstreams all flow through the same shaping path without needing a prefix heuristic.

## Deployment modes

Auth and routing are configured through pi-native `models.json`
(`apiKey`/`baseUrl`, with `$ENV` interpolation); the extension manages neither,
and no `/login` is required. The same shaping serves both modes:

- **Native** — a real Anthropic base URL and a real `sk-ant-oat` token. Pi's
  built-in provider detects the `sk-ant-oat` token (`isOAuthToken`), sends it as
  a Bearer token, and adds the Claude Code identity headers and tool rename. The
  extension de-fingerprints the system prompt.
- **Gateway / pass-through** — a user-supplied gateway base URL and an opaque
  nick. The nick is not `sk-ant-oat`, so Pi takes the `x-api-key` branch (no
  Bearer, no Claude Code disguise) and sends `x-api-key: <nick>` to the gateway.
  The gateway looks the nick up, swaps in the real upstream URL and Bearer
  token, and forwards the body **unchanged** to Anthropic.

Because the gateway passes the body through, the system prompt in that body must
already be de-fingerprinted before it leaves pi — and in gateway mode Pi does
none of its own disguise. This is why shaping is **unconditional** (not gated on
token format): a non-`sk-ant-oat` nick would otherwise let Pi's verbose,
third-party-flagged system prompt reach Anthropic unmodified.

## What the wrapper does

For anthropic-provider requests, the injected `onPayload` runs `shapeAnthropicOAuthPayload`, which:

1. normalizes assistant message ordering when Pi serializes `[tool_use..., text]` for Anthropic,
2. replaces Pi's default system-prompt preamble with a minimal neutral prompt (de-fingerprinting), and
3. prepends an `x-anthropic-billing-header` system block (without `cache_control`).

The wrapper composes, rather than replaces, any caller-provided `onPayload`.
On the main loop, Pi still passes its own `onPayload` (which fires other extensions' `before_provider_request` handlers); the wrapper runs those first and applies our shaping last, closest to the wire.

## Call paths covered

| Call path | Issued by | Reaches `before_provider_request` | Reaches the wrapper |
| --- | --- | --- | --- |
| Interactive turn | agent loop `streamFn` | yes | yes |
| Compaction / summarization | `completeSimple` | no | yes |
| Background agents | `agentLoop` default `streamSimple` | no | yes |
| Fork children | a separate `pi` process | per-process | yes (if the child loads this extension) |

## What stays untouched

- Non-Anthropic providers (different `api`, so they never register this wrapper).
- Pi's built-in Anthropic model list (no `models` are registered).
- Pi's native `/login anthropic` flow (handled by the `oauth` override).

## Related files

- `src/index.ts` — captures the built-in transport and registers the override plus wrapper.
- `src/oauth-transport.ts` — the provider-scoped `streamSimple` wrapper.
- `src/request-shaping.ts` — the shaping pipeline applied via `onPayload`.
- `src/system-prompt-shaping.ts` — minimal neutral prompt replacement.
- `src/anthropic-oauth.ts` — OAuth login override and refresh fallback.
