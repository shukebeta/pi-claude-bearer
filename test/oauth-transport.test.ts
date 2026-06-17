import assert from "node:assert/strict";
import type {
  Api,
  AssistantMessageEventStream,
  Context,
  Model,
  SimpleStreamOptions,
} from "@earendil-works/pi-ai";
import { test } from "vitest";
import { createAnthropicOAuthStreamSimple } from "#src/oauth-transport";

const STREAM_STUB = {
  __stub: true,
} as unknown as AssistantMessageEventStream;

const MODEL = {
  id: "claude-haiku-4-5",
  api: "anthropic-messages",
  provider: "anthropic",
} as unknown as Model<"anthropic-messages">;

const CONTEXT = { messages: [] } as unknown as Context;

function samplePayload() {
  return {
    model: "claude-haiku-4-5",
    stream: true,
    messages: [
      {
        role: "user",
        content: [{ type: "text", text: "Summarize the repository status." }],
      },
    ],
    system: [
      {
        type: "text",
        text: "You are Claude Code, Anthropic's official CLI for Claude.",
      },
    ],
  };
}

type CapturingDelegate = {
  delegate: (
    model: Model<Api>,
    context: Context,
    options?: SimpleStreamOptions,
  ) => AssistantMessageEventStream;
  calls: Array<{
    model: Model<Api>;
    context: Context;
    options?: SimpleStreamOptions;
  }>;
};

function createCapturingDelegate(): CapturingDelegate {
  const calls: CapturingDelegate["calls"] = [];
  const delegate: CapturingDelegate["delegate"] = (model, context, options) => {
    calls.push({ model, context, options });
    return STREAM_STUB;
  };
  return { delegate, calls };
}

function systemTexts(payload: unknown): string[] {
  const system = (payload as { system?: Array<{ text?: string }> }).system;
  return Array.isArray(system)
    ? system.map((block) => (typeof block.text === "string" ? block.text : ""))
    : [];
}

test("delegates to the underlying transport with composed options", () => {
  const { delegate, calls } = createCapturingDelegate();
  const wrapped = createAnthropicOAuthStreamSimple(delegate);

  const result = wrapped(MODEL, CONTEXT, { apiKey: "any-key" });

  assert.equal(result, STREAM_STUB);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.model, MODEL);
  assert.equal(calls[0]?.context, CONTEXT);
  assert.equal(calls[0]?.options?.apiKey, "any-key");
  assert.equal(typeof calls[0]?.options?.onPayload, "function");
});

test("shapes the payload for every anthropic request", async () => {
  const { delegate, calls } = createCapturingDelegate();
  const wrapped = createAnthropicOAuthStreamSimple(delegate);

  wrapped(MODEL, CONTEXT, { apiKey: "any-key" });
  const onPayload = calls[0]?.options?.onPayload;
  assert.ok(onPayload);

  const shaped = await onPayload(samplePayload(), MODEL);
  const texts = systemTexts(shaped);

  assert.ok(texts[0]?.includes("x-anthropic-billing-header:"));
  assert.ok(
    texts.some((text) =>
      text.includes("You are Claude Code, Anthropic's official CLI"),
    ),
  );
});

test("composes a caller-provided onPayload before shaping", async () => {
  const { delegate, calls } = createCapturingDelegate();
  const wrapped = createAnthropicOAuthStreamSimple(delegate);

  const callerOnPayload: SimpleStreamOptions["onPayload"] = (payload) => {
    const next = payload as ReturnType<typeof samplePayload>;
    return {
      ...next,
      system: [...next.system, { type: "text", text: "INJECTED_BY_CALLER" }],
    };
  };

  wrapped(MODEL, CONTEXT, {
    apiKey: "any-key",
    onPayload: callerOnPayload,
  });
  const onPayload = calls[0]?.options?.onPayload;
  assert.ok(onPayload);

  const shaped = await onPayload(samplePayload(), MODEL);
  const texts = systemTexts(shaped);

  // Caller transform ran (its block survives) and our shaping ran on top.
  assert.ok(texts.includes("INJECTED_BY_CALLER"));
  assert.ok(texts[0]?.includes("x-anthropic-billing-header:"));
});

test("falls back to the original payload when caller onPayload returns undefined", async () => {
  const { delegate, calls } = createCapturingDelegate();
  const wrapped = createAnthropicOAuthStreamSimple(delegate);

  wrapped(MODEL, CONTEXT, {
    apiKey: "any-key",
    onPayload: () => undefined,
  });
  const onPayload = calls[0]?.options?.onPayload;
  assert.ok(onPayload);

  const shaped = await onPayload(samplePayload(), MODEL);
  const texts = systemTexts(shaped);

  assert.ok(texts[0]?.includes("x-anthropic-billing-header:"));
});
