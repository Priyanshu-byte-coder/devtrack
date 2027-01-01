import React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import en from "../../messages/en.json";
import es from "../../messages/es.json";
import GitHubAchievements from "@/components/GitHubAchievements";

const achievement = (slug: string, title: string) => ({
  slug,
  title,
  description: "From the cache.",
  imageUrl: "https://github.githubassets.com/a.png",
  url: "https://github.com/octocat",
});

describe("GitHubAchievements", () => {
  afterEach(cleanup);

  it.each([
    ["en", en],
    ["es", es],
  ])("says what an achievement is for (%s)", (locale, messages) => {
    render(
      <NextIntlClientProvider locale={locale} messages={messages}>
        <GitHubAchievements
          achievements={[achievement("pull-shark", "Pull Shark")]}
        />
      </NextIntlClientProvider>
    );

    expect(
      screen.getByText(messages.achievements.about["pull-shark"])
    ).toBeVisible();
  });

  it("shows only the name of an achievement it does not know", () => {
    render(
      <NextIntlClientProvider locale="en" messages={en}>
        <GitHubAchievements achievements={[achievement("brand-new", "New")]} />
      </NextIntlClientProvider>
    );

    expect(screen.getByRole("link")).toHaveTextContent(/^New$/);
  });
});
