import { afterEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { toast } from "sonner";
import RepoComparisonPage from "@/app/dashboard/repo-comparison/page";
import enMessages from "../../messages/en.json";

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));
vi.mock("recharts", () => {
  const noop = () => null;
  return {
    Bar: noop,
    BarChart: noop,
    XAxis: noop,
    YAxis: noop,
    Tooltip: noop,
    ResponsiveContainer: noop,
  };
});

const alpha = "owner/alpha";
const beta = "owner/beta";

function repoResponse(name: string, stars: number) {
  return Response.json({
    full_name: name,
    stargazers_count: stars,
    forks_count: 3,
    subscribers_count: 2,
    open_issues_count: 1,
  });
}

async function setup() {
  vi.mocked(toast.error).mockClear();
  const fetch = vi.fn<(input: RequestInfo | URL) => Promise<Response>>()
    .mockResolvedValueOnce(repoResponse(alpha, 10))
    .mockResolvedValueOnce(repoResponse(beta, 20));
  vi.stubGlobal("fetch", (input: RequestInfo | URL) =>
    String(input).includes("/search/issues")
      ? Promise.resolve(Response.json({ total_count: 1, incomplete_results: false }))
      : fetch(input)
  );
  render(
    <NextIntlClientProvider locale="en" messages={enMessages}>
      <RepoComparisonPage />
    </NextIntlClientProvider>
  );

  const input = screen.getByRole("textbox", { name: /repository identifier/i });
  const add = screen.getByRole("button", {
    name: /add repository to comparison/i,
  });
  for (const name of [alpha, beta]) {
    fireEvent.change(input, { target: { value: name } });
    await act(async () => {
      fireEvent.click(add);
    });
    expect(
      screen.getByRole("button", { name: `Remove ${name} from comparison` })
    ).toBeTruthy();
  }

  return {
    fetch,
    compare: () =>
      act(async () => {
        fireEvent.click(
          screen.getByRole("button", { name: /compare added repositories/i })
        );
      }),
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each(["HTTP error", "rejected fetch"])(
  "shows which repo failed while keeping successful rows after an %s",
  async (mode) => {
    const { fetch, compare } = await setup();
    fetch.mockResolvedValueOnce(repoResponse(alpha, 10));
    if (mode === "HTTP error")
      fetch.mockResolvedValueOnce(new Response(null, { status: 403 }));
    else fetch.mockRejectedValueOnce(new TypeError("network failure"));
    await compare();

    const notice = screen.getByRole("status");
    expect(notice.textContent).toContain("Could not load");
    expect(within(notice).getByText(beta)).toBeTruthy();
    expect(screen.getByText(/Stars: 10/)).toBeTruthy();
    expect(screen.queryByText(/Stars: 20/)).toBeNull();
    expect(toast.error).not.toHaveBeenCalled();

    fetch
      .mockResolvedValueOnce(repoResponse(alpha, 10))
      .mockResolvedValueOnce(repoResponse(beta, 20));
    await compare();
    expect(screen.getByText(/Stars: 20/)).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
  }
);

it("reports the general error when neither repo loads", async () => {
  const { fetch, compare } = await setup();
  fetch
    .mockResolvedValueOnce(new Response(null, { status: 403 }))
    .mockRejectedValueOnce(new TypeError("network failure"));
  await compare();
  expect(toast.error).toHaveBeenCalledWith(
    enMessages.repoComparison.errors.loadData
  );
  expect(
    screen.queryByRole("heading", { name: "Comparison Results" })
  ).toBeNull();
});

it("does not re-add a selected repository with different casing", async () => {
  const { fetch } = await setup();
  const input = screen.getByRole("textbox", { name: /repository identifier/i });
  const add = screen.getByRole("button", {
    name: /add repository to comparison/i,
  });
  fetch.mockResolvedValueOnce(repoResponse(alpha, 10));
  fireEvent.change(input, { target: { value: "OWNER/Alpha" } });
  await act(async () => {
    fireEvent.click(add);
  });
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(
    screen.getAllByRole("button", { name: `Remove ${alpha} from comparison` })
  ).toHaveLength(1);
});

it("keeps distinct repositories when lookups finish out of order", async () => {
  const { fetch } = await setup();
  const input = screen.getByRole("textbox", { name: /repository identifier/i });
  const add = screen.getByRole("button", {
    name: /add repository to comparison/i,
  });
  let finishFirst!: (response: Response) => void;
  fetch.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finishFirst = resolve;
      })
  );
  fetch.mockResolvedValueOnce(repoResponse("owner/delta", 30));
  fireEvent.change(input, { target: { value: "owner/gamma" } });
  fireEvent.click(add);
  fireEvent.change(input, { target: { value: "owner/delta" } });
  await act(async () => {
    fireEvent.click(add);
  });
  await act(async () => {
    finishFirst(repoResponse("owner/gamma", 40));
  });
  for (const name of ["owner/gamma", "owner/delta"]) {
    expect(
      screen.getByRole("button", { name: `Remove ${name} from comparison` })
    ).toBeTruthy();
  }
});
