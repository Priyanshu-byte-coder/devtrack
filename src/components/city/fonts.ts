import { Gasoek_One, Martian_Mono } from "next/font/google";

/** The city's two typefaces: signs and headings, then everything else. */
const sign = Gasoek_One({
  subsets: ["latin"],
  weight: "400",
  variable: "--font-sign",
  display: "swap",
});
const text = Martian_Mono({
  subsets: ["latin"],
  axes: ["wdth"],
  variable: "--font-text",
  display: "swap",
});

export const cityFonts = `${sign.variable} ${text.variable}`;
