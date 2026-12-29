"use client";

import { useEffect } from "react";
import * as Sentry from "@sentry/nextjs";
import { Message } from "@/components/leaderboard/LeaderboardPanels";
import Hero from "@/components/city/Hero";
import board from "@/components/leaderboard/board.module.css";
import city from "@/components/city/city.module.css";

/** GitHub's search failed. Nothing was cached, so trying again can work. */
export default function TopError({
  error,
  reset,
}: {
  error: Error;
  reset: () => void;
}) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <>
      <Hero>
        <h1 className={board.title}>Top developers</h1>
      </Hero>
      <div className={city.page}>
        <Message
          title="This list didn't load"
          action={
            <button type="button" onClick={reset} className={city.button}>
              Try again
            </button>
          }
        >
          GitHub didn&apos;t answer in time. Give it a moment.
        </Message>
      </div>
    </>
  );
}
