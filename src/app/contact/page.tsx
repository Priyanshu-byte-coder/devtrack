import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Link from "@/components/Link";
import ContactForm from "@/components/ContactForm";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("contact");
  return {
    title: t("pageTitle"),
    description: t("pageDescription"),
    alternates: { canonical: "/contact" },
  };
}

export default async function ContactPage() {
  const t = await getTranslations("contact");

  return (
    <main className="relative overflow-hidden bg-[var(--background)] px-4 py-12 text-[var(--foreground)] sm:px-6 lg:px-8 lg:py-16">
      <div className="relative mx-auto flex w-full max-w-6xl flex-col gap-8 lg:flex-row lg:items-start lg:gap-10">
        <section className="lg:max-w-xl lg:pt-6">
          <p className="inline-flex border border-[var(--accent)] bg-[var(--accent-soft)] px-3 py-1 font-pixel text-[10px] uppercase tracking-[0.16em] text-[var(--accent)]">
            {t("eyebrow")}
          </p>
          <h1 className="mt-4 max-w-2xl font-pixel text-[clamp(1.5rem,4vw,2.5rem)] uppercase leading-tight text-[var(--foreground)]">
            {t("heading")}
          </h1>
          <p className="mt-4 max-w-xl text-base leading-7 text-[var(--muted-foreground)] sm:text-lg">
            {t("intro")}
          </p>

          <div className="mt-8 grid gap-4 sm:grid-cols-2">
            <div className="px-frame bg-[var(--card)] p-5">
              <h2 className="font-pixel text-xs uppercase tracking-[0.12em] text-[var(--card-foreground)]">
                {t("responseFocusTitle")}
              </h2>
              <p className="mt-2 text-sm leading-6 text-[var(--muted-foreground)]">
                {t("responseFocusDescription")}
              </p>
            </div>
            <div className="px-frame bg-[var(--card)] p-5">
              <h2 className="font-pixel text-xs uppercase tracking-[0.12em] text-[var(--card-foreground)]">
                {t("preferIssueTitle")}
              </h2>
              <p className="mt-2 text-sm leading-6 text-[var(--muted-foreground)]">
                {t("preferIssueDescription")}
              </p>
              <Link
                href="https://github.com/Priyanshu-byte-coder/devtrack/issues"
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3 inline-flex text-sm font-medium text-[var(--accent)] transition-colors hover:underline"
              >
                {t("viewGithubIssues")}
              </Link>
            </div>
          </div>
        </section>

        <div className="w-full lg:max-w-xl">
          <ContactForm />
        </div>
      </div>
    </main>
  );
}
