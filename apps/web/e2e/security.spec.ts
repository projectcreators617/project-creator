import { expect, test } from "@playwright/test";

test.describe("cabeçalhos de segurança do site", () => {
  test("CSP estrita com nonce novo a cada requisição @mobile", async ({ request }) => {
    const first = await request.get("/entrar");
    const second = await request.get("/entrar");
    const csp = first.headers()["content-security-policy"] ?? "";

    expect(csp).toContain("default-src 'self'");
    expect(csp).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/);
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    // Build de produção: nada de eval nem estilos inline liberados.
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).not.toContain("unsafe-inline");

    const nonce = (value: string) => /'nonce-([^']+)'/.exec(value)?.[1];
    expect(nonce(csp)).not.toBe(nonce(second.headers()["content-security-policy"] ?? ""));

    expect(first.headers()["x-content-type-options"]).toBe("nosniff");
    expect(first.headers()["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(first.headers()["x-powered-by"]).toBeUndefined();
  });

  test("o proxy da API não aceita alteração vinda de outra origem", async ({ request }) => {
    const response = await request.post("/api/v1/auth/login", {
      headers: { origin: "https://site-malicioso.example" },
      data: { email: "alguem@exemplo.test", password: "qualquer-coisa" },
    });
    expect(response.status()).toBe(403);
    expect((await response.json()).code).toBe("csrf_failed");
  });
});
