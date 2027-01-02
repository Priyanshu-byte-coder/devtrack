# Admin panel

`/admin` shows the DevTrack team its players and jobs, and lets them take a player off the leaderboard. It can't ban or delete anyone.

| Page             | What it is for                                                             |
| ---------------- | -------------------------------------------------------------------------- |
| `/admin`         | Totals, sign-ups per day, tiers, and what needs attention                  |
| `/admin/players` | Every player, with filters, sorting and CSV export. Filters are in the URL |
| `/admin/review`  | Listed players with unusual numbers                                        |
| `/admin/jobs`    | When the scheduled jobs last ran, and how old the saved boards are         |
| `/admin/log`     | Every hide, restore and export: who, when and why                          |

## Setup

1. Apply `supabase/migrations/20270102000000_admin_panel.sql`. The code that is already deployed keeps working with it.
2. Set `ADMIN_GITHUB_IDS` to the numeric GitHub ids of the admins, separated by commas. `https://api.github.com/users/<username>` shows an id. One malformed entry turns the whole list off.
3. Deploy, then open `/admin` with an admin account and with a normal one. The normal account must get a 404.

## Access

The proxy answers 404 to everyone who isn't on the list. Each page (`requireAdminPage`) and each `/api/admin` route (`withAdmin`) checks again, and `test/admin-access.test.ts` fails when one doesn't. Only the service role can run the database functions.

The pages show whether a player has an email address, never the address. Don't add emails, tokens, webhook addresses or IP addresses to the `admin_*` functions.

## Hiding a player

A row in `leaderboard_blocks` hides a player. While it exists, a trigger on `users` keeps `leaderboard_opt_in` off, so every board leaves them out and their settings page says why they can't join. Their account, dashboard and data don't change. Restoring deletes the row and gives back the choice they had made before.

## Flags

`admin_player_flags()` in the migration holds the limits: over 100 commits per active day, over 20 pull requests per active day, or over 1,000 commits in under 10 active days without a review. On 2 January 2027 they picked out 3 of the 623 listed players. A flag hides nobody. To change a limit, replace the function in a new migration and update `FLAG_TEXT` in `src/lib/admin/types.ts`.

## Working on it without Supabase

With `PLAYWRIGHT_TEST=true` and the placeholder Supabase address, the panel uses made-up players from `src/lib/admin/demo.ts`. `e2e/admin.spec.ts` runs against those.
