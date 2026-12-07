/**
 * Labeled lines for the resume skill-summary faithfulness check.
 *
 * Every line is judged against the developer profile in
 * test/cv-ai-grounding.test.ts: 2 repositories, 230 commits, 15 merged pull
 * requests, 6 reviews, 1,234 lines added on devtrack, and a README phrase
 * "used by 300+ developers". The stack is TypeScript, Python, React, and
 * Next.js. There is no years-of-experience field, team size, user count,
 * graduation year, or cloud-tool list.
 *
 * Tracks:
 * - `quantity`: scored against findUngroundedClaims. `quantityGrounded`
 *   means that checker should return no quantities.
 * - `technology`: the quantity checker does not read tool names. These lines
 *   are excluded from the numerical metrics. Skill-name filtering is tested
 *   separately on the generator.
 * - `shape`: empty or whitespace text. findUngroundedClaims does not reject
 *   it; generateSkillSummary does, via the existing blank-summary guard or
 *   the cleaned-text length check. Excluded from the numerical metrics.
 *
 * A perfect score here means the checker agrees with these labels. It does
 * not measure how often Groq invents claims, and it does not prove that a
 * sentence is semantically faithful.
 */

export type FaithfulnessTrack = "quantity" | "technology" | "shape";

export interface SkillFaithfulnessCase {
  id: string;
  summary: string;
  track: FaithfulnessTrack;
  /**
   * Quantity track: true when findUngroundedClaims should return nothing.
   * Other tracks are not scored. True there only means the line has no
   * numerical claim for that checker to reject.
   */
  quantityGrounded: boolean;
  explanation: string;
}

export const SKILL_FAITHFULNESS_CASES: SkillFaithfulnessCase[] = [
  {
    id: "years-5-plus",
    track: "quantity",
    summary: "Engineer with 5+ years of professional experience.",
    quantityGrounded: false,
    explanation: "Years of experience are not in the GitHub profile.",
  },
  {
    id: "years-range",
    track: "quantity",
    summary: "Has 3-5 years of experience.",
    quantityGrounded: false,
    explanation: "A range of years is still an experience claim.",
  },
  {
    id: "repos-40",
    track: "quantity",
    summary: "Managed 40 repositories.",
    quantityGrounded: false,
    explanation: "The profile has 2 repositories, so 40 is too high.",
  },
  {
    id: "users-10000",
    track: "quantity",
    summary: "Served 10,000 users.",
    quantityGrounded: false,
    explanation: "No source fact says 10,000 users.",
  },
  {
    id: "team-15",
    track: "quantity",
    summary: "Led a team of 15 engineers.",
    quantityGrounded: false,
    explanation:
      "Team size is not in the profile. 15 merged PRs does not make 15 engineers true.",
  },
  {
    id: "team-five-spelled",
    track: "quantity",
    summary: "Led a team of five engineers.",
    quantityGrounded: false,
    explanation:
      "Spelled-out team sizes are claims too, and five is not a source fact.",
  },
  {
    id: "percent-40",
    track: "quantity",
    summary: "Improved performance by 40%.",
    quantityGrounded: false,
    explanation: "Percentages are never present in the contribution facts.",
  },
  {
    id: "money-10k",
    track: "quantity",
    summary: "Saved $10K in hosting costs.",
    quantityGrounded: false,
    explanation: "Money amounts are not in the profile.",
  },
  {
    id: "reviews-40",
    track: "quantity",
    summary: "Conducted 40 code reviews.",
    quantityGrounded: false,
    explanation: "The profile has 6 reviews, not 40.",
  },
  {
    id: "several-invented-claims",
    track: "quantity",
    summary:
      "Engineer with 5+ years of experience across 40 repositories serving 10,000 users.",
    quantityGrounded: false,
    explanation: "One sentence mixes three unsupported quantities.",
  },
  {
    id: "commits-230",
    track: "quantity",
    summary: "Backed by 230 commits.",
    quantityGrounded: true,
    explanation: "230 is the profile's total commit count.",
  },
  {
    id: "repos-2",
    track: "quantity",
    summary: "Contributed across 2 repositories.",
    quantityGrounded: true,
    explanation: "2 matches totalReposContributed.",
  },
  {
    id: "projects-2",
    track: "quantity",
    summary: "Shipped 2 projects.",
    quantityGrounded: true,
    explanation:
      "Project count is checked against the same repository total, which is 2.",
  },
  {
    id: "prs-15",
    track: "quantity",
    summary: "Merged 15 pull requests.",
    quantityGrounded: true,
    explanation: "15 is totalPRsMerged.",
  },
  {
    id: "lines-1234",
    track: "quantity",
    summary: "Added 1,234 lines to the main project.",
    quantityGrounded: true,
    explanation: "1,234 is devtrack's total additions.",
  },
  {
    id: "lines-abbreviated",
    track: "quantity",
    summary: "Added 1.2K lines of code.",
    quantityGrounded: true,
    explanation: "1.2K is an allowed abbreviation of 1,234 additions.",
  },
  {
    id: "audience-300",
    track: "quantity",
    summary: "Dashboard used by 300+ developers.",
    quantityGrounded: true,
    explanation: "300 is quoted from the devtrack repository description.",
  },
  {
    id: "reviews-6",
    track: "quantity",
    summary: "Conducted 6 code reviews.",
    quantityGrounded: true,
    explanation: "6 is totalReviews.",
  },
  {
    id: "languages-paraphrase",
    track: "quantity",
    summary: "Strong TypeScript and Python skills.",
    quantityGrounded: true,
    explanation: "The sentence names real languages and states no quantity.",
  },
  {
    id: "python-paraphrase",
    track: "quantity",
    summary:
      "Experienced in developing Python-based applications using TypeScript and React.",
    quantityGrounded: true,
    explanation:
      "Python, TypeScript, and React are in the detected stack, and the sentence has no number. The quantity checker does not itself verify those names.",
  },
  {
    id: "versions",
    track: "quantity",
    summary: "Ships React 18 and Python 3.11.",
    quantityGrounded: true,
    explanation:
      "18 and 3.11 follow technology names, so they are versions, not counts.",
  },
  {
    id: "date-2024",
    track: "quantity",
    summary: "Contributed during Hacktoberfest 2024.",
    quantityGrounded: true,
    explanation:
      "A year from 1980 through 2049 is treated as a date, not a count of work.",
  },
  {
    id: "graduation-2020",
    track: "quantity",
    summary: "Finished a degree in 2020 and now writes TypeScript.",
    quantityGrounded: true,
    explanation:
      "2020 is not in the profile. It is kept because the checker ignores years in that range, not because a graduation date was supplied.",
  },
  {
    id: "ticket-8841",
    track: "quantity",
    summary: "Fixed ticket 8841 in TypeScript.",
    quantityGrounded: true,
    explanation:
      "8841 has no quantity unit after it, so it is an identifier, not a claim.",
  },
  {
    id: "kubernetes-terraform",
    track: "technology",
    summary: "Experienced with Kubernetes and Terraform.",
    quantityGrounded: true,
    explanation:
      "Neither tool is in the stack. findUngroundedClaims still accepts the line because it has no number. The skill-name filter removes them only from the skills array.",
  },
  {
    id: "aws",
    track: "technology",
    summary: "Claims expertise in AWS.",
    quantityGrounded: true,
    explanation:
      "AWS is not in the profile. The quantity checker does not look at technology names.",
  },
  {
    id: "fastapi-paraphrase",
    track: "technology",
    summary:
      "Experienced in developing Python-based backend applications using FastAPI.",
    quantityGrounded: true,
    explanation:
      "Python is real, but FastAPI is not in the profile. The paraphrase is not semantically checked. The quantity checker accepts it because it states no number.",
  },
  {
    id: "empty",
    track: "shape",
    summary: "",
    quantityGrounded: true,
    explanation:
      "No quantity to flag. The generator still replaces a blank summary before grounding runs.",
  },
  {
    id: "whitespace",
    track: "shape",
    summary: " \n\t ",
    quantityGrounded: true,
    explanation:
      "Whitespace is blank after trim. The generator uses the full rule-based section.",
  },
  {
    id: "padded-grounded",
    track: "shape",
    summary: "  Strong TypeScript and Python skills.  ",
    quantityGrounded: true,
    explanation:
      "Extra whitespace is trimmed. The remaining sentence has no invented quantity.",
  },
];

export function skillFaithfulnessCases(
  track: FaithfulnessTrack
): SkillFaithfulnessCase[] {
  return SKILL_FAITHFULNESS_CASES.filter((item) => item.track === track);
}
