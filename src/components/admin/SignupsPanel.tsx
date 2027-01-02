"use client";

import { useState } from "react";
import Link from "@/components/Link";
import type { Overview } from "@/lib/admin/types";
import { SignupsChart } from "./charts";
import { Panel } from "./ui";

const VIEWS = {
  day: { label: "30 days", note: "Per day, UTC. Today is still running." },
  hour: {
    label: "24 hours",
    note: "Per hour, UTC. The last hour is still running.",
  },
};
const PERS = ["day", "hour"] as const;

export default function SignupsPanel({
  days,
  hours,
}: {
  days: Overview["signups"];
  hours: Overview["signups_24h"];
}) {
  const [per, setPer] = useState<keyof typeof VIEWS>("day");
  return (
    <Panel title="Sign-ups" note={VIEWS[per].note}>
      <div className="adm-switch">
        {PERS.map((option) => (
          <button
            key={option}
            type="button"
            className="adm-btn"
            aria-pressed={option === per}
            onClick={() => setPer(option)}
          >
            {VIEWS[option].label}
          </button>
        ))}
      </div>
      <SignupsChart
        per={per}
        data={
          per === "hour"
            ? hours.map(({ hour, count }) => ({ from: hour, count }))
            : days.map(({ day, count }) => ({ from: day, count }))
        }
      />
      <p className="adm-more-links">
        <Link href="/admin/insights" className="adm-link">
          Longer periods, by place
        </Link>
        <Link href="/admin/growth" className="adm-link">
          Where they came from
        </Link>
      </p>
    </Panel>
  );
}
