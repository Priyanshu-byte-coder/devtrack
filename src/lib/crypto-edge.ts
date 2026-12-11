const KEY_HEX_RE = /^[0-9a-fA-F]{64}$/;

function readEdgeKeyHex(
  envName: "ENCRYPTION_KEY" | "ENCRYPTION_KEY_PREVIOUS"
): string {
  const keyHex = process.env[envName];
  if (!keyHex || !KEY_HEX_RE.test(keyHex)) {
    throw new Error(`${envName} env var must be a 32-byte hex string`);
  }
  return keyHex;
}

function getEdgeDecryptionKeyHexes(): string[] {
  const current = readEdgeKeyHex("ENCRYPTION_KEY");
  if (!process.env.ENCRYPTION_KEY_PREVIOUS) return [current];

  const previous = readEdgeKeyHex("ENCRYPTION_KEY_PREVIOUS");
  return previous.toLowerCase() === current.toLowerCase()
    ? [current]
    : [current, previous];
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(new ArrayBuffer(hex.length / 2));
  for (let i = 0; i < bytes.length; i++) {
    const val = parseInt(hex.substring(i * 2, i * 2 + 2), 16);
    if (Number.isNaN(val)) {
      throw new Error("Invalid hex character in hex string");
    }
    bytes[i] = val;
  }
  return bytes;
}

async function decryptWithEdgeKey(
  keyHex: string,
  ivBytes: Uint8Array<ArrayBuffer>,
  encryptedBytes: Uint8Array<ArrayBuffer>
): Promise<string> {
  const cryptoKey = await globalThis.crypto.subtle.importKey(
    "raw",
    hexToBytes(keyHex),
    { name: "AES-GCM" },
    false,
    ["decrypt"]
  );
  const decryptedBuffer = await globalThis.crypto.subtle.decrypt(
    { name: "AES-GCM", iv: ivBytes, tagLength: 128 },
    cryptoKey,
    encryptedBytes
  );
  return new TextDecoder().decode(decryptedBuffer);
}

export async function decryptTokenEdge(
  encrypted: string,
  iv: string
): Promise<string | null> {
  try {
    const keys = getEdgeDecryptionKeyHexes();

    const hexRegex = /^[0-9a-fA-F]+$/;
    if (!hexRegex.test(encrypted) || encrypted.length % 2 !== 0) {
      throw new Error("Invalid encrypted token hex string");
    }
    if (!hexRegex.test(iv) || iv.length !== 24) {
      throw new Error("Encrypted token IV must be a 12-byte hex string");
    }

    const ivBytes = hexToBytes(iv);
    const encryptedBytes = hexToBytes(encrypted);

    let lastError: unknown;
    for (const keyHex of keys) {
      try {
        return await decryptWithEdgeKey(keyHex, ivBytes, encryptedBytes);
      } catch (error) {
        lastError = error;
      }
    }

    throw lastError;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    console.error("Token decryption on Edge failed:", message);
    return null;
  }
}
