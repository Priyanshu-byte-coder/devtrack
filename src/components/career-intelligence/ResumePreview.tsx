"use client";

import { useState } from "react";
import { Edit2, Eye } from "lucide-react";
import { toast } from "sonner";
import { useLocale, useTranslations } from "next-intl";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { useCopyToClipboard } from "@/hooks/useCopyToClipboard";
import { safeHttpUrl } from "@/lib/safe-url";
import type {
  ContributionClassification,
  ResumeContent,
} from "@/types/cv-types";
import LineEvidence from "./LineEvidence";
import Printer from "./Printer";
import {
  AddButton,
  DeleteButton,
  listEditor,
  PaperInput,
  PaperText,
  PartHeading,
  Technologies,
} from "./resume-parts";

interface ResumePreviewProps {
  content: ResumeContent;
  /** The GitHub data behind the resume. Without it, lines aren't explained. */
  analysis?: ContributionClassification | null;
  onContentChange: (content: ResumeContent) => void;
}

const PRESET_ROLE_KEYS: Record<string, string> = {
  "Machine Learning Engineer": "machineLearningEngineer",
  "Frontend Developer": "frontendDeveloper",
  "Backend Developer": "backendDeveloper",
  "Full Stack Developer": "fullStackDeveloper",
  "DevOps Engineer": "devOpsEngineer",
  "Data Analyst": "dataAnalyst",
};

const PARTS = ["summary", "experience", "projects", "skills"] as const;

/** The resume on paper, fresh out of the printer, to read or to edit. */
export default function ResumePreview({
  content,
  analysis,
  onContentChange,
}: ResumePreviewProps) {
  const t = useTranslations("careerIntelligence");
  const hq = useTranslations("hq");
  const format = new Intl.NumberFormat(useLocale());
  const [editing, setEditing] = useState(false);
  const { copy, isCopied } = useCopyToClipboard();

  const role = PRESET_ROLE_KEYS[content.role]
    ? t(`roles.preset.${PRESET_ROLE_KEYS[content.role]}.title`)
    : content.role;

  const bullets = listEditor(content.bulletPoints, (bulletPoints) =>
    onContentChange({ ...content, bulletPoints })
  );
  const projects = listEditor(
    content.projectDescriptions,
    (projectDescriptions) =>
      onContentChange({ ...content, projectDescriptions })
  );
  const skills = listEditor(content.skills, (skills) =>
    onContentChange({ ...content, skills })
  );

  const heading = (part: (typeof PARTS)[number], text: string) => (
    <PartHeading
      title={t(`preview.${part}.title`)}
      copyTitle={t(`preview.${part}.copyTitle`)}
      copied={isCopied(part)}
      onCopy={async () => {
        if (!(await copy(text, part)))
          toast.error(t("errors.copySectionFailed"));
      }}
    />
  );

  return (
    <Tabs defaultValue="summary">
      <div className="cv-bar">
        <p>{t("preview.tailoredTo", { role })}</p>
        <button
          type="button"
          onClick={() => setEditing(!editing)}
          className="nd-line nd-chip"
        >
          {editing ? (
            <Eye aria-hidden="true" className="h-5 w-5" />
          ) : (
            <Edit2 aria-hidden="true" className="h-5 w-5" />
          )}
          {editing ? t("preview.previewMode") : t("preview.editContent")}
        </button>
      </div>
      <TabsList className="cv-tabs">
        {PARTS.map((part) => (
          <TabsTrigger key={part} value={part} className="whitespace-normal">
            {t(`preview.tabs.${part}`)}
          </TabsTrigger>
        ))}
      </TabsList>

      <Printer>
        <div className="cv-paper" key={content.role + content.generatedAt}>
          <TabsContent value="summary">
            {heading("summary", content.professionalSummary)}
            {editing ? (
              <PaperText
                name="professionalSummary"
                label={t("preview.summary.ariaLabel")}
                value={content.professionalSummary}
                onChange={(professionalSummary) =>
                  onContentChange({ ...content, professionalSummary })
                }
                rows={9}
              />
            ) : (
              <p className="whitespace-pre-wrap">
                {content.professionalSummary}
              </p>
            )}
          </TabsContent>

          <TabsContent value="experience">
            {heading(
              "experience",
              content.bulletPoints
                .map((bullet) => `- ${bullet.text}`)
                .join("\n")
            )}
            <ul className="cv-rows">
              {content.bulletPoints.map((bullet, i) => (
                <li key={i}>
                  {editing ? (
                    <>
                      <PaperInput
                        name={`bullet-repo-${i}`}
                        label={t("preview.experience.repoAria")}
                        placeholder={t("preview.experience.repoPlaceholder")}
                        spellCheck={false}
                        value={bullet.repository}
                        onChange={(repository) =>
                          bullets.set(i, { repository })
                        }
                      />
                      <PaperText
                        name={`bullet-text-${i}`}
                        label={t("preview.experience.bulletAria")}
                        placeholder={t("preview.experience.bulletPlaceholder")}
                        value={bullet.text}
                        onChange={(text) => bullets.set(i, { text })}
                      />
                    </>
                  ) : (
                    <>
                      <p className="cv-dot">{bullet.text}</p>
                      <p className="cv-tags">
                        <strong>
                          {bullet.repository ||
                            t("preview.experience.generalContribution")}
                        </strong>
                        <span>
                          {t("preview.experience.aiConfidence", {
                            confidence: format.format(bullet.confidence),
                          })}
                        </span>
                      </p>
                    </>
                  )}
                  <Technologies names={bullet.technologies} />
                  {analysis && (
                    <LineEvidence bullet={bullet} analysis={analysis} />
                  )}
                  {editing && (
                    <DeleteButton
                      label={t("preview.experience.deleteBullet")}
                      onClick={() => bullets.remove(i)}
                    />
                  )}
                </li>
              ))}
            </ul>
            {editing && (
              <AddButton
                onClick={() =>
                  bullets.add({
                    text: t("preview.experience.newBulletText"),
                    repository: "",
                    confidence: 100,
                    technologies: [],
                  })
                }
              >
                {t("preview.experience.addBullet")}
              </AddButton>
            )}
          </TabsContent>

          <TabsContent value="projects">
            {heading(
              "projects",
              content.projectDescriptions
                .map(
                  (p) =>
                    `### ${p.name}\n${p.description}\n${p.highlights.map((h) => `- ${h}`).join("\n")}`
                )
                .join("\n\n")
            )}
            <ul className="cv-rows">
              {content.projectDescriptions.map((project, i) => (
                <li key={i}>
                  {editing ? (
                    <>
                      <PaperInput
                        name={`project-name-${i}`}
                        label={t("preview.projects.nameAria")}
                        placeholder={t("preview.projects.namePlaceholder")}
                        value={project.name}
                        onChange={(name) => projects.set(i, { name })}
                      />
                      <PaperInput
                        type="url"
                        inputMode="url"
                        name={`project-url-${i}`}
                        label={t("preview.projects.urlAria")}
                        placeholder={t("preview.projects.urlPlaceholder")}
                        spellCheck={false}
                        value={project.url}
                        onChange={(url) => projects.set(i, { url })}
                      />
                    </>
                  ) : (
                    <ProjectName name={project.name} url={project.url} />
                  )}
                  <p className="cv-tags">{project.nameWithOwner}</p>
                  {editing ? (
                    <PaperText
                      name={`project-description-${i}`}
                      label={t("preview.projects.descAria")}
                      placeholder={t("preview.projects.descPlaceholder")}
                      value={project.description}
                      onChange={(description) =>
                        projects.set(i, { description })
                      }
                    />
                  ) : (
                    <p>{project.description}</p>
                  )}
                  {project.highlights.map((highlight, h) => (
                    <p key={h} className="cv-dot">
                      {highlight}
                    </p>
                  ))}
                  <Technologies names={project.technologies} />
                  {editing && (
                    <DeleteButton
                      label={t("preview.projects.deleteProject")}
                      onClick={() => projects.remove(i)}
                    />
                  )}
                </li>
              ))}
            </ul>
            {editing && (
              <AddButton
                onClick={() =>
                  projects.add({
                    name: t("preview.projects.newProjectName"),
                    nameWithOwner: "owner/repo",
                    url: "https://github.com/",
                    description: t("preview.projects.newProjectDesc"),
                    highlights: [],
                    technologies: [],
                  })
                }
              >
                {t("preview.projects.addProject")}
              </AddButton>
            )}
          </TabsContent>

          <TabsContent value="skills">
            {heading(
              "skills",
              [
                content.skillSummary,
                content.skills
                  .map((c) => `${c.category}: ${c.skills.join(", ")}`)
                  .join("\n"),
              ]
                .filter(Boolean)
                .join("\n\n")
            )}
            {editing ? (
              <PaperText
                name="skillSummary"
                label={t("preview.skills.summaryAria")}
                placeholder={t("preview.skills.summaryPlaceholder")}
                value={content.skillSummary}
                onChange={(skillSummary) =>
                  onContentChange({ ...content, skillSummary })
                }
              />
            ) : (
              content.skillSummary && <p>{content.skillSummary}</p>
            )}
            <ul className="cv-rows">
              {content.skills.map((group, i) => (
                <li key={i}>
                  {editing ? (
                    <>
                      <PaperInput
                        name={`skill-category-${i}`}
                        label={t("preview.skills.categoryAria")}
                        placeholder={t("preview.skills.categoryPlaceholder")}
                        value={group.category}
                        onChange={(category) => skills.set(i, { category })}
                      />
                      <PaperInput
                        name={`skill-items-${i}`}
                        label={t("preview.skills.itemsAria")}
                        placeholder={t("preview.skills.itemsPlaceholder")}
                        value={group.skills.join(", ")}
                        onChange={(value) =>
                          skills.set(i, {
                            skills: value.split(",").map((s) => s.trim()),
                          })
                        }
                        onBlur={() =>
                          skills.set(i, { skills: filled(group.skills) })
                        }
                      />
                      <DeleteButton
                        label={t("preview.skills.deleteCategory")}
                        onClick={() => skills.remove(i)}
                      />
                    </>
                  ) : (
                    <>
                      <h4>{group.category}</h4>
                      <Technologies names={filled(group.skills)} />
                    </>
                  )}
                </li>
              ))}
            </ul>
            {editing && (
              <AddButton
                onClick={() =>
                  skills.add({
                    category: t("preview.skills.newCategoryTitle"),
                    skills: [1, 2].map((number) =>
                      hq("resume.newSkill", { number })
                    ),
                  })
                }
              >
                {t("preview.skills.addCategory")}
              </AddButton>
            )}
          </TabsContent>
        </div>
      </Printer>
    </Tabs>
  );
}

const filled = (names: string[]) =>
  names.map((name) => name.trim()).filter(Boolean);

function ProjectName({ name, url }: { name: string; url: string }) {
  const href = safeHttpUrl(url);
  return (
    <h4>
      {href && /^https?:\/\//.test(href) ? (
        <a href={href} target="_blank" rel="noopener noreferrer">
          {name}
        </a>
      ) : (
        <span>{name}</span>
      )}
    </h4>
  );
}
