# Admin panel

`/admin` shows the DevTrack team its players, its jobs and where new members come from. It lets them take a player off the leaderboard and make links for posts. It can't ban or delete anyone.

| Page              | What it is for                                                                          |
| ----------------- | --------------------------------------------------------------------------------------- |
| `/admin`          | Totals, sign-ups, tiers, growing places, and what needs attention                       |
| `/admin/players`  | Every player, with filters, columns, saved views and CSV export. All in the URL         |
| `/admin/review`   | Listed players with unusual numbers, and the ones already checked                       |
| `/admin/insights` | Graphs over 30 days, 90 days or a year, for everyone or one country, state or college   |
| `/admin/places`   | Countries, states, cities and colleges with their players, as a table or CSV            |
| `/admin/compare`  | Two to four players side by side. Add them by username, or select them on Players       |
| `/admin/growth`   | Where sign-ups came from, who stays, weekly active people, the digest and features used |
| `/admin/links`    | Short links for posts, with their clicks and sign-ups                                   |
| `/admin/jobs`     | When the scheduled jobs last ran and finished, and how old the saved boards are         |
| `/admin/log`      | Every change and export: who, when and why                                              |

## Setup

1. Apply these migrations from `supabase/migrations/` in this order: `20270102000000_admin_panel.sql`, `20270103000000_admin_insights.sql`, `20270104000000_admin_growth.sql`. The code that is already deployed keeps working with them. Do this before the deploy: sign-ups in between never get a source.
2. Set `ADMIN_GITHUB_IDS` to the numeric GitHub ids of the admins, separated by commas. `https://api.github.com/users/<username>` shows an id. One malformed entry turns the whole list off.
3. Deploy, then open `/admin` with an admin account and with a normal one. The normal account must get a 404.

## Access

Admins sign in with GitHub like everyone else; there is no separate password. Signed-out visitors go to the sign-in page and come back to the page they wanted. Signed-in members who aren't on the list get a 404. An admin whose GitHub sign-in is more than 24 hours old has to sign in again; the API answers `401` with `code: "sign_in_again"`.

To remove an admin, take their id out of `ADMIN_GITHUB_IDS` **and redeploy**. Until then they keep their access. Old deploys keep the list they were built with, so in production `/api/admin` answers 404 on every address except the site's own.

Each page (`requireAdminPage`) and each `/api/admin` route (`withAdmin`) checks again after the proxy, and `test/admin-access.test.ts` fails when one doesn't. Only the service role can run the database functions.

The pages show whether a player has an email address, never the address. Don't add emails, tokens, webhook addresses or IP addresses to the `admin_*` functions.

## Hiding a player

A row in `leaderboard_blocks` hides a player. While it exists, a trigger on `users` keeps `leaderboard_opt_in` off, so every board leaves them out and their settings page says why they can't join. Their account, dashboard and data don't change. Restoring deletes the row and gives back the choice they had made, including an opt-out they made while hidden.

The block belongs to the GitHub account, not the DevTrack account: deleting the account and signing up again doesn't lift it.

Up to 50 players can be hidden or restored together with one reason. Either all of them change or none, and each gets a log entry.

Admins can't be hidden. Someone who was hidden before they became an admin can be restored, but only by another admin.

## Places

Players type their own state, city and college. Case never splits a place, and extra spaces don't split a college (`users.college_key`). Each place shows under its most common spelling. Different names for one college stay separate rows.

## Exports

Players and Places download as CSV, up to 5,000 rows, filtered as on the page. When more rows match, the filename ends in `-first-5000` and the log says how many there were. Every download is logged first, and another site can't start one.

## Graphs

Sign-ups go back to the first account. The board, streak and tier graphs come from `leaderboard_snapshots`, so they start at the first saved day. They show every third day over 90 days and every seventh over a year, counted back from the newest saved day. Days that weren't saved have no point.

All graphs count accounts that still exist, by the place they have now. When someone deletes their account or changes their place, past days change too.

## Flags

`admin_player_flags()` in the first migration holds the limits, all for the last 30 days:

| Flag        | Limit                                                     |
| ----------- | --------------------------------------------------------- |
| Commit rate | Over 100 commits per active day                           |
| PR rate     | Over 20 pull requests per active day                      |
| Burst       | Over 300 commits in under 7 active days, without a review |

A flag hides nobody. "Mark as checked" asks for an optional note and takes a flagged player off the review list. They return:

- when a new kind of flag appears,
- when the number a flag judges grows to more than one and a half times what it was: the rate, or the commits for Burst,
- or after 30 days, when none of the days that were looked at count any more.

Nothing is saved when a flag appeared after the page was opened. The mark goes away with the account, but the log entry and its note stay. Players can read the note in their data export, and the reason when they are hidden, without the admin's name.

To change a limit, replace the function in a new migration and update `FLAG_TEXT` in `src/lib/admin/types.ts`.

## Where sign-ups come from

A visitor who arrives from a tagged link, a member's link or another website gets a first-party cookie, `dt_src`. Their first sign-in saves it in `signup_sources` and deletes it. It is not set for browsers that send Global Privacy Control or are in a European time zone, where it would need consent first. Sign-ups from there count as having no known source. The code is in `src/lib/acquisition.ts` and `src/lib/signup-source.ts`.

How to read the numbers:

- **Unknown is not direct.** Many apps hide where a visitor came from, and a cookie can be lost between an in-app browser and the real one. Links with tags are the only reliable source.
- Everything starts at the deploy. Older accounts have no source, and there is nothing to recover it from.
- Only accounts that still exist are counted. When someone deletes theirs, past sign-ups and visits fall. `account_deletions` counts deletions without saying who left.
- **Came back** is a visit 7 or more days after joining, out of those who joined at least that long ago. Groups under 20 are shown as "3 of 11", without a percentage.
- Weekly active people comes from `user_activity_days`: one row per member and UTC day, without a time or a page, deleted after 400 days. The chart needs 7 days of records before it starts.

## Links

Make one link for each place you post, so you can tell them apart.

- **Short link** (`/go/<code>`): opens the page with its tags and counts the click. Use it in posts and groups.
- **Full link** (the page with `utm_*` tags): for places that don't like redirects. Counts the same sign-ups, but no clicks.

Known bots and link previews aren't counted as clicks, but anyone can add false ones. Judge a link by its sign-ups. Opening a short link yourself counts too.

A link only leads to pages on this site, and can't be edited or deleted. Archive it when it is no longer needed: it keeps working in old messages, but clicks are no longer counted. Its code can't be used again.

**Personal links** need no setup. `/?ref=<username>` and `/u/<username>` credit that member with the sign-ups, under "Members who brought people" on the Growth page. There are no rewards and no public list, because those invite fake accounts.

## Working on it without Supabase

With `PLAYWRIGHT_TEST=true` and the placeholder Supabase address, the panel uses made-up players and links from `src/lib/admin/demo.ts`. `e2e/admin.spec.ts` runs against those.
