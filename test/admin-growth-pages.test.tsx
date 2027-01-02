import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminLink, Growth } from "@/lib/admin/types";

const mocks = vi.hoisted(() => ({
  refresh: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  growth: vi.fn(),
  links: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mocks.refresh }),
}));
vi.mock("sonner", () => ({
  toast: { success: mocks.success, error: mocks.error },
}));
vi.mock("@/lib/admin/require-admin", () => ({
  requireAdminPage: async () => ({ githubId: "7", login: "Boss" }),
}));
vi.mock("@/lib/admin/data", () => ({
  getGrowth: mocks.growth,
  listLinks: mocks.links,
}));

import GrowthPage from "@/app/admin/growth/page";
import LinksPage from "@/app/admin/links/page";
import { share } from "@/lib/admin/share";

const fetchMock = vi.fn();
const writeText = vi.fn();

const LINK: AdminLink = {
  code: "woc-group",
  name: "Winter of Code",
  destination: "/wrapped",
  source: "whatsapp",
  medium: "community",
  campaign: "woc",
  note: null,
  created_by_login: "boss",
  created_at: "2027-01-02T05:11:26Z",
  archived_at: null,
  clicks: 1234,
  clicks_7d: 12,
  last_click_on: null,
  signups: 11,
  could_return: 8,
  came_back: 3,
};

const EMPTY: Growth = {
  days: 30,
  signups: 0,
  known_source: 0,
  tracking_since: null,
  sources: [],
  members: [],
  weeks: [],
  active: [],
  active_since: null,
  digest: {
    reachable: 0,
    no_email: 0,
    off: 0,
    got_one_7d: 0,
    overdue: 0,
    last_sent_at: null,
  },
  deleted_in_period: 0,
  left_board_total: 0,
  countries: [],
  features: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXTAUTH_URL", "https://devtrack.live");
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
  writeText.mockResolvedValue(undefined);
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("shares", () => {
  it.each([
    [3, 11, "3 of 11"],
    [19, 19, "19 of 19"],
    [5, 20, "5 of 20 (25%)"],
    [0, 0, "–"],
    [null, 50, "–"],
  ])("%s of %s is %s", (part, whole, text) => {
    expect(share(part, whole)).toBe(text);
  });
});

describe("/admin/growth", () => {
  const open = async (growth: Partial<Growth>, days?: string) => {
    mocks.growth.mockResolvedValue({ ...EMPTY, ...growth });
    render(await GrowthPage({ searchParams: Promise.resolve({ days }) }));
  };

  it.each([
    [undefined, 30],
    ["7", 7],
    ["90", 90],
    ["5000", 30],
  ])("reads the period %s from the address", async (given, days) => {
    await open({}, given);
    expect(mocks.growth).toHaveBeenCalledWith(days);
    expect(screen.getByRole("link", { current: "page" }).textContent).toBe(
      `${days} days`
    );
  });

  it("is honest before anything was recorded", async () => {
    await open({});
    expect(screen.getAllByText(/after the deploy\.$/)).toHaveLength(3);
  });

  it("says when the first full week of visits is ready", async () => {
    await open({ active_since: "2027-01-02" });
    expect(screen.getByText(/Counting since 2 Jan 2027/).textContent).toContain(
      "ready on 8 Jan 2027"
    );
  });

  it("has the weekly numbers as a table too", async () => {
    await open({
      active: [
        { day: "2027-01-01", active_7d: 40 },
        { day: "2027-01-02", active_7d: 52 },
      ],
    });
    fireEvent.click(
      screen.getByRole("button", {
        name: "Show Weekly active people as a table",
      })
    );
    const row = screen.getByRole("row", { name: /2 Jan 2027/ });
    expect(row.textContent).toContain("52");
  });

  it("shows sources, with unknown as its own row", async () => {
    await open({
      signups: 15,
      known_source: 11,
      tracking_since: "2027-01-02T00:00:00Z",
      sources: [
        {
          source: "whatsapp",
          campaign: "<b>woc</b>",
          signups: 11,
          set_goal: 4,
          could_return: 8,
          came_back: 3,
        },
        {
          source: null,
          campaign: null,
          signups: 4,
          set_goal: 0,
          could_return: 0,
          came_back: 0,
        },
      ],
    });
    const cells = (name: RegExp) =>
      within(screen.getByRole("row", { name }))
        .getAllByRole("cell")
        .map((cell) => cell.textContent);
    expect(cells(/whatsapp/)).toEqual([
      "<b>woc</b>",
      "11",
      "4 of 11",
      "3 of 8",
    ]);
    expect(cells(/Unknown/)).toEqual(["–", "4", "0 of 4", "–"]);
    expect(
      screen.getByText(/11 of 15 sign-ups in the last 30 days/)
    ).toBeTruthy();
  });

  it("shows a dash for weeks that can't be measured yet", async () => {
    await open({
      weeks: [
        {
          week: "2026-12-28",
          joined: 40,
          toured: 30,
          goal_7d: 10,
          left_board: 2,
          back_week_2: null,
        },
      ],
    });
    const row = screen.getByRole("row", { name: /28 Dec 2026/ });
    expect(
      within(row)
        .getAllByRole("cell")
        .map((cell) => cell.textContent)
    ).toEqual(["40", "30 of 40 (75%)", "10 of 40 (25%)", "–", "2 of 40 (5%)"]);
  });
});

describe("/admin/links", () => {
  const open = async (links: AdminLink[] = []) => {
    mocks.links.mockResolvedValue(links);
    return render(await LinksPage());
  };
  const openForm = async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "New link" }));
    return within(screen.getByRole("dialog", { name: "New link" }));
  };
  type Form = Awaited<ReturnType<typeof openForm>>;
  const type = (form: Form, label: string, value: string) =>
    fireEvent.change(form.getByLabelText(label), { target: { value } });
  const valueOf = (form: Form, label: string) =>
    form.getByLabelText<HTMLInputElement>(label).value;
  const fill = (form: Form) => {
    type(form, "Name", "Diwali Café launch!");
    type(form, "Destination", "/wrapped?year=2026");
    fireEvent.click(form.getByRole("button", { name: "WhatsApp" }));
    type(form, "Campaign", "diwali");
  };
  const submit = (form: Form) =>
    fireEvent.click(form.getByRole("button", { name: "Create link" }));

  it("lists links with their results, and never as a /go/ anchor", async () => {
    const { container } = await open([
      LINK,
      {
        ...LINK,
        code: "old-post",
        name: "Old post",
        archived_at: "2027-01-02T00:00:00Z",
      },
    ]);
    const row = within(
      within(screen.getByRole("table", { name: "Links in use" })).getByRole(
        "row",
        { name: /Winter of Code/ }
      )
    );
    expect(row.getByText("devtrack.live/go/woc-group")).toBeTruthy();
    expect(row.getByText("1,234")).toBeTruthy();
    expect(row.getByText("3 of 8")).toBeTruthy();
    expect(
      within(screen.getByRole("table", { name: "Archived links" })).getByRole(
        "button",
        { name: "Restore: Old post" }
      )
    ).toBeTruthy();
    expect(container.querySelector('a[href*="/go/"]')).toBeNull();
  });

  it("copies the short link and the full link", async () => {
    await open([LINK]);
    const press = (name: string) =>
      fireEvent.click(screen.getByRole("button", { name }));
    press("Copy short link: Winter of Code");
    press("Copy full link: Winter of Code");
    await waitFor(() => expect(screen.getAllByText("Copied")).toHaveLength(4));
    expect(writeText.mock.calls).toEqual([
      ["https://devtrack.live/go/woc-group"],
      [
        "https://devtrack.live/wrapped?utm_source=whatsapp&utm_medium=community&utm_campaign=woc&utm_content=woc-group",
      ],
    ]);
  });

  it("shows the link when it can't be copied", async () => {
    writeText.mockRejectedValue(new Error("denied"));
    await open([LINK]);
    fireEvent.click(screen.getByRole("button", { name: /^Copy short link/ }));
    await waitFor(() =>
      expect(mocks.error.mock.calls[0]?.[0]).toContain("/go/woc-group")
    );
  });

  it("fills in the tags and the code, and previews both links", async () => {
    const form = await openForm();
    fill(form);
    expect(valueOf(form, "Source")).toBe("whatsapp");
    expect(valueOf(form, "Medium")).toBe("community");
    expect(valueOf(form, "Short code")).toBe("diwali-cafe-launch");
    expect(
      form.getByText("https://devtrack.live/go/diwali-cafe-launch")
    ).toBeTruthy();
    expect(
      form.getByText(
        "https://devtrack.live/wrapped?year=2026&utm_source=whatsapp&utm_medium=community&utm_campaign=diwali&utm_content=diwali-cafe-launch"
      )
    ).toBeTruthy();
  });

  it("starts an unlisted place from empty tags", async () => {
    const form = await openForm();
    const pressed = () =>
      form
        .queryAllByRole("button", { pressed: true })
        .map((button) => button.textContent);
    expect(pressed()).toEqual([]);
    fireEvent.click(form.getByRole("button", { name: "Email" }));
    expect(pressed()).toEqual(["Email"]);
    fireEvent.click(form.getByRole("button", { name: "Other" }));
    expect(valueOf(form, "Source")).toBe("");
    expect(valueOf(form, "Medium")).toBe("");
    expect(document.activeElement).toBe(form.getByLabelText("Source"));
    type(form, "Source", "telegram");
    expect(pressed()).toEqual(["Other"]);
  });

  it("keeps a code typed by hand when the name changes", async () => {
    const form = await openForm();
    type(form, "Short code", "mine");
    type(form, "Name", "Something else");
    expect(valueOf(form, "Short code")).toBe("mine");
  });

  it("marks what is missing and sends nothing", async () => {
    const form = await openForm();
    expect(form.getByLabelText("Name").getAttribute("aria-invalid")).toBeNull();
    submit(form);
    const name = form.getByLabelText("Name");
    expect(name.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(name);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("creates the link, closes and empties the form", async () => {
    fetchMock.mockResolvedValue(Response.json({}, { status: 201 }));
    const form = await openForm();
    fill(form);
    submit(form);
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/admin/links");
    expect(JSON.parse(init.body)).toEqual({
      name: "Diwali Café launch!",
      destination: "/wrapped?year=2026",
      source: "whatsapp",
      medium: "community",
      campaign: "diwali",
      code: "diwali-cafe-launch",
      note: null,
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "New link" }));
    expect(valueOf(form, "Name")).toBe("");
  });

  it("keeps the form open when the code is taken", async () => {
    fetchMock.mockResolvedValue(
      Response.json(
        {
          error: "This short code is already used.",
          errors: { code: "Taken" },
        },
        { status: 409 }
      )
    );
    const form = await openForm();
    fill(form);
    submit(form);
    await form.findByText("Taken");
    const code = form.getByLabelText("Short code");
    expect(document.activeElement).toBe(code);
    expect(valueOf(form, "Name")).toBe("Diwali Café launch!");
    expect(mocks.refresh).not.toHaveBeenCalled();
    type(form, "Short code", "another");
    expect(form.queryByText("Taken")).toBeNull();
  });

  it("offers a new sign-in when the old one has expired", async () => {
    window.history.replaceState(null, "", "/admin/links");
    fetchMock.mockResolvedValue(
      Response.json(
        { error: "Sign in again", code: "sign_in_again" },
        { status: 401 }
      )
    );
    const form = await openForm();
    fill(form);
    submit(form);
    expect(
      (await form.findByRole("link", { name: /^Sign in again/ })).getAttribute(
        "href"
      )
    ).toBe("/auth/signin?callbackUrl=%2Fadmin%2Flinks");
  });

  it("archives a link and keeps the keyboard's place", async () => {
    fetchMock.mockResolvedValue(Response.json({}));
    await open([LINK]);
    fireEvent.click(
      screen.getByRole("button", { name: "Archive: Winter of Code" })
    );
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));
    expect(fetchMock.mock.calls[0][0]).toBe(
      "/api/admin/links/woc-group/archive"
    );
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "New link" })
    );
  });

  it("makes personal links for the admin or anyone typed", async () => {
    await open();
    expect(screen.getByText("https://devtrack.live/?ref=boss")).toBeTruthy();
    const field = screen.getByLabelText("GitHub username");
    fireEvent.change(field, { target: { value: "@Octocat" } });
    expect(screen.getByText("https://devtrack.live/u/octocat")).toBeTruthy();
    fireEvent.change(field, { target: { value: "not a name" } });
    expect(screen.queryByText(/\/u\//)).toBeNull();
  });
});
