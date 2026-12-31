import type { ReactNode } from "react";

/**
 * The slot the resume comes out of. Without a resume there is blank paper in
 * it, which feeds while one is being written.
 */
export default function Printer({
  printing = false,
  children,
}: {
  printing?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="cv-printer" data-printing={printing || undefined}>
      <div className="cv-slot" aria-hidden="true">
        <i />
      </div>
      <div className="cv-tray">
        {children ?? (
          <div className="cv-paper cv-blank" aria-hidden="true">
            {[60, 38, 0, 94, 88, 97, 52, 0, 34, 90, 96, 71].map((width, i) => (
              <span key={i} style={{ width: `${width}%` }} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
