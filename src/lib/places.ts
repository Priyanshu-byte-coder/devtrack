/**
 * Where a player codes from (country, then state or province) and their
 * college, for the region and college leaderboards. Settings prefills these
 * from the GitHub profile (parseGitHubLocation, collegeFromGitHub) and the
 * player confirms them; the parse* validators guard every write and filter.
 */

/** ISO 3166-1 alpha-2, minus places nobody lives. */
const COUNTRY_CODES = (
  "AD AE AF AG AI AL AM AO AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ " +
  "BL BM BN BO BQ BR BS BT BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR " +
  "CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO " +
  "FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GT GU GW GY HK HN HR HT HU " +
  "ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY " +
  "KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO " +
  "MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM " +
  "PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD " +
  "SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TG TH TJ TK TL " +
  "TM TN TO TR TT TV TW TZ UA UG US UY UZ VA VC VE VG VI VN VU WF WS YE YT " +
  "ZA ZM ZW"
).split(" ");

const COUNTRY_CODE_SET = new Set(COUNTRY_CODES);

let displayNames: Intl.DisplayNames | null | undefined;

/** The English name of a country code, or the code if the runtime has none. */
export function countryName(code: string): string {
  if (displayNames === undefined) {
    try {
      displayNames = new Intl.DisplayNames(["en"], { type: "region" });
    } catch {
      displayNames = null;
    }
  }
  return displayNames?.of(code) ?? code;
}

/** Every country, sorted by name, for the settings and filter selects. */
export function listCountries(): Array<{ code: string; name: string }> {
  return COUNTRY_CODES.map((code) => ({ code, name: countryName(code) })).sort(
    (a, b) => a.name.localeCompare(b.name)
  );
}

/** India's 28 states and 8 union territories. */
export const INDIA_STATES = [
  "Andaman and Nicobar Islands",
  "Andhra Pradesh",
  "Arunachal Pradesh",
  "Assam",
  "Bihar",
  "Chandigarh",
  "Chhattisgarh",
  "Dadra and Nagar Haveli and Daman and Diu",
  "Delhi",
  "Goa",
  "Gujarat",
  "Haryana",
  "Himachal Pradesh",
  "Jammu and Kashmir",
  "Jharkhand",
  "Karnataka",
  "Kerala",
  "Ladakh",
  "Lakshadweep",
  "Madhya Pradesh",
  "Maharashtra",
  "Manipur",
  "Meghalaya",
  "Mizoram",
  "Nagaland",
  "Odisha",
  "Puducherry",
  "Punjab",
  "Rajasthan",
  "Sikkim",
  "Tamil Nadu",
  "Telangana",
  "Tripura",
  "Uttar Pradesh",
  "Uttarakhand",
  "West Bengal",
] as const;

export const MAX_REGION_LENGTH = 80;
export const MAX_COLLEGE_LENGTH = 120;

/** Trimmed, single-spaced, without control characters. */
function clean(value: string): string {
  return (
    value
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
  );
}

/** Lowercase letters, digits and single spaces only, for matching. */
function matchKey(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const STATE_BY_KEY = new Map<string, string>(
  INDIA_STATES.map((state) => [matchKey(state), state])
);
// Old names and common spellings.
for (const [alias, state] of Object.entries({
  orissa: "Odisha",
  uttaranchal: "Uttarakhand",
  pondicherry: "Puducherry",
  tamilnadu: "Tamil Nadu",
  "new delhi": "Delhi",
  "delhi ncr": "Delhi",
  "nct of delhi": "Delhi",
  "j and k": "Jammu and Kashmir",
  "jammu kashmir": "Jammu and Kashmir",
  "andaman and nicobar": "Andaman and Nicobar Islands",
  "andaman nicobar": "Andaman and Nicobar Islands",
})) {
  STATE_BY_KEY.set(alias, state);
}

/**
 * Big cities, so "Bengaluru" or "Ahmedabad" alone still finds the state.
 * Only used when no other country is named (Hyderabad is also in Pakistan).
 */
const STATE_BY_CITY: Record<string, string> = {
  bengaluru: "Karnataka",
  bangalore: "Karnataka",
  mysuru: "Karnataka",
  mysore: "Karnataka",
  mangaluru: "Karnataka",
  mangalore: "Karnataka",
  manipal: "Karnataka",
  mumbai: "Maharashtra",
  bombay: "Maharashtra",
  pune: "Maharashtra",
  nagpur: "Maharashtra",
  nashik: "Maharashtra",
  thane: "Maharashtra",
  "navi mumbai": "Maharashtra",
  ahmedabad: "Gujarat",
  surat: "Gujarat",
  vadodara: "Gujarat",
  baroda: "Gujarat",
  rajkot: "Gujarat",
  gandhinagar: "Gujarat",
  hyderabad: "Telangana",
  secunderabad: "Telangana",
  warangal: "Telangana",
  chennai: "Tamil Nadu",
  madras: "Tamil Nadu",
  coimbatore: "Tamil Nadu",
  madurai: "Tamil Nadu",
  vellore: "Tamil Nadu",
  tiruchirappalli: "Tamil Nadu",
  trichy: "Tamil Nadu",
  kolkata: "West Bengal",
  calcutta: "West Bengal",
  durgapur: "West Bengal",
  noida: "Uttar Pradesh",
  "greater noida": "Uttar Pradesh",
  ghaziabad: "Uttar Pradesh",
  lucknow: "Uttar Pradesh",
  kanpur: "Uttar Pradesh",
  varanasi: "Uttar Pradesh",
  prayagraj: "Uttar Pradesh",
  allahabad: "Uttar Pradesh",
  agra: "Uttar Pradesh",
  gurugram: "Haryana",
  gurgaon: "Haryana",
  faridabad: "Haryana",
  jaipur: "Rajasthan",
  jodhpur: "Rajasthan",
  udaipur: "Rajasthan",
  kota: "Rajasthan",
  indore: "Madhya Pradesh",
  bhopal: "Madhya Pradesh",
  jabalpur: "Madhya Pradesh",
  gwalior: "Madhya Pradesh",
  kochi: "Kerala",
  cochin: "Kerala",
  thiruvananthapuram: "Kerala",
  trivandrum: "Kerala",
  kozhikode: "Kerala",
  calicut: "Kerala",
  bhubaneswar: "Odisha",
  cuttack: "Odisha",
  patna: "Bihar",
  dehradun: "Uttarakhand",
  roorkee: "Uttarakhand",
  visakhapatnam: "Andhra Pradesh",
  vizag: "Andhra Pradesh",
  vijayawada: "Andhra Pradesh",
  guntur: "Andhra Pradesh",
  tirupati: "Andhra Pradesh",
  guwahati: "Assam",
  ranchi: "Jharkhand",
  jamshedpur: "Jharkhand",
  raipur: "Chhattisgarh",
  mohali: "Punjab",
  ludhiana: "Punjab",
  amritsar: "Punjab",
  jalandhar: "Punjab",
  shimla: "Himachal Pradesh",
  srinagar: "Jammu and Kashmir",
  panaji: "Goa",
};

/** Old and alternate names, so a city has one board. */
const CITY_ALIASES: Record<string, string> = {
  bangalore: "Bengaluru",
  bombay: "Mumbai",
  madras: "Chennai",
  calcutta: "Kolkata",
  gurgaon: "Gurugram",
  baroda: "Vadodara",
  mysore: "Mysuru",
  mangalore: "Mangaluru",
  cochin: "Kochi",
  trivandrum: "Thiruvananthapuram",
  calicut: "Kozhikode",
  allahabad: "Prayagraj",
  vizag: "Visakhapatnam",
  trichy: "Tiruchirappalli",
  "new delhi": "New Delhi",
};

let countryByKey: Map<string, string> | undefined;

function countryLookup(): Map<string, string> {
  if (countryByKey) return countryByKey;
  countryByKey = new Map();
  for (const code of COUNTRY_CODES) {
    const name = countryName(code);
    if (name !== code) countryByKey.set(matchKey(name), code);
  }
  for (const [alias, code] of Object.entries({
    usa: "US",
    "u s a": "US",
    "united states of america": "US",
    america: "US",
    uk: "GB",
    "u k": "GB",
    england: "GB",
    scotland: "GB",
    wales: "GB",
    britain: "GB",
    "great britain": "GB",
    uae: "AE",
    bharat: "IN",
    holland: "NL",
    "the netherlands": "NL",
    korea: "KR",
    "south korea": "KR",
    russia: "RU",
    deutschland: "DE",
    czechia: "CZ",
    turkey: "TR",
    vietnam: "VN",
    myanmar: "MM",
    burma: "MM",
  })) {
    countryByKey.set(alias, code);
  }
  return countryByKey;
}

/**
 * Place names are typed by players and shown to everyone (board pickers, the
 * Places podium), so a name with a slur, an insult or a link is refused.
 * Whole words only, so "Scunthorpe" or "Essex" still pass; the stems below
 * also catch run-together forms ("fuckyou").
 */
const BLOCKED_WORDS = new Set([
  "asshole",
  "bastard",
  "bitch",
  "bitches",
  "cock",
  "cunt",
  "dick",
  "dickhead",
  "fag",
  "fags",
  "nazi",
  "nazis",
  "hitler",
  "porn",
  "pussy",
  "rape",
  "retard",
  "retarded",
  "sex",
  "slut",
  "whore",
  "shit",
  "shitty",
  "bullshit",
  "penis",
  "gandu",
  "randi",
  "lund",
  "lauda",
  "loda",
  "lavda",
  "harami",
  "kutta",
  "kutte",
  "kamina",
  "kamine",
  "saala",
  "saale",
  "chodu",
  "tatti",
]);
const BLOCKED_STEMS = [
  "fuck",
  "nigg",
  "fagg",
  "chutiy",
  "madarch",
  "bhench",
  "behench",
  "bhosd",
  "mutherf",
  "motherf",
];

/**
 * Names a maintainer has taken off the boards, as matchKey gives them
 * ("Some College" → "some college"). Hidden on every board and refused when
 * saved again; the player keeps their other places.
 */
export const HIDDEN_PLACE_NAMES: readonly string[] = [];
const HIDDEN_PLACE_SET = new Set(HIDDEN_PLACE_NAMES);

/** Whether a typed place name can't be shown publicly. */
export function isBlockedPlaceName(value: string): boolean {
  if (/:\/\/|www\.|\.(?:com|net|xyz|io|in|org)\b/i.test(value)) return true;
  const key = matchKey(value);
  if (HIDDEN_PLACE_SET.has(key)) return true;
  const compact = key.replace(/ /g, "");
  if (BLOCKED_STEMS.some((stem) => compact.includes(stem))) return true;
  return key.split(" ").some((word) => BLOCKED_WORDS.has(word));
}

/** "in", " IN " → "IN"; anything that isn't a listed code → null. */
export function parseCountry(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.trim().toUpperCase();
  return COUNTRY_CODE_SET.has(code) ? code : null;
}

/** Capitalizes each word's first letter and leaves the rest as typed. */
function capitalizeWords(value: string): string {
  return value.replace(
    /(^|[\s-])(\p{Ll})/gu,
    (_, lead: string, ch: string) => lead + ch.toUpperCase()
  );
}

/**
 * A region for `country`: one of INDIA_STATES (any spelling) for India,
 * otherwise cleaned free text. null when empty, too long or not a state.
 */
export function parseRegion(country: string, value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = clean(value);
  if (!text || text.length > MAX_REGION_LENGTH) return null;
  if (country === "IN") return STATE_BY_KEY.get(matchKey(text)) ?? null;
  if (isBlockedPlaceName(text)) return null;
  return capitalizeWords(text);
}

/** A college name, cleaned; null when empty or too long. */
export function parseCollege(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = clean(value);
  if (text.length < 2 || text.length > MAX_COLLEGE_LENGTH) return null;
  if (isBlockedPlaceName(text)) return null;
  return text;
}

/**
 * Same as the users.college_key generated column: one key per college,
 * whatever the case or spacing.
 */
export function normalizeCollegeKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

/** A city, cleaned and capitalized, with old names mapped to one. */
export function parseCity(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = clean(value);
  if (!text || text.length > MAX_REGION_LENGTH) return null;
  if (isBlockedPlaceName(text)) return null;
  return CITY_ALIASES[matchKey(text)] ?? capitalizeWords(text);
}

export interface PlaceGuess {
  country?: string;
  region?: string;
  city?: string;
}

/**
 * Reads a GitHub profile's free-text location. "Ahmedabad, Gujarat, India"
 * gives { country: "IN", region: "Gujarat" }; "Berlin, Germany" gives
 * { country: "DE", region: "Berlin" }. Leaves out whatever it can't tell.
 */
export function parseGitHubLocation(text: unknown): PlaceGuess {
  if (typeof text !== "string") return {};
  const countries = countryLookup();
  const raw = text
    .split(/[,/|·•]+/)
    .flatMap((segment) => {
      const value = clean(segment);
      // Preserve complete country names such as "Cocos (Keeling) Islands".
      // Other parentheses remain separators for locations like "Berlin (Germany)".
      return countries.has(matchKey(value))
        ? [value]
        : value.split(/[()]+/).map(clean);
    })
    .filter((part) => matchKey(part));
  const parts = raw.map(matchKey);
  if (parts.length === 0) return {};

  let country: string | undefined;
  let countryIndex = parts.length;
  for (let i = parts.length - 1; i >= 0; i -= 1) {
    const code = countries.get(parts[i]);
    if (code) {
      country = code;
      countryIndex = i;
      break;
    }
  }

  // India: a state or a big city, in any part; the city is the first part
  // that isn't the state or the country.
  if (!country || country === "IN") {
    let region: string | undefined;
    let regionIndex = -1;
    parts.forEach((part, i) => {
      const state = STATE_BY_KEY.get(part);
      if (state && !region) {
        region = state;
        regionIndex = i;
      }
    });
    const cityIndex = parts.findIndex(
      (part, i) =>
        i !== regionIndex &&
        i !== countryIndex &&
        Object.hasOwn(STATE_BY_CITY, part)
    );
    if (cityIndex !== -1) {
      return {
        country: "IN",
        region: region ?? STATE_BY_CITY[parts[cityIndex]],
        city: parseCity(raw[cityIndex]) ?? undefined,
      };
    }
    if (region) {
      // Only guess a smaller city from before the state, skipping countries,
      // states and segments with digits (such as postal codes).
      const smallerCityIndex = parts.findIndex(
        (part, i) =>
          i < regionIndex &&
          i !== countryIndex &&
          !countries.has(part) &&
          !STATE_BY_KEY.has(part) &&
          !/\d/.test(part)
      );
      const city =
        smallerCityIndex === -1 ? null : parseCity(raw[smallerCityIndex]);
      return { country: "IN", region, ...(city && { city }) };
    }
    return country ? { country } : {};
  }

  // Elsewhere: "City, Country" or "City, Region, Country", as written.
  const before = raw.slice(0, countryIndex);
  const guess: PlaceGuess = { country };
  const city = before.length > 0 ? parseCity(before[0]) : null;
  if (city) guess.city = city;
  if (before.length > 1) {
    const region = parseRegion(country, before[before.length - 1]);
    if (region) guess.region = region;
  }
  return guess;
}

const INSTITUTION =
  /\b(university|universit[äéy]|college|institute|institution|iit|iiit|nit|bits|iiser|iisc|school|polytechnic|vidyapeeth|vishwavidyalaya|academy)\b/i;

/** Drops a trailing class year: "Nirma University '28", "VIT (2027)". */
function withoutClassYear(value: string): string {
  return value
    .replace(/\s*[([]?\s*(?:['’`]\d{2}|(?:19|20)\d{2})\s*[)\]]?\s*$/u, "")
    .trim();
}

function institutionIn(segment: string): string | null {
  // "Student @ Nirma University", "CS at IIT Bombay": the part after @/at.
  const after = segment.split(/\s@\s?|\s+at\s+/i).pop() ?? segment;
  for (const candidate of [after, segment]) {
    const value = withoutClassYear(clean(candidate.replace(/^@/, "")));
    if (INSTITUTION.test(value)) return parseCollege(value);
  }
  return null;
}

/**
 * A college from a GitHub profile: the company field first, then the bio.
 * Only values that read like an institution, so "@vercel" is skipped.
 */
export function collegeFromGitHub(
  company: unknown,
  bio: unknown
): string | null {
  if (typeof company === "string" && company.trim()) {
    let value = company.trim();
    // An org handle: "@nirma-university" → "Nirma University".
    if (/^@[\w-]+$/.test(value)) {
      value = capitalizeWords(value.slice(1).replace(/[-_]+/g, " "));
    }
    for (const segment of value.split(/[|,;&]+/)) {
      const found = institutionIn(segment);
      if (found) return found;
    }
  }
  if (typeof bio === "string" && bio.trim()) {
    for (const segment of bio.split(/[|,;•·\n]+/)) {
      const found = institutionIn(segment);
      if (found) return found;
    }
  }
  return null;
}

/** Names that fit every campus, so they'd merge strangers onto one board. */
const GENERIC_COLLEGES = new Set([
  "iit",
  "iiit",
  "nit",
  "indian institute of technology",
  "indian institute of information technology",
  "national institute of technology",
  "university",
  "college",
]);

/** Bio sentences, not names: "I am a university student pursuing BTech". */
const NOT_A_NAME =
  /\b(i am|i'm|pursuing|studying|built|building|platforms?|department|intern|summer school|student)\b/i;

/**
 * Settings shows its college guess for the player to check; sign-in
 * (place-autofill.ts) saves it unseen, so that only keeps guesses that read like a short institution name.
 */
export function isConfidentCollege(name: string): boolean {
  const bare = name
    .replace(/\([^)]*\)/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  return (
    bare.length >= 3 &&
    bare.split(" ").length <= 7 &&
    !/\d/.test(bare) &&
    !/[.!?]$/.test(bare) &&
    !NOT_A_NAME.test(bare) &&
    !GENERIC_COLLEGES.has(bare)
  );
}

/** A label for a place filter: "Gujarat, India", "India", a college name. */
export function placeLabel(filter: {
  country?: string | null;
  region?: string | null;
  city?: string | null;
  college?: string | null;
}): string {
  if (filter.college) return filter.college;
  if (filter.city) {
    return filter.region
      ? `${filter.city}, ${filter.region}`
      : `${filter.city}, ${filter.country ? countryName(filter.country) : ""}`.replace(
          /, $/,
          ""
        );
  }
  if (filter.country && filter.region) {
    return `${filter.region}, ${countryName(filter.country)}`;
  }
  if (filter.country) return countryName(filter.country);
  return "";
}
