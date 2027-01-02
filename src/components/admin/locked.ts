import { isAdminId } from "@/lib/admin/access";
import type { AdminPlayer } from "@/lib/admin/types";

/**
 * Why this admin can't hide or restore a player, or false. The API has the
 * same rules. Someone can become an admin after they were hidden.
 */
export const whyLocked = (
  { status, github_id }: AdminPlayer,
  viewerId: string
) =>
  status === "hidden"
    ? github_id === viewerId && "You can't restore yourself. Ask another admin."
    : isAdminId(github_id) && "Admins can't be hidden.";
