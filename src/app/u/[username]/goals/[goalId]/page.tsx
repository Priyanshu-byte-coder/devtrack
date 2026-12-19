import Link from "@/components/Link";
import ProfileThemeWrapper from "@/components/ProfileThemeWrapper";
import { supabaseAdmin } from "@/lib/supabase";
import { getGoalProgressPercent } from "@/lib/goals/share";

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
      <main className="min-h-screen bg-[var(--background)] px-4 py-10 text-[var(--foreground)] md:px-8">
        <div className="mx-auto w-full max-w-2xl">
          <div className="px-frame bg-[var(--card)] p-5 text-[var(--card-foreground)] sm:p-6 md:p-8">
            <div className="mb-6">
              <p className="font-pixel text-[10px] uppercase tracking-[0.16em] text-[var(--accent)]">
                Shared DevTrack Goal
              </p>
              <h1 className="mt-2 break-words font-pixel text-[clamp(1.25rem,4vw,1.875rem)] uppercase leading-snug tracking-[0.04em] text-[var(--card-foreground)] [overflow-wrap:anywhere]">
                {sharedGoal.title}
              </h1>
              <p className="mt-2 break-words text-sm text-[var(--muted-foreground)] [overflow-wrap:anywhere]">
                @{user.github_login}
              </p>
            </div>

            <div className="mb-6">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="font-pixel text-[11px] uppercase tracking-[0.14em] text-[var(--card-foreground)]">
                  Progress
                </span>
                <span className="font-pixel text-xs tabular-nums text-[var(--accent)]">
                  {progress}%
                </span>
              </div>

              <div
                role="progressbar"
                aria-label="Goal progress"
                aria-valuenow={progress}
                aria-valuemin={0}
                aria-valuemax={100}
                className="h-3 w-full overflow-hidden border border-[var(--border)] bg-[var(--control)]"
              >
                <div
                  className="h-full bg-[var(--accent)]"
                  style={{ width: `${progress}%` }}
                />
              </div>

              <p className="mt-3 break-words text-sm text-[var(--muted-foreground)]">
                {sharedGoal.current} / {sharedGoal.target} {sharedGoal.unit}
              </p>
            </div>

            <div className="grid gap-3 border border-[var(--border)] bg-[var(--control)] p-4 text-sm md:grid-cols-2">
              <div>
                <p className="font-pixel text-[10px] uppercase tracking-[0.14em] text-[var(--muted-foreground)]">
                  Deadline
                </p>
                <p className="mt-1 font-medium text-[var(--card-foreground)]">
                  {formatDate(sharedGoal.deadline)}
                </p>
              </div>

              <div>
                <p className="font-pixel text-[10px] uppercase tracking-[0.14em] text-[var(--muted-foreground)]">
                  Recurrence
                </p>
                <p className="mt-1 font-medium capitalize text-[var(--card-foreground)]">
                  {sharedGoal.recurrence ?? "none"}
                </p>
              </div>
            </div>

            <div className="mt-6 flex flex-wrap gap-3">
              <Link
                href={`/u/${encodeURIComponent(user.github_login)}`}
                className="px-btn px-btn-sm px-btn-ghost w-[calc(100%-8px)] max-w-full justify-center whitespace-normal text-center sm:w-auto"
              >
                View public profile
              </Link>

              <Link
                href="/"
                className="px-btn px-btn-sm w-[calc(100%-8px)] max-w-full justify-center whitespace-normal text-center sm:w-auto"
              >
                Create your own goals
              </Link>
            </div>
          </div>
        </div>
      </main>
    </ProfileThemeWrapper>
  );
}

function GoalUnavailable({ username }: { username: string }) {
  return (
    <ProfileThemeWrapper>
      <main className="flex min-h-screen items-center justify-center bg-[var(--background)] px-4 py-10 text-[var(--foreground)]">
        <div className="w-full max-w-md">
          <div className="px-frame bg-[var(--card)] p-6 text-center text-[var(--card-foreground)] sm:p-8">
            <h1 className="font-pixel text-[clamp(1.25rem,4vw,1.75rem)] uppercase leading-snug tracking-[0.04em] text-[var(--card-foreground)]">
              Goal Not Available
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-[var(--muted-foreground)]">
              This goal is private, revoked, or does not exist.
            </p>
            <Link
              href={`/u/${encodeURIComponent(username)}`}
              className="px-btn px-btn-sm mt-6 w-[calc(100%-8px)] max-w-full justify-center whitespace-normal text-center sm:w-auto"
            >
              Back to profile
            </Link>
          </div>
        </div>
      </main>
    </ProfileThemeWrapper>
  );
}
