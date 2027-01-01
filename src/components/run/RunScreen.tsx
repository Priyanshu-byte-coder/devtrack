import { headers } from "next/headers";
import type { ComponentProps } from "react";
import Run from "./Run";

/** <Run> for server components: its script runs from the first HTML on. */
export default async function RunScreen(
  props: Omit<ComponentProps<typeof Run>, "nonce">
) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return <Run nonce={nonce} {...props} />;
}
