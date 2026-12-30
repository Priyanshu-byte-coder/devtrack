"use client";

import type { ReactNode } from "react";
import { SessionProvider } from "next-auth/react";
import { AccountProvider } from "@/components/AccountContext";
import { ThemeProvider } from "@/components/ThemeContext";
import BackToTopButton from "@/components/BackToTopButton";
import Buddy from "@/components/buddy/Buddy";
import GlobalKeyboardShortcuts, {
  ShortcutsProvider,
} from "@/components/GlobalKeyboardShortcuts";
import SmoothScroll from "@/components/SmoothScroll";
import MotionProvider from "@/components/motion/MotionProvider";

export default function Providers({ children }: { children: ReactNode }) {
  return (
    // No refetch on tab focus: each one was a function invocation for every
    // visitor, signed in or not. Sign-in and sign-out still update all tabs.
    <SessionProvider refetchOnWindowFocus={false}>
      <AccountProvider>
        <ThemeProvider>
          <MotionProvider>
            <ShortcutsProvider>
              {children}
              <SmoothScroll />
              <BackToTopButton />
              <Buddy />
              <GlobalKeyboardShortcuts />
            </ShortcutsProvider>
          </MotionProvider>
        </ThemeProvider>
      </AccountProvider>
    </SessionProvider>
  );
}
