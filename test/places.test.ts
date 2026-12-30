import { describe, expect, it } from "vitest";
import {
  INDIA_STATES,
  collegeFromGitHub,
  countryName,
  isBlockedPlaceName,
  listCountries,
  normalizeCollegeKey,
  parseCollege,
  parseCity,
  parseCountry,
  parseGitHubLocation,
  parseRegion,
  placeLabel,
} from "@/lib/places";

describe("parseGitHubLocation", () => {
  it.each([
    [
      "Ahmedabad, Gujarat, India",
      { country: "IN", region: "Gujarat", city: "Ahmedabad" },
    ],
    ["Gujarat, India", { country: "IN", region: "Gujarat" }],
    ["India, Gujarat", { country: "IN", region: "Gujarat" }],
    ["India, Uttar Pradesh", { country: "IN", region: "Uttar Pradesh" }],
    [
      "India, Bengaluru",
      { country: "IN", region: "Karnataka", city: "Bengaluru" },
    ],
    [
      "India, Nadiad, Gujarat",
      { country: "IN", region: "Gujarat", city: "Nadiad" },
    ],
    ["India, Gujarat, Nadiad", { country: "IN", region: "Gujarat" }],
    ["Gujarat, India (IST)", { country: "IN", region: "Gujarat" }],
    ["Gujarat, Remote", { country: "IN", region: "Gujarat" }],
    ["Gujarat, India, 380001", { country: "IN", region: "Gujarat" }],
    ["380001, Gujarat, India", { country: "IN", region: "Gujarat" }],
    ["Sector 12, Gujarat, India", { country: "IN", region: "Gujarat" }],
    [
      "India, 380001, Nadiad, Gujarat",
      { country: "IN", region: "Gujarat", city: "Nadiad" },
    ],
    [
      "India, Bombay",
      { country: "IN", region: "Maharashtra", city: "Mumbai" },
    ],
    ["Nadiad, Gujarat", { country: "IN", region: "Gujarat", city: "Nadiad" }],
    ["Bengaluru", { country: "IN", region: "Karnataka", city: "Bengaluru" }],
    [
      "Bangalore, India",
      { country: "IN", region: "Karnataka", city: "Bengaluru" },
    ],
    ["New Delhi", { country: "IN", region: "Delhi" }],
    ["Delhi NCR, India", { country: "IN", region: "Delhi" }],
    ["Greater Jaipur Area", {}],
    ["Jaipur", { country: "IN", region: "Rajasthan", city: "Jaipur" }],
    [
      "Mumbai | India",
      { country: "IN", region: "Maharashtra", city: "Mumbai" },
    ],
    ["gurgaon", { country: "IN", region: "Haryana", city: "Gurugram" }],
    ["Orissa", { country: "IN", region: "Odisha" }],
    ["tamil nadu", { country: "IN", region: "Tamil Nadu" }],
    ["India", { country: "IN" }],
    ["Bharat 🇮🇳", { country: "IN" }],
    ["Berlin, Germany", { country: "DE", city: "Berlin" }],
    ["Berlin (Germany)", { country: "DE", city: "Berlin" }],
    ["Yangon, Myanmar", { country: "MM", city: "Yangon" }],
    ["Yangon, Burma", { country: "MM", city: "Yangon" }],
    ["Yangon, Myanmar (Burma)", { country: "MM", city: "Yangon" }],
    ["Myanmar (Burma)", { country: "MM" }],
    ["Cocos (Keeling) Islands", { country: "CC" }],
    [
      "West Island | Cocos (Keeling) Islands",
      { country: "CC", city: "West Island" },
    ],
    [
      "San Francisco, CA, USA",
      { country: "US", region: "CA", city: "San Francisco" },
    ],
    ["London, UK", { country: "GB", city: "London" }],
    ["Hyderabad, Pakistan", { country: "PK", city: "Hyderabad" }],
    ["Hyderabad", { country: "IN", region: "Telangana", city: "Hyderabad" }],
    ["Earth", {}],
    ["", {}],
  ])("%s", (input, expected) => {
    expect(parseGitHubLocation(input)).toEqual(expected);
  });

  it("round-trips country display names containing parentheses", () => {
    for (const { code, name } of listCountries()) {
      if (name.includes("(")) {
        expect(parseGitHubLocation(name)).toEqual({ country: code });
      }
    }
  });

  it("ignores anything that isn't text", () => {
    expect(parseGitHubLocation(null)).toEqual({});
    expect(parseGitHubLocation(42)).toEqual({});
  });
});

describe("collegeFromGitHub", () => {
  it("takes an institution from the company field", () => {
    expect(collegeFromGitHub("Nirma University", null)).toBe(
      "Nirma University"
    );
    expect(collegeFromGitHub("@nirma-university", null)).toBe(
      "Nirma University"
    );
    expect(collegeFromGitHub("IIT Bombay | Google", null)).toBe("IIT Bombay");
  });

  it("skips a company that isn't a college", () => {
    expect(collegeFromGitHub("@vercel", null)).toBeNull();
    expect(collegeFromGitHub("Arbor", "Building things")).toBeNull();
  });

  it("falls back to the bio and drops the class year", () => {
    expect(
      collegeFromGitHub(
        "",
        "AI/ML Student @ Nirma University '28 | Community Lead"
      )
    ).toBe("Nirma University");
    expect(collegeFromGitHub(null, "CS undergrad at VIT Chennai (2027)")).toBe(
      null
    );
    expect(
      collegeFromGitHub(
        null,
        "Software Engineering @ Vellore Institute of Technology"
      )
    ).toBe("Vellore Institute of Technology");
  });
});

describe("parseCity", () => {
  it("cleans, capitalizes and maps old names", () => {
    expect(parseCity("  ahmedabad ")).toBe("Ahmedabad");
    expect(parseCity("Bombay")).toBe("Mumbai");
    expect(parseCity("x".repeat(81))).toBeNull();
    expect(parseCity(" ")).toBeNull();
  });
});

describe("validators", () => {
  it("accepts only listed country codes", () => {
    expect(parseCountry(" in ")).toBe("IN");
    expect(parseCountry("XX")).toBeNull();
    expect(parseCountry("IND")).toBeNull();
    expect(parseCountry(undefined)).toBeNull();
  });

  it("maps any spelling to an Indian state, and nothing else", () => {
    expect(parseRegion("IN", "gujarat")).toBe("Gujarat");
    expect(parseRegion("IN", "Orissa")).toBe("Odisha");
    expect(parseRegion("IN", "Atlantis")).toBeNull();
  });

  it("keeps other countries' regions as typed, capitalized", () => {
    expect(parseRegion("DE", "  north  rhine-westphalia ")).toBe(
      "North Rhine-Westphalia"
    );
    expect(parseRegion("US", "CA")).toBe("CA");
    expect(parseRegion("US", "x".repeat(81))).toBeNull();
    expect(parseRegion("US", "   ")).toBeNull();
  });

  it("cleans college names", () => {
    expect(parseCollege("  Nirma\n University ")).toBe("Nirma University");
    expect(parseCollege("A")).toBeNull();
    expect(parseCollege("x".repeat(121))).toBeNull();
  });

  it("groups colleges by case and spacing", () => {
    expect(normalizeCollegeKey(" Nirma   University ")).toBe(
      normalizeCollegeKey("nirma university")
    );
  });
});

describe("lists and labels", () => {
  it("lists India's 36 states and union territories", () => {
    expect(INDIA_STATES).toHaveLength(36);
  });

  it("names countries", () => {
    expect(countryName("IN")).toBe("India");
    expect(listCountries().find((c) => c.code === "DE")?.name).toBe("Germany");
  });

  it("labels a filter", () => {
    expect(placeLabel({ country: "IN", region: "Gujarat" })).toBe(
      "Gujarat, India"
    );
    expect(placeLabel({ country: "IN" })).toBe("India");
    expect(
      placeLabel({ country: "IN", region: "Gujarat", city: "Ahmedabad" })
    ).toBe("Ahmedabad, Gujarat");
    expect(placeLabel({ country: "DE", city: "Berlin" })).toBe(
      "Berlin, Germany"
    );
    expect(placeLabel({ college: "Nirma University" })).toBe(
      "Nirma University"
    );
    expect(placeLabel({})).toBe("");
  });
});

describe("isBlockedPlaceName", () => {
  it("refuses insults, slurs and links, also run together", () => {
    for (const name of [
      "Fuck University",
      "fuckyou college",
      "Chutiya Institute",
      "www.spam.example",
      "https://example.com",
      "nirmauni.ac.in",
      "Shit City",
    ]) {
      expect(isBlockedPlaceName(name), name).toBe(true);
    }
  });

  it("lets real places through, including ones with rude-looking parts", () => {
    for (const name of [
      "Scunthorpe",
      "Essex",
      "Sussex",
      "Middlesex University",
      "Nirma University",
      "IIT Bombay",
      "Dickinson College",
      "Penistone",
      "St. Xavier's College, Ahmedabad",
    ]) {
      expect(isBlockedPlaceName(name), name).toBe(false);
    }
  });

  it("makes the validators refuse a blocked name", () => {
    expect(parseCollege("Fuck University")).toBeNull();
    expect(parseCity("shit city")).toBeNull();
    expect(parseRegion("US", "Bitch State")).toBeNull();
    expect(parseCollege("Middlesex University")).toBe("Middlesex University");
  });
});
