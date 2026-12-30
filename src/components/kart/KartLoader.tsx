import KartScreen from "./KartScreen";

/** The loading screen: Bit races until the page is there. Steer if you like. */
export default function KartLoader({ label }: { label: string }) {
  return (
    <KartScreen>
      <p role="status" className="nd-h2 kart-loading">
        {label}
      </p>
    </KartScreen>
  );
}
