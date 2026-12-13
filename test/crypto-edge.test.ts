import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { decryptTokenEdge } from "@/lib/crypto-edge";

// A valid 32-byte hex string (64 hex chars)
const VALID_KEY = "a".repeat(64);

// Helper: encrypt plaintext using Web Crypto API so we have a valid ciphertext
async function encrypt(
  plaintext: string,
  keyHex: string
): Promise<{ encrypted: string; iv: string }> {
  const hexToBytes = (hex: string) => {
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = parseInt(hex.substring(i * 2, i * 2 + 2), 16);
    }
    return bytes;
  };

  const keyBytes = hexToBytes(keyHex);
  const ivBytes = globalThis.crypto.getRandomValues(new Uint8Array(12));

  const cryptoKey = await globalThis.crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "AES-GCM" },
    false,
    ["encrypt"]
  );

  const encryptedBuffer = await globalThis.crypto.subtle.encrypt(
    { name: "AES-GCM", iv: ivBytes, tagLength: 128 },
    cryptoKey,
    new TextEncoder().encode(plaintext)
  );

  const encryptedHex = Buffer.from(new Uint8Array(encryptedBuffer)).toString(
    "hex"
  );
  const ivHex = Buffer.from(ivBytes).toString("hex");

  return { encrypted: encryptedHex, iv: ivHex };
}

describe("decryptTokenEdge", () => {
  let validCipher: { encrypted: string; iv: string };

  beforeAll(async () => {
    validCipher = await encrypt("my-secret-token", VALID_KEY);
  });

  beforeEach(() => {
    vi.resetModules();
    process.env.ENCRYPTION_KEY = VALID_KEY;
    delete process.env.ENCRYPTION_KEY_PREVIOUS;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("returns null when ENCRYPTION_KEY is missing", async () => {
    delete process.env.ENCRYPTION_KEY;
    const result = await decryptTokenEdge(
      validCipher.encrypted,
      validCipher.iv
    );
    expect(result).toBeNull();
  });

  it("returns null when ENCRYPTION_KEY is wrong length", async () => {
    process.env.ENCRYPTION_KEY = "abc123";
    const result = await decryptTokenEdge(
      validCipher.encrypted,
      validCipher.iv
    );
    expect(result).toBeNull();
  });

  it("returns null when ENCRYPTION_KEY has non-hex characters", async () => {
    process.env.ENCRYPTION_KEY = "g".repeat(64);
    const result = await decryptTokenEdge(
      validCipher.encrypted,
      validCipher.iv
    );
    expect(result).toBeNull();
  });

  it("returns null when ENCRYPTION_KEY is too short", async () => {
    process.env.ENCRYPTION_KEY = "a".repeat(63);
    const result = await decryptTokenEdge(
      validCipher.encrypted,
      validCipher.iv
    );
    expect(result).toBeNull();
  });

  it("returns null when encrypted string contains non-hex characters", async () => {
    const result = await decryptTokenEdge("xyz".repeat(16), validCipher.iv);
    expect(result).toBeNull();
  });

  it("returns null when encrypted string has odd length", async () => {
    const result = await decryptTokenEdge("a".repeat(63), validCipher.iv);
    expect(result).toBeNull();
  });

  it("returns null when IV has wrong length (not 24 hex chars)", async () => {
    const result = await decryptTokenEdge(
      validCipher.encrypted,
      "a".repeat(20)
    );
    expect(result).toBeNull();
  });

  it("returns null when IV contains non-hex characters", async () => {
    const result = await decryptTokenEdge(
      validCipher.encrypted,
      "xyz".repeat(6)
    );
    expect(result).toBeNull();
  });

  it("returns null when ciphertext is tampered (wrong last byte)", async () => {
    // Flip a bit of the last byte. Overwriting it with a fixed value is a
    // no-op whenever that byte already has that value (1 run in 256).
    const lastByte = parseInt(validCipher.encrypted.slice(-2), 16);
    const tampered =
      validCipher.encrypted.slice(0, -2) +
      (lastByte ^ 0x01).toString(16).padStart(2, "0");
    const result = await decryptTokenEdge(tampered, validCipher.iv);
    expect(result).toBeNull();
  });

  it("returns the original plaintext on valid roundtrip", async () => {
    const result = await decryptTokenEdge(
      validCipher.encrypted,
      validCipher.iv
    );
    expect(result).toBe("my-secret-token");
  });

  it("handles unicode plaintext correctly", async () => {
    const unicodeCipher = await encrypt(
      "token-with-unicode-\u4e2d\u6587-\uD83D\uDE00",
      VALID_KEY
    );
    const result = await decryptTokenEdge(
      unicodeCipher.encrypted,
      unicodeCipher.iv
    );
    expect(result).toBe("token-with-unicode-\u4e2d\u6587-\uD83D\uDE00");
  });

  it("handles empty string plaintext", async () => {
    const emptyCipher = await encrypt("", VALID_KEY);
    const result = await decryptTokenEdge(
      emptyCipher.encrypted,
      emptyCipher.iv
    );
    expect(result).toBe("");
  });

  it("handles long plaintext correctly", async () => {
    const longPlaintext = "x".repeat(10000);
    const longCipher = await encrypt(longPlaintext, VALID_KEY);
    const result = await decryptTokenEdge(longCipher.encrypted, longCipher.iv);
    expect(result).toBe(longPlaintext);
  });

  it("returns null when crypto.subtle.decrypt throws", async () => {
    const importKeySpy = vi.fn().mockResolvedValue("mock-crypto-key");
    const decryptSpy = vi.fn().mockRejectedValue(new Error("decrypt failed"));

    vi.stubGlobal("crypto", {
      ...globalThis.crypto,
      subtle: {
        ...globalThis.crypto.subtle,
        importKey: importKeySpy,
        decrypt: decryptSpy,
      },
    });

    const result = await decryptTokenEdge(
      validCipher.encrypted,
      validCipher.iv
    );

    expect(result).toBeNull();
    expect(decryptSpy).toHaveBeenCalledTimes(1);
  });

  it("calls crypto.subtle.importKey and crypto.subtle.decrypt with the correct parameters", async () => {
    const importKeySpy = vi.fn().mockResolvedValue("mock-crypto-key");
    const decryptSpy = vi
      .fn()
      .mockResolvedValue(new TextEncoder().encode("decrypted-value").buffer);

    vi.stubGlobal("crypto", {
      ...globalThis.crypto,
      subtle: {
        ...globalThis.crypto.subtle,
        importKey: importKeySpy,
        decrypt: decryptSpy,
      },
    });

    const result = await decryptTokenEdge(
      validCipher.encrypted,
      validCipher.iv
    );

    expect(result).toBe("decrypted-value");

    expect(importKeySpy).toHaveBeenCalledTimes(1);
    expect(importKeySpy).toHaveBeenCalledWith(
      "raw",
      expect.any(Uint8Array),
      { name: "AES-GCM" },
      false,
      ["decrypt"]
    );
    const [, importedKeyBytes] = importKeySpy.mock.calls[0];
    expect(importedKeyBytes).toHaveLength(32);

    expect(decryptSpy).toHaveBeenCalledTimes(1);
    expect(decryptSpy).toHaveBeenCalledWith(
      {
        name: "AES-GCM",
        iv: expect.any(Uint8Array),
        tagLength: 128,
      },
      "mock-crypto-key",
      expect.any(Uint8Array)
    );
    const [decryptOptions, , decryptedEncryptedBytes] =
      decryptSpy.mock.calls[0];
    expect(decryptOptions.iv).toHaveLength(12);
    expect(decryptedEncryptedBytes).toHaveLength(
      validCipher.encrypted.length / 2
    );
  });

  it("decrypts with current ENCRYPTION_KEY when ENCRYPTION_KEY_PREVIOUS is also set", async () => {
    process.env.ENCRYPTION_KEY_PREVIOUS = "b".repeat(64);
    const result = await decryptTokenEdge(
      validCipher.encrypted,
      validCipher.iv
    );
    expect(result).toBe("my-secret-token");
  });

  it("falls back to ENCRYPTION_KEY_PREVIOUS when ENCRYPTION_KEY has rotated", async () => {
    const oldKey = "b".repeat(64);
    const newKey = "c".repeat(64);
    const rotatedCipher = await encrypt("rotated-edge-secret", oldKey);

    process.env.ENCRYPTION_KEY = newKey;
    process.env.ENCRYPTION_KEY_PREVIOUS = oldKey;

    const result = await decryptTokenEdge(
      rotatedCipher.encrypted,
      rotatedCipher.iv
    );
    expect(result).toBe("rotated-edge-secret");
  });

  it("returns null when neither ENCRYPTION_KEY nor ENCRYPTION_KEY_PREVIOUS matches", async () => {
    const originalCipher = await encrypt("unknown-key-secret", "d".repeat(64));

    process.env.ENCRYPTION_KEY = "a".repeat(64);
    process.env.ENCRYPTION_KEY_PREVIOUS = "b".repeat(64);

    const result = await decryptTokenEdge(
      originalCipher.encrypted,
      originalCipher.iv
    );
    expect(result).toBeNull();
  });

  it("returns null when ENCRYPTION_KEY_PREVIOUS is invalid", async () => {
    process.env.ENCRYPTION_KEY_PREVIOUS = "short";
    expect(
      await decryptTokenEdge(validCipher.encrypted, validCipher.iv)
    ).toBeNull();

    process.env.ENCRYPTION_KEY_PREVIOUS = "z".repeat(64);
    expect(
      await decryptTokenEdge(validCipher.encrypted, validCipher.iv)
    ).toBeNull();
  });
});
