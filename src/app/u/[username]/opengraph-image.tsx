import { normalizeGitHubUsername } from "@/lib/validate-github-username";
import { getCardData } from "@/lib/gamification/card-data";
import { SHARE_CARD_SIZE } from "@/lib/gamification/share-card";
import {
  guestCardRedirect,
  memberCardHeaders,
  shareCardResponse,
} from "@/lib/og/card-response";

export const runtime = "nodejs";
export const alt = "DevTrack rank card";
export const size = SHARE_CARD_SIZE;
export const contentType = "image/jpeg";
// Built from cached snapshot reads, not live GitHub calls, so it renders fast
// enough for link-preview crawlers and can be cached between shares.
export const revalidate = 1800;

export default async function Image({
  params,
}: {
  params: Promise<{ username: string }>;
}) {
  const { username } = await params;
  const login = normalizeGitHubUsername(username);
  if (!login) return guestCardRedirect(null);

  const { incomplete, ...data } = await getCardData(login);
  if (data.state === "guest")
    return guestCardRedirect(
      login,
      incomplete ? "public, max-age=60, s-maxage=300" : undefined
    );
  // `revalidate` above doesn't reach the CDN for a dynamic segment, so
  // without these every profile view and link preview drew a fresh PNG.
  return shareCardResponse(data, {
    headers: memberCardHeaders(login, incomplete),
    format: "jpeg",
  });
}
