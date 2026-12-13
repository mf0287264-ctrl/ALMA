import "server-only";
import { getServerSession } from "next-auth";
import type { Session, NextAuthOptions } from "next-auth";
import { authOptions } from "./nextauth.config";
import { decryptToken } from "@/utils/tokenEncryption";

type BackendSession = Session & { backendAccessToken?: string | null };

/** RSC cannot persist rotated refresh tokens. Let the session endpoint refresh
 * near-expiry sessions; fresh sessions can hydrate without a redundant request. */
export async function getInitialBrowserSession(): Promise<Session | null | undefined> {
  let needsRefresh = false;
  const options: NextAuthOptions = {
    ...authOptions,
    callbacks: {
      ...authOptions.callbacks,
      async jwt({ token }) {
        needsRefresh = !token.accessTokenExpires || Date.now() >= token.accessTokenExpires - 30000 || token.error === "AuthenticationServiceUnavailable";
        return token;
      },
    },
  };
  const session = await getServerSession(options);
  return session && needsRefresh ? undefined : session;
}

/** Uses a private callback only inside server code; browser sessions never include these tokens. */
export async function getBackendSession(): Promise<BackendSession | null> {
  return (await getServerSession({
    ...authOptions,
    callbacks: {
      ...authOptions.callbacks,
      async session({ session, token }) {
        return {
          ...session,
          role: token.role,
          backendId: token.backendId,
          error: token.error,
          backendAccessToken:
            token.error || typeof token.accessToken !== "string"
              ? null
              : await decryptToken(token.accessToken),
        };
      },
    },
  })) as BackendSession | null;
}
