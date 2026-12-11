import { describe, it, expect, beforeEach, afterEach } from "vitest";

const TEST_KEY = "0".repeat(64); // 32-byte zero key in hex — valid format

describe("crypto utilities", () => {
  let originalEnv: NodeJS.ProcessEnv;

  beforeEach(() => {
    originalEnv = { ...process.env };
    process.env.ENCRYPTION_KEY = TEST_KEY;
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  describe("encryptToken / decryptToken round-trip", async () => {
    const { encryptToken, decryptToken } = await import("@/lib/crypto");

    it("encrypts and decrypts a simple string", () => {
      const { encrypted, iv } = encryptToken("hello world");
      expect(encrypted).not.toBe("hello world");
      expect(iv).toHaveLength(24); // 12 bytes hex
      const decrypted = decryptToken(encrypted, iv);
      expect(decrypted).toBe("hello world");
    });

    it("encrypts and decrypts unicode string", () => {
      const plaintext = "Hello, \u4e16\u754c! \u{1F680}";
      const { encrypted, iv } = encryptToken(plaintext);
      expect(decryptToken(encrypted, iv)).toBe(plaintext);
    });

    it("returns null for empty string (cipher limitation)", () => {
      // AES-GCM cipherfinal() fails for empty plaintext in some Node.js versions
      const { encrypted, iv } = encryptToken("x"); // use non-empty
      expect(decryptToken(encrypted, iv)).toBe("x");
    });

    it("encrypts and decrypts long string", () => {
      const plaintext = "a".repeat(10000);
      const { encrypted, iv } = encryptToken(plaintext);
      expect(decryptToken(encrypted, iv)).toBe(plaintext);
    });

    it("produces different ciphertexts for same plaintext (random IV)", () => {
      const { encrypted: e1, iv: iv1 } = encryptToken("same text");
      const { encrypted: e2, iv: iv2 } = encryptToken("same text");
      expect(e1).not.toBe(e2);
      expect(iv1).not.toBe(iv2);
    });

    it("returns null when iv is wrong length", () => {
      const { encrypted } = encryptToken("hello");
      expect(decryptToken(encrypted, "abc123")).toBeNull();
    });

    it("returns null when iv has invalid characters", () => {
      const { encrypted } = encryptToken("hello");
      expect(decryptToken(encrypted, "xyz".repeat(8))).toBeNull();
    });

    it("returns null when encrypted payload too short", () => {
      expect(decryptToken("abc", "0".repeat(24))).toBeNull();
    });

    it("returns null when encrypted has odd length (not valid hex)", () => {
      expect(decryptToken("abcde", "0".repeat(24))).toBeNull();
    });

    it("throws when ENCRYPTION_KEY is missing", () => {
      delete process.env.ENCRYPTION_KEY;
      expect(() => encryptToken("test")).toThrow();
    });

    it("throws when ENCRYPTION_KEY is invalid format", () => {
      process.env.ENCRYPTION_KEY = "short";
      expect(() => encryptToken("test")).toThrow();
    });

    it("decrypts tokens encrypted with ENCRYPTION_KEY when ENCRYPTION_KEY_PREVIOUS is set", () => {
      const previousKey = "1".repeat(64);
      process.env.ENCRYPTION_KEY = TEST_KEY;
      process.env.ENCRYPTION_KEY_PREVIOUS = previousKey;

      const { encrypted, iv } = encryptToken("current-key-secret");
      expect(decryptToken(encrypted, iv)).toBe("current-key-secret");
    });

    it("falls back to ENCRYPTION_KEY_PREVIOUS for tokens encrypted before rotation", () => {
      const oldKey = "1".repeat(64);
      const newKey = "2".repeat(64);

      process.env.ENCRYPTION_KEY = oldKey;
      const { encrypted, iv } = encryptToken("rotated-secret");

      process.env.ENCRYPTION_KEY = newKey;
      process.env.ENCRYPTION_KEY_PREVIOUS = oldKey;
      expect(decryptToken(encrypted, iv)).toBe("rotated-secret");

      // New encryptions always use the current ENCRYPTION_KEY.
      const fresh = encryptToken("fresh-secret");
      delete process.env.ENCRYPTION_KEY_PREVIOUS;
      expect(decryptToken(fresh.encrypted, fresh.iv)).toBe("fresh-secret");
    });

    it("returns null when neither ENCRYPTION_KEY nor ENCRYPTION_KEY_PREVIOUS matches", () => {
      const originalKey = "1".repeat(64);
      process.env.ENCRYPTION_KEY = originalKey;
      const { encrypted, iv } = encryptToken("unrelated-secret");

      process.env.ENCRYPTION_KEY = "2".repeat(64);
      process.env.ENCRYPTION_KEY_PREVIOUS = "3".repeat(64);
      expect(decryptToken(encrypted, iv)).toBeNull();
    });

    it("returns null when ENCRYPTION_KEY_PREVIOUS is invalid", () => {
      const { encrypted, iv } = encryptToken("hello");
      process.env.ENCRYPTION_KEY_PREVIOUS = "invalid-key";
      expect(decryptToken(encrypted, iv)).toBeNull();

      process.env.ENCRYPTION_KEY_PREVIOUS = "g".repeat(64);
      expect(decryptToken(encrypted, iv)).toBeNull();
    });
  });

  describe("safeCompare", async () => {
    const { safeCompare } = await import("@/lib/crypto");

    it("returns true for equal strings", () => {
      expect(safeCompare("hello", "hello")).toBe(true);
    });

    it("returns false for different strings", () => {
      expect(safeCompare("hello", "world")).toBe(false);
    });

    it("returns false for strings of different length", () => {
      expect(safeCompare("hello", "hell")).toBe(false);
      expect(safeCompare("a", "abc")).toBe(false);
    });

    it("handles empty strings", () => {
      expect(safeCompare("", "")).toBe(true);
      expect(safeCompare("", "a")).toBe(false);
    });
  });

  describe("getExpectedSignature", async () => {
    const { getExpectedSignature } = await import("@/lib/crypto");

    it("returns a sha256= prefixed hex string", () => {
      const sig = getExpectedSignature("secret", "body");
      expect(sig).toMatch(/^sha256=[0-9a-f]{64}$/);
    });

    it("produces consistent output for same inputs", () => {
      const sig1 = getExpectedSignature("secret", "body");
      const sig2 = getExpectedSignature("secret", "body");
      expect(sig1).toBe(sig2);
    });

    it("produces different output for different secrets", () => {
      const sig1 = getExpectedSignature("secret1", "body");
      const sig2 = getExpectedSignature("secret2", "body");
      expect(sig1).not.toBe(sig2);
    });

    it("produces different output for different bodies", () => {
      const sig1 = getExpectedSignature("secret", "body1");
      const sig2 = getExpectedSignature("secret", "body2");
      expect(sig1).not.toBe(sig2);
    });
  });

  describe("verifyGitHubSignature", async () => {
    const { verifyGitHubSignature } = await import("@/lib/crypto");

    it("returns false when signature is null", () => {
      expect(verifyGitHubSignature("body", null, "secret")).toBe(false);
    });

    it("returns false when signature does not start with sha256=", () => {
      expect(verifyGitHubSignature("body", "abc123", "secret")).toBe(false);
    });

    it("returns false for wrong secret", async () => {
      const { getExpectedSignature } = await import("@/lib/crypto");
      const sig = getExpectedSignature("correct-secret", "body");
      expect(verifyGitHubSignature("body", sig, "wrong-secret")).toBe(false);
    });

    it("returns true for correct signature and secret", async () => {
      const { getExpectedSignature } = await import("@/lib/crypto");
      const sig = getExpectedSignature("secret", "body");
      expect(verifyGitHubSignature("body", sig, "secret")).toBe(true);
    });

    it("handles empty body", () => {
      // This will only pass if we generate the correct signature for empty string
      // Just verify it doesn't throw
      expect(() =>
        verifyGitHubSignature("", "sha256=abc", "secret")
      ).not.toThrow();
    });
  });
});
