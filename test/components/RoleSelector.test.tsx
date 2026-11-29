import React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import en from "../../messages/en.json";
import RoleSelector from "@/components/career-intelligence/RoleSelector";

function renderWithIntl(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={en}>
      {ui}
    </NextIntlClientProvider>
  );
}

describe("RoleSelector", () => {
  afterEach(() => {
    cleanup();
  });

  it("exposes an accessible name and description on the custom role input", () => {
    const onRoleSelect = vi.fn();
    renderWithIntl(
      <RoleSelector selectedRole={null} onRoleSelect={onRoleSelect} />
    );

    const input = screen.getByRole("textbox", { name: "Another role" });
    expect(input).toHaveAccessibleDescription(
      "Type any job title to tailor the resume to it."
    );

    fireEvent.change(input, { target: { value: "Site Reliability Engineer" } });
    fireEvent.click(screen.getByRole("button", { name: "Use role" }));

    expect(onRoleSelect).toHaveBeenCalledWith("Site Reliability Engineer");
  });
});
