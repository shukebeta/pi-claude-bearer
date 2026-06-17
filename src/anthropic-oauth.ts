import type {
  OAuthCredentials,
  OAuthLoginCallbacks,
} from "@earendil-works/pi-ai";
import {
  loginAnthropic,
  refreshAnthropicToken,
} from "@earendil-works/pi-ai/oauth";

/**
 * Environment variable that, when set to an Anthropic OAuth access token
 * (e.g. a long-lived token with a 1-year validity period), bypasses the
 * browser-based login flow entirely.
 *
 * Usage: set `ANTHROPIC_OAUTH_TOKEN=sk-ant-oat01-...` before launching pi,
 * then run `/login anthropic` once.  The extension stores the token as
 * credentials and all subsequent requests use it directly without any
 * automatic refresh.
 */
export const ANTHROPIC_OAUTH_TOKEN_ENV = "ANTHROPIC_OAUTH_TOKEN";

const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;

function getLongLivedToken(): string | undefined {
  const token = process.env[ANTHROPIC_OAUTH_TOKEN_ENV];
  return typeof token === "string" && token.trim().length > 0
    ? token.trim()
    : undefined;
}

export function mergeRefreshedCredentials(
  credentials: OAuthCredentials,
  refreshed: Partial<OAuthCredentials>,
): OAuthCredentials {
  return {
    ...credentials,
    ...refreshed,
    refresh:
      typeof refreshed.refresh === "string" &&
      refreshed.refresh.trim().length > 0
        ? refreshed.refresh
        : credentials.refresh,
  };
}

export const anthropicOAuthOverride = {
  name: "Anthropic (Claude Pro/Max)",
  login(callbacks: OAuthLoginCallbacks): Promise<OAuthCredentials> {
    const longLivedToken = getLongLivedToken();
    if (longLivedToken) {
      // Skip the browser OAuth flow.  Store a 1-year expiry so Pi does not
      // immediately attempt a refresh, and an empty refresh string so
      // refreshToken() can detect this is a non-refreshable credential.
      return Promise.resolve({
        access: longLivedToken,
        refresh: "",
        expires: Date.now() + ONE_YEAR_MS,
      });
    }
    return loginAnthropic(callbacks);
  },
  async refreshToken(credentials: OAuthCredentials): Promise<OAuthCredentials> {
    if (!credentials.refresh) {
      // No refresh token — long-lived or incomplete credential; return as-is.
      return credentials;
    }

    const refreshed = await refreshAnthropicToken(credentials.refresh);
    return mergeRefreshedCredentials(credentials, refreshed);
  },
  getApiKey(credentials: OAuthCredentials): string {
    return credentials.access;
  },
} as const;
