import type { ReactNode } from "react";
import { NextIntlClientProvider } from "next-intl";
import { getRequestLocale } from "@/i18n/locale";
import {
  SHELL_NAMESPACES,
  getMessagesForLocale,
  pickMessages,
} from "@/i18n/messages";

/**
 * Hands the client components below it the translations they use.
 *
 * The root layout sends only the shell namespaces, because every message
 * travels inside the page's HTML: all of them added ~80 KB (~25 KB
 * compressed) to every public page. A route whose client components use
 * other namespaces wraps itself in this; "all" is for the signed-in app.
 */
export default async function IntlScope({
  namespaces,
  children,
}: {
  namespaces: readonly string[] | "all";
  children: ReactNode;
}) {
  const locale = await getRequestLocale();
  const messages = await getMessagesForLocale(locale);
  return (
    <NextIntlClientProvider
      locale={locale}
      messages={
        namespaces === "all"
          ? messages
          : pickMessages(messages, [...SHELL_NAMESPACES, ...namespaces])
      }
    >
      {children}
    </NextIntlClientProvider>
  );
}
