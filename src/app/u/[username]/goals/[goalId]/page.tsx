import Link from "@/components/Link";
import PageHero from "@/components/nd/PageHero";
import ProfileNotice from "@/components/profile/ProfileNotice";
import StillWheel from "@/components/profile/StillWheel";
import ProfileThemeWrapper from "@/components/ProfileThemeWrapper";
import { supabaseAdmin } from "@/lib/supabase";
import { getLocale } from "next-intl/server";
import { formatDate as formatAppDate } from "@/lib/date-utils";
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


export async function generateMetadata({
  params,
}: {
  params: Promise<{ username: string; goalId: string }>;
}) {
  const { username } = await params;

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
  const locale = await getLocale();

  const { data: user, error: userError } = await supabaseAdmin
    .from("users")
    .select("id,github_login")
    .ilike("github_login", username)
    .single();

  if (userError || !user) {
    return <GoalUnavailable username={username} />;
  }

  const { data: goal, error: goalError } = await supabaseAdmin
    .from("goals")
    .select(
      "id,user_id,title,target,current,unit,recurrence,deadline,is_public,created_at,updated_at"
    )
    .eq("id", goalId)
    .eq("user_id", user.id)
    .eq("is_public", true)
    .single();

  if (goalError || !goal) {
    return <GoalUnavailable username={username} />;
  }

  const sharedGoal = goal as PublicGoal;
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
              <dd>{sharedGoal.deadline
                  ? formatAppDate(sharedGoal.deadline, locale, { timeZone: "UTC" })
                  : "No deadline"}</dd>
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
