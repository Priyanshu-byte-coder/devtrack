import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  within,
  screen,
  waitFor,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, expect, it, vi } from "vitest";
import { POST as exportResume } from "@/app/api/cv/export/route";
import CareerIntelligence from "@/components/career-intelligence/CareerIntelligence";
import type { ResumeContent } from "@/types/cv-types";
import messages from "../../messages/en.json";

vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/server-session", () => ({
  getServerSession: vi
    .fn()
    .mockResolvedValue({ githubId: "123", githubLogin: "dev" }),
}));

const editedResume: ResumeContent = {
  role: "Frontend Developer",
  professionalSummary: "Frontend developer with open-source experience.",
  bulletPoints: [
    {
      text: "Reviewed and documented the accessibility fixes.",
      repository: "dev/example",
      confidence: 100,
      technologies: ["React"],
    },
  ],
  projectDescriptions: [],
  skillSummary: "",
  skills: [],
  generatedAt: "2026-12-04T00:00:00.000Z",
};

function selectResume(input: HTMLInputElement, text: string) {
  const file = new File([text], "resume.json", { type: "application/json" });
  Object.defineProperty(file, "text", { value: async () => text });
  fireEvent.change(input, { target: { files: [file] } });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("reopens a JSON export and preserves the edited bullet when exported again", async () => {
  const download = await exportResume(
    new Request("http://localhost/api/cv/export", {
      method: "POST",
      body: JSON.stringify({ format: "json", content: editedResume }),
    })
  );
  expect(download.ok).toBe(true);
  const exportedJson = await download.text();

  const fetchMock = vi.fn(async (path: string, init?: RequestInit) => {
    if (path === "/api/cv/analyze") return new Response(null, { status: 404 });
    if (path === "/api/cv/export") {
      return exportResume(new Request("http://localhost" + path, init));
    }
    throw new Error("Unexpected request to " + path);
  });
  vi.stubGlobal("fetch", fetchMock);
  const createObjectURL = vi.fn((_blob: Blob) => "blob:resume");
  vi.stubGlobal(
    "URL",
    Object.assign(class extends URL {}, {
      createObjectURL,
      revokeObjectURL: vi.fn(),
    })
  );
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

  const { container } = render(
    <NextIntlClientProvider locale="en" timeZone="UTC" messages={messages}>
      <CareerIntelligence />
    </NextIntlClientProvider>
  );

  const open = screen.getByRole("button", { name: "Open saved résumé" });
  await waitFor(() => expect(open).toBeEnabled());
  const input =
    container.querySelector<HTMLInputElement>('input[type="file"]')!;
  const openPicker = vi.spyOn(input, "click");
  fireEvent.click(open);
  expect(openPicker).toHaveBeenCalledOnce();
  selectResume(input, exportedJson);
  expect(
    await screen.findByText(editedResume.professionalSummary, { exact: false })
  ).toBeVisible();

  selectResume(
    input,
    JSON.stringify({ ...editedResume, bulletPoints: [null] })
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Choose a valid résumé JSON file exported from DevTrack."
  );
  expect(
    screen.getByText(editedResume.professionalSummary, { exact: false })
  ).toBeVisible();

  const replacement = {
    ...editedResume,
    professionalSummary: "Replacement draft.",
  };
  selectResume(input, JSON.stringify(replacement));
  const replaceDialog = await screen.findByRole("dialog");
  fireEvent.click(
    within(replaceDialog).getByRole("button", { name: "Cancel" })
  );
  fireEvent.click(screen.getByRole("button", { name: "JSON" }));
  await waitFor(() => expect(createObjectURL).toHaveBeenCalledOnce());
  expect(fetchMock.mock.calls.map(([path]) => path)).toEqual([
    "/api/cv/analyze",
    "/api/cv/export",
  ]);
  expect(await createObjectURL.mock.calls[0][0].text()).toBe(exportedJson);
});
