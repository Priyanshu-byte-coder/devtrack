"use client";

import PropStage from "@/components/nd/PropStage";

const load = () => import("./stage/book").then((m) => m.createBook);

/** The guides' 3D object, for <PageHero stage>: one spread per guide. */
export default function BookStage({ slugs }: { slugs: string[] }) {
  return <PropStage load={load} data={slugs} />;
}
