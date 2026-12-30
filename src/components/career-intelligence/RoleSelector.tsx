"use client";

import React, { useId, useState } from "react";
import {
  Brain,
  Layout,
  Server,
  Layers,
  Settings,
  BarChart3,
} from "lucide-react";
import { useTranslations } from "next-intl";
import type { TargetRole } from "@/types/cv-types";

interface RoleCard {
  role: TargetRole;
  icon: React.ComponentType<{ className?: string }>;
  key:
    | "machineLearningEngineer"
    | "frontendDeveloper"
    | "backendDeveloper"
    | "fullStackDeveloper"
    | "devOpsEngineer"
    | "dataAnalyst";
}

const PRESET_ROLES: RoleCard[] = [
  {
    role: "Machine Learning Engineer",
    icon: Brain,
    key: "machineLearningEngineer",
  },
  {
    role: "Frontend Developer",
    icon: Layout,
    key: "frontendDeveloper",
  },
  {
    role: "Backend Developer",
    icon: Server,
    key: "backendDeveloper",
  },
  {
    role: "Full Stack Developer",
    icon: Layers,
    key: "fullStackDeveloper",
  },
  {
    role: "DevOps Engineer",
    icon: Settings,
    key: "devOpsEngineer",
  },
  {
    role: "Data Analyst",
    icon: BarChart3,
    key: "dataAnalyst",
  },
];

interface RoleSelectorProps {
  selectedRole: TargetRole | null;
  onRoleSelect: (role: TargetRole) => void;
  disabled?: boolean;
}

export default function RoleSelector({
  selectedRole,
  onRoleSelect,
  disabled = false,
}: RoleSelectorProps) {
  const t = useTranslations("careerIntelligence");
  const customRoleInputId = useId();
  const customRoleDescriptionId = useId();
  const [customRoleText, setCustomRoleText] = useState("");

  const isCustom =
    !!selectedRole && !PRESET_ROLES.some(({ role }) => role === selectedRole);

  const handleCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (customRoleText.trim()) {
      onRoleSelect(customRoleText.trim());
    }
  };

  return (
    <div className="grid gap-6">
      <div className="cv-roles">
        {PRESET_ROLES.map(({ role, key, icon: Icon }) => (
          <button
            key={role}
            type="button"
            disabled={disabled}
            aria-pressed={selectedRole === role}
            onClick={() => onRoleSelect(role)}
          >
            <Icon aria-hidden="true" />
            <span>
              <strong>{t(`roles.preset.${key}.title`)}</strong>
              {t(`roles.preset.${key}.description`)}
            </span>
          </button>
        ))}
      </div>

      <form onSubmit={handleCustomSubmit}>
        <label htmlFor={customRoleInputId} className="cv-group">
          {t("roles.custom.title")}
        </label>
        <p id={customRoleDescriptionId}>{t("roles.custom.description")}</p>
        <div className="cv-custom">
          <span className="nd-field">
            <input
              id={customRoleInputId}
              aria-describedby={customRoleDescriptionId}
              type="text"
              disabled={disabled}
              value={customRoleText}
              onChange={(e) => setCustomRoleText(e.target.value)}
              placeholder={t("roles.custom.placeholder")}
            />
          </span>
          <button
            type="submit"
            disabled={disabled || !customRoleText.trim()}
            className="nd-btn nd-btn-alt"
          >
            {t("roles.custom.button")}
          </button>
        </div>
        {isCustom && (
          <p className="mt-3 font-semibold text-[var(--nav-c)]">
            {t("roles.custom.selected", { role: selectedRole })}
          </p>
        )}
      </form>
    </div>
  );
}
