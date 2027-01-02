"use client";

import { useRouter } from "next/navigation";
import { startTransition, useEffect } from "react";

export default function AdminError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const router = useRouter();
  useEffect(() => {
    console.error("[admin]", error);
  }, [error]);

  return (
    <div role="alert" className="adm-panel">
      <h1>This page didn&apos;t load</h1>
      <p className="adm-note">
        The database didn&apos;t answer, or the admin migration isn&apos;t
        applied yet. Nothing was changed.
        {error.digest && ` Error ${error.digest}.`}
      </p>
      <button
        type="button"
        className="adm-btn"
        data-primary
        onClick={() =>
          startTransition(() => {
            router.refresh();
            reset();
          })
        }
      >
        Try again
      </button>
    </div>
  );
}
