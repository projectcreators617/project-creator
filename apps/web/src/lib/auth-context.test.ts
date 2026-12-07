import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./api";
import { fetchSession } from "./auth-context";

function problem(status: number, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify({ status, code: "x", title: "Falhou." }), {
    status,
    headers: { "content-type": "application/problem+json", ...headers },
  });
}

const session = {
  user: { id: "u1", email: "a@b.c", displayName: "A" },
  csrfToken: "t",
};

function ok(): Response {
  return new Response(JSON.stringify(session), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("fetchSession", () => {
  it("401 é sem sessão: não tenta de novo", async () => {
    const fetchMock = vi.fn(async () => problem(401));
    vi.stubGlobal("fetch", fetchMock);
    const wait = vi.fn(async () => {});
    await expect(fetchSession(wait)).rejects.toMatchObject({ status: 401 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(wait).not.toHaveBeenCalled();
  });

  it("429 e 5xx são passageiros: tenta de novo e devolve a sessão", async () => {
    const responses = [problem(429, { "retry-after": "2" }), problem(503), ok()];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => responses.shift() ?? ok()),
    );
    const wait = vi.fn(async () => {});
    await expect(fetchSession(wait)).resolves.toMatchObject({ csrfToken: "t" });
    expect(wait.mock.calls).toEqual([[2_000], [2_000]]);
  });

  it("desiste depois de três falhas passageiras", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => problem(500)),
    );
    const wait = vi.fn(async () => {});
    const error = await fetchSession(wait).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(wait).toHaveBeenCalledTimes(2);
  });
});
