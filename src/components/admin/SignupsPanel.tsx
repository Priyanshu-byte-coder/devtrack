"use client";

import { useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  CHART_AXIS,
  CHART_GRID,
  CHART_TOOLTIP,
} from "@/components/dashboard/chart";
import Link from "@/components/Link";
import type { Overview } from "@/lib/admin/types";
import { SignupsChart } from "./charts";
import { Panel } from "./ui";

const AXIS = { ...CHART_AXIS, tick: { ...CHART_AXIS.tick, fontSize: 13 } };

/** "2027-01-02T09:00:00+00:00" as "09:00", UTC like the rest of the panel. */
const clock = (hour: string) =>
  `${new Date(hour).toISOString().slice(11, 13)}:00`;

function HoursChart({ data }: { data: Overview["signups_24h"] }) {
  const total = data.reduce((sum, { count }) => sum + count, 0);
  return (
    <div
      className="adm-chart"
      role="img"
      aria-label={`${total} sign-ups in the last 24 hours`}
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={data}
          margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
          accessibilityLayer={false}
        >
          <CartesianGrid {...CHART_GRID} />
          <XAxis
            dataKey="hour"
            tickFormatter={clock}
            minTickGap={24}
            {...AXIS}
          />
          <YAxis allowDecimals={false} width={36} {...AXIS} />
          <Tooltip {...CHART_TOOLTIP} labelFormatter={clock} />
          <Bar
            dataKey="count"
            name="Sign-ups"
            fill="var(--adm-chart)"
            maxBarSize={24}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export default function SignupsPanel({
  days,
  hours,
}: {
  days: Overview["signups"];
  hours: Overview["signups_24h"];
}) {
  const [hourly, setHourly] = useState(false);
  return (
    <Panel
      title="Sign-ups"
      note={
        hourly
          ? "Per hour, UTC. The last hour is still running."
          : "Per day, UTC. Today is still running."
      }
    >
      <div className="adm-switch">
        <button
          type="button"
          className="adm-btn"
          aria-pressed={!hourly}
          onClick={() => setHourly(false)}
        >
          30 days
        </button>
        <button
          type="button"
          className="adm-btn"
          aria-pressed={hourly}
          onClick={() => setHourly(true)}
        >
          24 hours
        </button>
      </div>
      {hourly ? <HoursChart data={hours} /> : <SignupsChart data={days} />}
      <p>
        <Link href="/admin/growth" className="adm-link">
          Where they came from
        </Link>
      </p>
    </Panel>
  );
}
