import { headers } from "next/headers";
import type { ComponentProps } from "react";
import Kart from "./Kart";

/** <Kart> for server components: its script runs from the first HTML on. */
export default async function KartScreen(
  props: Omit<ComponentProps<typeof Kart>, "nonce">
) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return <Kart nonce={nonce} {...props} />;
}
