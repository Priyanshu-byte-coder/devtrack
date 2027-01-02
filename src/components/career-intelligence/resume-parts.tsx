import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Plus, Trash2 } from "lucide-react";
import { CopyFeedback } from "@/components/ui/copy-feedback";

/** Changes one list of the resume and hands the whole new list on. */
export function listEditor<T>(items: T[], save: (items: T[]) => void) {
  return {
    set: (index: number, change: Partial<T>) =>
      save(
        items.map((item, i) => (i === index ? { ...item, ...change } : item))
      ),
    add: (item: T) => save([...items, item]),
    remove: (index: number) => save(items.filter((_, i) => i !== index)),
  };
}

export function PartHeading({
  title,
  copyTitle,
  copied,
  onCopy,
}: {
  title: string;
  copyTitle: string;
  copied: boolean;
  onCopy: () => void;
}) {
  const hq = useTranslations("hq");
  return (
    <div className="cv-part">
      <h3>{title}</h3>
      <button
        type="button"
        onClick={onCopy}
        title={copyTitle}
        aria-label={copyTitle}
      >
        <CopyFeedback
          copied={copied}
          iconOnly
          copiedLabel={hq("copied")}
          copiedClassName=""
          iconClassName="h-5 w-5"
        />
      </button>
    </div>
  );
}

/** A labelled field on the paper. */
export function PaperInput({
  label,
  placeholder,
  value,
  onChange,
  ...rest
}: {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
} & Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  "onChange" | "value" | "placeholder"
>) {
  return (
    <input
      type="text"
      autoComplete="off"
      aria-label={label}
      placeholder={placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      {...rest}
    />
  );
}

export function PaperText({
  label,
  value,
  onChange,
  ...rest
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
} & Omit<
  React.TextareaHTMLAttributes<HTMLTextAreaElement>,
  "onChange" | "value"
>) {
  return (
    <textarea
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      {...rest}
    />
  );
}

export function AddButton({
  onClick,
  children,
}: {
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button type="button" onClick={onClick} className="cv-add">
      <Plus aria-hidden="true" />
      {children}
    </button>
  );
}

export function DeleteButton({
  onClick,
  label,
}: {
  onClick: () => void;
  label: string;
}) {
  return (
    <button type="button" onClick={onClick} className="cv-delete">
      <Trash2 aria-hidden="true" />
      {label}
    </button>
  );
}

export function Technologies({ names }: { names: string[] }) {
  if (names.length === 0) return null;
  return (
    <ul className="cv-techs">
      {names.map((name, i) => (
        <li key={`${name}-${i}`}>{name}</li>
      ))}
    </ul>
  );
}
