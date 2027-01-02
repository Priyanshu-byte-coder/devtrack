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
import ExportButton from "@/components/admin/ExportButton";
import ModerateButton from "@/components/admin/ModerateButton";
import PlayerControls from "@/components/admin/PlayerControls";
import PlayerFilterState from "@/components/admin/PlayerFilterState";
import ScrollBox from "@/components/admin/ScrollBox";
import { parseFilters } from "@/lib/admin/filters";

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
    const params = new URL(href, "http://localhost").searchParams;
    return (
      <>
        <output>{href}</output>
        <PlayerFilterState filters={parseFilters(Object.fromEntries(params))}>
          <PlayerControls
            countries={[{ code: "IN", name: "India" }]}
            sources={["linkedin", "whatsapp"]}
          />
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

    fireEvent.change(screen.getByLabelText("Source"), {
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
        <ModerateButton action="hide" id="u1" login="octo-player" />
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
    expect(toast.error).toHaveBeenCalledWith("Nothing was changed.");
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
    expect(toast.error).toHaveBeenCalledWith("This player is already hidden.");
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
      expect(toast.error).toHaveBeenCalledWith("The export failed. Try again.")
    );
    expect(fetch).toHaveBeenCalledWith("/api/admin/export?flagged=1");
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
