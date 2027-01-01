/**
 * What each GitHub permission is for. The sign-in page (translated, in
 * messages/*.json under `auth`), the FAQ and the privacy policy all say the
 * same thing; test/permissions.test.ts keeps them in step with the scopes in
 * lib/auth.ts and with what the code really does on GitHub.
 */
export const PERMISSIONS = [
  {
    id: "repositories",
    scope: "repo",
    name: "Repositories",
    use: "Counts your commits, pull requests and languages, private ones included. The project tutor reads the files of public repositories you pick.",
  },
  {
    id: "organizations",
    scope: "read:org",
    name: "Organizations",
    use: "Lets you filter your stats by organization.",
  },
  {
    id: "discussions",
    scope: "read:discussion",
    name: "Discussions",
    use: "Counts the discussions you take part in.",
  },
  {
    id: "email",
    scope: "user:email",
    name: "Email",
    use: "Sends your weekly summary. Turn it off any time.",
  },
  {
    id: "profile",
    scope: "read:user",
    name: "Profile",
    use: "Reads your username, photo and contribution calendar.",
  },
] as const;

export const READ_ONLY_NOTE =
  "GitHub has no read-only version of repository access, so its page also mentions writing. DevTrack only reads: it never writes to your repositories.";

/** The whole list as prose. */
export const PERMISSIONS_TEXT = `${PERMISSIONS.map(
  ({ name, use }) => `${name}: ${use}`
).join(" ")} ${READ_ONLY_NOTE}`;
