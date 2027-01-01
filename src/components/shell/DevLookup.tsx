"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { Search } from "lucide-react";
import { parseGitHubLookup } from "@/lib/parse-github-lookup";

/** Jump to anyone's player card from anywhere in the dashboard. */
export default function DevLookup() {
  const t = useTranslations("navigation");
  const router = useRouter();
  const id = useId();
  const [value, setValue] = useState("");
  const [invalid, setInvalid] = useState(false);
  return (
    <form
      role="search"
      aria-label={t("lookup.aria")}
      onSubmit={(event) => {
        event.preventDefault();
        const login = parseGitHubLookup(value);
        if (!login) {
          setInvalid(true);
          return;
        }
        setInvalid(false);
        setValue("");
        router.push(`/u/${login.toLowerCase()}`);
      }}
    >
      <label htmlFor={id} className="sr-only">
        {t("lookup.srLabel")}
      </label>
      <div className="nd-field dash-lookup">
        <input
          id={id}
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            setInvalid(false);
          }}
          placeholder={t("lookup.placeholder")}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={invalid || undefined}
        />
        <button type="submit" aria-label={t("lookup.submitAria")}>
          <Search aria-hidden="true" />
        </button>
      </div>
      {invalid && (
        <p role="alert" className="mt-2 text-[15px]">
          {t("lookup.invalid")}
        </p>
      )}
    </form>
  );
}
