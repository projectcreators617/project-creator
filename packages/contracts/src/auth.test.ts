import { describe, expect, it } from "vitest";
import {
  ADMIN_PERMISSIONS,
  adminPermissionsFor,
  ageOn,
  birthDateSchema,
  emailSchema,
  registerRequestSchema,
  totpCodeSchema,
} from "./auth.js";

describe("ageOn", () => {
  it("conta o aniversário só a partir do dia", () => {
    expect(ageOn("2008-12-05", "2026-12-04")).toBe(17);
    expect(ageOn("2008-12-05", "2026-12-05")).toBe(18);
    expect(ageOn("2008-01-01", "2026-12-31")).toBe(18);
  });

  it("nascido em 29/02 faz anos em 01/03 nos anos não bissextos", () => {
    expect(ageOn("2008-02-29", "2026-02-28")).toBe(17);
    expect(ageOn("2008-02-29", "2026-03-01")).toBe(18);
  });
});

describe("birthDateSchema", () => {
  it("aceita data real e recusa inexistente ou mal formatada", () => {
    expect(birthDateSchema.safeParse("1990-05-10").success).toBe(true);
    expect(birthDateSchema.safeParse("2001-02-29").success).toBe(false);
    expect(birthDateSchema.safeParse("10/05/1990").success).toBe(false);
    expect(birthDateSchema.safeParse("1990-13-01").success).toBe(false);
  });
});

describe("emailSchema", () => {
  it("normaliza espaços e maiúsculas", () => {
    expect(emailSchema.parse("  Pessoa@Exemplo.COM ")).toBe("pessoa@exemplo.com");
    expect(emailSchema.safeParse("sem-arroba").success).toBe(false);
  });
});

describe("registerRequestSchema", () => {
  const valid = {
    displayName: "Ana",
    email: "ana@exemplo.com",
    password: "uma senha longa",
    birthDate: "1990-05-10",
    acceptTerms: true,
    declareAdult: true,
  };

  it("exige aceite dos termos e declaração de maioridade", () => {
    expect(registerRequestSchema.safeParse(valid).success).toBe(true);
    expect(registerRequestSchema.safeParse({ ...valid, acceptTerms: false }).success).toBe(false);
    expect(registerRequestSchema.safeParse({ ...valid, declareAdult: false }).success).toBe(false);
  });

  it("exige senha de 10 a 128 caracteres", () => {
    expect(registerRequestSchema.safeParse({ ...valid, password: "curta" }).success).toBe(false);
    expect(registerRequestSchema.safeParse({ ...valid, password: "x".repeat(129) }).success).toBe(
      false,
    );
  });
});

describe("totpCodeSchema", () => {
  it("aceita 6 dígitos (com espaços nas pontas) e recusa o resto", () => {
    expect(totpCodeSchema.parse(" 123456 ")).toBe("123456");
    expect(totpCodeSchema.safeParse("12345").success).toBe(false);
    expect(totpCodeSchema.safeParse("dddddd").success).toBe(false);
    expect(totpCodeSchema.safeParse("12345a").success).toBe(false);
  });
});

describe("adminPermissionsFor", () => {
  it("dá a cada papel só o que ele decide, e tudo ao super administrador", () => {
    expect(adminPermissionsFor("USER", [])).toEqual([]);
    expect(adminPermissionsFor("CREATOR", ["FINANCE"])).toEqual([]);
    expect(adminPermissionsFor("ADMIN", [])).toEqual(["admin.read"]);
    expect(adminPermissionsFor("ADMIN", ["SUPPORT"])).toEqual(["admin.read"]);
    expect(adminPermissionsFor("ADMIN", ["MODERATOR"])).toEqual([
      "admin.read",
      "creators.review",
      "moderation.act",
    ]);
    expect(adminPermissionsFor("ADMIN", ["FINANCE", "MODERATOR"])).toEqual([
      "admin.read",
      "creators.review",
      "moderation.act",
      "finance.act",
    ]);
    expect(adminPermissionsFor("SUPER_ADMIN", [])).toEqual([...ADMIN_PERMISSIONS]);
  });
});
