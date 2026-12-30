# Leaderboard: places, scopes and place rankings

This explains the region, city and college leaderboards and the Places
board: what players see, how ranks are worked out, where the code is, how to
run it locally, and what is left to do.

For how the main board is built and cached, see
[leaderboard-cache.md](./leaderboard-cache.md).

## What players see

### Layout

The page is in the new arcade design (`src/app/new-design.css`). Every board has
the same top: the trail, the heading and one sentence on what the board shows,
next to the [podium](#the-podium); then one bar with every control, then the
board.

- **Trail:** World › India › Gujarat › Ahmedabad above the heading. Every
  step but the last links back up. A college sits straight under World; a
  city with no state skips that step. Top places, Following and the pickers
  show World › (their name).
- **Heading:** the open board's name: "Leaderboard" for World, "Ahmedabad",
  "Nirma University", "Top cities", "Pick a college", "Following". Under it
  one sentence says whose players, ranked by what, over which period
  ("Players in Ahmedabad, Gujarat, ranked by DevTrack score, all time.").
- **Board tabs:** World · Country · State · City · College · Top places, all
  six in one row (two rows of three on a phone). They pick what is ranked;
  the address, trail and heading follow.
  - **World** is the full board.
  - **Country, State, City, College** open a place's player board. From an
    open board a tab goes up to its own country or state (State on
    Ahmedabad opens Gujarat). Otherwise it opens the player's own board of
    that kind, or that kind's picker for anyone with no place of that kind.
  - **Top places** is `/leaderboard/places`, places ranked against each
    other. From a place board it opens on that kind (cities from a city).
- **Second row:** on a place board, a select to switch to another board of
  the same kind ("City: Ahmedabad, Gujarat (16)"). On Top places, the kinds
  as links: Countries · States · Cities · Colleges, each with how many are
  ranked. Both stay in view on a phone: they are navigation, not filters.
- **Filter bar:** Rank by (Overall, Streak, Commits, PRs), Period (week,
  month, all time) and Language, each a compact menu. Signed in, on World
  it starts with Show (Everyone, People I follow): the Following view is
  you and the people you follow on GitHub, at their global ranks. Clear
  resets period and language only.
  - **Phones:** the filters fold into a drawer behind a one-line summary
    ("Overall · All time · All languages") and a Filters button, so the
    board starts near the top.
- **You card** (signed in): the player's rank on the open board, in big,
  then their ranks on their other boards (each a link), then a meter with
  how far they are from third place and a "Jump to your row" link. It is
  the only place the rank shows above the table: the podium has no chase
  bar when signed in.
  - On a place board they aren't in: "If you were in Bengaluru, Karnataka,
    you'd be #3 of 3", with a link to set their place.
  - Not on the board yet: a Join button instead. The big "Not on the
    board?" panel at the bottom is for signed-out visitors only.
- **Signed out:** no You card. Next to the podium they are asked in, naming the
  open place ("Sign in with GitHub to see where you'd land in Gujarat,
  India").
- **Long tables:** a board opens on its top 25 (podium included). The rest
  of the top 100 are already in the page, for crawlers and for "Jump to your
  row", and appear with "Show N more players". The player's own row always
  shows, after a "· · · N more · · ·" gap.
- **No cut-off text:** names, college names and stat lines wrap instead of
  ending in "…", and nothing scrolls sideways at 390px.

### Player boards: `/leaderboard`

- **Place boards:** see Board tabs above. A picker lists every board of
  that kind, most players first.
- **Switcher:** the select under the tabs, with player counts, e.g.
  "Karnataka (12)".
- **Filters:** language and period filters apply to place boards too.

A place board is the full board narrowed to that place's players and
re-ranked from 1, so a player's place rank always agrees with the World
board's order.

### The Places board: `/leaderboard/places`

Places compete with each other. It is in the sidebar under Play, below
Leaderboard.

- **Heading:** "Top colleges" (or countries, states, cities), so it reads
  as its own board.
- **Kinds** ("Rank places by", under the tabs): Countries · States ·
  Cities · Colleges, each with how many places are ranked. Colleges is the
  default; `?by=` picks another, singular or plural (`?by=city` and
  `?by=cities` both work).
- **Stat, period and language:** Rank by, Period and Language still apply. A place's score uses that stat, so a college
  can lead on commits and trail on streak.
- **Who is ranked:** a place needs at least 2 players on the board
  (`PLACE_MIN_PLAYERS`). With one, its score is just that player's, and at
  launch most colleges and cities have one. The footer counts the places
  still waiting.
- **[Podium](#the-podium):** the top three places, with each one's best players (only when
  at least three are ranked).
- **Table:** for every other place:
  - its rank;
  - its badge: a flag, or a cap icon for a college (initials clashed: five
    colleges were "AU");
  - a bar against the leader's score;
  - its counted players' avatars;
  - its player count and score.
  - A row opens that place's player board.
- **Your place card** (signed in), one card above the table:
  - the player's place of the open kind, its rank, and the points needed to
    pass the place above;
  - their other places' ranks as links, e.g. `#1 India · #2 Maharashtra`.
  - It also shows how many of its top 5 spots are still open, to bring in
    more players from there.
  - When the player's place isn't ranked yet, the card says how many more
    players it needs.

### The podium

The top three, in the landing page's block world: three lamps come on, 243 of
the 365 blocks build a tower for each place, and the cards open from third place
to first, which gets a crown and confetti. Bit watches from the side, and the
tape around the towers says what season it is and how big the board is. Whoever
scrolls, taps or types hurries the opening along; coming back to the page within
a visit starts with the towers already up.

- **Stage:** `podium/stage.ts`, built from the landing's parts
  (`landing/arcade/stage/`: blocks, tape, floor, Bit) and loaded after the page
  itself. It draws only what is behind the cards, stops off screen, and lowers
  its resolution when frames get slow.
- **Cards** (`podium/Podium.tsx`) are HTML in rank order that follows the
  camera, so the names are in the server's response and work with a keyboard.
- **Without the stage** (no WebGL 2, data saver, automated browsers) the same
  cards stand on flat towers. They also do while a slow connection still loads
  the stage, after 3.5 seconds.
- **Reduced motion** shows the finished podium, standing still.
- **Another board:** the open one stays, dimmed, until the next is there
  (`BoardBusy.tsx`). Then the cards turn over, and rows that are on both boards
  slide to their new rank and show how many places they moved
  (`RowsMotion.tsx`).

### Where do you stand?

The field beside the podium finds anybody on the open board by name, also past
the 100 in the table: their rank, how much is missing to pass the player ahead,
and links to the profile and to a duel. Bit says it too. A signed-in player has
"Show me". Name, avatar and value of the open board are sent with the page as
short rows (`people.ts`), without a request of their own.

On a touch screen a tap on a row opens the same two links and the gap to the
player ahead; with a mouse or keyboard a row opens the profile at once.

### Settings: "Your place"

Under Settings → Public leaderboard, a player sets Country, State, City and
College. All are optional.

- **Prefill:** the first time, the fields are filled from the player's
  GitHub profile; they check them and save.
  - Location: "Ahmedabad, Gujarat, India" or "Bangalore".
  - College: company or bio.

### Filled at sign-in

Each GitHub sign-in also saves the place from the profile
(`src/lib/place-autofill.ts`), so the boards fill without anyone visiting
Settings. `users.place_source` says where a place came from:

- `github`: filled at sign-in. It follows the profile: refreshed on each
  sign-in, and cleared when the profile no longer shows a place.
- `user`: saved in Settings. Sign-in never changes it again.
- empty: nothing found yet.

Only what the player wrote on GitHub is used. Colleges are saved only when
they read like a short institution name (`isConfidentCollege`), because
nobody checks them first: bio sentences and bare "Indian Institute of
Technology" are skipped.

### The dashboard prompt

Players on the leaderboard see a one-time card on the dashboard
(`src/components/dashboard/PlacePrompt.tsx`): "we filled your place from
GitHub: …" when `place_source` is `github`, or "set your place" (naming the
GitHub location when there is one) when nothing is set. It links to
Settings → Public leaderboard. A place saved in Settings, or a dismissal,
stops it for good (`localStorage` key `devtrack:place-prompt`), and it waits
until a brand-new player has dismissed the welcome banner.

Existing players were filled once on 2026-12-20 from their public GitHub
profiles (196 of 544). The ids are in `.claude/backfill-places-2026-12-20.json`
on Priyanshu's machine, with the SQL to undo it.

- **Suggestions:** the City and College fields suggest names already on the
  board, so spellings stay together.

## How ranks are worked out

- **Player rank in a place:** the player's position among that place's
  players, in the active stat's order. Ties break exactly as on the World
  board.
- **"Where would you rank":** the same, with the viewer added to the place.
- **Place score (top 5 combined):** the sum of the place's best 5 players'
  values in the active stat (`PLACE_TOP_PLAYERS` in
  `src/lib/leaderboard-places.ts`).
  - Size helps only up to 5 players. One star can't carry a place alone, and
    a crowd of light players can't outscore five strong ones.
  - Places with the same score share a rank and are listed alphabetically.
- **Which players count:** only those on the board being ranked: public
  profiles opted into the leaderboard, after the period and language
  filters.

### Matching places

- **Country:** an ISO 3166-1 alpha-2 code (`IN`, `US`). It is shown as the
  country's name.
- **State:** matched within its country, ignoring case. Indian states and
  union territories are checked against a fixed list, with aliases
  ("Orissa" → Odisha).
- **City:** matched within its country (and state, when set), ignoring case.
  - Common old names are mapped, e.g. Bangalore → Bengaluru,
    Bombay → Mumbai, Baroda → Vadodara.
- **College:** free text, matched on `college_key`: lower case, with runs of
  spaces folded. "Nirma university" and "Nirma University" are the same
  college. It is shown under the spelling most of its players use.

- **Names that can't be shown:** typed names (college, city, a state
  outside India) are refused when they contain an insult, a slur or a link
  (`isBlockedPlaceName`, whole words, so "Scunthorpe" and "Essex" pass).
  Names saved before are hidden from every board too. To take a name off
  the boards by hand, add it to `HIDDEN_PLACE_NAMES` in `src/lib/places.ts`.

The parsing lives in `src/lib/places.ts`
(`parseCountry`, `parseRegion`, `parseCity`, `parseCollege`,
`parseGitHubLocation`, `collegeFromGitHub`).

## Data

Migration: `supabase/migrations/20261219000000_leaderboard_places.sql`.

| Column on `users` | Type                    | Rule                                                     |
| ----------------- | ----------------------- | -------------------------------------------------------- |
| `country`         | text                    | `^[A-Z]{2}$`                                             |
| `region`          | text                    | 1 to 80 characters                                       |
| `city`            | text                    | 1 to 80 characters                                       |
| `college`         | text                    | 1 to 120 characters                                      |
| `college_key`     | text, generated, stored | `lower(regexp_replace(btrim(college), '\s+', ' ', 'g'))` |

- **Indexes** (both `WHERE leaderboard_opt_in`):
  - `users_leaderboard_place_idx` on `(country, region, city)`;
  - `users_leaderboard_college_idx` on `(college_key)`.
- **Idempotent:** the migration can be run more than once.
- **Generated files:** `src/types/supabase.ts` is regenerated, and
  `supabase/README.md` has its row.
- **No place set** means the player is only on the World board. Nothing
  else changes for them.

## Code map

| File                                                   | What it does                                                                                                                                              |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/lib/places.ts`                                    | Parsing and labels for countries, states, cities and colleges; reading a GitHub location                                                                  |
| `src/lib/leaderboard-places.ts`                        | Place filters and scopes, loading players by place (cached), narrowing a board, `rankInPlace`, `myRanks`, `rankPlaces` (place scores), `loadPlaceMembers` |
| `src/app/leaderboard/page.tsx`                         | The page: trail, heading, board tabs, filter bar, picker, You card, the podium, the player table and the Places board                                     |
| `src/app/leaderboard/places/page.tsx`                  | `/leaderboard/places`: the same page with the Places board open                                                                                           |
| `src/components/leaderboard/PlaceScope.tsx`            | The switcher row under the tabs (`PlaceSwitchRow`) and the picker                                                                                         |
| `src/components/leaderboard/BoardNav.tsx`              | The trail (`BoardTrail`), the board tabs (`BoardTabs`) and the Places kinds (`KindTabs`)                                                                  |
| `src/lib/leaderboard-nav.ts`                           | Where each tab goes (`scopeTabFilter`), the trail (`boardTrail`), `?by=` parsing (`parsePlaceKind`)                                                       |
| `src/components/leaderboard/BarMenu.tsx`               | One filter-bar menu: a button showing the choice, opening links or buttons                                                                                |
| `src/components/leaderboard/FilterBar.tsx`             | The filter bar, folded into a drawer on phones                                                                                                            |
| `src/components/leaderboard/YouCard.tsx`               | The signed-in player's rank, ranks on their other boards, and the climb to third                                                                          |
| `src/components/leaderboard/RowsToggle.tsx`            | "Show N more" for long tables (classes in `bar.ts`)                                                                                                       |
| `src/components/leaderboard/PlaceSwitcher.tsx`         | The client-side "Switch state" menu                                                                                                                       |
| `src/components/leaderboard/PlaceRankings.tsx`         | Places board UI: podium, table, and the Your place card with the player's other places                                                                    |
| `src/components/leaderboard/podium/Podium.tsx`         | The top three: cards, the order they open in, and turning them over                                                                                       |
| `src/components/leaderboard/podium/stage.ts`           | The 3D podium behind the cards: lamps, block towers, crown, tape and Bit                                                                                  |
| `src/components/leaderboard/podium/FindPlace.tsx`      | "Where do you stand?"; `people.ts` finds somebody by name                                                                                                 |
| `src/components/leaderboard/RowsMotion.tsx`            | Rows that slide to their new rank, and open on a tap                                                                                                      |
| `src/components/leaderboard/BoardBusy.tsx`             | Marks the page busy while another board loads, and remembers which one                                                                                    |
| `src/components/leaderboard/board.module.css`          | The page's styles, on the new design's tokens                                                                                                             |
| `src/components/leaderboard/LeaderboardFilters.tsx`    | Period and Language in the filter bar (remembered in localStorage); Clear resets those two                                                                |
| `src/components/settings/LeaderboardPlaceSettings.tsx` | The "Your place" fields in Settings                                                                                                                       |
| `src/app/api/user/place/route.ts`                      | `GET` / `PUT` the player's place; `GET` adds the GitHub suggestion and known colleges and cities                                                          |
| `src/app/api/leaderboard/route.ts`                     | The public board API accepts `country`, `region`, `city`, `college`                                                                                       |
| `src/components/shell/nav.ts`                          | Sidebar: Places item; the most specific item is the one highlighted                                                                                       |
| `src/lib/leaderboard-demo.ts`                          | Local demo players and in-memory settings (see below)                                                                                                     |

### URLs

- `/leaderboard?country=IN&region=Gujarat` opens a state board.
  - Add `&city=Ahmedabad` for a city board.
  - A city link with `region=` lists players with no visible state.
    Omitting the region matches the city across all states in that country.
  - `?college=Nirma%20University` opens a college board.
- `/leaderboard?scope=college` opens the college picker.
- `/leaderboard/places?by=state&tab=commits&period=month` ranks states by
  this month's commits.
- `/api/leaderboard?country=IN&region=Gujarat` returns the same narrowing as
  JSON. A bad place returns 400 "Unsupported country, region, city or
  college".

### Caching

- **Lookups** (players by place, the list of places, and every player's
  place) are cached for 10 minutes with `unstable_cache`, tagged
  `leaderboard-places`.
- **Saving a place** in Settings clears that tag and the player's settings
  cache, so their own boards update at once.
- **The CDN** caches signed-out views of `/leaderboard` (each place link
  apart) and `/leaderboard/places`, like the other public pages.
- **The main board's cache** is unchanged; see
  [leaderboard-cache.md](./leaderboard-cache.md).

## Running it locally

**Normal development:** run `pnpm dev` against your Supabase with the
migration applied.

**Demo mode** shows the feature with no database. About 50 made-up players,
mostly from Gujarat, with real college names. Their logins contain `_`, so
none is a real GitHub account.

```bash
LEADERBOARD_DEMO=true PLAYWRIGHT_TEST=true \
NEXTAUTH_SECRET=test-nextauth-secret-for-playwright-tests \
NEXTAUTH_URL=http://127.0.0.1:3010 NEXT_PUBLIC_APP_URL=http://127.0.0.1:3010 \
GITHUB_ID=x GITHUB_SECRET=x \
NEXT_PUBLIC_SUPABASE_URL=https://placeholder.supabase.co \
NEXT_PUBLIC_SUPABASE_ANON_KEY=x SUPABASE_SERVICE_ROLE_KEY=x \
node node_modules/next/dist/bin/next dev -H 127.0.0.1 -p 3010
```

- **Both flags are needed.** Demo mode only works with `PLAYWRIGHT_TEST`, so
  it can never turn on in production.
- **Settings work in memory:** in demo mode the Settings page and "Your
  place" read and save in memory, so you can change places and watch the
  boards move. Everything resets when the server stops.
- **Signing in:** set a `next-auth.session-token` cookie made with
  `next-auth/jwt`'s `encode` and the secret above. `e2e/leaderboard.spec.js`
  shows how in `signInAs`.

## Tests

- **Unit:**
  - `test/places.test.ts`: parsing and GitHub locations.
  - `test/leaderboard-places.test.ts`: filters, narrowing, `rankInPlace`,
    `myRanks`, `rankPlaces`.
  - `test/api-user-place-route.test.ts`.
  - `test/api-leaderboard-route.test.ts`.
  - `test/leaderboard-demo.test.ts`.
  - `test/nav-active.test.ts`.
- **End to end:** `e2e/leaderboard.spec.js`:
  - state and city boards;
  - the guest picker;
  - the switcher;
  - bad links;
  - a signed-in player's ranks;
  - the Places board;
  - a player's places.
  - It runs on the fixture board with demo mode off.

## Going live (for Priyanshu)

1. Merge the place leaderboards PR.
2. Run `supabase/migrations/20261219000000_leaderboard_places.sql` on
   production Supabase. It is idempotent.
3. Deploy. The World board is unaffected.
4. Run `supabase/migrations/20261220000000_place_source.sql` before deploying
   sign-in autofill. Without it, autofill skips quietly.
5. Announce it: "Set your place in Settings → Public leaderboard". The
   GitHub prefill makes it one click for most players.

## Next work

Ideas, roughly in order of value. None is started.

- **College names:**
  - Merge spellings of the same college, e.g. "LDCE" and "L.D. College of
    Engineering", with an alias table like the city one.
  - Optionally add a vetted list of colleges for the picker. Free text works
    but splits a college across spellings.
- **Moderation:** a maintainer page to hide a place name without a code
  change (today: `HIDDEN_PLACE_NAMES`).
- **Place movement:** daily snapshots of place ranks, to show ▲/▼ like the
  player board, and "biggest climbing college this week".
- **Monthly place seasons:** a winner per month for colleges and cities,
  with a badge for their players.
- **Share cards:** OG images for a place board or a player's "My ranks", for
  LinkedIn and X.
- **Community and company boards:** an optional `group` field (club, GDG,
  employer) using the same pattern as colleges.
- **Places API:** `/api/leaderboard/places?by=college` for embeds, and a
  README badge like "#3 college on DevTrack".
- **Translations:** the new strings are in English only, apart from the
  sidebar label.
- **Scale:** place lookups read up to 1,000 players, the same cap as the
  board. Past that, move place scores into the board's refresh job and
  store them.
