"use client";

import { useBitOnStage } from "@/components/buddy/useBitOnStage";
import Link from "@/components/Link";
import PropStage from "@/components/nd/PropStage";
import { early } from "@/components/nd/stage/early";
import type { KeyboardData } from "./stage/keyboard";
import "./top.css";

const load = early(() =>
  import("./stage/keyboard").then((m) => m.createKeyboard)
);

/** The top developers hub's 3D object, for <PageHero stage>. */
export default function KeyboardStage(data: KeyboardData) {
  // Bit is in the scene, so not in the corner.
  useBitOnStage();
  return (
    <>
      <PropStage load={load} data={data} />
      {/* What the board's keys press. Everybody else has the two buttons. */}
      <div hidden className="tp-keys">
        {data.languages.map(({ slug, name }) => (
          <Link key={slug} href={`/top/${slug}`}>
            {name}
          </Link>
        ))}
        {data.countries.map(({ slug, name }) => (
          <Link key={slug} href={`/top/country/${slug}`}>
            {name}
          </Link>
        ))}
      </div>
    </>
  );
}
