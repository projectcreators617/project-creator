import { afterAll, describe, expect, it } from "vitest";
import { uniqueEmail } from "@pc/db/testing";
import { SmtpEmailProvider } from "./smtp-email-provider.js";

// Mailpit local (pnpm services:start) ou serviço no CI.
const SMTP_PORT = Number(process.env["MAILPIT_SMTP_PORT"] ?? 1025);
const UI_PORT = Number(process.env["MAILPIT_UI_PORT"] ?? 8025);

const provider = new SmtpEmailProvider({
  host: "127.0.0.1",
  port: SMTP_PORT,
  secure: false,
  from: "Teste <teste@exemplo.local>",
});

afterAll(() => provider.close());

describe("SmtpEmailProvider com Mailpit", () => {
  it("entrega a mensagem com texto e HTML", async () => {
    const to = uniqueEmail("smtp");
    const sent = await provider.send({
      to,
      subject: "Teste de entrega ção",
      text: "Versão em texto",
      html: "<p>Versão em <b>HTML</b></p>",
    });
    expect(sent.providerMessageId).toBeTruthy();

    const search = await fetch(
      `http://127.0.0.1:${UI_PORT}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`,
    ).then((r) => r.json() as Promise<{ messages: { ID: string; Subject: string }[] }>);
    expect(search.messages).toHaveLength(1);
    expect(search.messages[0]?.Subject).toBe("Teste de entrega ção");

    const message = await fetch(
      `http://127.0.0.1:${UI_PORT}/api/v1/message/${search.messages[0]?.ID}`,
    ).then((r) => r.json() as Promise<{ Text: string; HTML: string }>);
    expect(message.Text).toContain("Versão em texto");
    expect(message.HTML).toContain("<b>HTML</b>");
  });
});
