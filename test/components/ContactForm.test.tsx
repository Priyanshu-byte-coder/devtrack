import React from "react";
import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import enMessages from "../../messages/en.json";
import esMessages from "../../messages/es.json";
import ContactForm from "@/components/ContactForm";

function renderWithIntl(
  locale: "en" | "es" = "en",
  messages: Record<string, unknown> = enMessages
) {
  return render(
    <NextIntlClientProvider locale={locale} messages={messages}>
      <ContactForm />
    </NextIntlClientProvider>
  );
}

function jsonResponse(body: unknown, status = 200) {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    })
  );
}

describe("ContactForm", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders all fields and the initial guidance", () => {
    renderWithIntl();

    expect(
      screen.getByRole("heading", { name: "Send a message" })
    ).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Name" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Email" })).toBeInTheDocument();
    expect(
      screen.getByRole("textbox", { name: "Message" })
    ).toBeInTheDocument();
    expect(
      screen.getByText("All fields are required before sending.")
    ).toBeInTheDocument();
  });

  it("renders Spanish translations when locale is es", () => {
    renderWithIntl("es", esMessages);

    expect(
      screen.getByRole("heading", { name: esMessages.contact.form.heading })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("textbox", { name: esMessages.contact.form.nameLabel })
    ).toBeInTheDocument();
    expect(
      screen.getByText(esMessages.contact.form.allFieldsRequired)
    ).toBeInTheDocument();
  });

  it("shows field validation errors without making a request", async () => {
    renderWithIntl();

    fireEvent.click(screen.getByRole("button", { name: "Send message" }));

    expect(await screen.findByText("Name is required.")).toBeInTheDocument();
    expect(screen.getByText("Email is required.")).toBeInTheDocument();
    expect(screen.getByText("Message is required.")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shows a loading state while the request is pending", async () => {
    let resolveRequest!: (response: Response) => void;
    fetchMock.mockReturnValue(
      new Promise<Response>((resolve) => {
        resolveRequest = resolve;
      })
    );
    renderWithIntl();

    fireEvent.change(screen.getByRole("textbox", { name: "Name" }), {
      target: { value: "Ada Lovelace" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: "Email" }), {
      target: { value: "ada@example.com" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: "Message" }), {
      target: { value: "Hello DevTrack" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));

    expect(screen.getByRole("button", { name: "Sending…" })).toBeDisabled();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/contact",
      expect.objectContaining({ method: "POST" })
    );

    resolveRequest(new Response(JSON.stringify({}), { status: 200 }));
    await waitFor(() => {
      expect(
        screen.getByText("Thanks. Your message has been received.")
      ).toBeInTheDocument();
    });
  });

  it("shows the API error when the request fails", async () => {
    fetchMock.mockReturnValue(
      jsonResponse({ error: "Service unavailable" }, 503)
    );
    renderWithIntl();

    fireEvent.change(screen.getByRole("textbox", { name: "Name" }), {
      target: { value: "Ada" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: "Email" }), {
      target: { value: "ada@example.com" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: "Message" }), {
      target: { value: "Please help" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));

    expect(await screen.findByText("Service unavailable")).toBeInTheDocument();
  });

  it("treats an empty successful API response as success and resets the form", async () => {
    fetchMock.mockReturnValue(jsonResponse({}));
    renderWithIntl();

    fireEvent.change(screen.getByRole("textbox", { name: "Name" }), {
      target: { value: "Ada Lovelace" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: "Email" }), {
      target: { value: "ada@example.com" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: "Message" }), {
      target: { value: "A useful message" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));

    expect(
      await screen.findByText("Thanks. Your message has been received.")
    ).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue("");
    expect(screen.getByRole("textbox", { name: "Email" })).toHaveValue("");
    expect(screen.getByRole("textbox", { name: "Message" })).toHaveValue("");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/contact",
      expect.objectContaining({
        body: JSON.stringify({
          name: "Ada Lovelace",
          email: "ada@example.com",
          message: "A useful message",
          website: "",
        }),
      })
    );
  });

  it("clears a field error when the user edits that field", async () => {
    renderWithIntl();
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));
    expect(await screen.findByText("Name is required.")).toBeInTheDocument();

    fireEvent.change(screen.getByRole("textbox", { name: "Name" }), {
      target: { value: "Ada" },
    });
    expect(screen.queryByText("Name is required.")).not.toBeInTheDocument();
  });
});
