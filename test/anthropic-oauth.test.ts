import assert from "node:assert/strict";
import { loginAnthropic } from "@earendil-works/pi-ai/oauth";
import { onTestFinished, test } from "vitest";

import {
  ANTHROPIC_OAUTH_TOKEN_ENV,
  anthropicOAuthOverride,
  mergeRefreshedCredentials,
} from "#src/anthropic-oauth";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
    },
  });
}

function getUrl(input: unknown): string {
  if (typeof input === "string") {
    return input;
  }

  if (input instanceof URL) {
    return input.toString();
  }

  if (input instanceof Request) {
    return input.url;
  }

  throw new Error(`Unsupported fetch input: ${String(input)}`);
}

function getJsonBody(init?: RequestInit): Record<string, string> {
  if (typeof init?.body !== "string") {
    throw new Error(`Expected string request body, got ${typeof init?.body}`);
  }

  return JSON.parse(init.body) as Record<string, string>;
}

test("mergeRefreshedCredentials keeps the previous refresh token when the refresh response omits it", () => {
  const refreshed = mergeRefreshedCredentials(
    {
      access: "old-access-token",
      refresh: "existing-refresh-token",
      expires: Date.now(),
    },
    {
      access: "new-access-token",
      expires: Date.now() + 60_000,
    },
  );

  assert.equal(refreshed.access, "new-access-token");
  assert.equal(refreshed.refresh, "existing-refresh-token");
});

test("mergeRefreshedCredentials uses a rotated refresh token when one is returned", () => {
  const refreshed = mergeRefreshedCredentials(
    {
      access: "old-access-token",
      refresh: "existing-refresh-token",
      expires: Date.now(),
    },
    {
      access: "new-access-token",
      refresh: "rotated-refresh-token",
      expires: Date.now() + 60_000,
    },
  );

  assert.equal(refreshed.refresh, "rotated-refresh-token");
});

test("mergeRefreshedCredentials ignores blank rotated refresh tokens", () => {
  const refreshed = mergeRefreshedCredentials(
    {
      access: "old-access-token",
      refresh: "existing-refresh-token",
      expires: Date.now(),
    },
    {
      access: "new-access-token",
      refresh: "   ",
      expires: Date.now() + 60_000,
    },
  );

  assert.equal(refreshed.refresh, "existing-refresh-token");
});

test("loginAnthropic accepts a pasted localhost callback URL and preserves that redirect_uri", async () => {
  let authUrl = "";
  const originalFetch = globalThis.fetch;

  globalThis.fetch = async (
    input: string | URL | Request,
    init?: RequestInit,
  ) => {
    assert.equal(getUrl(input), "https://platform.claude.com/v1/oauth/token");
    assert.equal(init?.method, "POST");

    const body = getJsonBody(init);
    assert.equal(body.grant_type, "authorization_code");
    assert.equal(body.code, "manual-code");
    assert.equal(body.redirect_uri, "http://localhost:53692/callback");

    return jsonResponse({
      access_token: "access-token",
      refresh_token: "refresh-token",
      expires_in: 3600,
    });
  };

  onTestFinished(() => {
    globalThis.fetch = originalFetch;
  });

  const credentials = await loginAnthropic({
    onAuth: (info) => {
      authUrl = info.url;
    },
    onPrompt: async () => "",
    onManualCodeInput: async () => {
      const url = new URL(authUrl);
      const state = url.searchParams.get("state");
      const redirectUri = url.searchParams.get("redirect_uri");

      if (!state || !redirectUri) {
        throw new Error("Missing OAuth state or redirect_uri in auth URL");
      }

      return `${redirectUri}?code=manual-code&state=${state}`;
    },
  });

  assert.equal(credentials.access, "access-token");
  assert.equal(credentials.refresh, "refresh-token");
});

test("loginAnthropic rejects a pasted callback URL with a mismatched state", async () => {
  let authUrl = "";

  await assert.rejects(
    () =>
      loginAnthropic({
        onAuth: (info) => {
          authUrl = info.url;
        },
        onPrompt: async () => "",
        onManualCodeInput: async () => {
          const url = new URL(authUrl);
          const redirectUri = url.searchParams.get("redirect_uri");

          if (!redirectUri) {
            throw new Error("Missing OAuth redirect_uri in auth URL");
          }

          return `${redirectUri}?code=manual-code&state=wrong-state`;
        },
      }),
    /OAuth state mismatch/,
  );
});

// --- Callback parsing edge cases ---

/**
 * Helper: extracts the expected OAuth state from the auth URL emitted by
 * loginAnthropic, then calls loginAnthropic with the given manualInput and
 * promptFallback strings.  Returns the promise so callers can assert on
 * resolution or rejection.
 */
function loginWithManualInput(
  manualInput: string | ((state: string, redirectUri: string) => string),
  options: {
    promptFallback?: string;
    stubFetch?: boolean;
  } = {},
): Promise<{ access: string; refresh: string; expires: number }> {
  const { promptFallback = "", stubFetch = false } = options;
  let authUrl = "";
  const originalFetch = globalThis.fetch;

  if (stubFetch) {
    globalThis.fetch = async () =>
      jsonResponse({
        access_token: "access-token",
        refresh_token: "refresh-token",
        expires_in: 3600,
      });
  }

  onTestFinished(() => {
    globalThis.fetch = originalFetch;
  });

  return loginAnthropic({
    onAuth: (info) => {
      authUrl = info.url;
    },
    onPrompt: async () => promptFallback,
    onManualCodeInput: async () => {
      const url = new URL(authUrl);
      const state = url.searchParams.get("state") ?? "";
      const redirectUri = url.searchParams.get("redirect_uri") ?? "";

      return typeof manualInput === "function"
        ? manualInput(state, redirectUri)
        : manualInput;
    },
  });
}

test("loginAnthropic throws when callback URL has no code parameter", async () => {
  await assert.rejects(
    () =>
      loginWithManualInput((_state, redirectUri) => `${redirectUri}?foo=bar`),
    /Missing authorization code/,
  );
});

test("loginAnthropic throws on empty string manual input", async () => {
  await assert.rejects(
    () => loginWithManualInput(""),
    /Missing authorization code/,
  );
});

test("loginAnthropic throws on whitespace-only manual input", async () => {
  await assert.rejects(
    () => loginWithManualInput("   "),
    /Missing authorization code/,
  );
});

test("loginAnthropic accepts a callback URL with extra query parameters", async () => {
  const credentials = await loginWithManualInput(
    (state, redirectUri) =>
      `${redirectUri}?code=extra-params-code&state=${state}&extra=ignored&another=param`,
    { stubFetch: true },
  );

  assert.equal(credentials.access, "access-token");
});

test("loginAnthropic accepts URL-encoded values in callback parameters", async () => {
  const credentials = await loginWithManualInput(
    (state, redirectUri) =>
      `${redirectUri}?code=${encodeURIComponent("code/with+special=chars")}&state=${state}`,
    { stubFetch: true },
  );

  assert.equal(credentials.access, "access-token");
});

test("loginAnthropic accepts a bare authorization code as manual input", async () => {
  const credentials = await loginWithManualInput("bare-auth-code", {
    stubFetch: true,
  });

  assert.equal(credentials.access, "access-token");
});

test("loginAnthropic rejects a non-URL string with a mismatched state fragment", async () => {
  await assert.rejects(
    () => loginWithManualInput("some-code#wrong-state"),
    /OAuth state mismatch/,
  );
});

// --- Long-lived token (ANTHROPIC_OAUTH_TOKEN env var) ---

function withEnvToken(token: string | undefined, fn: () => void): void {
  const original = process.env[ANTHROPIC_OAUTH_TOKEN_ENV];
  if (token === undefined) {
    delete process.env[ANTHROPIC_OAUTH_TOKEN_ENV];
  } else {
    process.env[ANTHROPIC_OAUTH_TOKEN_ENV] = token;
  }
  onTestFinished(() => {
    if (original === undefined) {
      delete process.env[ANTHROPIC_OAUTH_TOKEN_ENV];
    } else {
      process.env[ANTHROPIC_OAUTH_TOKEN_ENV] = original;
    }
  });
  fn();
}

const noop = () => {};
const noopCallbacks = {
  onAuth: noop,
  onDeviceCode: noop,
  onPrompt: async () => "",
  onSelect: async () => undefined as string | undefined,
};

test("login returns the long-lived token when ANTHROPIC_OAUTH_TOKEN is set", async () => {
  withEnvToken("sk-ant-oat01-long-lived-token", noop);

  const credentials = await anthropicOAuthOverride.login(noopCallbacks);

  assert.equal(credentials.access, "sk-ant-oat01-long-lived-token");
  assert.equal(credentials.refresh, "");
  assert.ok(credentials.expires > Date.now(), "expires should be in the future");
  assert.ok(
    credentials.expires <= Date.now() + 366 * 24 * 60 * 60 * 1000,
    "expires should be within ~1 year",
  );
});

test("login trims whitespace from ANTHROPIC_OAUTH_TOKEN", async () => {
  withEnvToken("  sk-ant-oat01-long-lived-token  ", noop);

  const credentials = await anthropicOAuthOverride.login(noopCallbacks);

  assert.equal(credentials.access, "sk-ant-oat01-long-lived-token");
});

test("refreshToken returns credentials unchanged when refresh is empty", async () => {
  const credentials = {
    access: "sk-ant-oat01-long-lived-token",
    refresh: "",
    expires: Date.now() + 365 * 24 * 60 * 60 * 1000,
  };

  const result = await anthropicOAuthOverride.refreshToken(credentials);

  assert.deepEqual(result, credentials);
});
