import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { Suspense, useState, type ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import BulkSelect, { SelectPlayer } from "@/components/admin/BulkSelect";
import CheckButton from "@/components/admin/CheckButton";
import ChartPanel from "@/components/admin/ChartPanel";
import { isAlone, withGaps } from "@/components/admin/chart-days";
import ExportButton from "@/components/admin/ExportButton";
import InsightControls from "@/components/admin/InsightControls";
import ModerateButton from "@/components/admin/ModerateButton";
import PlayerControls from "@/components/admin/PlayerControls";
import PlayerFilterState from "@/components/admin/PlayerFilterState";
import ScrollBox from "@/components/admin/ScrollBox";
import {
  ColumnPicker,
  DeleteView,
  SaveView,
} from "@/components/admin/TableTools";
import { parseFilters, parseInsights, readParams } from "@/lib/admin/filters";
import type { PlaceOptions } from "@/lib/admin/types";

const router = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("sonner", () => ({ toast }));
// The router behind next/link needs Next.js itself. Only onNavigate matters.
vi.mock("@/components/Link", () => ({
  default: ({
    onNavigate,
    scroll: _scroll,
    ...props
  }: ComponentProps<"a"> & {
    scroll?: boolean;
    onNavigate?: (event: { preventDefault(): void }) => void;
  }) => (
    <a
      {...props}
      onClick={(event) => {
        event.preventDefault();
        onNavigate?.({ preventDefault() {} });
      }}
    />
  ),
}));

const OPTIONS: PlaceOptions = {
  countries: [
    { country: "IN", players: 30 },
    { country: "DE", players: 4 },
  ],
  regions: [{ country: "IN", region: "Gujarat", players: 17 }],
  cities: [],
  colleges: [{ key: "nirma", name: "Nirma University", players: 11 }],
};

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("player filters on screen", () => {
  /** Answers of the "server", by address. A page waits until its own is here. */
  let pages: Map<string, { ready: boolean; wait: Promise<void>; send(): void }>;
  let visit: (href: string) => void;

  function pageFor(href: string) {
    let page = pages.get(href);
    if (!page) {
      let resolve = () => {};
      const wait = new Promise<void>((done) => (resolve = done));
      const made = {
        ready: false,
        wait,
        send() {
          made.ready = true;
          resolve();
        },
      };
      page = made;
      pages.set(href, page);
    }
    return page;
  }

  // Like the Next.js router: the old page stays until the new one has loaded.
  function Page({ href }: { href: string }) {
    const page = pageFor(href);
    if (!page.ready) throw page.wait;
    const url = new URL(href, "http://localhost");
    const params = readParams(url.searchParams);
    if (url.pathname === "/admin/insights")
      return (
        <InsightControls filters={parseInsights(params)} options={OPTIONS} />
      );
    return (
      <>
        <output>{href}</output>
        <PlayerFilterState filters={parseFilters(params)}>
          <PlayerControls
            options={OPTIONS}
            sources={["linkedin", "whatsapp"]}
          />
          <ColumnPicker />
          <SaveView />
        </PlayerFilterState>
      </>
    );
  }

  function App({ start }: { start: string }) {
    const [href, setHref] = useState(start);
    visit = setHref;
    return (
      <Suspense>
        <Page href={href} />
      </Suspense>
    );
  }

  const open = (start = "/admin/players") => {
    pages = new Map();
    pageFor(start).send();
    render(<App start={start} />);
  };
  const arrive = (href: string) =>
    act(async () => {
      pageFor(href).send();
      await vi.advanceTimersByTimeAsync(0);
    });
  const wait = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  const shown = () => screen.getByRole("status").textContent;
  const searchBox = () => screen.getByRole<HTMLInputElement>("searchbox");
  const type = (value: string) =>
    fireEvent.change(searchBox(), { target: { value } });

  beforeEach(() => {
    vi.useFakeTimers();
    router.push.mockImplementation((href: string) => visit(href));
    router.replace.mockImplementation((href: string) => visit(href));
  });

  it("keeps what is being typed when an earlier search arrives", async () => {
    open();
    type("an");
    await wait(300);
    type("ann");
    await arrive("/admin/players?q=an");
    expect(shown()).toBe("/admin/players?q=an");
    expect(searchBox().value).toBe("ann");

    type("anna");
    await wait(300);
    await arrive("/admin/players?q=anna");
    expect(shown()).toBe("/admin/players?q=anna");
    expect(searchBox().value).toBe("anna");
  });

  it("keeps a first filter when a second follows before the rows", async () => {
    open("/admin/players?page=4");
    const status = screen.getByLabelText<HTMLSelectElement>("Board status");
    fireEvent.change(status, { target: { value: "listed" } });
    await wait(0);
    expect(status.value).toBe("listed");

    fireEvent.change(screen.getByRole("combobox", { name: "Source" }), {
      target: { value: "whatsapp" },
    });
    fireEvent.click(
      screen.getByRole("link", { name: "Add tier filter: gold" })
    );
    fireEvent.click(
      screen.getByRole("link", { name: "Add tier filter: legend" })
    );
    const all =
      "/admin/players?status=listed&source=whatsapp&tier=gold%2Clegend";
    expect(router.push).toHaveBeenLastCalledWith(all, { scroll: false });
    await arrive(all);
    expect(shown()).toBe(all);
    expect(status.value).toBe("listed");
    expect(
      screen.getByRole("link", { name: "Remove filter Source: whatsapp" })
    ).toBeTruthy();
  });

  it("follows the address after Back, and drops a waiting search", async () => {
    open("/admin/players?q=asha&status=hidden");
    type("ash");
    pageFor("/admin/players").send();
    await act(async () => visit("/admin/players"));
    expect(searchBox().value).toBe("");
    expect(screen.getByLabelText<HTMLSelectElement>("Board status").value).toBe(
      ""
    );
    await wait(1000);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("empties the search box with its chip", async () => {
    open("/admin/players?q=asha&flagged=1");
    fireEvent.click(
      screen.getByRole("link", { name: "Remove filter Username: asha" })
    );
    expect(searchBox().value).toBe("");
    expect(router.push).toHaveBeenLastCalledWith("/admin/players?flagged=1", {
      scroll: false,
    });
  });

  it("keeps a place picked while other filters are on their way", async () => {
    open("/admin/players?page=3");
    fireEvent.click(screen.getByRole("checkbox", { name: /^India/ }));
    fireEvent.change(screen.getByRole("combobox", { name: "State" }), {
      target: { value: JSON.stringify(["IN", "gujarat"]) },
    });
    fireEvent.change(screen.getByLabelText("Score, minimum"), {
      target: { value: "500" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Apply filters" }));
    const all = "/admin/players?region=Gujarat&score_min=500&country=IN";
    expect(router.push).toHaveBeenLastCalledWith(all, { scroll: false });

    // Another country: the state belonged to the first one.
    fireEvent.click(screen.getByRole("checkbox", { name: /^Germany/ }));
    expect(router.push).toHaveBeenLastCalledWith(
      "/admin/players?score_min=500&country=DE%2CIN",
      { scroll: false }
    );
  });

  it("changes columns on top of the other filters, and keeps the page", () => {
    open("/admin/players?cols=rank,city&page=3");
    fireEvent.click(screen.getByRole("checkbox", { name: "City" }));
    expect(router.push).toHaveBeenLastCalledWith(
      "/admin/players?cols=rank&page=3",
      { scroll: false }
    );
    const last = screen.getByRole<HTMLInputElement>("checkbox", {
      name: "Rank",
    });
    expect(last.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Board status"), {
      target: { value: "hidden" },
    });
    expect(router.push).toHaveBeenLastCalledWith(
      "/admin/players?status=hidden&cols=rank",
      { scroll: false }
    );
  });

  it("saves the view that was asked for last", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({}, { status: 201 }))
    );
    open("/admin/players?page=2&country=DE");
    fireEvent.change(screen.getByLabelText("Board status"), {
      target: { value: "hidden" },
    });
    fireEvent.change(screen.getByLabelText(/^Name, for all admins/), {
      target: { value: "Germany" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save view" }));
    await wait(0);
    const [url, init] = vi.mocked(fetch).mock.calls[0];
    expect(url).toBe("/api/admin/views");
    expect(JSON.parse(String(init?.body))).toEqual({
      name: "Germany",
      query: "status=hidden&country=DE",
    });
    expect(toast.success).toHaveBeenCalled();
  });

  it("keeps the place of Insights when the period follows at once", async () => {
    open("/admin/insights");
    fireEvent.click(screen.getByRole("checkbox", { name: /^India/ }));
    fireEvent.click(screen.getByRole("link", { name: "90 days" }));
    const both = "/admin/insights?country=IN&days=90";
    expect(router.push).toHaveBeenLastCalledWith(both, { scroll: false });
    await arrive(both);
    expect(screen.getByRole("link", { current: "page" }).textContent).toBe(
      "90 days"
    );
  });

  it("sorts without column headers", () => {
    open("/admin/players?status=listed");
    fireEvent.change(screen.getByLabelText("Sort by"), {
      target: { value: "rank" },
    });
    expect(router.push).toHaveBeenLastCalledWith(
      "/admin/players?status=listed&sort=rank&dir=asc",
      { scroll: false }
    );
    fireEvent.click(screen.getByRole("button", { name: "Ascending" }));
    expect(router.push).toHaveBeenLastCalledWith(
      "/admin/players?status=listed&sort=rank&dir=desc",
      { scroll: false }
    );
  });
});

describe("hide and restore", () => {
  const answer = (status: number, body: object) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json(body, { status }))
    );

  function open() {
    const { container } = render(
      <main className="adm-main">
        <h1 tabIndex={-1}>octo-player</h1>
        <ModerateButton
          action="hide"
          players={[{ id: "u1", login: "octo-player" }]}
        />
      </main>
    );
    const dialog = container.querySelector("dialog")!;
    // jsdom has no modal dialogs.
    dialog.showModal = () => dialog.setAttribute("open", "");
    dialog.close = () => dialog.removeAttribute("open");
    fireEvent.click(screen.getByRole("button", { name: /^Hide from/ }));
    fireEvent.change(screen.getByLabelText(/^Reason/), {
      target: { value: "Fake commits" },
    });
    return dialog;
  }
  const submit = (dialog: HTMLElement) =>
    fireEvent.submit(dialog.querySelector("form")!);

  it("closes, moves the focus and never names the player in a toast", async () => {
    answer(200, { listed: false });
    const dialog = open();
    submit(dialog);
    await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(1));
    expect(dialog.hasAttribute("open")).toBe(false);
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { level: 1 })
    );
    expect(toast.success).toHaveBeenCalledWith(
      "Player hidden from the leaderboard"
    );
  });

  it("can't be closed while saving", async () => {
    let finish = (_: Response) => {};
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>((resolve) => (finish = resolve)))
    );
    const dialog = open();
    const cancel = screen.getByRole<HTMLButtonElement>("button", {
      name: "Cancel",
    });
    const escape = () =>
      fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(escape()).toBe(true);
    submit(dialog);
    await waitFor(() => expect(cancel.disabled).toBe(true));
    expect(escape()).toBe(false);

    // Chrome closes it on a second Escape all the same.
    dialog.close();
    await act(async () =>
      finish(Response.json({ error: "Nothing was changed." }, { status: 500 }))
    );
    expect(toast.error).toHaveBeenCalledWith("Nothing was changed.", undefined);
  });

  it("stays open with the reason after an error", async () => {
    answer(500, { error: "Nothing was changed." });
    const dialog = open();
    submit(dialog);
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Nothing was changed."
    );
    expect(dialog.hasAttribute("open")).toBe(true);
    expect(screen.getByLabelText<HTMLTextAreaElement>(/^Reason/).value).toBe(
      "Fake commits"
    );
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("shows the real state when another admin was first", async () => {
    answer(409, { error: "This player is already hidden." });
    const dialog = open();
    submit(dialog);
    await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(1));
    expect(dialog.hasAttribute("open")).toBe(false);
    expect(toast.error).toHaveBeenCalledWith(
      "This player is already hidden.",
      undefined
    );
  });

  it("offers a new sign-in when the last one is too old", async () => {
    window.history.replaceState(null, "", "/admin/review?page=2");
    answer(401, { error: "Sign in again", code: "sign_in_again" });
    const dialog = open();
    submit(dialog);
    const link = await screen.findByRole("link", { name: /^Sign in again/ });
    expect(link.getAttribute("href")).toBe(
      "/auth/signin?callbackUrl=%2Fadmin%2Freview%3Fpage%3D2"
    );
    expect(dialog.hasAttribute("open")).toBe(true);
  });
});

describe("check", () => {
  const show = (checked: boolean) => {
    const { container } = render(
      <main className="adm-main">
        <h1 tabIndex={-1}>Review</h1>
        <CheckButton
          id="u 1"
          login="octo-player"
          flags={["commit_rate", "burst"]}
          checked={checked}
        />
      </main>
    );
    const dialog = container.querySelector("dialog");
    if (dialog) {
      dialog.showModal = () => dialog.setAttribute("open", "");
      dialog.close = () => dialog.removeAttribute("open");
    }
    fireEvent.click(screen.getByRole("button", { name: /octo-player$/ }));
    return dialog!;
  };
  const sent = () => {
    const [url, init] = vi.mocked(fetch).mock.calls[0];
    return [url, JSON.parse(String(init?.body))];
  };

  it("sends the note, and leaves the same way as hide", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ checked: true }))
    );
    const dialog = show(false);
    expect(dialog.textContent).toContain("after 30 days");
    fireEvent.change(screen.getByLabelText("Note (optional)"), {
      target: { value: "Known maintainer" },
    });
    fireEvent.submit(dialog.querySelector("form")!);
    await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(1));
    expect(sent()).toEqual([
      "/api/admin/players/u%201/review",
      {
        checked: true,
        note: "Known maintainer",
        flags: ["commit_rate", "burst"],
      },
    ]);
    expect(dialog.hasAttribute("open")).toBe(false);
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { level: 1 })
    );
    expect(toast.success).toHaveBeenCalledWith("Player marked as checked");
  });

  it("is taken back with one click, and offers a new sign-in", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({ code: "sign_in_again" }, { status: 401 })
      )
    );
    show(true);
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    expect(sent()[1]).toEqual({ checked: false });
    expect(toast.error.mock.calls[0][1].action.label).toBe("Sign in again");
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe("several players at once", () => {
  const open = () => {
    const { container } = render(
      <BulkSelect page="1">
        <SelectPlayer id="u1" login="ann" hidden={false} />
        <SelectPlayer id="u2" login="ben" hidden={false} />
        <SelectPlayer id="u3" login="cal" hidden />
      </BulkSelect>
    );
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
    return container;
  };
  const pick = (...logins: string[]) => {
    for (const login of logins)
      fireEvent.click(screen.getByLabelText(`Select ${login}`));
  };

  it("offers only what fits the players selected", () => {
    open();
    expect(screen.queryByRole("region")).toBeNull();
    pick("ann");
    expect(screen.queryByRole("link", { name: "Compare" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Restore/ })).toBeNull();
    pick("cal");
    expect(
      screen.getByRole("button", { name: /^Restore.*: cal$/ })
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Hide.*: ann$/ })).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Compare" }).getAttribute("href")
    ).toBe("/admin/compare?ids=u1%2Cu3");
  });

  it("hides them together, and says how many really changed", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ changed: 1 }))
    );
    const container = open();
    pick("ann", "ben", "cal");
    fireEvent.click(screen.getByRole("button", { name: /^Hide/ }));
    const dialog = screen.getByRole("dialog", { name: "Hide 2 players?" });
    expect(dialog.querySelector(".adm-names")?.textContent).toBe("ann, ben");
    fireEvent.change(container.querySelector("dialog[open] textarea")!, {
      target: { value: "Fake commits" },
    });
    fireEvent.submit(dialog.querySelector("form")!);
    await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(1));
    const [url, init] = vi.mocked(fetch).mock.calls[0];
    expect(url).toBe("/api/admin/players/bulk");
    expect(JSON.parse(String(init?.body))).toEqual({
      action: "hide",
      ids: ["u1", "u2"],
      reason: "Fake commits",
    });
    expect(toast.success).toHaveBeenCalledWith(
      "1 of 2 players hidden from the leaderboard. The rest already were."
    );
    expect(screen.queryByRole("region")).toBeNull();
  });
});

it("a view is only deleted after a yes", async () => {
  const fetched = vi.fn(async () => Response.json({ deleted: true }));
  vi.stubGlobal("fetch", fetched);
  const { container } = render(<DeleteView id="v1" name="Germany" />);
  const dialog = container.querySelector("dialog")!;
  dialog.showModal = () => dialog.setAttribute("open", "");
  dialog.close = () => dialog.removeAttribute("open");
  fireEvent.click(screen.getByRole("button", { name: /^Delete this view/ }));
  expect(dialog.textContent).toContain("Germany");
  expect(dialog.querySelector("textarea")).toBeNull();
  expect(fetched).not.toHaveBeenCalled();
  fireEvent.submit(dialog.querySelector("form")!);
  await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(1));
  expect(fetched).toHaveBeenCalledWith("/api/admin/views/v1", {
    method: "DELETE",
  });
  expect(toast.success).toHaveBeenCalledWith("View deleted");
});

describe("graphs", () => {
  it("keep a gap for days that weren't saved", () => {
    const day = (day: string) => ({ day, rank: 1 });
    expect(withGaps([day("2026-12-30"), day("2027-01-02")])).toEqual([
      day("2026-12-30"),
      { day: "2026-12-31" },
      { day: "2027-01-01" },
      day("2027-01-02"),
    ]);
    // Every third day: only 1 January is missing.
    expect(
      withGaps([day("2026-12-26"), day("2026-12-29"), day("2027-01-04")], 3)
    ).toEqual([
      day("2026-12-26"),
      day("2026-12-29"),
      { day: "2027-01-01" },
      day("2027-01-04"),
    ]);
    expect(withGaps([])).toEqual([]);
  });

  it("show a day without neighbours as a dot", () => {
    const rows = [
      { a: 1, b: 1 },
      { a: null, b: 2 },
      { a: 3, b: 4 },
    ];
    const dots = (key: string) => rows.map((_, i) => isAlone(rows, i, key));
    expect(dots("a")).toEqual([true, false, true]);
    expect(dots("b")).toEqual([false, false, false]);
    expect(isAlone([{ a: 0 }], 0, "a")).toBe(true);
  });

  it("have a table that the keyboard can scroll", () => {
    render(
      <ChartPanel
        title="Scores"
        columns={["Score", "Players"]}
        rows={[["1", 2]]}
      >
        graph
      </ChartPanel>
    );
    fireEvent.click(screen.getByRole("button", { name: "Show table: Scores" }));
    expect(screen.getByRole("region", { name: "Scores" }).tabIndex).toBe(0);
    expect(
      screen.getByRole("button", { name: "Show graph: Scores" })
    ).toBeTruthy();
  });
});

describe("CSV export", () => {
  it("says so when it fails, and stays on the page", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({ error: "Export failed" }, { status: 500 })
      )
    );
    render(<ExportButton href="/api/admin/export?flagged=1" />);
    fireEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Export failed", undefined)
    );
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe(
      "/api/admin/export?flagged=1"
    );
  });

  it("saves the file under the server's name, once per click", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response("username\nann", {
            headers: {
              "Content-Disposition": 'attachment; filename="players-5000.csv"',
            },
          })
      )
    );
    const saved: string[] = [];
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(function (this: HTMLAnchorElement) {
        saved.push(`${this.download} ${this.href}`);
      });
    URL.createObjectURL = () => "blob:csv";
    URL.revokeObjectURL = () => {};
    render(<ExportButton href="/api/admin/export" />);
    const button = screen.getByRole<HTMLButtonElement>("button");
    fireEvent.click(button);
    expect(button.disabled).toBe(true);
    await waitFor(() => expect(button.disabled).toBe(false));
    expect(saved).toEqual(["players-5000.csv blob:csv"]);
    click.mockRestore();
  });
});

it("a new page of a table starts at its first row", () => {
  const { container, rerender } = render(<ScrollBox top="page 1">a</ScrollBox>);
  const box = container.querySelector(".adm-scroll")!;
  box.scrollTop = 400;
  rerender(<ScrollBox top="page 1">b</ScrollBox>);
  expect(box.scrollTop).toBe(400);
  rerender(<ScrollBox top="page 2">b</ScrollBox>);
  expect(box.scrollTop).toBe(0);
});
