import { describe, expect, it } from "vitest";
import {
  FOLLOW_UP_TURNS,
  SECTION_GAP,
  scoreSections,
  scoreSectionsWithHistory,
  selectReadmeExcerpt,
  selectReadmeOverview,
  splitReadmeSections,
  tokenize,
} from "@/lib/readme-retrieval";

const filler = (word: string, n: number) =>
  Array.from({ length: n }, (_, i) => `${word} sentence number ${i}.`).join(
    " "
  );

const README = [
  "# Demo",
  "",
  `Demo is a tool for tracking things. ${filler("Intro", 40)}`,
  "",
  "## Features",
  "",
  filler("Feature", 40),
  "",
  "## Installation",
  "",
  "Run `npm install` and then `npm start` to launch the server.",
  "",
  "```bash",
  "# install dependencies",
  "npm install",
  "```",
  "",
  "## Testing",
  "",
  "Run the tests with `npm test`.",
  "",
].join("\n");

describe("splitReadmeSections", () => {
  it("knows the level of every kind of heading", () => {
    const readme = "Intro\n# One\n## Two\n<h3>Three</h3>\nOne\n===\nTwo\n---\n";
    expect(splitReadmeSections(readme).map((s) => s.level)).toEqual([
      0, 1, 2, 3, 1, 2,
    ]);
  });

  it("splits at ATX headings and keeps code comments inside their section", () => {
    const sections = splitReadmeSections(README);
    expect(sections.map((s) => s.heading)).toEqual([
      "Demo",
      "Features",
      "Installation",
      "Testing",
    ]);
    expect(sections[2].text).toContain("# install dependencies");
    expect(sections.map((s) => s.index)).toEqual([0, 1, 2, 3]);
  });

  it("understands setext headings and keeps text before the first heading", () => {
    const sections = splitReadmeSections(
      "Badges here\n\nTitle\n=====\n\nIntro\n\nUsage\n-----\n\nCall it.\n\n---\n\nAfter a rule."
    );
    expect(sections.map((s) => s.heading)).toEqual(["", "Title", "Usage"]);
    expect(sections[2].text).toContain("After a rule.");
  });

  it.each([
    "1. Install dependencies",
    "  12) Install dependencies",
    "> Note about setup",
    "    npm install",
    "\tnpm install",
    "  \tnpm install",
  ])("keeps %j and the dashes in the current section", (line) => {
    const setup = `## Setup\n\n${line}\n---`;
    const sections = splitReadmeSections(`${setup}\n\n## Usage`);

    expect(sections.map((s) => s.heading)).toEqual(["Setup", "Usage"]);
    expect(sections[0].text).toBe(setup);
  });

  it("recognizes a Setext heading with up to three leading spaces", () => {
    const sections = splitReadmeSections("   1.2 Usage\n---\n\nExample");
    expect(sections.map((s) => s.heading)).toEqual(["1.2 Usage"]);
  });

  it("handles Windows line endings", () => {
    const sections = splitReadmeSections("# A\r\none\r\n## B\r\ntwo\r\n");
    expect(sections.map((s) => s.heading)).toEqual(["A", "B"]);
  });

  it.each([
    "```npm install```",
    "```bash npm install```",
    "  ```npm install``` then ```npm start```",
  ])("keeps the headings after a one-line %s code span", (line) => {
    const sections = splitReadmeSections(`# A\n\n${line}\n\n## B\n\ntwo`);
    expect(sections.map((s) => s.heading)).toEqual(["A", "B"]);
  });

  it("does not end a code block at a fence line with an info string", () => {
    const sections = splitReadmeSections(
      [
        "# A",
        "",
        "```md",
        "```bash",
        "# not a heading",
        "Not a Setext heading either",
        "---",
        "```",
        "",
        "## B",
      ].join("\n")
    );
    expect(sections.map((s) => s.heading)).toEqual(["A", "B"]);
    expect(sections[0].text).toContain("# not a heading");
  });

  it("splits at one-line HTML headings, as many READMEs write them", () => {
    const sections = splitReadmeSections(
      [
        '<h1 align="center">Demo</h1>',
        "",
        "Intro text.",
        "",
        '<h2 id="install">Installation</h2>',
        "",
        "npm install",
        "",
        '  <H3><a name="faq"></a>FAQ &amp; Help</H3>',
        "",
        "Ask in Discussions.",
      ].join("\n")
    );
    expect(sections.map((s) => s.heading)).toEqual([
      "Demo",
      "Installation",
      "FAQ & Help",
    ]);
    expect(sections[1].text).toContain("npm install");
  });

  it("keeps an HTML heading with no text, and one in a code block, in its section", () => {
    const sections = splitReadmeSections(
      [
        '<h1 align="center"><img src="logo.png" alt=""></h1>',
        "",
        "Intro text.",
        "",
        "```html",
        "<h2>Not a heading</h2>",
        "```",
        "",
        "## Usage",
      ].join("\n")
    );
    expect(sections.map((s) => s.heading)).toEqual(["", "Usage"]);
    expect(sections[0].text).toContain("<h2>Not a heading</h2>");
  });

  it("leaves no tag or angle bracket in an HTML heading's text", () => {
    const sections = splitReadmeSections(
      [
        "<h2><scr<b>ipt>alert(1)</script> Setup</h2>",
        "",
        "Run the installer.",
        "",
        "<h2>&lt;Button&gt; props</h2>",
        "",
        "Pass a label.",
      ].join("\n")
    );
    expect(sections.map((s) => s.heading)).toEqual([
      "alert(1) Setup",
      "Button props",
    ]);
    for (const s of sections) expect(s.heading).not.toMatch(/[<>]/);
  });

  it("still opens a ~~~ block whose info string has backticks", () => {
    const sections = splitReadmeSections(
      ["# A", "", "~~~ `js`", "# a comment", "~~~", "", "## B"].join("\n")
    );
    expect(sections.map((s) => s.heading)).toEqual(["A", "B"]);
  });
});

describe("tokenize", () => {
  it("keeps C++ and C# distinct without treating punctuation as words", () => {
    expect(tokenize("C++/c# C foo+bar")).toEqual(["c++", "c#", "foo", "bar"]);
    expect(tokenize("# ++")).toEqual([]);
  });

  it("drops stop words and stems simple suffixes", () => {
    expect(tokenize("How do I run the tests?")).toEqual(["run", "test"]);
    expect(tokenize("Running tests")).toEqual(["run", "test"]);
    expect(tokenize("installing dependencies")).toEqual([
      "install",
      "dependency",
    ]);
  });

  it.each([
    ["file", "files"],
    ["variable", "variables"],
    ["route", "routes"],
    ["cache", "caches cached caching"],
    ["configure", "configured configuring"],
    ["create", "creates created creating"],
    ["class", "classes"],
    ["process", "processes"],
    ["speed", "speeds"],
    ["string", "strings"],
  ])("gives %s the same stem as %s", (base, forms) => {
    const [stem] = tokenize(base);
    expect(tokenize(forms)).toEqual(forms.split(" ").map(() => stem));
  });

  it("keeps the stems of words without a trailing e", () => {
    expect(tokenize("box boxes patches logging things")).toEqual([
      "box",
      "box",
      "patch",
      "log",
      "thing",
    ]);
  });

  it("keeps Hindi words whole instead of splitting at vowel signs", () => {
    // Devanagari vowel signs are combining marks (\p{M}), not letters.
    expect(tokenize("डेटाबेस माइग्रेशन चलाएं")).toEqual([
      "डेटाबेस",
      "माइग्रेशन",
      "चलाएं",
    ]);
  });

  it("ignores emoji variation selectors so headings still match", () => {
    // U+FE0F is a combining mark; it must not attach to the next word.
    expect(tokenize("⚡️Quick start")).toEqual(["quick", "start"]);
    expect(tokenize("1️⃣ Install")).toEqual(["install"]);
  });

  it("splits camelCase and paths", () => {
    expect(tokenize("buildTutorContext in src/lib")).toEqual([
      "build",
      "tutor",
      "context",
      "src",
      "lib",
    ]);
  });

  it("splits an acronym from the word that follows it", () => {
    expect(tokenize("XMLParser CSVReader")).toEqual([
      "xml",
      "parser",
      "csv",
      "reader",
    ]);
  });

  it("keeps plural acronyms and OAuth intact", () => {
    expect(tokenize("APIs URLs OAuth")).toEqual(["api", "url", "oauth"]);
  });
});

describe("scoreSections", () => {
  it("scores the matching section highest and unrelated ones at 0", () => {
    const sections = splitReadmeSections(README);
    const scores = scoreSections(sections, "How do I run the tests?");
    const best = scores.indexOf(Math.max(...scores));
    expect(sections[best].heading).toBe("Testing");
    expect(scores[1]).toBe(0);
  });

  it("returns zeros for a question with only stop words", () => {
    const sections = splitReadmeSections(README);
    expect(scoreSections(sections, "what is this?")).toEqual([0, 0, 0, 0]);
  });
});

describe("questions in other words than the heading", () => {
  const best = (scores: number[]) => scores.indexOf(Math.max(...scores));
  const readme = [
    "# Shelfie",
    `Shelfie keeps track of a small library. ${filler("Intro", 60)}`,
    "## Features",
    "Lend and return books.",
    "## Tech Stack",
    "React, Express and SQLite.",
    "## Project Structure",
    "The client and server folders.",
    "## Quick Start",
    "### 1. Get the code",
    "Clone the repository and run npm install.",
    "### 2. Fill in the values",
    "Copy the example file.",
    "## Nightly Import",
    "A worker loads new books.",
    "## Environment Variables",
    "DATABASE_PATH and PORT.",
    "## API Reference",
    "GET /books",
    "## Deployment",
    "Vercel and Render.",
    "## Known Limitations",
    "Large photos are slow.",
    "## Roadmap",
    "Barcode scanning.",
  ].join("\n\n");

  it.each([
    ["What functionality does it offer?", "Lend and return books"],
    ["What is it built with?", "React, Express and SQLite"],
    ["How is the code organised?", "client and server folders"],
    ["How do I set it up on my machine?", "Clone the repository"],
    ["How do I configure it?", "DATABASE_PATH and PORT"],
    ["Which routes are there?", "GET /books"],
    ["Where is it hosted?", "Vercel and Render"],
    ["What are its weaknesses?", "Large photos are slow"],
    ["How would you improve it?", "Barcode scanning"],
  ])("finds the section for: %s", (question, answer) => {
    expect(readme.indexOf(answer)).toBeGreaterThan(1000);
    const excerpt = selectReadmeExcerpt(readme, question, 1000);
    expect(excerpt.strategy).toBe("ranked");
    expect(excerpt.text).toContain(answer);
  });

  it.each([
    ["#", (level: number, title: string) => `${"#".repeat(level)} ${title}`],
    [
      "HTML",
      (level: number, title: string) => `<h${level}>${title}</h${level}>`,
    ],
    [
      "underlined",
      // Only two levels exist, so the main sections move up beside the title.
      (level: number, title: string) =>
        `${title}\n${level < 3 ? "=====" : "-----"}`,
    ],
  ])("counts sub-sections with their parent (%s headings)", (_, heading) => {
    const text = readme.replace(/^(#+) (.+)$/gm, (_line, marks, title) =>
      heading(marks.length, title)
    );
    const question = "How do I set it up on my machine?";
    const excerpt = selectReadmeExcerpt(text, question, 1000).text;
    expect(excerpt).toContain("Clone the repository");
    expect(excerpt).toContain("Copy the example file");
    // The next section at the parent's level is a new topic.
    expect(excerpt).not.toContain("A worker loads new books");
  });

  it("finds a lone Quickstart heading after a long introduction", () => {
    const text = `${filler("Intro", 100)}\n\n## Quickstart\n\nnpm install shelfie`;
    const excerpt = selectReadmeExcerpt(text, "How do I get started?", 2000);

    expect(excerpt.strategy).toBe("ranked");
    expect(excerpt.text).toContain("npm install shelfie");
    expect(excerpt.text.length).toBeLessThanOrEqual(2000);
  });

  it("does not count the whole README when its title has a topic word", () => {
    const titled = readme.replace("# Shelfie", "# Shelfie Deploy");
    const excerpt = selectReadmeExcerpt(titled, "Where is it hosted?", 1000);
    expect(excerpt.text).toContain("Vercel and Render");
    expect(excerpt.text).not.toContain("Lend and return books");
  });

  it("keeps the section that has the question's own words first", () => {
    const sections = splitReadmeSections(readme);
    // "run" is a setup word, and the first setup step has it too.
    const scores = scoreSections(
      sections,
      "How do I run the worker that loads books?"
    );
    expect(sections[best(scores)].heading).toBe("Nightly Import");
  });

  it("puts sections on the topic before one that only mentions its words", () => {
    const sections = splitReadmeSections(
      readme.replace(
        "## Tech Stack",
        "## Statistics\n\nYour year, built from your loans.\n\n## Tech Stack"
      )
    );
    const ranked = scoreSections(sections, "What is it built with?")
      .map((score, i) => ({ score, heading: sections[i].heading }))
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score);
    // The mention still counts, so it can fill room that is left.
    expect(ranked.map((s) => s.heading)).toEqual(["Tech Stack", "Statistics"]);
  });

  it("counts the topic less when the question names a section", () => {
    const sections = splitReadmeSections(readme);
    const quickStart = sections.findIndex((s) => s.heading === "Quick Start");
    const share = (question: string) => {
      const scores = scoreSections(sections, question);
      return scores[quickStart] / Math.max(...scores);
    };
    // "worker" is only in the text of a section, "import" is in its heading.
    expect(share("How do I launch the worker?")).toBeGreaterThan(0.9);
    expect(share("How do I launch the import?")).toBeLessThan(0.5);
    expect(share("How do I launch the import?")).toBeGreaterThan(0);
  });

  it("does not take the project's name for a section the question names", () => {
    const sections = splitReadmeSections(readme);
    const question = "How do I set up Shelfie?";
    const ranked = scoreSections(sections, question)
      .map((score, i) => ({ score, heading: sections[i].heading }))
      .sort((a, b) => b.score - a.score);
    expect(ranked[0].heading).toBe("Shelfie");
    expect(ranked[1].heading).toBe("Quick Start");
    expect(ranked[1].score).toBeGreaterThan(ranked[0].score * 0.9);
  });
});

describe("selectReadmeExcerpt", () => {
  it.each([
    ["C++", "cmake --build build", "dotnet build"],
    ["C#", "dotnet build", "cmake --build build"],
  ])("finds the %s section past the budget", (language, wanted, other) => {
    const readme = [
      "# Demo",
      filler("Intro", 100),
      "## C++",
      "Run cmake --build build",
      "## C#",
      "Run dotnet build",
    ].join("\n\n");

    const question = `How do I use ${language}?`;
    const excerpt = selectReadmeExcerpt(readme, question, 2000);
    expect(excerpt.strategy).toBe("ranked");
    expect(excerpt.text).toContain(wanted);
    expect(excerpt.text).not.toContain(other);
  });

  it("keeps the opening when there is no question", () => {
    const excerpt = selectReadmeExcerpt(README, undefined, 500);
    expect(excerpt).toEqual({
      text: README.slice(0, 500),
      strategy: "start",
      sectionIndexes: [],
    });
  });

  it("keeps the opening when the README already fits", () => {
    const excerpt = selectReadmeExcerpt("# Tiny\n\nSmall.", "install?", 500);
    expect(excerpt.strategy).toBe("start");
    expect(excerpt.text).toBe("# Tiny\n\nSmall.");
  });

  it("keeps the opening when nothing matches the question", () => {
    const excerpt = selectReadmeExcerpt(README, "kubernetes helm chart", 500);
    expect(excerpt.strategy).toBe("start");
    expect(excerpt.text).toBe(README.slice(0, 500));
  });

  it("sends a section that sits past the budget when it answers the question", () => {
    expect(README.indexOf("npm test")).toBeGreaterThan(1000);
    const excerpt = selectReadmeExcerpt(
      README,
      "How do I run the tests?",
      1000
    );
    expect(excerpt.strategy).toBe("ranked");
    expect(excerpt.text).toContain("npm test");
    expect(excerpt.text.length).toBeLessThanOrEqual(1000);
  });

  it("includes matching evidence beyond the opening of a long ranked section", () => {
    const readme =
      "# Demo\n\nOverview.\n\n## Configuration\n\n" +
      "General project information. ".repeat(90) +
      "\n\nSet DATABASE_URL before starting the server.\n\n## License\n\nMIT";
    const excerpt = selectReadmeExcerpt(
      readme,
      "Which DATABASE_URL setting is required?",
      2000
    );
    expect(excerpt.strategy).toBe("ranked");
    expect(excerpt.sectionIndexes).toContain(1);
    expect(excerpt.text).toContain("## Configuration");
    expect(excerpt.text).toContain(SECTION_GAP.trim());
    expect(excerpt.text).toContain(
      "Set DATABASE_URL before starting the server."
    );
    expect(excerpt.text.length).toBeLessThanOrEqual(2000);
  });

  it.each([
    "## Configuration",
    "<h2>Configuration</h2>",
    "Configuration\n-------------",
  ])("does not count the heading %j as matching evidence", (heading) => {
    const readme =
      "# Demo\n\nOverview.\n\n" +
      heading +
      "\n\n" +
      "General project information. ".repeat(90) +
      "\n\nSet DATABASE_URL before starting the server.";
    const excerpt = selectReadmeExcerpt(
      readme,
      "Which configuration sets DATABASE_URL?",
      2000
    );
    expect(excerpt.strategy).toBe("ranked");
    expect(excerpt.sectionIndexes).toContain(1);
    expect(excerpt.text).toContain(heading);
    expect(excerpt.text).toContain(
      "Set DATABASE_URL before starting the server."
    );
    expect(excerpt.text.length).toBeLessThanOrEqual(2000);
  });

  it("finds a match late in a single long line", () => {
    const readme =
      "# Demo\n\nOverview.\n\n## Configuration\n\n" +
      "General project information. ".repeat(90) +
      "Set DATABASE_URL before starting the server.";
    const excerpt = selectReadmeExcerpt(readme, "Which DATABASE_URL?", 2000);
    expect(excerpt.text).toContain(
      "Set DATABASE_URL before starting the server."
    );
    expect(excerpt.text.length).toBeLessThanOrEqual(2000);
  });

  it.each(["", " "])(
    "retains a late JSON key with %j before it",
    (separator) => {
      const readme =
        "# Demo\n\nOverview.\n\n## Configuration\n\n```json\n" +
        '{"padding":"' +
        "x".repeat(4000) +
        '",' +
        separator +
        '"DATABASE_URL":"postgresql://localhost/demo"}' +
        "\n```";
      const excerpt = selectReadmeExcerpt(readme, "Which DATABASE_URL?", 2000);
      expect(excerpt.strategy).toBe("ranked");
      expect(excerpt.text).toContain(
        '"DATABASE_URL":"postgresql://localhost/demo"'
      );
      expect(excerpt.text.length).toBeLessThanOrEqual(2000);
    }
  );

  it("uses earlier questions when a follow-up has no matching terms", () => {
    const readme =
      "# Demo\n\nOverview.\n\n## Configuration\n\n" +
      "General project information. ".repeat(90) +
      "\n\nSet DATABASE_URL before starting the server.\n\n## License\n\nMIT";
    const excerpt = selectReadmeExcerpt(readme, "What is it?", 2000, [
      "Which DATABASE_URL setting is required?",
    ]);
    expect(excerpt.text).toContain(
      "Set DATABASE_URL before starting the server."
    );
    expect(excerpt.text.length).toBeLessThanOrEqual(2000);
  });

  it("keeps the opening when only the heading matches the current question", () => {
    const readme =
      "# Demo\n\nOverview.\n\n## Configuration\n\n" +
      "Set DATABASE_URL before starting the server.\n\n" +
      "General project information. ".repeat(90) +
      "\n\nRun the tests with npm test.";
    const question = "Explain configuration";
    const opening = selectReadmeExcerpt(readme, question, 2000);
    const excerpt = selectReadmeExcerpt(readme, question, 2000, [
      "How do I run the tests?",
    ]);

    expect(excerpt.strategy).toBe("ranked");
    expect(excerpt.text).toContain(
      "Set DATABASE_URL before starting the server."
    );
    expect(excerpt.text).not.toContain("Run the tests with npm test.");
    expect(excerpt).toEqual(opening);
  });

  it("keeps the existing opening when it already contains matching terms", () => {
    const body =
      "Set DATABASE_URL before starting the server.\n\n" +
      "General project information. ".repeat(90);
    const readme = "# Demo\n\nOverview.\n\n## Configuration\n\n" + body;
    const excerpt = selectReadmeExcerpt(readme, "Which DATABASE_URL?", 2000);
    expect(
      excerpt.text.startsWith("## Configuration\n\nSet DATABASE_URL")
    ).toBe(true);
    expect(excerpt.text).not.toContain(SECTION_GAP.trim());
    expect(excerpt.text.length).toBeLessThanOrEqual(2000);
  });

  it("finds a section under an HTML heading that sits past the budget", () => {
    const htmlReadme = README.replace("# Demo", '<h1 align="center">Demo</h1>')
      .replace("## Features", "<h2>Features</h2>")
      .replace("## Installation", '<h2 id="install">Installation</h2>')
      .replace("## Testing", "<h2>Testing</h2>");
    expect(htmlReadme.indexOf("npm test")).toBeGreaterThan(1000);

    const excerpt = selectReadmeExcerpt(
      htmlReadme,
      "How do I run the tests?",
      1000
    );
    expect(excerpt.strategy).toBe("ranked");
    expect(excerpt.text).toContain("npm test");
    expect(excerpt.text.length).toBeLessThanOrEqual(1000);
  });

  it("still finds a later section when a one-line ```code``` span comes first", () => {
    const readme = [
      "# Demo",
      "",
      `Demo is a tool for tracking things. ${filler("Intro", 40)}`,
      "",
      "## Installation",
      "",
      "```npm install```",
      "",
      filler("Setup", 40),
      "",
      "## Testing",
      "",
      "Run the tests with `npm test`.",
      "",
    ].join("\n");
    const excerpt = selectReadmeExcerpt(
      readme,
      "How do I run the tests?",
      1000
    );
    expect(excerpt.strategy).toBe("ranked");
    expect(excerpt.text).toContain("npm test");
  });

  it("keeps README order, marks gaps and fills spare room with the opening", () => {
    const excerpt = selectReadmeExcerpt(README, "How do I install it?", 1500);
    expect(excerpt.sectionIndexes).toEqual([...excerpt.sectionIndexes].sort());
    expect(excerpt.sectionIndexes[0]).toBe(0);
    expect(excerpt.sectionIndexes).toContain(2);
    expect(excerpt.text.startsWith("# Demo")).toBe(true);
    expect(excerpt.text).toContain(SECTION_GAP.trim());
    expect(excerpt.text.indexOf("# Demo")).toBeLessThan(
      excerpt.text.indexOf("## Installation")
    );
  });

  it("finds a section whose heading uses another form of the question's word", () => {
    const readme = [
      "# Acme",
      "",
      `Acme is a tool for tracking things. ${filler("Intro", 40)}`,
      "",
      "## Variables",
      "",
      "Set DATABASE_URL and REDIS_URL before you start the server.",
      "",
      "## Contributing",
      "",
      filler("Contributing", 40),
      "",
    ].join("\n");
    expect(readme.indexOf("DATABASE_URL")).toBeGreaterThan(1000);

    const excerpt = selectReadmeExcerpt(
      readme,
      "Which environment variable do I need?",
      1000
    );
    expect(excerpt.strategy).toBe("ranked");
    expect(excerpt.text).toContain("DATABASE_URL");
  });

  it("never goes over the budget", () => {
    for (const budget of [50, 200, 333, 800, 1999]) {
      const excerpt = selectReadmeExcerpt(
        README,
        "install test features",
        budget
      );
      expect(excerpt.text.length).toBeLessThanOrEqual(budget);
    }
  });
});

describe("single-section and headingless READMEs", () => {
  const padding = "This is background documentation. ".repeat(100);
  const lateLine = "To rotate the credentials, run: pnpm rotate-secret.";
  const singleHeadingReadme = `# Example\n\n${padding}\n${lateLine}\n`;
  const headinglessReadme = `${padding}\n${lateLine}\n`;

  it.each([
    ["single ATX heading", singleHeadingReadme],
    ["no headings", headinglessReadme],
    ["single setext heading", `Example\n=======\n\n${padding}\n${lateLine}\n`],
    ["single HTML heading", `<h1>Example</h1>\n\n${padding}\n${lateLine}\n`],
  ])("retrieves a late passage from a long README with %s", (_, readme) => {
    expect(readme.indexOf(lateLine)).toBeGreaterThan(2000);
    const result = selectReadmeExcerpt(
      readme,
      "How do I rotate credentials?",
      2000
    );

    expect(result.strategy).toBe("ranked");
    expect(result.sectionIndexes).toEqual([0]);
    expect(result.text).toContain(SECTION_GAP.trim());
    expect(result.text).toContain("pnpm rotate-secret");
    expect(result.text.length).toBeLessThanOrEqual(2000);
  });

  it.each([
    ["single heading", singleHeadingReadme],
    ["no headings", headinglessReadme],
  ])("falls back to the opening when nothing matches (%s)", (_, readme) => {
    const result = selectReadmeExcerpt(readme, "kubernetes helm chart", 2000);
    expect(result).toEqual({
      text: readme.slice(0, 2000),
      strategy: "start",
      sectionIndexes: [],
    });
  });

  it("falls back to the opening when only the single heading matches", () => {
    const result = selectReadmeExcerpt(
      singleHeadingReadme,
      "What is Example?",
      2000
    );
    expect(result).toEqual({
      text: singleHeadingReadme.slice(0, 2000),
      strategy: "start",
      sectionIndexes: [],
    });
  });

  it("keeps the opening when matching terms are already in the opening", () => {
    const readme = `# Example\n\nRun pnpm rotate-secret to rotate credentials.\n\n${padding}`;
    const result = selectReadmeExcerpt(
      readme,
      "How do I rotate credentials?",
      2000
    );
    expect(result).toEqual({
      text: readme.slice(0, 2000),
      strategy: "start",
      sectionIndexes: [],
    });
  });

  it("falls back to the opening for a whitespace-only README", () => {
    const readme = " \n".repeat(1500);
    const result = selectReadmeExcerpt(readme, "How do I install it?", 2000);
    expect(result).toEqual({
      text: readme.slice(0, 2000),
      strategy: "start",
      sectionIndexes: [],
    });
  });

  it.each([
    ["single heading", "# Tiny\n\nSmall single-section README."],
    ["no headings", "Small headingless README without sections."],
  ])("keeps a README already within budget unchanged (%s)", (_, readme) => {
    const result = selectReadmeExcerpt(readme, "single-section README", 2000);
    expect(result).toEqual({
      text: readme,
      strategy: "start",
      sectionIndexes: [],
    });
  });

  it.each([
    ["single heading", singleHeadingReadme],
    ["no headings", headinglessReadme],
  ])("uses earlier questions for follow-ups (%s)", (_, readme) => {
    const alone = selectReadmeExcerpt(readme, "How do I undo it?", 2000);
    expect(alone.strategy).toBe("start");
    expect(alone.text).not.toContain("pnpm rotate-secret");

    const followUp = selectReadmeExcerpt(readme, "How do I undo it?", 2000, [
      "How do I rotate credentials?",
    ]);
    expect(followUp.strategy).toBe("ranked");
    expect(followUp.sectionIndexes).toEqual([0]);
    expect(followUp.text).toContain("pnpm rotate-secret");
    expect(followUp.text.length).toBeLessThanOrEqual(2000);
  });

  it("keeps the opening when a follow-up shifts to terms in the opening", () => {
    const followUp = selectReadmeExcerpt(
      singleHeadingReadme,
      "What is this background documentation?",
      2000,
      ["How do I rotate credentials?"]
    );
    expect(followUp).toEqual({
      text: singleHeadingReadme.slice(0, 2000),
      strategy: "start",
      sectionIndexes: [],
    });
  });

  it.each([
    ["single heading", singleHeadingReadme],
    ["no headings", headinglessReadme],
  ])("enforces the maximum character budget (%s)", (_, readme) => {
    for (const budget of [10, 50, 100, 200, 333, 800, 1999]) {
      const result = selectReadmeExcerpt(
        readme,
        "How do I rotate credentials?",
        budget
      );
      expect(result.text.length).toBeGreaterThan(0);
      expect(result.text.length).toBeLessThanOrEqual(budget);
    }
  });
});

describe("selectReadmeOverview", () => {
  const parts = {
    title: "# Shelfie",
    intro: `Shelfie keeps track of a small library. ${filler("Intro", 60)}`,
    setup: `## Quick Start\n\n${filler("Setup", 10)}`,
    features: "## Key Features\n\nLend and return books.",
    stack: "## Tech Stack\n\nReact, Express and SQLite.",
    structure:
      "## Project Structure\n\n### Client\n\nThe React app.\n\n### Server\n\nThe Express API.",
    license: "## License\n\nMIT",
  };
  const overview = (changes: Partial<typeof parts> = {}, budget = 1000) =>
    selectReadmeOverview(
      Object.values({ ...parts, ...changes }).join("\n\n"),
      budget
    );

  it("sends a shorter opening and the features, stack and structure sections", () => {
    const { text, strategy } = overview();
    expect(strategy).toBe("overview");
    expect(text.startsWith("# Shelfie\n\nShelfie keeps track")).toBe(true);
    // README order, sub-sections included, and nothing else.
    expect(text.split(SECTION_GAP).slice(1)).toEqual([
      parts.features,
      parts.stack,
      parts.structure,
    ]);
    expect(text.length).toBeLessThanOrEqual(1000);
  });

  it.each([
    "Features",
    "✨ Core Capabilities",
    "Highlights",
    "What it does",
    "Tech used",
    "Technologies Used",
    "Built With",
    "🛠 Stack",
    "System Architecture",
    "Repository layout",
    "System Design",
    "Design Decisions",
    "Design notes",
    "How It Works",
  ])("finds a section called %s", (heading) => {
    const changes = { features: "", stack: "", structure: "" };
    const section = `## ${heading}\n\nThe answer.`;
    expect(overview(changes).strategy).toBe("start");
    expect(overview({ ...changes, features: section }).text).toContain(section);
  });

  it("finds a section that belongs to another one", () => {
    const features = "## About\n\n### Features\n\nLend and return books.";
    const { text } = overview({ features });
    expect(text).toContain("### Features\n\nLend and return books.");
    expect(text).not.toContain("## About");
  });

  it.each([
    "A full-stack app for small libraries",
    "Launch the always-on stack",
    "Team: Shelfie Institute of Technology",
    "Motion Design Principles",
    "What it does not do",
  ])("does not take %s for one of the sections", (heading) => {
    const setup = `## ${heading}\n\nSomething else.`;
    expect(overview({ setup }).text).not.toContain("Something else");
  });

  it("only sends the first section about each topic", () => {
    const license = "## Planned Features\n\nBarcode scanning.";
    expect(overview({ license }).text).not.toContain("Barcode scanning");
  });

  it("includes a lone project structure section after the introduction", () => {
    const result = selectReadmeOverview(
      `${parts.intro}\n\n${parts.structure}`,
      1000
    );
    expect(result.strategy).toBe("overview");
    expect(result.text).toContain(parts.structure);
    expect(result.text.length).toBeLessThanOrEqual(1000);
  });

  it.each(["## Tech Tree", "![build](badge.svg)\n\n# Tech Tree"])(
    "keeps %s as the title",
    (title) => {
      const text = `${title}\n\n${parts.intro}\n\n### Notes\n\nMIT`;
      expect(selectReadmeOverview(text, 1000).strategy).toBe("start");
    }
  );

  it("does not take the README's title for one of the sections", () => {
    const changes = { features: "", stack: "", structure: "" };
    expect(overview({ ...changes, title: "# Tech Tree" }).strategy).toBe(
      "start"
    );
  });

  it("starts with the first section when nothing comes before it", () => {
    const structure = `## Project Structure\n\n${filler("Folder", 80)}`;
    const { text } = overview({ title: "", intro: "", setup: "", structure });
    expect(text.startsWith(parts.features)).toBe(true);
  });

  it("keeps the opening when it already has every section", () => {
    const readme = Object.values({ ...parts, intro: "", setup: "" });
    readme.push(filler("Appendix", 60));
    expect(selectReadmeOverview(readme.join("\n\n"), 1000)).toEqual({
      text: readme.join("\n\n").slice(0, 1000),
      strategy: "start",
    });
  });

  it("keeps a README that fits as it is, line ends included", () => {
    const readme = Object.values(parts).join("\n\n").replace(/\n/g, "\r\n");
    expect(selectReadmeOverview(readme, 100_000)).toEqual({
      text: readme,
      strategy: "start",
    });
  });

  it("shares the room, so a long section leaves space for the others", () => {
    const features = `## Key Features\n\n${filler("Feature", 80)}`;
    const [opening, long, ...short] = overview({ features }).text.split(
      SECTION_GAP
    );
    expect(short).toEqual([parts.stack, parts.structure]);
    // The two short sections need little, so both long parts get about half
    // of the rest instead of a quarter of the budget.
    expect(opening.length).toBeGreaterThan(300);
    expect(long.length).toBeGreaterThan(300);
  });

  it("never goes over the budget", () => {
    const long = {
      features: `## Key Features\n\n${filler("Feature", 80)}`,
      stack: `## Tech Stack\n\n${filler("Stack", 80)}`,
      structure: `## Project Structure\n\n${filler("Folder", 80)}`,
    };
    for (const budget of [20, 50, 333, 800, 1999]) {
      expect(overview({}, budget).text.length).toBeLessThanOrEqual(budget);
      expect(overview(long, budget).text.length).toBeLessThanOrEqual(budget);
    }
  });
});

describe("follow-up questions", () => {
  const sections = splitReadmeSections(README);
  const best = (scores: number[]) => scores.indexOf(Math.max(...scores));

  it("scores exactly like scoreSections without earlier questions", () => {
    for (const earlier of [[], ["", "   "]]) {
      expect(
        scoreSectionsWithHistory(sections, "How do I install it?", earlier)
      ).toEqual(scoreSections(sections, "How do I install it?"));
      expect(
        selectReadmeExcerpt(README, "How do I install it?", 1000, earlier)
      ).toEqual(selectReadmeExcerpt(README, "How do I install it?", 1000));
    }
  });

  it("keeps the earlier topic when the follow-up matches nothing", () => {
    const alone = selectReadmeExcerpt(README, "How do I stop it?", 1000);
    expect(alone.strategy).toBe("start");
    expect(alone.text).not.toContain("npm test");

    const followUp = selectReadmeExcerpt(README, "How do I stop it?", 1000, [
      "How do I run the tests?",
    ]);
    expect(followUp.strategy).toBe("ranked");
    expect(followUp.text).toContain("npm test");
  });

  it("uses the earlier topic to choose between sections the follow-up matches", () => {
    const question = "Which command do I run?";
    expect(
      best(
        scoreSectionsWithHistory(sections, question, ["How do I install it?"])
      )
    ).toBe(2);
    expect(
      best(
        scoreSectionsWithHistory(sections, question, [
          "How do I run the tests?",
        ])
      )
    ).toBe(3);
  });

  it("never ranks the earlier topic above the best match for a new topic", () => {
    const earlier = ["How do I run the tests?"];
    for (const question of [
      "What features does it have?",
      "How do I install it?",
      "What is Demo for?",
    ]) {
      const current = scoreSections(sections, question);
      expect(
        best(scoreSectionsWithHistory(sections, question, earlier)),
        question
      ).toBe(best(current));
    }
  });

  it(`only counts the last ${FOLLOW_UP_TURNS} earlier questions`, () => {
    const recent = ["What features does it have?", "Is that all of them?"];
    expect(
      scoreSectionsWithHistory(sections, "How do I stop it?", [
        "How do I run the tests?",
        ...recent,
      ])
    ).toEqual(scoreSectionsWithHistory(sections, "How do I stop it?", recent));
  });

  it("keeps the opening when there is no current question", () => {
    expect(
      selectReadmeExcerpt(README, "  ", 1000, ["How do I run the tests?"])
        .strategy
    ).toBe("start");
  });

  it("never goes over the budget", () => {
    for (const budget of [50, 200, 333, 800, 1999]) {
      const excerpt = selectReadmeExcerpt(README, "How do I stop it?", budget, [
        "How do I install it?",
        "How do I run the tests?",
      ]);
      expect(excerpt.text.length).toBeLessThanOrEqual(budget);
    }
  });
});
