import { describe, expect, it } from "vitest";
import {
  authed,
  creatorSession,
  prisma,
  send,
  setupAuthHarness,
  verifiedSession,
} from "../../test/auth-harness.js";

setupAuthHarness();

type Session = { token: string; csrf: string };

function favorite(session: Session, handle: string, method: "PUT" | "DELETE" | "GET") {
  return send({
    method,
    url: `/v1/me/favorites/${handle}`,
    headers: method === "GET" ? authed(session.token) : authed(session.token, session.csrf),
  });
}

function list(session: Session) {
  return send({ method: "GET", url: "/v1/me/favorites", headers: authed(session.token) });
}

describe("favoritos", () => {
  it("favorita, consulta, lista e desfaz; repetir não duplica", async () => {
    const fan = await verifiedSession();
    const creator = await creatorSession();
    expect((await favorite(fan, creator.handle, "GET")).json()).toEqual({ favorited: false });

    expect((await favorite(fan, creator.handle, "PUT")).json()).toEqual({ favorited: true });
    expect((await favorite(fan, creator.handle, "PUT")).statusCode).toBe(200);
    expect((await favorite(fan, creator.handle, "GET")).json()).toEqual({ favorited: true });
    const listed = await list(fan);
    expect(listed.json().creators.map((c: { handle: string }) => c.handle)).toEqual([
      creator.handle,
    ]);
    expect(listed.headers["cache-control"]).toBe("private, no-store");

    expect((await favorite(fan, creator.handle, "DELETE")).json()).toEqual({ favorited: false });
    expect((await list(fan)).json().creators).toEqual([]);
  });

  it("exige login e CSRF; favoritos de um não aparecem para outro", async () => {
    const creator = await creatorSession();
    expect(
      (await send({ method: "PUT", url: `/v1/me/favorites/${creator.handle}` })).statusCode,
    ).toBe(401);
    const fan = await verifiedSession();
    const noCsrf = await send({
      method: "PUT",
      url: `/v1/me/favorites/${creator.handle}`,
      headers: authed(fan.token),
    });
    expect(noCsrf.statusCode).toBe(403);

    await favorite(fan, creator.handle, "PUT");
    const other = await verifiedSession();
    expect((await list(other)).json().creators).toEqual([]);
  });

  it("perfil inexistente ou suspenso não é favoritado e some da lista", async () => {
    const fan = await verifiedSession();
    expect((await favorite(fan, "nao_existe_xyz", "PUT")).statusCode).toBe(404);

    const creator = await creatorSession();
    await favorite(fan, creator.handle, "PUT");
    await prisma.creatorProfile.update({
      where: { id: creator.creatorId },
      data: { status: "SUSPENDED" },
    });
    expect((await list(fan)).json().creators).toEqual([]);
    expect((await favorite(fan, creator.handle, "PUT")).statusCode).toBe(404);
  });
});
