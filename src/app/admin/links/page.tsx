import type { Metadata } from "next";
import LinkTable from "@/components/admin/LinkTable";
import NewLinkButton from "@/components/admin/NewLinkButton";
import PersonalLinks from "@/components/admin/PersonalLinks";
import { Empty, PageHead, Panel } from "@/components/admin/ui";
import { listLinks } from "@/lib/admin/data";
import { requireAdminPage } from "@/lib/admin/require-admin";
import { siteOrigin } from "@/lib/admin/site-origin";

export const metadata: Metadata = { title: "Links" };

export default async function LinksPage() {
  const admin = await requireAdminPage();
  const links = await listLinks();
  const origin = siteOrigin();
  const inUse = links.filter((link) => link.archived_at === null);
  const archived = links.filter((link) => link.archived_at !== null);

  return (
    <>
      <PageHead
        title="Links"
        note="Make one link for each place you post, and see who signs up through it."
      >
        <NewLinkButton origin={origin} />
      </PageHead>

      <Panel
        title="In use"
        note="Both links count the same sign-ups; only the short one counts clicks. Known bots and link previews aren't counted, but clicks can still be wrong, so judge a link by its sign-ups. Came back means a visit 7 or more days after joining, out of those who joined that long ago."
      >
        {inUse.length > 0 ? (
          <LinkTable links={inUse} origin={origin} caption="Links in use" />
        ) : (
          <Empty>No links yet. Make one before your next post.</Empty>
        )}
      </Panel>

      {archived.length > 0 && (
        <Panel
          title="Archived"
          note="These still open their page, but their clicks are no longer counted."
        >
          <LinkTable
            links={archived}
            origin={origin}
            caption="Archived links"
          />
        </Panel>
      )}

      <Panel
        title="Personal links"
        note="Anyone who signs up through one is credited to that member on the Growth page. Every member has these two."
      >
        <PersonalLinks origin={origin} login={admin.login} />
      </Panel>
    </>
  );
}
