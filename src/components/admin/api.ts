/** Calls an /api/admin route. Returns what went wrong, or null. */
export async function send(
  url: string,
  method: "POST" | "DELETE",
  body?: object
): Promise<string | null> {
  try {
    const response = await fetch(url, {
      method,
      ...(body && {
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    });
    if (response.ok) return null;
    const answer = await response.json().catch(() => null);
    return answer?.error ?? "Something went wrong. Try again.";
  } catch {
    return "Couldn't reach DevTrack. Check your connection and try again.";
  }
}
