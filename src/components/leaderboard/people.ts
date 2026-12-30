/** Everybody on the open board, for finding somebody by name. */
import { TIER_STYLE } from "@/lib/gamification/tier-palette";
import { TIERS, TIER_THRESHOLDS } from "@/lib/gamification/scoring";

/** The tiers, lowest first, with where they begin and their colour as text. */
export const BANDS = TIERS.map((tier) => ({
  key: tier,
  name: TIER_STYLE[tier].label,
  from: TIER_THRESHOLDS[tier],
  color: TIER_STYLE[tier].accent,
}));

/** Somebody on the board as sent to the browser. There are hundreds, so without
    key names and without the start that every GitHub avatar's address shares. */
export type Person = [name: string, avatar: string, value: number];

/** The open board, best first. */
export interface Crowd {
  people: Person[];
  /** What their value counts: "points", "days". */
  unit: string;
  /** Who is looking, or -1. */
  you: number;
}

const AVATARS = "https://avatars.githubusercontent.com/";

/** The same picture at another size, where the address allows it. */
export function face(avatar: string, size: number) {
  if (!avatar.startsWith(AVATARS)) return avatar;
  const url = new URL(avatar);
  url.searchParams.set("s", String(size));
  return url.href;
}

export const toPerson = (
  name: string,
  avatar: string,
  value: number
): Person => [
  name,
  avatar.startsWith(AVATARS) ? avatar.slice(AVATARS.length) : avatar,
  value,
];

export const portrait = ([, avatar]: Person, size: number) =>
  face(/^(https?|data):/.test(avatar) ? avatar : AVATARS + avatar, size);

/** "1st", "22nd", "113th". */
export const nth = (n: number) => {
  const ten = n % 100;
  const end =
    ten > 10 && ten < 14 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${end}`;
};

/** Somebody by their exact name, with or without an @, or -1. */
export function findPerson(people: Person[], typed: string) {
  const name = typed.trim().replace(/^@+/, "").toLowerCase();
  return name ? people.findIndex(([n]) => n.toLowerCase() === name) : -1;
}

/** Up to six names to offer while typing: those that start with it first. */
export function suggest(people: Person[], typed: string): string[] {
  const query = typed.trim().replace(/^@+/, "").toLowerCase();
  if (query.length < 2) return [];
  const names = people.map(([name]) => name);
  const at = (name: string) => name.toLowerCase().indexOf(query);
  return [
    ...names.filter((name) => at(name) === 0),
    ...names.filter((name) => at(name) > 0),
  ].slice(0, 6);
}

const fmt = new Intl.NumberFormat("en-US");

/** What stands between somebody and the person ahead, in words. */
export function gapAhead({ people, unit }: Crowd, person: number) {
  if (person <= 0) return "Nobody is ahead.";
  const [name, , value] = people[person - 1];
  const more = value - people[person][2] + 1;
  return `${fmt.format(more)} more ${more === 1 ? unit.replace(/s$/, "") : unit} to pass ${name}.`;
}
