import Link from "@/components/Link";
import DevLookup from "@/components/landing/arcade/DevLookup";
import RunScreen from "@/components/run/RunScreen";
import type { Metadata } from "next";
import "./not-found.css";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <main>
      <RunScreen scene="edge">
        <div className="run-copy">
          <h1 className="nd-h1">Page not found</h1>
          <DevLookup />
          <div className="nd-row">
            <Link href="/" className="nd-btn">
              Home
            </Link>
            <Link href="/leaderboard" className="nd-btn nd-btn-alt">
              Leaderboard
            </Link>
          </div>
        </div>
      </RunScreen>
    </main>
  );
}
