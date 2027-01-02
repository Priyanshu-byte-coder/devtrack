import type { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface Session {
    githubId?: string;
    githubLogin?: string;
    /** Unix ms of the last GitHub sign-in. */
    signedInAt?: number;
    /** Only there for admins. Shows links; never grants access. */
    isAdmin?: true;
    /** Set to "TokenRevoked" when the stored GitHub token has been revoked and the session must be invalidated. */
    error?: "TokenRevoked";
    user?: DefaultSession["user"];
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    accessToken?: string;
    githubId?: string;
    githubLogin?: string;
    gitlabToken?: string;
    /** Unix ms of the last GitHub sign-in. Session refreshes keep it. */
    signedInAt?: number;
    /** Unix ms timestamp of the last successful GitHub token liveness check. */
    accessTokenValidatedAt?: number;
    /** Set to "TokenRevoked" when GitHub returns 401 for the stored access token. */
    error?: "TokenRevoked";
  }
}
