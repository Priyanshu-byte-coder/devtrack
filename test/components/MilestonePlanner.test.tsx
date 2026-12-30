import React from "react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../messages/en.json";
import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import MilestonePlanner from "../../src/components/MilestonePlanner";

function renderPlanner() {
  return render(
    <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
      <MilestonePlanner />
    </NextIntlClientProvider>
  );
}

function reply(status: number, body: unknown) {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    })
  );
}

const mockMilestones = [
  {
    id: "m-1",
    title: "Reach 500 commits",
    description: "Consistent coding every weekday",
    target_value: 500,
    current_value: 250,
    unit: "Commits",
    target_date: "2026-12-31",
    created_at: "2026-01-01T00:00:00Z",
    category: "commits" as const,
    auto_sync: false,
    last_synced_at: null,
  },
  {
    id: "m-2",
    title: "Ship 5 Projects",
    description: "Launch 5 side projects",
    target_value: 5,
    current_value: 5,
    unit: "Projects",
    target_date: "2026-06-30",
    created_at: "2026-01-01T00:00:00Z",
    category: "projects" as const,
    auto_sync: false,
    last_synced_at: null,
  },
];

describe("MilestonePlanner Component", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  describe("Loading State", () => {
    it("displays loading indicator while fetch is pending and clears it upon completion", async () => {
      let resolvePromise!: (val: Response) => void;
      const pendingPromise = new Promise<Response>((resolve) => {
        resolvePromise = resolve;
      });

      fetchMock.mockReturnValue(pendingPromise);

      renderPlanner();

      expect(screen.getByText("Loading milestones…")).toBeInTheDocument();
      expect(screen.queryByText("Reach 500 commits")).not.toBeInTheDocument();

      resolvePromise(
        new Response(JSON.stringify({ milestones: mockMilestones }), {
          status: 200,
          headers: { "content-type": "application/json" },
        })
      );

      await waitFor(() => {
        expect(
          screen.queryByText("Loading milestones…")
        ).not.toBeInTheDocument();
      });

      expect(screen.getByText("Reach 500 commits")).toBeInTheDocument();
    });

    it("clears loading indicator even if initial request fails", async () => {
      fetchMock.mockRejectedValue(new Error("Network error"));

      renderPlanner();

      expect(screen.getByText("Loading milestones…")).toBeInTheDocument();

      await waitFor(() => {
        expect(
          screen.queryByText("Loading milestones…")
        ).not.toBeInTheDocument();
      });

      expect(
        screen.getByText(
          "No milestones yet. Set a big target and track the climb."
        )
      ).toBeInTheDocument();
    });
  });

  describe("Empty State", () => {
    it("renders empty state message when no milestones exist", async () => {
      fetchMock.mockReturnValue(reply(200, { milestones: [] }));

      renderPlanner();

      await waitFor(() => {
        expect(
          screen.queryByText("Loading milestones…")
        ).not.toBeInTheDocument();
      });

      expect(
        screen.getByText(
          "No milestones yet. Set a big target and track the climb."
        )
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: /add milestone/i })
      ).toBeInTheDocument();
    });
  });

  describe("Main Content Rendering", () => {
    it("renders milestone details, summary chips, and counts", async () => {
      fetchMock.mockReturnValue(reply(200, { milestones: mockMilestones }));

      renderPlanner();

      await waitFor(() => {
        expect(
          screen.queryByText("Loading milestones…")
        ).not.toBeInTheDocument();
      });

      // Heading and badge count
      expect(screen.getByText("Milestone Planner")).toBeInTheDocument();
      expect(screen.getByText("2")).toBeInTheDocument();

      // Milestone 1 (in-progress)
      expect(screen.getByText("Reach 500 commits")).toBeInTheDocument();
      expect(screen.getByText(/250\/500 Commits/)).toBeInTheDocument();
      expect(screen.getByText("50% complete")).toBeInTheDocument();

      // Milestone 2 (completed)
      expect(screen.getByText("Ship 5 Projects")).toBeInTheDocument();
      expect(screen.getByText(/5\/5 Projects/)).toBeInTheDocument();
      expect(screen.getByText("100% complete")).toBeInTheDocument();
      expect(screen.getAllByText("Completed").length).toBeGreaterThanOrEqual(1);
    });

    it("expands and collapses milestone details", async () => {
      fetchMock.mockReturnValue(reply(200, { milestones: mockMilestones }));

      renderPlanner();

      await waitFor(() => {
        expect(screen.getByText("Reach 500 commits")).toBeInTheDocument();
      });

      expect(
        screen.queryByText("Consistent coding every weekday")
      ).not.toBeInTheDocument();

      const expandBtn = screen.getByRole("button", {
        name: "Show details for Reach 500 commits",
      });
      fireEvent.click(expandBtn);

      expect(
        screen.getByText("Consistent coding every weekday")
      ).toBeInTheDocument();
      expect(expandBtn).toHaveAttribute(
        "aria-label",
        "Hide details for Reach 500 commits"
      );

      fireEvent.click(expandBtn);
      expect(
        screen.queryByText("Consistent coding every weekday")
      ).not.toBeInTheDocument();
    });

    it("shows completed milestone note when expanding a completed milestone", async () => {
      fetchMock.mockReturnValue(reply(200, { milestones: mockMilestones }));

      renderPlanner();

      await waitFor(() => {
        expect(screen.getByText("Ship 5 Projects")).toBeInTheDocument();
      });

      const expandBtn = screen.getByRole("button", {
        name: "Show details for Ship 5 Projects",
      });
      fireEvent.click(expandBtn);

      expect(screen.getByText("Launch 5 side projects")).toBeInTheDocument();
      expect(screen.getByText("★ Milestone achieved")).toBeInTheDocument();
    });
  });

  describe("Form Creation and Validation", () => {
    it("toggles the creation form open and closed via Cancel", async () => {
      fetchMock.mockReturnValue(reply(200, { milestones: [] }));

      renderPlanner();

      await waitFor(() => {
        expect(
          screen.queryByText("Loading milestones…")
        ).not.toBeInTheDocument();
      });

      const addBtn = screen.getByRole("button", { name: /add milestone/i });
      fireEvent.click(addBtn);

      expect(screen.getByLabelText(/title \*/i)).toBeInTheDocument();
      expect(screen.getByLabelText(/target date \*/i)).toBeInTheDocument();
      expect(screen.getByLabelText(/target value \*/i)).toBeInTheDocument();

      const cancelBtn = screen.getByRole("button", { name: "Cancel" });
      fireEvent.click(cancelBtn);

      expect(screen.queryByLabelText(/title \*/i)).not.toBeInTheDocument();
    });

    it("shows auto-sync toggle for commits/streak/projects and hides and resets it for custom", async () => {
      fetchMock.mockReturnValueOnce(reply(200, { milestones: [] }));
      renderPlanner();
      await waitFor(() => {
        expect(
          screen.queryByText("Loading milestones…")
        ).not.toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole("button", { name: /add milestone/i }));
      expect(
        screen.queryByLabelText(/auto-sync from github/i)
      ).not.toBeInTheDocument();

      fireEvent.change(screen.getByLabelText(/category/i), {
        target: { value: "commits" },
      });
      const toggle = screen.getByLabelText(/auto-sync from github/i);
      expect(toggle).not.toBeChecked();
      expect(
        screen.getByText(
          "⚡ Updates from your GitHub activity when you press Sync."
        )
      ).toBeInTheDocument();
      fireEvent.click(toggle);
      expect(toggle).toBeChecked();

      fireEvent.change(screen.getByLabelText(/category/i), {
        target: { value: "custom" },
      });
      expect(
        screen.queryByLabelText(/auto-sync from github/i)
      ).not.toBeInTheDocument();

      fireEvent.change(screen.getByLabelText(/category/i), {
        target: { value: "projects" },
      });
      expect(screen.getByLabelText(/auto-sync from github/i)).not.toBeChecked();
    });

    it("successfully creates a new milestone", async () => {
      fetchMock.mockReturnValueOnce(reply(200, { milestones: [] }));

      renderPlanner();

      await waitFor(() => {
        expect(
          screen.queryByText("Loading milestones…")
        ).not.toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole("button", { name: /add milestone/i }));

      const newMilestone = {
        id: "m-new",
        title: "100 Active Days",
        description: "",
        target_value: 100,
        current_value: 10,
        unit: "Streak Days",
        target_date: "2026-12-31",
        created_at: new Date().toISOString(),
        category: "streak" as const,
        auto_sync: true,
        last_synced_at: null,
      };

      fetchMock.mockReturnValueOnce(reply(201, { milestone: newMilestone }));

      fireEvent.change(screen.getByLabelText(/title \*/i), {
        target: { value: "100 Active Days" },
      });
      fireEvent.change(screen.getByLabelText(/category/i), {
        target: { value: "streak" },
      });
      fireEvent.change(screen.getByLabelText(/target date \*/i), {
        target: { value: "2026-12-31" },
      });
      fireEvent.change(screen.getByLabelText(/target value \*/i), {
        target: { value: "100" },
      });
      fireEvent.change(screen.getByLabelText(/current value/i), {
        target: { value: "10" },
      });
      fireEvent.click(screen.getByLabelText(/auto-sync from github/i));

      const submitBtn = screen.getAllByRole("button", {
        name: /add milestone/i,
      })[1];
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(screen.getByText("100 Active Days")).toBeInTheDocument();
      });

      expect(fetchMock).toHaveBeenCalledWith(
        "/api/milestones",
        expect.objectContaining({
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: "100 Active Days",
            description: "",
            targetValue: 100,
            currentValue: 10,
            unit: "Streak Days",
            targetDate: "2026-12-31",
            category: "streak",
            autoSync: true,
          }),
        })
      );
    });

    it("displays error message when creation fails with an API error response", async () => {
      fetchMock.mockReturnValueOnce(reply(200, { milestones: [] }));

      renderPlanner();

      await waitFor(() => {
        expect(
          screen.queryByText("Loading milestones…")
        ).not.toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole("button", { name: /add milestone/i }));

      fetchMock.mockReturnValueOnce(
        reply(400, { error: "targetDate must be a valid date string" })
      );

      fireEvent.change(screen.getByLabelText(/title \*/i), {
        target: { value: "Invalid Milestone" },
      });
      fireEvent.change(screen.getByLabelText(/target date \*/i), {
        target: { value: "2020-01-01" },
      });
      fireEvent.change(screen.getByLabelText(/target value \*/i), {
        target: { value: "50" },
      });

      fireEvent.click(
        screen.getAllByRole("button", { name: /add milestone/i })[1]
      );

      await waitFor(() => {
        expect(screen.getByRole("alert")).toHaveTextContent(
          "Invalid target date."
        );
      });
    });

    it("displays error message when creation encounters a network error", async () => {
      fetchMock.mockReturnValueOnce(reply(200, { milestones: [] }));

      renderPlanner();

      await waitFor(() => {
        expect(
          screen.queryByText("Loading milestones…")
        ).not.toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole("button", { name: /add milestone/i }));

      fetchMock.mockRejectedValueOnce(new Error("Network disconnect"));

      fireEvent.change(screen.getByLabelText(/title \*/i), {
        target: { value: "Network Test" },
      });
      fireEvent.change(screen.getByLabelText(/target date \*/i), {
        target: { value: "2026-12-31" },
      });
      fireEvent.change(screen.getByLabelText(/target value \*/i), {
        target: { value: "10" },
      });

      fireEvent.click(
        screen.getAllByRole("button", { name: /add milestone/i })[1]
      );

      await waitFor(() => {
        expect(screen.getByRole("alert")).toHaveTextContent(
          "Network error. Please try again."
        );
      });
    });
  });

  describe("Milestone Actions (Increment, Duplicate, Delete)", () => {
    it("increments progress when clicking +1 button", async () => {
      fetchMock.mockReturnValueOnce(reply(200, { milestones: mockMilestones }));

      renderPlanner();

      await waitFor(() => {
        expect(screen.getByText("Reach 500 commits")).toBeInTheDocument();
      });

      fetchMock.mockReturnValueOnce(reply(200, { success: true }));

      const incrementBtn = screen.getByRole("button", {
        name: "Add 1 to Reach 500 commits",
      });
      fireEvent.click(incrementBtn);

      expect(screen.getByText(/251\/500 Commits/)).toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/milestones/m-1",
        expect.objectContaining({
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ currentValue: 251 }),
        })
      );
    });

    it("reverts increment and shows an error on network failure", async () => {
      fetchMock.mockReturnValueOnce(reply(200, { milestones: mockMilestones }));

      renderPlanner();

      await waitFor(() => {
        expect(screen.getByText("Reach 500 commits")).toBeInTheDocument();
      });

      fetchMock.mockRejectedValueOnce(new Error("PATCH error"));

      const incrementBtn = screen.getByRole("button", {
        name: "Add 1 to Reach 500 commits",
      });
      fireEvent.click(incrementBtn);

      await waitFor(() => {
        expect(screen.getByText(/250\/500 Commits/)).toBeInTheDocument();
        expect(screen.getByRole("alert")).toHaveTextContent(
          "Network error. Please try again."
        );
      });
    });

    it("reverts increment and shows an error when PATCH returns an HTTP error", async () => {
      fetchMock.mockReturnValueOnce(reply(200, { milestones: mockMilestones }));

      renderPlanner();

      await waitFor(() => {
        expect(screen.getByText("Reach 500 commits")).toBeInTheDocument();
      });

      fetchMock.mockReturnValueOnce(
        reply(500, { error: "Failed to update milestone" })
      );

      const incrementBtn = screen.getByRole("button", {
        name: "Add 1 to Reach 500 commits",
      });
      fireEvent.click(incrementBtn);

      expect(screen.getByText(/251\/500 Commits/)).toBeInTheDocument();

      await waitFor(() => {
        expect(screen.getByText(/250\/500 Commits/)).toBeInTheDocument();
        expect(screen.getByRole("alert")).toHaveTextContent(
          "Couldn't update the milestone. Try again."
        );
      });
    });

    it("disables +1 button when milestone is completed", async () => {
      fetchMock.mockReturnValueOnce(reply(200, { milestones: mockMilestones }));

      renderPlanner();

      await waitFor(() => {
        expect(screen.getByText("Ship 5 Projects")).toBeInTheDocument();
      });

      const completedIncrementBtn = screen.getByRole("button", {
        name: "Add 1 to Ship 5 Projects",
      });
      expect(completedIncrementBtn).toBeDisabled();
    });

    it("duplicates an existing milestone", async () => {
      fetchMock.mockReturnValueOnce(reply(200, { milestones: mockMilestones }));

      renderPlanner();

      await waitFor(() => {
        expect(screen.getByText("Reach 500 commits")).toBeInTheDocument();
      });

      const duplicated = {
        ...mockMilestones[0],
        id: "m-1-copy",
        title: "Reach 500 commits (Copy)",
      };
      fetchMock.mockReturnValueOnce(reply(201, { milestone: duplicated }));

      const duplicateBtn = screen.getByRole("button", {
        name: "Duplicate Reach 500 commits",
      });
      fireEvent.click(duplicateBtn);

      await waitFor(() => {
        expect(
          screen.getByText("Reach 500 commits (Copy)")
        ).toBeInTheDocument();
      });

      expect(fetchMock).toHaveBeenCalledWith(
        "/api/milestones",
        expect.objectContaining({
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: "Reach 500 commits (Copy)",
            description: mockMilestones[0].description,
            targetValue: mockMilestones[0].target_value,
            currentValue: mockMilestones[0].current_value,
            unit: mockMilestones[0].unit,
            targetDate: mockMilestones[0].target_date,
            category: mockMilestones[0].category,
          }),
        })
      );
    });

    it("deletes a milestone", async () => {
      fetchMock.mockReturnValueOnce(reply(200, { milestones: mockMilestones }));

      renderPlanner();

      await waitFor(() => {
        expect(screen.getByText("Reach 500 commits")).toBeInTheDocument();
      });

      fetchMock.mockReturnValueOnce(reply(200, { success: true }));

      const deleteBtn = screen.getByRole("button", {
        name: "Delete Reach 500 commits",
      });
      fireEvent.click(deleteBtn);

      expect(screen.queryByText("Reach 500 commits")).not.toBeInTheDocument();

      expect(fetchMock).toHaveBeenCalledWith("/api/milestones/m-1", {
        method: "DELETE",
      });
    });

    it("restores deleted milestone in its original position and shows an error when DELETE returns an HTTP error", async () => {
      const threeMilestones = [
        ...mockMilestones,
        {
          id: "m-3",
          title: "Write 30 Tests",
          description: "Improve coverage",
          target_value: 30,
          current_value: 10,
          unit: "Custom",
          target_date: "2026-12-31",
          created_at: "2026-01-01T00:00:00Z",
          category: "custom" as const,
        },
      ];
      fetchMock.mockReturnValueOnce(
        reply(200, { milestones: threeMilestones })
      );

      renderPlanner();

      await waitFor(() => {
        expect(screen.getByText("Ship 5 Projects")).toBeInTheDocument();
      });

      fetchMock.mockReturnValueOnce(reply(401, { error: "Unauthorized" }));

      fireEvent.click(
        screen.getByRole("button", { name: "Delete Ship 5 Projects" })
      );

      expect(screen.queryByText("Ship 5 Projects")).not.toBeInTheDocument();

      await waitFor(() => {
        expect(screen.getByText("Ship 5 Projects")).toBeInTheDocument();
        expect(screen.getByRole("alert")).toHaveTextContent(
          "Couldn't delete the milestone. Try again."
        );
      });

      const items = screen.getAllByRole("listitem");
      expect(items[0]).toHaveTextContent("Reach 500 commits");
      expect(items[1]).toHaveTextContent("Ship 5 Projects");
      expect(items[2]).toHaveTextContent("Write 30 Tests");
    });

    it("restores deleted milestone and shows an error on DELETE network failure", async () => {
      fetchMock.mockReturnValueOnce(reply(200, { milestones: mockMilestones }));

      renderPlanner();

      await waitFor(() => {
        expect(screen.getByText("Reach 500 commits")).toBeInTheDocument();
      });

      fetchMock.mockRejectedValueOnce(new Error("Network error"));

      fireEvent.click(
        screen.getByRole("button", { name: "Delete Reach 500 commits" })
      );

      expect(screen.queryByText("Reach 500 commits")).not.toBeInTheDocument();

      await waitFor(() => {
        expect(screen.getByText("Reach 500 commits")).toBeInTheDocument();
        expect(screen.getByRole("alert")).toHaveTextContent(
          "Network error. Please try again."
        );
      });

      const items = screen.getAllByRole("listitem");
      expect(items[0]).toHaveTextContent("Reach 500 commits");
      expect(items[1]).toHaveTextContent("Ship 5 Projects");
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("clears stale error when a subsequent action succeeds", async () => {
      fetchMock.mockReturnValueOnce(reply(200, { milestones: mockMilestones }));

      renderPlanner();

      await waitFor(() => {
        expect(screen.getByText("Reach 500 commits")).toBeInTheDocument();
      });

      fetchMock.mockReturnValueOnce(
        reply(500, { error: "Failed to update milestone" })
      );
      fireEvent.click(
        screen.getByRole("button", { name: "Add 1 to Reach 500 commits" })
      );

      await waitFor(() => {
        expect(screen.getByRole("alert")).toHaveTextContent(
          "Couldn't update the milestone. Try again."
        );
      });

      fetchMock.mockReturnValueOnce(reply(200, { success: true }));
      fireEvent.click(
        screen.getByRole("button", { name: "Add 1 to Reach 500 commits" })
      );

      await waitFor(() => {
        expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      });
    });
  });

  describe("Auto-sync", () => {
    it("toggles auto-sync for an existing milestone and rolls back on failure", async () => {
      fetchMock.mockReturnValueOnce(reply(200, { milestones: mockMilestones }));
      renderPlanner();
      await waitFor(() => {
        expect(screen.getByText("Reach 500 commits")).toBeInTheDocument();
      });

      const toggle = screen.getByRole("checkbox", {
        name: "Auto-sync Reach 500 commits from GitHub",
      });
      expect(toggle).not.toBeChecked();

      fetchMock.mockReturnValueOnce(
        reply(200, { milestone: { ...mockMilestones[0], auto_sync: true } })
      );
      fireEvent.click(toggle);
      expect(toggle).toBeChecked();
      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledWith(
          "/api/milestones/m-1",
          expect.objectContaining({
            method: "PATCH",
            body: JSON.stringify({ autoSync: true }),
          })
        );
      });

      fetchMock.mockReturnValueOnce(
        reply(500, { error: "Failed to update milestone" })
      );
      fireEvent.click(toggle);
      await waitFor(() => {
        expect(toggle).toBeChecked();
        expect(screen.getByRole("alert")).toHaveTextContent(
          "Couldn't update the milestone. Try again."
        );
      });
      expect(fetchMock).toHaveBeenLastCalledWith(
        "/api/milestones/m-1",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ autoSync: false }),
        })
      );
    });

    it("hides manual +1 for auto-synced milestones but keeps it for manual ones", async () => {
      fetchMock.mockReturnValueOnce(
        reply(200, {
          milestones: [
            {
              ...mockMilestones[0],
              auto_sync: true,
              last_synced_at: "2026-12-27T10:00:00.000Z",
            },
            mockMilestones[1],
          ],
        })
      );
      renderPlanner();
      await waitFor(() => {
        expect(screen.getByText("Reach 500 commits")).toBeInTheDocument();
      });

      expect(
        screen.queryByRole("button", { name: "Add 1 to Reach 500 commits" })
      ).not.toBeInTheDocument();
      expect(screen.getAllByText(/Auto-synced/i).length).toBeGreaterThan(0);
      expect(screen.getByText(/Last synced:/)).toBeInTheDocument();

      expect(
        screen.getByRole("button", { name: "Add 1 to Ship 5 Projects" })
      ).toBeInTheDocument();
    });

    it("sync button calls the endpoint, disables while pending, and reloads on success", async () => {
      fetchMock.mockReturnValueOnce(reply(200, { milestones: mockMilestones }));
      renderPlanner();
      await waitFor(() => {
        expect(screen.getByText("Reach 500 commits")).toBeInTheDocument();
      });

      let resolveSync;
      const syncPromise = new Promise((resolve) => {
        resolveSync = resolve;
      });
      fetchMock.mockImplementationOnce(() => syncPromise);
      fetchMock.mockReturnValueOnce(
        reply(200, {
          milestones: [
            { ...mockMilestones[0], current_value: 260 },
            mockMilestones[1],
          ],
        })
      );

      const syncBtn = screen.getByRole("button", {
        name: "Sync milestones from GitHub",
      });
      fireEvent.click(syncBtn);
      expect(syncBtn).toBeDisabled();

      resolveSync(reply(200, { updated: 1, skipped: 0, skippedReasons: {} }));

      await waitFor(() => {
        expect(screen.getByText(/260\/500 Commits/)).toBeInTheDocument();
      });
      expect(fetchMock).toHaveBeenCalledWith("/api/milestones/sync", {
        method: "POST",
      });
      expect(
        screen.getByRole("button", { name: "Sync milestones from GitHub" })
      ).not.toBeDisabled();
    });

    it("shows a partial-sync notice when some milestones were skipped", async () => {
      fetchMock.mockReturnValueOnce(reply(200, { milestones: mockMilestones }));
      renderPlanner();
      await waitFor(() => {
        expect(screen.getByText("Reach 500 commits")).toBeInTheDocument();
      });

      fetchMock.mockReturnValueOnce(
        reply(200, {
          updated: 1,
          skipped: 2,
          skippedReasons: { a: "x", b: "y" },
        })
      );
      fetchMock.mockReturnValueOnce(reply(200, { milestones: mockMilestones }));

      fireEvent.click(
        screen.getByRole("button", { name: "Sync milestones from GitHub" })
      );

      await waitFor(() => {
        expect(screen.getByRole("status")).toHaveTextContent(
          "Synced, but 2 milestones could not be updated from GitHub."
        );
      });
      expect(screen.queryByText("x")).not.toBeInTheDocument();
    });

    it("shows rate-limit, unauthorized, bad-gateway and network sync errors", async () => {
      fetchMock.mockReturnValueOnce(reply(200, { milestones: mockMilestones }));
      renderPlanner();
      await waitFor(() => {
        expect(screen.getByText("Reach 500 commits")).toBeInTheDocument();
      });
      const syncBtn = screen.getByRole("button", {
        name: "Sync milestones from GitHub",
      });

      fetchMock.mockReturnValueOnce(
        reply(429, {
          error: "GITHUB_RATE_LIMITED",
          rateLimit: { resetAt: "2026-12-27T10:05:00Z" },
        })
      );
      fireEvent.click(syncBtn);
      await waitFor(() => {
        expect(screen.getByRole("alert")).toHaveTextContent(
          "GitHub rate limit reached. Try again in a few minutes."
        );
      });
      expect(screen.queryByText("GITHUB_RATE_LIMITED")).not.toBeInTheDocument();

      fetchMock.mockReturnValueOnce(reply(401, { error: "Unauthorized" }));
      fireEvent.click(syncBtn);
      await waitFor(() => {
        expect(screen.getByRole("alert")).toHaveTextContent(
          "Sign in again to sync milestones."
        );
      });

      fetchMock.mockReturnValueOnce(reply(502, { error: "GitHub API error" }));
      fireEvent.click(syncBtn);
      await waitFor(() => {
        expect(screen.getByRole("alert")).toHaveTextContent(
          "GitHub is temporarily unavailable. Try again soon."
        );
      });

      fetchMock.mockRejectedValueOnce(new Error("offline"));
      fireEvent.click(syncBtn);
      await waitFor(() => {
        expect(screen.getByRole("alert")).toHaveTextContent(
          "Network error while syncing milestones."
        );
      });
    });

    it("shows the app's own 429 message and falls back to the translated rate-limit message", async () => {
      fetchMock.mockReturnValueOnce(reply(200, { milestones: mockMilestones }));
      renderPlanner();
      await waitFor(() => {
        expect(screen.getByText("Reach 500 commits")).toBeInTheDocument();
      });
      const syncBtn = screen.getByRole("button", {
        name: "Sync milestones from GitHub",
      });

      fetchMock.mockReturnValueOnce(
        reply(429, { error: "Too many sync requests. Please retry shortly." })
      );
      fireEvent.click(syncBtn);
      await waitFor(() => {
        expect(screen.getByRole("alert")).toHaveTextContent(
          "Too many sync requests. Please retry shortly."
        );
      });

      fetchMock.mockReturnValueOnce(reply(429, {}));
      fireEvent.click(syncBtn);
      await waitFor(() => {
        expect(screen.getByRole("alert")).toHaveTextContent(
          "GitHub rate limit reached. Try again in a few minutes."
        );
      });
    });
  });
});
