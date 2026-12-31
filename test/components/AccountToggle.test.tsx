import "@testing-library/jest-dom/vitest";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { useSession } from "next-auth/react";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  vi,
} from "vitest";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import en from "../../messages/en.json";
import AccountToggle from "../../src/components/AccountToggle";
import { useAccount } from "../../src/components/AccountContext";

vi.mock("next-auth/react", () => ({
  useSession: vi.fn(),
}));

vi.mock("@/components/AccountContext", () => ({
  useAccount: vi.fn(),
}));

/** The page around the component gives it its messages. */
const wrapper = ({ children }: { children: ReactNode }) => (
  <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
    {children}
  </NextIntlClientProvider>
);

const GROUP_NAME = "Select GitHub account or organization";

const ACCOUNTS_BODY = {
  accounts: [{ githubId: "2002", githubLogin: "octocat-work" }],
};

const ORGS_BODY = {
  accounts: [
    { githubId: "1001", orgs: [{ login: "acme" }] },
    { githubId: "2002", orgs: [{ login: "widgets-inc" }] },
  ],
  config: {},
};

type Deferred = {
  promise: Promise<Response>;
  resolve: (res: Response) => void;
  reject: (err: unknown) => void;
};

function deferred(): Deferred {
  let resolve!: (res: Response) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<Response>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

type RouteResult = Response | Promise<Response> | (() => Promise<Response>);

let fetchMock: ReturnType<typeof vi.fn>;
let setSelectedAccount: Mock<(account: string | null) => void>;

function routeFetch(routes: { accounts: RouteResult; orgs: RouteResult }) {
  fetchMock.mockImplementation((input: RequestInfo | URL) => {
    const url = String(input);
    const route =
      url === "/api/accounts"
        ? routes.accounts
        : url === "/api/user/orgs"
          ? routes.orgs
          : undefined;
    if (route === undefined) {
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    }
    if (typeof route === "function") return route();
    return Promise.resolve(route);
  });
}

function mockSession(githubLogin: string | null) {
  vi.mocked(useSession).mockReturnValue(
    (githubLogin
      ? {
          data: { githubLogin, expires: "2099-01-01T00:00:00.000Z" },
          status: "authenticated",
          update: vi.fn(),
        }
      : {
          data: null,
          status: "unauthenticated",
          update: vi.fn(),
        }) as unknown as ReturnType<typeof useSession>
  );
}

function mockSelectedAccount(selectedAccount: string | null) {
  vi.mocked(useAccount).mockReturnValue({
    selectedAccount,
    setSelectedAccount,
  });
}

/** Lets pending fetch promises and the resulting state updates settle. */
async function flushRequests() {
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe("AccountToggle", () => {
  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    setSelectedAccount = vi.fn();
    mockSession("octocat");
    mockSelectedAccount(null);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe("loading", () => {
    it("renders no selector while both requests are pending", async () => {
      const accounts = deferred();
      const orgs = deferred();
      routeFetch({ accounts: accounts.promise, orgs: orgs.promise });

      render(<AccountToggle />, { wrapper });

      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
      expect(fetchMock).toHaveBeenCalledWith("/api/accounts");
      expect(fetchMock).toHaveBeenCalledWith("/api/user/orgs");
      expect(
        screen.queryByRole("group", { name: GROUP_NAME })
      ).not.toBeInTheDocument();
      expect(screen.queryByRole("button")).not.toBeInTheDocument();
    });

    it("adds options progressively as each request resolves", async () => {
      const accounts = deferred();
      const orgs = deferred();
      routeFetch({ accounts: accounts.promise, orgs: orgs.promise });

      render(<AccountToggle />, { wrapper });
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

      await act(async () => {
        orgs.resolve(json(ORGS_BODY));
      });

      const group = await screen.findByRole("group", { name: GROUP_NAME });
      expect(
        within(group).getByRole("button", { name: "octocat" })
      ).toBeInTheDocument();
      expect(
        within(group).getByRole("button", { name: "acme" })
      ).toBeInTheDocument();
      expect(
        within(group).queryByRole("button", { name: "octocat-work" })
      ).not.toBeInTheDocument();
      expect(
        within(group).queryByRole("button", { name: "Combined" })
      ).not.toBeInTheDocument();

      await act(async () => {
        accounts.resolve(json(ACCOUNTS_BODY));
      });

      expect(
        await within(group).findByRole("button", { name: "octocat-work" })
      ).toBeInTheDocument();
      expect(
        within(group).getByRole("button", { name: "Combined" })
      ).toBeInTheDocument();
    });
  });

  describe("rendered content", () => {
    it("lists the primary, linked, combined and organization options in order", async () => {
      routeFetch({ accounts: json(ACCOUNTS_BODY), orgs: json(ORGS_BODY) });

      render(<AccountToggle />, { wrapper });

      const group = await screen.findByRole("group", { name: GROUP_NAME });
      await within(group).findByRole("button", { name: "octocat-work" });
      await within(group).findByRole("button", { name: "acme" });

      const names = within(group)
        .getAllByRole("button")
        .map((button) => button.textContent);
      expect(names).toEqual([
        "octocat",
        "octocat-work",
        "Combined",
        "acme",
        "widgets-inc",
      ]);
    });

    it("marks only the selected option as pressed", async () => {
      routeFetch({ accounts: json(ACCOUNTS_BODY), orgs: json(ORGS_BODY) });
      mockSelectedAccount("org:1001:acme");

      render(<AccountToggle />, { wrapper });

      const group = await screen.findByRole("group", { name: GROUP_NAME });
      const acme = await within(group).findByRole("button", { name: "acme" });
      await within(group).findByRole("button", { name: "octocat-work" });

      expect(acme).toHaveAttribute("aria-pressed", "true");
      for (const name of [
        "octocat",
        "octocat-work",
        "Combined",
        "widgets-inc",
      ]) {
        expect(within(group).getByRole("button", { name })).toHaveAttribute(
          "aria-pressed",
          "false"
        );
      }
    });

    it("presses the primary account when no account is selected", async () => {
      routeFetch({ accounts: json(ACCOUNTS_BODY), orgs: json(ORGS_BODY) });

      render(<AccountToggle />, { wrapper });

      const primary = await screen.findByRole("button", {
        name: "octocat",
        pressed: true,
      });
      expect(primary).toBeInTheDocument();
      await screen.findByRole("button", { name: "octocat-work" });
      expect(screen.getAllByRole("button", { pressed: true })).toEqual([
        primary,
      ]);
    });

    it("moves the pressed state when the selected account changes", async () => {
      routeFetch({ accounts: json(ACCOUNTS_BODY), orgs: json(ORGS_BODY) });

      const { rerender } = render(<AccountToggle />, { wrapper });
      await screen.findByRole("button", { name: "octocat-work" });
      await screen.findByRole("button", { name: "acme" });

      mockSelectedAccount("combined");
      rerender(<AccountToggle />);

      expect(screen.getByRole("button", { name: "Combined" })).toHaveAttribute(
        "aria-pressed",
        "true"
      );
      expect(screen.getByRole("button", { name: "octocat" })).toHaveAttribute(
        "aria-pressed",
        "false"
      );
    });
  });

  describe("selection", () => {
    it.each([
      ["octocat", null],
      ["octocat-work", "2002"],
      ["Combined", "combined"],
      ["acme", "org:1001:acme"],
      ["widgets-inc", "org:2002:widgets-inc"],
    ])("clicking %s selects %j", async (name, expected) => {
      routeFetch({ accounts: json(ACCOUNTS_BODY), orgs: json(ORGS_BODY) });

      render(<AccountToggle />, { wrapper });
      await screen.findByRole("button", { name: "octocat-work" });
      await screen.findByRole("button", { name: "acme" });

      fireEvent.click(screen.getByRole("button", { name }));

      expect(setSelectedAccount).toHaveBeenCalledTimes(1);
      expect(setSelectedAccount).toHaveBeenCalledWith(expected);
    });
  });

  describe("errors", () => {
    it("still renders organizations when /api/accounts responds with an error", async () => {
      routeFetch({
        accounts: json({ error: "Internal Server Error" }, 500),
        orgs: json(ORGS_BODY),
      });

      render(<AccountToggle />, { wrapper });

      const group = await screen.findByRole("group", { name: GROUP_NAME });
      expect(
        await within(group).findByRole("button", { name: "acme" })
      ).toBeInTheDocument();
      await flushRequests();
      expect(
        within(group)
          .getAllByRole("button")
          .map((b) => b.textContent)
      ).toEqual(["octocat", "acme", "widgets-inc"]);
    });

    it("still renders organizations when /api/accounts rejects", async () => {
      routeFetch({
        accounts: () => Promise.reject(new TypeError("Failed to fetch")),
        orgs: json(ORGS_BODY),
      });

      render(<AccountToggle />, { wrapper });

      expect(
        await screen.findByRole("button", { name: "acme" })
      ).toBeInTheDocument();
      await flushRequests();
      expect(
        screen.queryByRole("button", { name: "Combined" })
      ).not.toBeInTheDocument();
    });

    it("still renders linked accounts when /api/user/orgs responds with an error", async () => {
      routeFetch({
        accounts: json(ACCOUNTS_BODY),
        orgs: json({ error: "Forbidden" }, 403),
      });

      render(<AccountToggle />, { wrapper });

      const group = await screen.findByRole("group", { name: GROUP_NAME });
      expect(
        await within(group).findByRole("button", { name: "octocat-work" })
      ).toBeInTheDocument();
      await flushRequests();
      expect(
        within(group)
          .getAllByRole("button")
          .map((b) => b.textContent)
      ).toEqual(["octocat", "octocat-work", "Combined"]);
    });

    it("still renders linked accounts when /api/user/orgs rejects", async () => {
      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
      routeFetch({
        accounts: json(ACCOUNTS_BODY),
        orgs: () => Promise.reject(new TypeError("Failed to fetch")),
      });

      render(<AccountToggle />, { wrapper });

      expect(
        await screen.findByRole("button", { name: "octocat-work" })
      ).toBeInTheDocument();
      await waitFor(() =>
        expect(consoleError).toHaveBeenCalledWith(
          "Failed to load organizations in AccountToggle:",
          expect.any(TypeError)
        )
      );
      expect(
        screen.queryByRole("button", { name: "acme" })
      ).not.toBeInTheDocument();
    });

    it("renders nothing when both requests fail", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      routeFetch({
        accounts: json({}, 500),
        orgs: () => Promise.reject(new TypeError("Failed to fetch")),
      });

      const { container } = render(<AccountToggle />, { wrapper });
      await flushRequests();

      expect(
        screen.queryByRole("group", { name: GROUP_NAME })
      ).not.toBeInTheDocument();
      expect(container).toBeEmptyDOMElement();
    });
  });

  describe("empty states", () => {
    it("stays hidden when there are no linked accounts or organizations", async () => {
      routeFetch({
        accounts: json({ accounts: [] }),
        orgs: json({ accounts: [], config: {} }),
      });

      const { container } = render(<AccountToggle />, { wrapper });
      await flushRequests();

      expect(
        screen.queryByRole("group", { name: GROUP_NAME })
      ).not.toBeInTheDocument();
      expect(container).toBeEmptyDOMElement();
    });

    it("stays hidden when the responses omit the accounts field", async () => {
      routeFetch({ accounts: json({}), orgs: json({}) });

      const { container } = render(<AccountToggle />, { wrapper });
      await flushRequests();

      expect(container).toBeEmptyDOMElement();
    });

    it("stays hidden when every organization is disabled and nothing is linked", async () => {
      routeFetch({
        accounts: json({ accounts: [] }),
        orgs: json({
          ...ORGS_BODY,
          config: { acme: false, "widgets-inc": false },
        }),
      });

      const { container } = render(<AccountToggle />, { wrapper });
      await flushRequests();

      expect(container).toBeEmptyDOMElement();
    });

    it("renders nothing and makes no requests without an authenticated session", async () => {
      mockSession(null);
      routeFetch({ accounts: json(ACCOUNTS_BODY), orgs: json(ORGS_BODY) });

      const { container } = render(<AccountToggle />, { wrapper });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      expect(fetchMock).not.toHaveBeenCalled();
      expect(
        screen.queryByRole("group", { name: GROUP_NAME })
      ).not.toBeInTheDocument();
      expect(container).toBeEmptyDOMElement();
    });
  });

  describe("organization filtering", () => {
    it("excludes organizations disabled in the API config", async () => {
      routeFetch({
        accounts: json({ accounts: [] }),
        orgs: json({
          ...ORGS_BODY,
          config: { acme: false, "widgets-inc": true },
        }),
      });

      render(<AccountToggle />, { wrapper });

      const group = await screen.findByRole("group", { name: GROUP_NAME });
      expect(
        within(group).getByRole("button", { name: "widgets-inc" })
      ).toBeInTheDocument();
      expect(
        within(group).queryByRole("button", { name: "acme" })
      ).not.toBeInTheDocument();
      expect(
        within(group).queryByRole("button", { name: "Combined" })
      ).not.toBeInTheDocument();
    });
  });
});
