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
    expect(() => parseServerConfig({ APP_ENV })).toThrow(/CLIENT_IP_HEADER: obrigatório/);
    expect(parseServerConfig({ APP_ENV, CLIENT_IP_HEADER: "x-real-ip" }).CLIENT_IP_HEADER).toBe(
      "x-real-ip",
    );
  });

  it("recusa nome de cabeçalho inválido", () => {
    expect(() => parseServerConfig({ APP_ENV: "local", CLIENT_IP_HEADER: "x real ip" })).toThrow(
      /CLIENT_IP_HEADER/,
    );
  });
});
