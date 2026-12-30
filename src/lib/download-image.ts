/** Saves a picture from our own site as a file. */
export async function downloadImage(path: string, filename: string) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`Image: ${res.status}`);
  const href = URL.createObjectURL(await res.blob());
  const link = document.createElement("a");
  link.download = filename;
  link.href = href;
  link.click();
  // Not at once: some browsers start reading only after the click is handled.
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
}
