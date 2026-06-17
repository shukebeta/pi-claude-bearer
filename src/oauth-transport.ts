import type {
  Api,
  AssistantMessageEventStream,
  Context,
  Model,
  SimpleStreamOptions,
} from "@earendil-works/pi-ai";
import { shapeAnthropicOAuthPayload } from "./request-shaping";

/**
 * The transport-level `streamSimple` handler shape Pi's API registry uses.
 *
 * It matches `ApiStreamSimpleFunction` from `@earendil-works/pi-ai` and is
 * intentionally wider than a single concrete model type because Pi registers
 * it per `Api`, not per model.
 */
export type AnthropicStreamSimple = (
  model: Model<Api>,
  context: Context,
  options?: SimpleStreamOptions,
) => AssistantMessageEventStream;

/**
 * Wraps Pi's built-in Anthropic `streamSimple` transport so request shaping
 * runs on **every** Anthropic call path, not only the main agent loop.
 *
 * Pi only threads its `before_provider_request` hook into the interactive agent
 * loop.  Auxiliary calls — built-in compaction/summarization (`completeSimple`)
 * and third-party background agents (e.g. pi-observational-memory's observer /
 * reflector / dropper running via `agentLoop`) — issue requests through the
 * same singleton API-registry transport but without that hook.  Those requests
 * then reach Anthropic with no Claude Code billing header and are classified as
 * third-party app usage, producing the misleading "extra usage" HTTP 400.
 *
 * By injecting our shaping as an `onPayload` on the underlying transport, every
 * Anthropic request is shaped regardless of which Pi code path issued it.  The
 * wrapper composes (does not replace) any caller-provided `onPayload`, so other
 * extensions' `before_provider_request` handlers continue to run on the main
 * loop, and our shaping is applied last — closest to the wire.
 *
 * The wrapper is registered only for Pi's `anthropic` provider, so upstream
 * credentials can be rotated or proxied underneath without Pi caring about
 * token format.
 *
 * @param delegate The built-in Anthropic `streamSimple` transport, captured via
 *   `getApiProvider("anthropic-messages")` **before** this wrapper is
 *   registered.  It must be the underlying transport, never the registered
 *   wrapper, otherwise calls would recurse.
 */
export function createAnthropicOAuthStreamSimple(
  delegate: AnthropicStreamSimple,
): AnthropicStreamSimple {
  return (model, context, options) => {
    const callerOnPayload = options?.onPayload;

    const onPayload: SimpleStreamOptions["onPayload"] = async (
      payload,
      payloadModel,
    ) => {
      const upstream = callerOnPayload
        ? ((await callerOnPayload(payload, payloadModel)) ?? payload)
        : payload;

      return shapeAnthropicOAuthPayload(upstream);
    };

    return delegate(model, context, { ...options, onPayload });
  };
}
