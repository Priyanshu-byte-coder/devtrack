/**
 * Waits for each family in a CSS font-family list, one by one. A family that
 * can't load is skipped instead of failing the whole wait: next/font's
 * "<Name> Fallback" faces point at local("Arial"), which most Linux systems
 * don't have, and Firefox then rejects a combined document.fonts.load() with
 * a NetworkError. The scene would go flat over a fallback it never uses.
 */
export async function loadFonts(size: string, families: string) {
  const list = families
    .split(",")
    .map((family) => family.trim())
    .filter(Boolean);
  await Promise.all(
    list.map((family) =>
      document.fonts.load(`${size} ${family}`).catch(() => [])
    )
  );
}
