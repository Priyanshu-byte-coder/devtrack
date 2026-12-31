/** A small race car in the colour of its lane (`--tone`). */
export default function Car() {
  return (
    <svg
      viewBox="0 0 26 12"
      shapeRendering="crispEdges"
      aria-hidden="true"
      className="race-car"
    >
      <path fill="var(--tone)" d="M0 1h4v2h4V2h8v2h5v1h5v4H0z" />
      <path fill="#05070f" d="M10 3h5v2h-5z" />
      <path fill="#fff" d="M24 6h2v1h-2zM0 4h2v1H0z" />
      <path fill="#454d6c" d="M4 7h5v5H4zM17 7h5v5h-5z" />
      <path fill="#05070f" d="M6 9h1v1H6zM19 9h1v1h-1z" />
    </svg>
  );
}
