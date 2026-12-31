"use client";

import { useTranslations } from "next-intl";
import { useBitOnStage } from "@/components/buddy/useBitOnStage";
import PropStage from "@/components/nd/PropStage";
import { early } from "@/components/nd/stage/early";

const load = early(() => import("./train").then((m) => m.createTrain));

/** The pull request page's 3D object, for <PageHero stage>. */
export default function TrainStage() {
  const t = useTranslations("pullRequests");
  useBitOnStage();
  return (
    <PropStage
      load={load}
      data={{ merged: t("filters.merged"), open: t("filters.open") }}
    />
  );
}
