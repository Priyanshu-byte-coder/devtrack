import { Empty, PageHead } from "@/components/admin/ui";
import Link from "@/components/Link";

export default function PlayerNotFound() {
  return (
    <>
      <PageHead title="No such player" />
      <Empty>
        They may have deleted their account. If they signed up again, look for
        them in{" "}
        <Link href="/admin/players" className="adm-link">
          Players
        </Link>
        .
      </Empty>
    </>
  );
}
