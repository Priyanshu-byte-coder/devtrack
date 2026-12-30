import type { Metadata } from "next";
import DocPage, { type DocSection } from "@/components/doc/DocPage";

export const metadata: Metadata = {
  title: "Community guidelines",
  description:
    "Guidelines and expectations for participating in the DevTrack community.",
  alternates: { canonical: "/guidelines" },
};

const SECTIONS: DocSection[] = [
  {
    title: "Respect Everyone",
    body: "Treat all community members with respect regardless of experience level, background, identity, nationality, beliefs, or personal characteristics.",
  },
  {
    title: "Encourage Positive Collaboration",
    body: "Share knowledge, provide constructive feedback, and support other contributors. Open-source projects grow through teamwork and mutual respect.",
  },
  {
    title: "Acceptable Behaviour",
    body: "Demonstrate kindness, professionalism, empathy, and willingness to learn. Healthy discussions and differing viewpoints are welcome when expressed respectfully.",
  },
  {
    title: "Unacceptable Behaviour",
    body: "Harassment, discrimination, personal attacks, abusive language, trolling, intimidation, or sharing private information without consent are not tolerated.",
  },
  {
    title: "Reporting Concerns",
    body: "Community members who encounter behaviour that violates these guidelines are encouraged to report concerns through the project's official communication and reporting channels.",
  },
  {
    title: "Code of Conduct",
    body: "These guidelines are inspired by the project's Code of Conduct and Contributor Covenant principles. All participants are expected to follow them while engaging with the DevTrack community.",
  },
];

export default function GuidelinesPage() {
  return (
    <DocPage
      title="Community Guidelines"
      intro="DevTrack aims to maintain a welcoming, collaborative, and inclusive environment for all contributors, maintainers, and community members."
      color="var(--c-purple)"
      art={[
        "..####......####..",
        ".######....######.",
        "########..########",
        "###oo#############",
        "##oo##############",
        "##oo##############",
        "##o###############",
        "##################",
        ".################.",
        ".################.",
        "..##############..",
        "...############...",
        "....##########....",
        ".....########.....",
        "......######......",
        ".......####.......",
      ]}
      sections={SECTIONS}
    />
  );
}
