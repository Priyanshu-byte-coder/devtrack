import Image from "next/image";
import type { GitHubAchievement } from "@/lib/github-achievements";
import { useTranslations } from "next-intl";

interface GitHubAchievementsProps {
  achievements: GitHubAchievement[];
  error?: string | null;
}

export default function GitHubAchievements({
  achievements,
  error = null,
}: GitHubAchievementsProps) {
  const t = useTranslations("achievements");

  return (
    <section className="nd-section" aria-labelledby="achievements-heading">
      <h2 id="achievements-heading" className="nd-h2">
        {t("title")}
      </h2>
      {achievements.length === 0 ? (
        <p className="pf-empty">{t(error ? "loadFailed" : "empty")}</p>
      ) : (
        <ul className="pf-medals">
          {achievements.map((achievement) => (
            <li key={achievement.slug}>
              <a
                href={achievement.url}
                target="_blank"
                rel="noopener noreferrer"
                title={achievement.description}
              >
                <Image
                  src={achievement.imageUrl}
                  alt={t("badgeAlt", { title: achievement.title })}
                  width={120}
                  height={120}
                  loading="lazy"
                />
                <span>{achievement.title}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
