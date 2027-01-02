import type { Metadata } from "next";
import ActionTable from "@/components/admin/ActionTable";
import { Empty, PageHead, Pager } from "@/components/admin/ui";
import Link from "@/components/Link";
import { listActions } from "@/lib/admin/data";
import { PAGE_SIZE, parseFilters, type RawParams } from "@/lib/admin/filters";
import { requireAdminPage } from "@/lib/admin/require-admin";
import type { AdminActionName } from "@/lib/admin/types";

export const metadata: Metadata = { title: "Log" };

const TABS: { action?: AdminActionName; label: string }[] = [
  { label: "Everything" },
  { action: "hide", label: "Hidden" },
  { action: "restore", label: "Restored" },
  { action: "export", label: "Exports" },
];

function logHref(action?: AdminActionName, page = 1) {
  const params = new URLSearchParams();
  if (action) params.set("action", action);
  if (page > 1) params.set("page", String(page));
  return params.size ? `/admin/log?${params}` : "/admin/log";
}

export default async function LogPage({
  searchParams,
}: {
  searchParams: Promise<RawParams>;
}) {
  await requireAdminPage();
  const params = await searchParams;
  const { page } = parseFilters({ page: params.page });
  const action = TABS.find(
    (tab) => tab.action !== undefined && tab.action === params.action
  )?.action;
  const { rows, total } = await listActions(page, PAGE_SIZE, action);

  return (
    <>
      <PageHead
        title="Log"
        note="Every admin action. Entries can't be changed or deleted here."
      />
      <nav className="adm-tabs" aria-label="Filter the log">
        {TABS.map((tab) => (
          <Link
            key={tab.label}
            href={logHref(tab.action)}
            aria-current={tab.action === action ? "page" : undefined}
          >
            {tab.label}
          </Link>
        ))}
      </nav>
      {rows.length > 0 ? (
        <ActionTable actions={rows} target />
      ) : (
        <Empty>Nothing here yet.</Empty>
      )}
      <Pager
        page={page}
        pageSize={PAGE_SIZE}
        total={total}
        href={(to) => logHref(action, to)}
      />
    </>
  );
}
