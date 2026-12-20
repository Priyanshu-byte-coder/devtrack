"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";

type FormValues = {
  name: string;
  email: string;
  message: string;
  website?: string; // honeypot
};

type FieldErrors = Partial<Record<keyof FormValues, string>>;

type SubmissionState = "idle" | "submitting" | "success" | "error";

const initialValues: FormValues = {
  name: "",
  email: "",
  message: "",
  website: "",
};

function validate(values: FormValues, t: (key: string) => string): FieldErrors {
  const nextErrors: FieldErrors = {};
  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  if (!values.name.trim()) {
    nextErrors.name = t("validation.nameRequired");
  }

  if (!values.email.trim()) {
    nextErrors.email = t("validation.emailRequired");
  } else if (!emailPattern.test(values.email.trim())) {
    nextErrors.email = t("validation.emailInvalid");
  }

  if (!values.message.trim()) {
    nextErrors.message = t("validation.messageRequired");
  }

  return nextErrors;
}

export default function ContactForm() {
  const t = useTranslations("contact.form");
  const nameId = useId();
  const emailId = useId();
  const messageId = useId();
  const statusId = useId();

  const [values, setValues] = useState<FormValues>(initialValues);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [status, setStatus] = useState<SubmissionState>("idle");
  const [feedback, setFeedback] = useState("");

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const nextErrors = validate(values, t);
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      setStatus("error");
      setFeedback(t("validation.fixHighlightedFields"));
      return;
    }

    setErrors({});
    setStatus("submitting");
    setFeedback("");

    try {
      const response = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });

      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
      };

      if (!response.ok) {
        throw new Error(data.error || t("errorFallback"));
      }

      setStatus("success");
      setFeedback(t("successMessage"));
      setValues(initialValues);
    } catch (error) {
      setStatus("error");
      setFeedback(
        error instanceof Error ? error.message : t("errorRetryFallback")
      );
    }
  }

  function handleChange(field: keyof FormValues, value: string) {
    setValues((current) => ({ ...current, [field]: value }));

    if (errors[field]) {
      setErrors((current) => {
        const nextErrors = { ...current };
        delete nextErrors[field];
        return nextErrors;
      });
    }

    if (status !== "idle") {
      setStatus("idle");
      setFeedback("");
    }
  }

  const isSubmitting = status === "submitting";
  const statusTone =
    status === "error" ? "destructive" : status === "success" ? "success" : "";

  return (
    <form
      className="px-frame px-frame-accent bg-[var(--card)] p-6 sm:p-8"
      onSubmit={handleSubmit}
      noValidate
    >
      <div className="space-y-2">
        <p className="font-pixel text-xs uppercase tracking-[0.18em] text-[var(--accent)]">
          {t("eyebrow")}
        </p>
        <h2 className="font-pixel text-xl uppercase text-[var(--card-foreground)] sm:text-2xl">
          {t("heading")}
        </h2>
        <p className="max-w-xl text-sm leading-6 text-[var(--muted-foreground)]">
          {t("description")}
        </p>
      </div>

      <div
        aria-live="polite"
        id={statusId}
        className={`mt-6 border px-4 py-3 text-sm ${
          statusTone === "destructive"
            ? "border-[var(--destructive-muted-border)] bg-[var(--destructive-muted)] text-[var(--destructive)]"
            : statusTone === "success"
              ? "border-[var(--success)] bg-[var(--card-muted)] text-[var(--success)]"
              : "border-[var(--border)] bg-[var(--card-muted)] text-[var(--muted-foreground)]"
        }`}
      >
        {feedback || t("allFieldsRequired")}
      </div>

      <div className="mt-6 grid gap-5">
        {/* Honeypot field - completely hidden from human users */}
        <div style={{ display: "none" }} aria-hidden="true">
          <label htmlFor="website">{t("websiteLabel")}</label>
          <input
            id="website"
            name="website"
            type="text"
            tabIndex={-1}
            autoComplete="off"
            value={values.website || ""}
            onChange={(event) => handleChange("website", event.target.value)}
          />
        </div>

        <div>
          <label
            htmlFor={nameId}
            className="mb-2 block text-sm font-medium text-[var(--card-foreground)]"
          >
            {t("nameLabel")}
          </label>
          <input
            id={nameId}
            name="name"
            type="text"
            autoComplete="name"
            required
            value={values.name}
            onChange={(event) => handleChange("name", event.target.value)}
            aria-invalid={Boolean(errors.name)}
            aria-describedby={errors.name ? `${nameId}-error` : undefined}
            className="w-full border border-[var(--border)] bg-[var(--control)] px-4 py-3 text-[var(--foreground)] transition-colors placeholder:text-[var(--muted-foreground)] hover:border-[var(--accent)] focus:border-[var(--accent)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
            placeholder={t("namePlaceholder")}
          />
          {errors.name ? (
            <p id={`${nameId}-error`} className="mt-2 text-sm text-[var(--destructive)]">
              {errors.name}
            </p>
          ) : null}
        </div>

        <div>
          <label
            htmlFor={emailId}
            className="mb-2 block text-sm font-medium text-[var(--card-foreground)]"
          >
            {t("emailLabel")}
          </label>
          <input
            id={emailId}
            name="email"
            type="email"
            autoComplete="email"
            required
            value={values.email}
            onChange={(event) => handleChange("email", event.target.value)}
            aria-invalid={Boolean(errors.email)}
            aria-describedby={errors.email ? `${emailId}-error` : undefined}
            className="w-full border border-[var(--border)] bg-[var(--control)] px-4 py-3 text-[var(--foreground)] transition-colors placeholder:text-[var(--muted-foreground)] hover:border-[var(--accent)] focus:border-[var(--accent)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
            placeholder={t("emailPlaceholder")}
          />
          {errors.email ? (
            <p id={`${emailId}-error`} className="mt-2 text-sm text-[var(--destructive)]">
              {errors.email}
            </p>
          ) : null}
        </div>

        <div>
          <label
            htmlFor={messageId}
            className="mb-2 block text-sm font-medium text-[var(--card-foreground)]"
          >
            {t("messageLabel")}
          </label>
          <textarea
            id={messageId}
            name="message"
            required
            rows={6}
            value={values.message}
            onChange={(event) => handleChange("message", event.target.value)}
            aria-invalid={Boolean(errors.message)}
            aria-describedby={errors.message ? `${messageId}-error` : undefined}
            className="w-full border border-[var(--border)] bg-[var(--control)] px-4 py-3 text-[var(--foreground)] transition-colors placeholder:text-[var(--muted-foreground)] hover:border-[var(--accent)] focus:border-[var(--accent)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
            placeholder={t("messagePlaceholder")}
          />
          {errors.message ? (
            <p
              id={`${messageId}-error`}
              className="mt-2 text-sm text-[var(--destructive)]"
            >
              {errors.message}
            </p>
          ) : null}
        </div>
      </div>

      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-[var(--muted-foreground)]">{t("privacyNote")}</p>
        <button
          type="submit"
          disabled={isSubmitting}
          className="px-btn disabled:cursor-not-allowed disabled:opacity-70"
        >
          {isSubmitting ? t("submittingButton") : t("submitButton")}
        </button>
      </div>
    </form>
  );
}
