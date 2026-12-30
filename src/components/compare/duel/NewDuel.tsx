"use client";

import { useRouter } from "next/navigation";
import DuelForm from "../arena/DuelForm";

/** The form for the next duel, on a page without the board. */
export default function NewDuel({ left = "" }: { left?: string }) {
  const router = useRouter();
  return (
    <DuelForm
      key={left}
      fighters={[]}
      defaultLeft={left}
      defaultRight=""
      defaultError={null}
      submitLabel="New duel"
      go={(path) => router.push(path)}
    />
  );
}
