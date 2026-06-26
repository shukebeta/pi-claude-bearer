import type {
  OAuthCredentials,
  OAuthLoginCallbacks,
} from "@earendil-works/pi-ai";
import {
  loginAnthropic,
  refreshAnthropicToken,
} from "@earendil-works/pi-ai/oauth";

/**
 * Minimal `oauth` override for Pi's built-in `anthropic` provider.
 *
 * The extension does not manage auth itself — tokens and base URLs are supplied
 * through pi-native `models.json` (`apiKey`/`baseUrl`, with `$ENV`
 * interpolation), so no `/login` is required for either the native
 * (`sk-ant-oat` token) or gateway (opaque nick) deployment.  This override
 * exists for one reason only: the browser `/login anthropic` flow.
 *
 * Its sole divergence from Pi's built-in provider is `refreshToken`, which
 * preserves the existing refresh token when Anthropic's refresh response omits
 * one.  Pi's built-in `refreshToken` returns the refresh response verbatim
 * (`refresh: data.refresh_token`), so a response without `refresh_token` would
 * drop it and force a re-login; `mergeRefreshedCredentials` guards against that.
 * `login` and `getApiKey` are plain delegates, matching the built-in behaviour.
 */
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
    return loginAnthropic(callbacks);
  },
  async refreshToken(credentials: OAuthCredentials): Promise<OAuthCredentials> {
    if (!credentials.refresh) {
      // No refresh token — non-refreshable credential; return as-is.
      return credentials;
    }

    const refreshed = await refreshAnthropicToken(credentials.refresh);
    return mergeRefreshedCredentials(credentials, refreshed);
  },
  getApiKey(credentials: OAuthCredentials): string {
    return credentials.access;
  },
} as const;
