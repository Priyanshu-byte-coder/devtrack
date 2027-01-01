import { describe, it, expect, vi } from "vitest";
import React from "react";
import { fireEvent, render } from "@testing-library/react";
import ConfirmModal from "@/components/ConfirmModal";
import { NextIntlClientProvider } from "next-intl";
import BackToTopButton from "@/components/BackToTopButton";
import en from "../../messages/en.json";

describe("Core Components Transitions Audit (Issue #3677 Part 2)", () => {
  it("renders ConfirmModal without transition-all and with explicit transition-[opacity,transform]", () => {
    const { container } = render(
      <ConfirmModal
        isOpen={true}
        title="Test Modal"
        message="Test Message"
        onConfirm={() => {}}
        onCancel={() => {}}
      />
    );
    const dialog = container.querySelector(
      ".transition-\\[opacity\\,transform\\]"
    );
    expect(dialog).toBeTruthy();
    expect(container.querySelector(".transition-all")).toBeNull();
  });

  it("renders BackToTopButton with explicit transitions instead of transition-all", () => {
    const { container } = render(
      <NextIntlClientProvider locale="en" messages={en}>
        <BackToTopButton />
      </NextIntlClientProvider>
    );
    Object.defineProperty(window, "scrollY", { value: 400, writable: true });
    fireEvent.scroll(window);
    expect(container.querySelector(".back-to-top")).toBeTruthy();
    expect(container.querySelector(".transition-all")).toBeNull();
  });
});
