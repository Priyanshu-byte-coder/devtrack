import type { Metadata } from "next";
import IntlScope from "@/components/IntlScope";

// The page is a client component, so its tab title lives here.
export const metadata: Metadata = { title: "Sign in" };

export default function SignInLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <IntlScope namespaces={["auth"]}>{children}</IntlScope>;
}
