"use client";

import { useRouter } from "next/navigation";
import DuelForm from "./DuelForm";

/** The duel form on its own, for the full duel page. */
export default function Rematch({
  left = "",
  label = "New duel",
}: {
  left?: string;
  label?: string;
}) {
  const router = useRouter();
  return (
    <DuelForm
      fighters={[]}
      defaultLeft={left}
      defaultRight=""
      defaultError={null}
      submitLabel={label}
      go={(path) => router.push(path)}
    />
  );
}
