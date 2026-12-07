import { describe, expect, it } from "vitest";
import { parseServerConfig } from "./server-config";

describe("parseServerConfig", () => {
  it("usa padrões seguros no ambiente local", () => {
    const config = parseServerConfig({ APP_ENV: "local" });
    expect(config.PAYMENTS_MODE).toBe("sandbox");
    expect(config.API_INTERNAL_URL).toBe("http://127.0.0.1:4000");
    expect(config.CLIENT_IP_HEADER).toBeUndefined();
  });

  it("trata CLIENT_IP_HEADER vazio como ausente", () => {
    expect(parseServerConfig({ APP_ENV: "local", CLIENT_IP_HEADER: "" }).CLIENT_IP_HEADER).toBe(
      undefined,
    );
  });

  it.each(["staging", "production"])("exige CLIENT_IP_HEADER em %s", (APP_ENV) => {
    const APP_WEB_URL = "https://exemplo.com.br";
    expect(() => parseServerConfig({ APP_ENV, APP_WEB_URL })).toThrow(
      /CLIENT_IP_HEADER: obrigatório/,
    );
    expect(
      parseServerConfig({ APP_ENV, APP_WEB_URL, CLIENT_IP_HEADER: "x-real-ip" }).CLIENT_IP_HEADER,
    ).toBe("x-real-ip");
  });

  it.each(["staging", "production"])("exige APP_WEB_URL com https em %s", (APP_ENV) => {
    expect(() => parseServerConfig({ APP_ENV, CLIENT_IP_HEADER: "x-real-ip" })).toThrow(
      /APP_WEB_URL: obrigatório/,
    );
  });

  it("segredo da API: vazio é desligado, curto é recusado (ADR 0036)", () => {
    expect(parseServerConfig({ APP_ENV: "local", SITE_API_SECRET: "" }).SITE_API_SECRET).toBe(
      undefined,
    );
    expect(() => parseServerConfig({ APP_ENV: "local", SITE_API_SECRET: "curto" })).toThrow(
      /SITE_API_SECRET/,
    );
    const secret = "s".repeat(32);
    expect(parseServerConfig({ APP_ENV: "local", SITE_API_SECRET: secret }).SITE_API_SECRET).toBe(
      secret,
    );
  });

  it("recusa nome de cabeçalho inválido", () => {
    expect(() => parseServerConfig({ APP_ENV: "local", CLIENT_IP_HEADER: "x real ip" })).toThrow(
      /CLIENT_IP_HEADER/,
    );
  });
});
