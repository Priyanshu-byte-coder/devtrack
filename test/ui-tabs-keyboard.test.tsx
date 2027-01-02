// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";

function Sections() {
  return (
    <Tabs defaultValue="summary">
      <TabsList aria-label="Resume sections">
        <TabsTrigger value="summary">Summary</TabsTrigger>
        <TabsTrigger value="experience">Experience</TabsTrigger>
        <TabsTrigger value="skills">Skills</TabsTrigger>
      </TabsList>
      <TabsContent value="summary">Summary panel</TabsContent>
      <TabsContent value="experience">Experience panel</TabsContent>
      <TabsContent value="skills">Skills panel</TabsContent>
    </Tabs>
  );
}

describe("Tabs keyboard support", () => {
  it("keeps only the selected tab in the page tab order", () => {
    render(<Sections />);

    expect(screen.getByRole("tab", { name: "Summary" })).toHaveAttribute(
      "tabindex",
      "0"
    );
    expect(screen.getByRole("tab", { name: "Experience" })).toHaveAttribute(
      "tabindex",
      "-1"
    );
    expect(screen.getByRole("tab", { name: "Skills" })).toHaveAttribute(
      "tabindex",
      "-1"
    );
  });

  it("moves to the next tab with ArrowRight and shows its panel", () => {
    render(<Sections />);

    const summary = screen.getByRole("tab", { name: "Summary" });
    summary.focus();
    fireEvent.keyDown(summary, { key: "ArrowRight" });

    const experience = screen.getByRole("tab", { name: "Experience" });
    expect(experience).toHaveFocus();
    expect(experience).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Experience panel");
  });

  it("wraps from the first tab to the last with ArrowLeft", () => {
    render(<Sections />);

    const summary = screen.getByRole("tab", { name: "Summary" });
    summary.focus();
    fireEvent.keyDown(summary, { key: "ArrowLeft" });

    const skills = screen.getByRole("tab", { name: "Skills" });
    expect(skills).toHaveFocus();
    expect(skills).toHaveAttribute("aria-selected", "true");
  });

  it("jumps to the last and first tab with End and Home", () => {
    render(<Sections />);

    const summary = screen.getByRole("tab", { name: "Summary" });
    summary.focus();
    fireEvent.keyDown(summary, { key: "End" });

    const skills = screen.getByRole("tab", { name: "Skills" });
    expect(skills).toHaveFocus();

    fireEvent.keyDown(skills, { key: "Home" });
    expect(screen.getByRole("tab", { name: "Summary" })).toHaveFocus();
  });
});
