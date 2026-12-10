import { describe, expect, it } from "vitest";
import { CODE_MAX_ATTEMPTS, CODE_TTL_MS, checkCode, generateCode, hashCode, isEmail, normalizeEmail, type CodeRecord } from "./codes";
import { toCsv } from "./csv";
import { parseRub } from "./labels";
import { can, guard, safeNext, sectionOf } from "./permissions";
import { sessionSecret, signSession, verifySession, type SessionPayload } from "./session";

const SECRET = "test-secret-0123456789";
const now = new Date("2026-12-12T10:00:00Z");
const rec = (code: string, over: Partial<CodeRecord> = {}): CodeRecord => ({
  email: "a@b.ru", codeHash: hashCode("a@b.ru", code, SECRET), attempts: 0, expiresAt: new Date(now.getTime() + CODE_TTL_MS), usedAt: null, ...over,
});

describe("одноразовые коды", () => {
  it("6 цифр", () => {
    for (let i = 0; i < 50; i++) expect(generateCode()).toMatch(/^\d{6}$/);
  });
  it("хранится хэш, не код; хэш зависит от email и секрета", () => {
    const h = hashCode("A@B.ru ", "123456", SECRET);
    expect(h).not.toContain("123456");
    expect(h).toBe(hashCode("a@b.ru", "123456", SECRET));
    expect(h).not.toBe(hashCode("c@b.ru", "123456", SECRET));
    expect(h).not.toBe(hashCode("a@b.ru", "123456", "other-secret-xxxxxx"));
  });
  it("верный код проходит, пробелы в коде допустимы", () => {
    expect(checkCode(rec("123456"), "a@b.ru", "123456", SECRET, now)).toBe("ok");
    expect(checkCode(rec("123456"), "a@b.ru", "123 456", SECRET, now)).toBe("ok");
  });
  it("неверный, просроченный, использованный, лимит попыток", () => {
    expect(checkCode(rec("123456"), "a@b.ru", "654321", SECRET, now)).toBe("mismatch");
    expect(checkCode(rec("123456"), "a@b.ru", "12345", SECRET, now)).toBe("mismatch");
    expect(checkCode(rec("123456", { expiresAt: now }), "a@b.ru", "123456", SECRET, now)).toBe("expired");
    expect(checkCode(rec("123456", { usedAt: now }), "a@b.ru", "123456", SECRET, now)).toBe("used");
    expect(checkCode(rec("123456", { attempts: CODE_MAX_ATTEMPTS }), "a@b.ru", "123456", SECRET, now)).toBe("too_many");
  });
  it("код другого email не подходит", () => {
    expect(checkCode(rec("123456"), "x@b.ru", "123456", SECRET, now)).toBe("mismatch");
  });
  it("email нормализуется и проверяется", () => {
    expect(normalizeEmail("  Owner@Medform.RU ")).toBe("owner@medform.ru");
    expect(isEmail("owner@medform.ru")).toBe(true);
    expect(isEmail("owner@medform")).toBe(false);
  });
});

describe("сессия", () => {
  const p: SessionPayload = { uid: 1, email: "a@b.ru", role: "owner", exp: Date.now() + 60_000 };
  it("подпись и проверка", async () => {
    const t = await signSession(p, SECRET);
    expect(await verifySession(t, SECRET)).toMatchObject({ uid: 1, role: "owner" });
  });
  it("чужой секрет, подмена роли, истёкшая и мусор не проходят", async () => {
    const t = await signSession(p, SECRET);
    expect(await verifySession(t, "another-secret-123456")).toBeNull();
    const [, sig] = t.split(".");
    const forged = Buffer.from(JSON.stringify({ ...p, role: "owner", uid: 2 })).toString("base64url");
    expect(await verifySession(`${forged}.${sig}`, SECRET)).toBeNull();
    expect(await verifySession(await signSession({ ...p, exp: Date.now() - 1 }, SECRET), SECRET)).toBeNull();
    expect(await verifySession("abc", SECRET)).toBeNull();
    expect(await verifySession(undefined, SECRET)).toBeNull();
    expect(await verifySession(`${t}.x`, SECRET)).toBeNull();
  });
  it("секрет из env, иначе производный", () => {
    expect(sessionSecret({ ADMIN_SESSION_SECRET: "x".repeat(32) })).toBe("x".repeat(32));
    expect(sessionSecret({ ADMIN_SESSION_SECRET: "short", DATABASE_URL: "pg://a" })).toContain("pg://a");
  });
});

describe("права и охрана адресов", () => {
  const owner: SessionPayload = { uid: 1, email: "o@x.ru", role: "owner", exp: Date.now() + 1000 };
  const manager: SessionPayload = { ...owner, uid: 2, role: "manager" };
  it("роли", () => {
    expect(can("owner", "settings")).toBe(true);
    expect(can("manager", "orders")).toBe(true);
    expect(can("manager", "catalog")).toBe(true);
    expect(can("manager", "settings")).toBe(false);
    expect(can("manager", "admins")).toBe(false);
    expect(can("manager", "audit")).toBe(false);
    expect(can(null, "orders")).toBe(false);
  });
  it("витрина не охраняется", () => {
    expect(guard("/", null)).toBe("pass");
    expect(guard("/administrator", null)).toBe("pass");
    expect(guard("/api/orders", null)).toBe("pass");
  });
  it("без входа: страницы на вход, API 401, форма входа открыта", () => {
    expect(guard("/admin", null)).toBe("login");
    expect(guard("/admin/orders/5", null)).toBe("login");
    expect(guard("/api/admin/export/orders", null)).toBe("unauthorized");
    expect(guard("/admin/login", null)).toBe("pass");
    expect(guard("/api/admin/auth/request", null)).toBe("pass");
    expect(guard("/api/admin/auth/verify", null)).toBe("pass");
    expect(guard("/api/admin/auth/logout", null)).toBe("unauthorized");
  });
  it("менеджер не видит разделы владельца", () => {
    expect(guard("/admin/orders", manager)).toBe("pass");
    expect(guard("/admin/settings", manager)).toBe("forbidden");
    expect(guard("/admin/audit", manager)).toBe("forbidden");
    expect(guard("/admin/settings", owner)).toBe("pass");
    expect(sectionOf("/api/admin/export/orders")).toBe("export");
  });
  it("возврат после входа только внутрь админки", () => {
    expect(safeNext("/admin/orders?status=new")).toBe("/admin/orders?status=new");
    expect(safeNext("https://evil.ru")).toBe("/admin");
    expect(safeNext("//evil.ru")).toBe("/admin");
    expect(safeNext("/admin/login")).toBe("/admin");
    expect(safeNext(undefined)).toBe("/admin");
  });
});

describe("утилиты", () => {
  it("цена из формы", () => {
    expect(parseRub("3 200")).toBe(320000);
    expect(parseRub("3200,50")).toBe(320050);
    expect(parseRub("")).toBeNull();
    expect(parseRub("abc")).toBe("bad");
    expect(parseRub("-5")).toBe("bad");
  });
  it("CSV: BOM, «;», кавычки, защита от формул", () => {
    const csv = toCsv([["a;b", 'x"y', "=SUM(A1)", null, 5]]);
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv).toContain('"a;b";"x""y";\'=SUM(A1);;5');
  });
});
