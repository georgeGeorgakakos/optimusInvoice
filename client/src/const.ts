export { COOKIE_NAME, ONE_YEAR_MS } from "@shared/const";

/**
 * True when an OAuth portal is configured at build time. Without one the server
 * signs everyone in as the built-in admin user (server/_core/context.ts), so
 * there is no login page to send people to.
 */
export const isOAuthConfigured = () =>
  Boolean(import.meta.env.VITE_OAUTH_PORTAL_URL && import.meta.env.VITE_APP_ID);

// Generate login URL at runtime so redirect URI reflects the current origin.
export const getLoginUrl = () => {
  const oauthPortalUrl = import.meta.env.VITE_OAUTH_PORTAL_URL;
  const appId = import.meta.env.VITE_APP_ID;

  if (!oauthPortalUrl || !appId) {
    // No OAuth: the starting screen inside DashboardLayout handles sign-in.
    // (This used to return "/login", a route that does not exist → 404.)
    return "/dashboard";
  }

  const redirectUri = `${window.location.origin}/api/oauth/callback`;
  const state = btoa(redirectUri);

  const url = new URL(`${oauthPortalUrl}/app-auth`);
  url.searchParams.set("appId", appId);
  url.searchParams.set("redirectUri", redirectUri);
  url.searchParams.set("state", state);
  url.searchParams.set("type", "signIn");

  return url.toString();
};
