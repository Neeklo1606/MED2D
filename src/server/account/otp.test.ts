import { describe, expect, it } from "vitest";
import { rateLimit } from "../rate-limit";
import { checkCode, CODE_MAX_ATTEMPTS, CODE_TTL_MS, devCodeAllowed, generateCode, hashCode, hashToken, newSessionToken, normalizeEmail, type CodeRecord } from "./otp";

const secret = "test-secret-1234567890";
const now = new Date("2026-12-14T10:00:00Z");
const rec = (over: Partial<CodeRecord> = {}): CodeRecord => ({
  email: "anna@clinic.ru", codeHash: hashCode("anna@clinic.ru", "123456", secret), attempts: 0,
  expiresAt: new Date(now.getTime() + CODE_TTL_MS), usedAt: null, ...over,
});

describe("one-time code", () => {
  it("generates 6 digits", () => {
    for (let i = 0; i < 50; i++) expect(generateCode()).toMatch(/^\d{6}$/);
  });
  it("stores a hash, not the code, bound to email and secret", () => {
    const h = hashCode("Anna@Clinic.ru ", "123456", secret);
    expect(h).not.toContain("123456");
    expect(h).toBe(hashCode("anna@clinic.ru", "123456", secret));
    expect(h).not.toBe(hashCode("other@clinic.ru", "123456", secret));
    expect(h).not.toBe(hashCode("anna@clinic.ru", "123456", "another-secret-123456"));
  });
  it("accepts the right code", () => {
    expect(checkCode(rec(), "ANNA@clinic.ru", " 123456 ", now, secret)).toBe("ok");
  });
  it("rejects a wrong or malformed code", () => {
    expect(checkCode(rec(), "anna@clinic.ru", "654321", now, secret)).toBe("wrong");
    expect(checkCode(rec(), "anna@clinic.ru", "12345", now, secret)).toBe("wrong");
  });
  it("expires after 10 minutes", () => {
    expect(checkCode(rec(), "anna@clinic.ru", "123456", new Date(now.getTime() + CODE_TTL_MS - 1), secret)).toBe("ok");
    expect(checkCode(rec(), "anna@clinic.ru", "123456", new Date(now.getTime() + CODE_TTL_MS), secret)).toBe("expired");
  });
  it("blocks after too many attempts, even with the right code", () => {
    expect(checkCode(rec({ attempts: CODE_MAX_ATTEMPTS }), "anna@clinic.ru", "123456", now, secret)).toBe("attempts");
  });
  it("is single use", () => {
    expect(checkCode(rec({ usedAt: now }), "anna@clinic.ru", "123456", now, secret)).toBe("used");
  });
  it("needs a record for the same email", () => {
    expect(checkCode(null, "anna@clinic.ru", "123456", now, secret)).toBe("none");
    expect(checkCode(rec(), "boris@clinic.ru", "123456", now, secret)).toBe("none");
  });
  it("normalizes email", () => {
    expect(normalizeEmail("  Anna@Clinic.RU ")).toBe("anna@clinic.ru");
  });
});

describe("session token", () => {
  it("is random and stored hashed", () => {
    const a = newSessionToken();
    expect(a).not.toBe(newSessionToken());
    expect(a.length).toBeGreaterThanOrEqual(40);
    expect(hashToken(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(a)).not.toContain(a);
  });
});

describe("dev code notice", () => {
  it("shows the code only without SMTP and outside production unless allowed", () => {
    expect(devCodeAllowed({ NODE_ENV: "development" })).toBe(true);
    expect(devCodeAllowed({ NODE_ENV: "production" })).toBe(false);
    expect(devCodeAllowed({ NODE_ENV: "production", AUTH_DEV_CODE: "true" })).toBe(true);
    expect(devCodeAllowed({ NODE_ENV: "development", SMTP_HOST: "smtp.example.com" })).toBe(false);
  });
});

describe("rate limit for code requests", () => {
  it("allows 3 codes per email in the window", () => {
    const key = `code:test-${Math.random()}`;
    expect([1, 2, 3, 4].map(() => rateLimit(key, 3, 60_000))).toEqual([true, true, true, false]);
  });
});
