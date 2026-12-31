"use client";

import { useId, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { setSent, setText } from "@/components/contact/said";
import { serverMessage } from "@/i18n/server-message";
import { ShownError, shownMessage } from "@/lib/shown-error";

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
  const locale = useLocale();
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
        throw new ShownError(
          serverMessage(locale, data.error, t("errorFallback"))
        );
      }

      setStatus("success");
      setFeedback(t("successMessage"));
      setValues(initialValues);
      setSent();
    } catch (error) {
      setStatus("error");
      setFeedback(shownMessage(error, t("errorRetryFallback")));
    }
  }

  function handleChange(field: keyof FormValues, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    if (field === "name" || field === "message") setText(value);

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
  const tone = status === "error" || status === "success" ? status : undefined;

  return (
    <form className="ct-form" onSubmit={handleSubmit} noValidate>
      <h2 className="nd-h3">{t("heading")}</h2>

      <div className="ct-fields">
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
          <label htmlFor={nameId}>{t("nameLabel")}</label>
          <div className="nd-field">
            <input
              id={nameId}
              name="name"
              maxLength={100}
              type="text"
              autoComplete="name"
              required
              value={values.name}
              onChange={(event) => handleChange("name", event.target.value)}
              aria-invalid={Boolean(errors.name)}
              aria-describedby={errors.name ? `${nameId}-error` : undefined}
              placeholder={t("namePlaceholder")}
            />
          </div>
          {errors.name ? (
            <p id={`${nameId}-error`} className="ct-error">
              {errors.name}
            </p>
          ) : null}
        </div>

        <div>
          <label htmlFor={emailId}>{t("emailLabel")}</label>
          <div className="nd-field">
            <input
              id={emailId}
              name="email"
              maxLength={254}
              type="email"
              autoComplete="email"
              required
              value={values.email}
              onChange={(event) => handleChange("email", event.target.value)}
              aria-invalid={Boolean(errors.email)}
              aria-describedby={errors.email ? `${emailId}-error` : undefined}
              placeholder={t("emailPlaceholder")}
            />
          </div>
          {errors.email ? (
            <p id={`${emailId}-error`} className="ct-error">
              {errors.email}
            </p>
          ) : null}
        </div>

        <div className="ct-wide">
          <label htmlFor={messageId}>{t("messageLabel")}</label>
          <div className="nd-field">
            <textarea
              id={messageId}
              name="message"
              maxLength={5000}
              required
              rows={6}
              value={values.message}
              onChange={(event) => handleChange("message", event.target.value)}
              aria-invalid={Boolean(errors.message)}
              aria-describedby={
                errors.message ? `${messageId}-error` : undefined
              }
              placeholder={t("messagePlaceholder")}
            />
          </div>
          {errors.message ? (
            <p id={`${messageId}-error`} className="ct-error">
              {errors.message}
            </p>
          ) : null}
        </div>
      </div>

      {/* Next to the button, so a phone shows the answer where you tapped. */}
      <div
        aria-live="polite"
        id={statusId}
        className="ct-status"
        data-tone={tone}
      >
        {feedback || t("allFieldsRequired")}
      </div>

      <div className="ct-send">
        <button type="submit" disabled={isSubmitting} className="nd-btn">
          {isSubmitting ? t("submittingButton") : t("submitButton")}
        </button>
        <p>{t("privacyNote")}</p>
      </div>
    </form>
  );
}
