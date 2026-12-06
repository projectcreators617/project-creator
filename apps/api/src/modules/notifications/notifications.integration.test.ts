import { describe, expect, it } from "vitest";
import { NOTIFICATIONS_PAGE_SIZE } from "@pc/contracts";
import {
  authed,
  prisma,
  send,
  setupAuthHarness,
  verifiedSession,
} from "../../test/auth-harness.js";
import { notify } from "./notifications.service.js";

setupAuthHarness();

type Session = Awaited<ReturnType<typeof verifiedSession>>;

async function userId(session: Session) {
  return (await prisma.user.findUniqueOrThrow({ where: { email: session.email } })).id;
}

async function seed(id: string, count: number) {
  for (let index = 0; index < count; index++) {
    await notify(prisma, {
      userId: id,
      type: "REPORT_RECEIVED",
      title: `Aviso ${index}`,
      body: "Texto do aviso.",
      link: "/conta/denuncias",
    });
  }
}

describe("central de notificações", () => {
  it("exige login e mostra só os avisos de quem pediu", async () => {
    expect((await send({ method: "GET", url: "/v1/me/notifications" })).statusCode).toBe(401);
    const owner = await verifiedSession();
    const other = await verifiedSession();
    await seed(await userId(owner), 2);

    const mine = await send({
      method: "GET",
      url: "/v1/me/notifications",
      headers: authed(owner.token),
    });
    expect(mine.json()).toMatchObject({ unreadCount: 2, nextBefore: null });
    expect(mine.headers["cache-control"]).toBe("private, no-store");
    // Mais recente primeiro.
    expect(mine.json().notifications.map((n: { title: string }) => n.title)).toEqual([
      "Aviso 1",
      "Aviso 0",
    ]);

    const theirs = await send({
      method: "GET",
      url: "/v1/me/notifications",
      headers: authed(other.token),
    });
    expect(theirs.json()).toMatchObject({ notifications: [], unreadCount: 0 });

    // Ler aviso de outra pessoa responde como inexistente.
    const id = mine.json().notifications[0].id as string;
    const steal = await send({
      method: "POST",
      url: `/v1/me/notifications/${id}/read`,
      headers: authed(other.token, other.csrf),
    });
    expect(steal.statusCode).toBe(404);
  });

  it("marca como lido, um a um ou todos, e pagina", async () => {
    const session = await verifiedSession();
    await seed(await userId(session), NOTIFICATIONS_PAGE_SIZE + 2);
    const first = await send({
      method: "GET",
      url: "/v1/me/notifications",
      headers: authed(session.token),
    });
    const body = first.json();
    expect(body.notifications).toHaveLength(NOTIFICATIONS_PAGE_SIZE);
    expect(body.unreadCount).toBe(NOTIFICATIONS_PAGE_SIZE + 2);

    const second = await send({
      method: "GET",
      url: `/v1/me/notifications?before=${body.nextBefore as string}`,
      headers: authed(session.token),
    });
    expect(second.json().notifications).toHaveLength(2);
    expect(second.json().nextBefore).toBeNull();

    const read = await send({
      method: "POST",
      url: `/v1/me/notifications/${body.notifications[0].id as string}/read`,
      headers: authed(session.token, session.csrf),
    });
    expect(read.json()).toEqual({ unreadCount: NOTIFICATIONS_PAGE_SIZE + 1 });

    const all = await send({
      method: "POST",
      url: "/v1/me/notifications/read-all",
      headers: authed(session.token, session.csrf),
    });
    expect(all.json()).toEqual({ unreadCount: 0 });
    const count = await send({
      method: "GET",
      url: "/v1/me/notifications/unread-count",
      headers: authed(session.token),
    });
    expect(count.json()).toEqual({ unreadCount: 0 });
  });

  it("recusa aviso com endereço externo", async () => {
    const session = await verifiedSession();
    const id = await userId(session);
    for (const link of ["https://golpe.example", "//golpe.example"]) {
      await expect(
        notify(prisma, { userId: id, type: "REPORT_RECEIVED", title: "x", body: "y", link }),
      ).rejects.toThrow();
    }
  });
});
