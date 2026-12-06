import { afterEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({ APP_ENV: "production", APP_WEB_URL: "https://exemplo.com.br" }));
vi.mock("@/lib/server-config", () => ({ serverConfig: () => env }));

const { absoluteUrl, publicRobots } = await import("./seo");

describe("indexação", () => {
  afterEach(() => {
    env.APP_ENV = "production";
  });

  it("produção indexa páginas públicas, salvo quando a página pede o contrário", () => {
    expect(publicRobots()).toEqual({ index: true, follow: true });
    expect(publicRobots({ index: false })).toEqual({ index: false, follow: true });
    expect(absoluteUrl("/@ana")).toBe("https://exemplo.com.br/@ana");
  });

  it("fora de produção nada é indexado", () => {
    for (const appEnv of ["local", "test", "staging"]) {
      env.APP_ENV = appEnv;
      expect(publicRobots()).toEqual({ index: false, follow: false });
    }
  });
});
