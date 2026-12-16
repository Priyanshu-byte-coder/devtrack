import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import en from "../../messages/en.json";
import es from "../../messages/es.json";
import hi from "../../messages/hi.json";
import ptBR from "../../messages/pt-BR.json";
import MilestonePlanner from "@/components/MilestonePlanner";
import GitHubAchievementProgress from "@/components/GitHubAchievementProgress";
import { AIMentorWidget } from "@/components/AIMentorWidget";
import {
  estimatePullSharkProgress,
  getQuickdrawProgress,
} from "@/lib/achievement-progress";

afterEach(() => vi.unstubAllGlobals());

const locale = "es";
const dateStyle = { day: "numeric", month: "short", year: "numeric" } as const;
const milestone = {
  id: "m-test",
  title: "My own milestone",
  description: "My own description",
  category: "commits",
  unit: "Commits",
  target_value: 12345,
  current_value: 6789,
  target_date: "2099-07-15",
  created_at: "2026-03-01T09:00:00Z",
};

function provider(children: React.ReactNode) {
  return render(
    <NextIntlClientProvider
      locale={locale}
      messages={es}
      timeZone="America/Los_Angeles"
    >
      {children}
    </NextIntlClientProvider>
  );
}

const response = (data: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(data), { status }));

describe("dashboard-widget translations", () => {
  it("keeps keys, placeholders and rich text tags in sync across four catalogues", () => {
    const signatures = (messages: typeof en) => {
      const result: Record<string, string[]> = {};
      function visit(node: unknown, key: string) {
        if (typeof node === "string") {
          result[key] = [
            ...node.matchAll(/\{\s*(\w+)(?:\s*,\s*(\w+))?\s*\}|<\/?\w+>/g),
          ]
            .map(([match, name, type]) =>
              name ? [name, type].filter(Boolean).join(":") : match
            )
            .sort();
        } else if (node && typeof node === "object") {
          for (const [child, value] of Object.entries(node))
            visit(value, key + "." + child);
        }
      }
      for (const k of [
        "milestonePlanner",
        "aiMentorWidget",
        "achievementProgress",
      ] as const)
        visit(messages[k], k);
      return result;
    };
    for (const catalog of [es, hi, ptBR]) {
      expect(signatures(catalog as unknown as typeof en)).toEqual(
        signatures(en)
      );
    }
  });

  it.each([
    { locale: "hi", messages: hi },
    { locale: "pt-BR", messages: ptBR },
  ])(
    "renders widget UI from the $locale catalogue",
    async ({ locale, messages }) => {
      vi.stubGlobal(
        "fetch",
        vi.fn((path: string) => {
          if (path === "/api/milestones") return response({ milestones: [] });
          if (path === "/api/metrics/achievement-progress") return response([]);
          return response({ data: null });
        })
      );
      render(
        <NextIntlClientProvider
          locale={locale}
          messages={messages}
          timeZone="UTC"
        >
          <MilestonePlanner />
          <GitHubAchievementProgress />
          <AIMentorWidget />
        </NextIntlClientProvider>
      );
      expect(
        await screen.findByText(messages.milestonePlanner.empty)
      ).toBeVisible();
      expect(
        await screen.findByText(messages.achievementProgress.allUnlocked)
      ).toBeVisible();
      expect(
        await screen.findByText(messages.aiMentorWidget.empty)
      ).toBeVisible();
    }
  );

  it("formats a milestone date without shifting the day and keeps user-written text and units", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        response({
          milestones: [
            milestone,
            {
              ...milestone,
              id: "m-custom",
              title: "Custom metric",
              category: "custom",
              unit: "hours I tracked",
            },
          ],
        })
      )
    );
    provider(<MilestonePlanner />);
    expect(await screen.findByText(milestone.title)).toBeVisible();
    const number = new Intl.NumberFormat(locale);
    const due = new Intl.DateTimeFormat(locale, {
      ...dateStyle,
      timeZone: "UTC",
    }).format(new Date(milestone.target_date));
    expect(
      screen.getByText(
        number.format(6789) +
          "/" +
          number.format(12345) +
          " Commits · Vence el " +
          due
      )
    ).toBeVisible();
    expect(screen.getByText(/hours I tracked/)).toBeVisible();
    fireEvent.click(
      screen.getByRole("button", {
        name: "Mostrar detalles de " + milestone.title,
      })
    );
    expect(screen.getByText(milestone.description)).toBeVisible();
    expect(
      screen.getByRole("button", {
        name: "Ocultar detalles de " + milestone.title,
      })
    ).toBeVisible();
  });

  it("uses the original default unit in POST despite the translated Spanish option", async () => {
    const fetch = vi
      .fn()
      .mockImplementationOnce(() => response({ milestones: [] }))
      .mockImplementationOnce(() => response({ milestone }));
    vi.stubGlobal("fetch", fetch);
    provider(<MilestonePlanner />);
    await screen.findByText(es.milestonePlanner.empty);
    fireEvent.click(screen.getByRole("button", { name: "Añadir hito" }));
    const category = screen.getByRole("combobox", { name: "Categoría" });
    expect(
      within(category).getByRole("option", { name: /Días de racha/ })
    ).toBeVisible();
    fireEvent.change(category, { target: { value: "streak" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Título" }), {
      target: { value: "Test" },
    });
    fireEvent.change(screen.getByLabelText("Fecha objetivo"), {
      target: { value: "2099-07-15" },
    });
    fireEvent.change(
      screen.getByRole("spinbutton", { name: "Valor objetivo" }),
      { target: { value: "20" } }
    );
    fireEvent.click(screen.getAllByRole("button", { name: "Añadir hito" })[1]);
    await screen.findByText(milestone.title);
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toMatchObject({
      unit: "Streak Days",
      category: "streak",
      targetValue: 20,
    });
  });

  it("translates achievement descriptions using API counts, not the English description", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        response([estimatePullSharkProgress(12), getQuickdrawProgress()])
      )
    );
    provider(<GitHubAchievementProgress />);
    expect(await screen.findByText("12 / 16 PR fusionados")).toBeVisible();
    expect(screen.getByText("Plata")).toBeVisible();
    expect(screen.getByText("Progreso no disponible")).toBeVisible();
    expect(screen.queryByText(/merged PRs/)).not.toBeInTheDocument();
    expect(
      screen.getByRole("progressbar", { name: "Pull Shark" })
    ).toHaveAttribute(
      "aria-valuetext",
      new Intl.NumberFormat(locale, { style: "percent" }).format(0.71)
    );
  });

  it.each([
    {
      locale: "es",
      messages: es,
      label: /nueva/,
      context: /sin commits en el período anterior/,
    },
    {
      locale: "hi",
      messages: hi,
      label: /नई/,
      context: /पिछली अवधि में कोई कमिट नहीं था/,
    },
    {
      locale: "pt-BR",
      messages: ptBR,
      label: /nova/,
      context: /nenhum commit no período anterior/,
    },
  ])(
    "explains a zero activity baseline in $locale without showing 0%",
    async ({ locale, messages, label, context }) => {
      vi.stubGlobal(
        "fetch",
        vi.fn(() =>
          response({
            data: {
              generatedAt: "2026-09-08T08:00:00Z",
              trend: { direction: "up", percentage: 0, fromZero: true },
              aiSummary: null,
              insights: [],
            },
          })
        )
      );
      render(
        <NextIntlClientProvider
          locale={locale}
          messages={messages}
          timeZone="UTC"
        >
          <AIMentorWidget />
        </NextIntlClientProvider>
      );
      expect(await screen.findByText(context)).toBeVisible();
      expect(screen.getByText(label)).toBeVisible();
      expect(screen.queryByText(/0\s*%/)).not.toBeInTheDocument();
    }
  );

  it("localises mentor controls and trend, leaving the generated summary and insight untouched", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        response({
          data: {
            generatedAt: "2026-09-08T08:00:00Z",
            trend: { direction: "up", percentage: 25.5 },
            aiSummary: "<strong>Model-generated text</strong>",
            insights: [
              {
                id: "i",
                type: "example",
                title: "Original insight",
                description: "Original description",
                severity: "neutral",
              },
            ],
          },
        })
      )
    );
    provider(<AIMentorWidget />);
    expect(
      await screen.findByRole("heading", { name: "Mentor de IA" })
    ).toBeVisible();
    expect(screen.getByText("Model-generated text").tagName).toBe("STRONG");
    expect(screen.getByText("Original description")).toBeVisible();
    expect(screen.getByText(/25,5\s*%/)).toBeVisible();
    fireEvent.click(
      screen.getByRole("button", { name: "Contraer el mentor de IA" })
    );
    expect(screen.queryByText("Model-generated text")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Expandir el mentor de IA" })
    ).toHaveAttribute("aria-expanded", "false");
  });

  it("translates insight cards from their params and keeps old cached cards in English", async () => {
    const insight = {
      type: "recommendation",
      title: "Most activity concentrated in one repo",
      description: '92% of your commits are in "devtrack".',
      severity: "neutral",
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        response({
          data: {
            generatedAt: "2026-09-08T08:00:00Z",
            trend: { direction: "up", percentage: 10 },
            aiSummary: null,
            insights: [
              {
                ...insight,
                id: "repo-concentration",
                params: { percent: 92, repo: "devtrack" },
              },
              { ...insight, id: "large-commits", params: { avg: 8.5 } },
              // Cached before params existed: no params, so no translation.
              {
                ...insight,
                id: "streak-milestone",
                title: "12-day coding streak 🔥",
              },
              {
                ...insight,
                id: "unknown-id",
                title: "Server-only insight",
                params: {},
              },
            ],
          },
        })
      )
    );
    provider(<AIMentorWidget />);
    expect(
      await screen.findByText(
        "La mayor parte de tu actividad está en un solo repositorio"
      )
    ).toBeVisible();
    expect(
      screen.getByText(/El 92% de tus commits está en «devtrack»/)
    ).toBeVisible();
    expect(screen.getByText(/haces 8,5 de media/)).toBeVisible();
    expect(screen.getByText("12-day coding streak 🔥")).toBeVisible();
    expect(screen.getByText("Server-only insight")).toBeVisible();
  });

  it("uses the singular for one active day", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        response({
          data: {
            generatedAt: "2026-09-08T08:00:00Z",
            trend: { direction: "up", percentage: 10 },
            aiSummary: null,
            insights: [
              {
                id: "low-consistency",
                type: "habit",
                title: "Coding consistency needs attention",
                description: "Only 1 active days in the last month.",
                severity: "warning",
                params: { activeDays: 1 },
              },
            ],
          },
        })
      )
    );
    provider(<AIMentorWidget />);
    expect(
      await screen.findByText(/^Solo 1 día activo en el último mes/)
    ).toBeVisible();
  });
});
