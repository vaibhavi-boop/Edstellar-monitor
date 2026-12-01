"use client";
import { ThemeProvider as NextThemes } from "next-themes";

// next-themes renders an inline <script> that applies the theme before first paint. It must run from the
// server HTML; on the client React 19 warns about rendering a <script>, so mark it as a data block there
// (the script tag already has suppressHydrationWarning, so the differing type is not a hydration error).
const scriptProps = { type: typeof window === "undefined" ? "text/javascript" : "application/json" };

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  return (
    <NextThemes attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange scriptProps={scriptProps}>
      {children}
    </NextThemes>
  );
}
