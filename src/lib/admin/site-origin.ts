import "server-only";

/** Links copied from a preview or a deploy address still have to be public. */
export const siteOrigin = () =>
  new URL(process.env.NEXTAUTH_URL || "https://devtrack.live").origin;
