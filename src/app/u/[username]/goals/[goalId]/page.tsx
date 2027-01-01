import { cache } from "react";
import { notFound } from "next/navigation";
import Link from "@/components/Link";
import PageHero from "@/components/nd/PageHero";
import ProfileNotice from "@/components/profile/ProfileNotice";
import StillWheel from "@/components/profile/StillWheel";
import ProfileThemeWrapper from "@/components/ProfileThemeWrapper";
import { supabaseAdmin } from "@/lib/supabase";
import { getGoalProgressPercent } from "@/lib/goals/share";
import "@/components/profile/profile.css";

export const dynamic = "force-dynamic";

interface PublicGoal {
  id: string;
  user_id: string;
  title: string;
  target: number;
  current: number;
  unit: string;
  recurrence: string | null;
  deadline: string | null;
  is_public: boolean;
  created_at?: string | null;
  updated_at?: string | null;
}

/** The goal and whose it is, or null when nobody may see it. */
const readGoal = cache(async (username: string, goalId: string) => {
  const { data: user, error: userError } = await supabaseAdmin
    .from("users")
    .select("id,github_login,is_public")
    // Escaped so `%` and `_` from the URL match literally, not as wildcards.
    .ilike("github_login", username.replace(/[\\%_]/g, "\\$&"))
    .single();
  if (userError || !user) return null;

  // Same rule as the profile page: a private account shows nothing.
  if (!user.is_public) notFound();

  const { data: goal, error: goalError } = await supabaseAdmin
    .from("goals")
    .select(
      "id,user_id,title,target,current,unit,recurrence,deadline,is_public,created_at,updated_at"
    )
    .eq("id", goalId)
    .eq("user_id", user.id)
    .eq("is_public", true)
    .single();
  if (goalError || !goal) return null;

  return { user, goal: goal as PublicGoal };
});

function formatDate(date: string | null) {
  if (!date) return "No deadline";

  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(date));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ username: string; goalId: string }>;
}) {
  const { username, goalId } = await params;
  if (!(await readGoal(username, goalId)))
    return { title: "Goal not found", robots: { index: false } };

  return {
    title: `${username}'s shared goal`,
    description: `View ${username}'s shared DevTrack goal progress.`,
  };
}

export default async function PublicGoalPage({
  params,
}: {
  params: Promise<{ username: string; goalId: string }>;
}) {
  const { username, goalId } = await params;

  const shared = await readGoal(username, goalId);
  if (!shared) return <GoalUnavailable username={username} />;

  const { user, goal: sharedGoal } = shared;
  const progress = getGoalProgressPercent(
    sharedGoal.current,
    sharedGoal.target
  );

  return (
    <ProfileThemeWrapper>
      <main className="nd-frame pf pf-goal" data-tier="gold">
        <PageHero
          title={sharedGoal.title}
          stage={<StillWheel progress={progress / 100} />}
        >
          <p>
            A goal by{" "}
            <Link
              href={`/u/${encodeURIComponent(user.github_login)}`}
              className="nd-link"
            >
              @{user.github_login}
            </Link>
          </p>
          <p className="pf-goal__percent">{progress}%</p>
          <div
            className="pf-meter"
            role="progressbar"
            aria-label="Goal progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress}
          >
            <span style={{ width: `${progress}%` }} />
          </div>
          <dl className="pf-facts">
            <div>
              <dt>Done</dt>
              <dd>
                {sharedGoal.current} / {sharedGoal.target} {sharedGoal.unit}
              </dd>
            </div>
            <div>
              <dt>Deadline</dt>
              <dd>{formatDate(sharedGoal.deadline)}</dd>
            </div>
            <div>
              <dt>Repeats</dt>
              <dd className="capitalize">
                {sharedGoal.recurrence && sharedGoal.recurrence !== "none"
                  ? sharedGoal.recurrence
                  : "No"}
              </dd>
            </div>
          </dl>
          <div className="nd-row">
            <Link href="/" className="nd-btn">
              Create your own goals
            </Link>
            <Link
              href={`/u/${encodeURIComponent(user.github_login)}`}
              className="nd-btn nd-btn-alt"
            >
              View public profile
            </Link>
          </div>
        </PageHero>
      </main>
    </ProfileThemeWrapper>
  );
}

function GoalUnavailable({ username }: { username: string }) {
  return (
    <ProfileThemeWrapper>
      <ProfileNotice
        title="Goal not found"
        actions={
          <Link href={`/u/${encodeURIComponent(username)}`} className="nd-btn">
            Back to profile
          </Link>
        }
      >
        <p>It may be private now, or gone.</p>
      </ProfileNotice>
    </ProfileThemeWrapper>
  );
}
