import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Link from "@/components/Link";
import ContactForm from "@/components/ContactForm";
import BubbleStage from "@/components/contact/BubbleStage";
import PageHero from "@/components/nd/PageHero";
import "@/components/contact/contact.css";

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
    <main className="nd-frame">
      <PageHero
        className="ct-hero"
        title={t("heading")}
        stage={<BubbleStage />}
      >
        <ContactForm />
      </PageHero>

      <section className="nd-section ct-more">
        <p>{t("intro")}</p>
        <div>
          <h2 className="nd-h3">{t("responseFocusTitle")}</h2>
          <p>{t("responseFocusDescription")}</p>
        </div>
        <div>
          <h2 className="nd-h3">{t("preferIssueTitle")}</h2>
          <p>{t("preferIssueDescription")}</p>
          <Link
            href="https://github.com/Priyanshu-byte-coder/devtrack/issues"
            target="_blank"
            rel="noopener noreferrer"
            className="nd-btn nd-btn-alt"
          >
            {t("viewGithubIssues")}
          </Link>
        </div>
      </section>
    </main>
  );
}
