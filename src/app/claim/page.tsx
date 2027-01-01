import type { Metadata } from "next";
import Link from "@/components/Link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import FlagStage from "@/components/claim/FlagStage";
import PageHero from "@/components/nd/PageHero";
import ClaimProfileButton from "@/components/profile/ClaimProfileButton";
import { authOptions } from "@/lib/auth";
import { getServerSession } from "@/lib/server-session";
import { supabaseAdmin } from "@/lib/supabase";
import { normalizeGitHubUsername } from "@/lib/validate-github-username";
import "@/components/claim/claim.css";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("claim");
  return {
    title: t("pageTitle"),
    robots: { index: false, follow: false },
  };
}

/**
 * Where "Claim this profile" on a guest page leads. Signing in creates the
 * account, which now starts public and on the leaderboard; for accounts
 * that were made private, this page publishes them again.
 */
export default async function ClaimPage({
  searchParams,
}: {
  searchParams: Promise<{ login?: string | string[] }>;
}) {
  const { login: rawLogin } = await searchParams;
  const wanted = normalizeGitHubUsername(
    Array.isArray(rawLogin) ? rawLogin[0] : rawLogin
  );

  const session = await getServerSession(authOptions);
  if (!session?.githubId) {
    const back = wanted
      ? `/claim?login=${encodeURIComponent(wanted)}`
      : "/claim";
    redirect(`/auth/signin?callbackUrl=${encodeURIComponent(back)}`);
  }

  const { data: me } = await supabaseAdmin
    .from("users")
    .select("github_login, is_public, leaderboard_opt_in")
    .eq("github_id", session.githubId)
    .maybeSingle();

  const myLogin = me?.github_login ?? session.githubLogin ?? null;
  if (me?.is_public && me.leaderboard_opt_in && myLogin) {
    redirect(`/u/${myLogin.toLowerCase()}`);
  }

  const t = await getTranslations("claim");
  const someoneElse =
    wanted && myLogin && wanted.toLowerCase() !== myLogin.toLowerCase();

  return (
    <main className="nd-frame">
      <PageHero
        className="cl-hero"
        stage={
          <FlagStage
            login={myLogin ?? "devtrack"}
            githubId={session.githubId}
          />
        }
        title={
          <span className="cl-title">
            {myLogin
              ? t("headingWithLogin", { login: myLogin })
              : t("headingDefault")}
          </span>
        }
      >
        {someoneElse && (
          <p role="status" className="cl-note">
            {t("someoneElseNotice", { myLogin, wanted })}
          </p>
        )}
        {!myLogin && <p className="cl-note">{t("accountNotFound")}</p>}
        <div className="cl-actions">
          {myLogin && <ClaimProfileButton login={myLogin} />}
          <Link href="/dashboard" className="nd-btn nd-btn-alt">
            {t("notNow")}
          </Link>
        </div>
        <p>{t("explanation")}</p>
      </PageHero>
    </main>
  );
}
