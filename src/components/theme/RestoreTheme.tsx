"use client";

import { useLayoutEffect } from "react";
import { savedTheme } from "@/components/run/savedTheme";
import { applyTheme, getTheme } from "./theme";

/**
 * A missing page or a failed render makes React build <html> in the browser,
 * where the root layout's head script doesn't run. This puts day back.
 */
export default function RestoreTheme() {
  useLayoutEffect(() => {
    const theme = savedTheme();
    if (theme === "light" && getTheme() !== theme) applyTheme(theme);
  }, []);
  return null;
}
