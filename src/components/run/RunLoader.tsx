import RunScreen from "./RunScreen";

/** The loading screen: Bit runs until the page is there. Tap to jump. */
export default function RunLoader({ label }: { label: string }) {
  return (
    <RunScreen>
      <p role="status" className="nd-h2 run-loading">
        {label}
      </p>
    </RunScreen>
  );
}
