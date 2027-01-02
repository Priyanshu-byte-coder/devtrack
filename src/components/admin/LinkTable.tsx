import Link from "@/components/Link";
import { formatDay, formatNumber } from "@/lib/admin/format";
import { shortUrl, taggedUrl } from "@/lib/admin/links";
import { share } from "@/lib/admin/share";
import type { AdminLink } from "@/lib/admin/types";
import ArchiveLinkButton from "./ArchiveLinkButton";
import CopyButton from "./CopyButton";

export default function LinkTable({
  links,
  origin,
  caption,
}: {
  links: readonly AdminLink[];
  origin: string;
  caption: string;
}) {
  return (
    <div className="adm-scroll">
      <table className="adm-table adm-links" data-cards>
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Link</th>
            <th scope="col">Goes to</th>
            <th scope="col" data-number>
              Clicks
            </th>
            <th scope="col" data-number>
              Sign-ups
            </th>
            <th scope="col" data-number>
              Came back
            </th>
            <th scope="col">Actions</th>
          </tr>
        </thead>
        <tbody>
          {links.map((link) => (
            <tr key={link.code}>
              <th scope="row" data-wrap>
                {link.name}
                {/* Text, not a link: opening it here would count as a click. */}
                <small className="adm-url">
                  {shortUrl(origin, link.code).replace(/^https?:\/\//, "")}
                </small>
                {link.note && <small>{link.note}</small>}
                <small>
                  {link.created_by_login}, {formatDay(link.created_at)}
                </small>
              </th>
              <td data-label="Goes to" data-wrap>
                <Link className="adm-link" href={link.destination}>
                  {link.destination}
                </Link>
                <small>
                  {link.source} / {link.medium} / {link.campaign}
                </small>
              </td>
              <td data-label="Clicks" data-number>
                {formatNumber(link.clicks)}
                <small>{formatNumber(link.clicks_7d)} in 7 days</small>
                {link.last_click_on && (
                  <small>last {formatDay(link.last_click_on)}</small>
                )}
              </td>
              <td data-label="Sign-ups" data-number>
                {formatNumber(link.signups)}
              </td>
              <td data-label="Came back" data-number>
                {share(link.came_back, link.could_return)}
              </td>
              <td data-label="Actions" data-wrap>
                <div className="adm-links__actions">
                  <CopyButton
                    text={shortUrl(origin, link.code)}
                    label="Copy short link"
                    of={link.name}
                  />
                  <CopyButton
                    text={taggedUrl(origin, link)}
                    label="Copy full link"
                    of={link.name}
                  />
                  <ArchiveLinkButton
                    code={link.code}
                    name={link.name}
                    archived={link.archived_at !== null}
                  />
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
