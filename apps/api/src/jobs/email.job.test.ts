import { describe, expect, it } from "vitest";
import { SandboxEmailProvider } from "../providers/email/index.js";
import { createEncryptor } from "../shared/security/index.js";
import { testConfig } from "../test/config.js";
import { processEmailJob } from "./email.job.js";

const encryptor = createEncryptor(testConfig());
const message = { to: "pessoa@exemplo.local", subject: "Assunto", text: "Corpo" };

function encryptedJob(payload: unknown, context = "job:email-send") {
  return { encrypted: encryptor.encrypt(JSON.stringify(payload), context) };
}

describe("processEmailJob", () => {
  it("decifra e envia pelo provedor", async () => {
    const provider = new SandboxEmailProvider();
    const result = await processEmailJob({ provider, encryptor }, encryptedJob(message));
    expect(provider.sent).toHaveLength(1);
    expect(provider.sent[0]).toMatchObject(message);
    expect(result.providerMessageId).toMatch(/^sandbox-/);
  });

  it("lança quando o provedor falha (a fila faz nova tentativa)", async () => {
    const provider = new SandboxEmailProvider();
    provider.failNext = 1;
    await expect(processEmailJob({ provider, encryptor }, encryptedJob(message))).rejects.toThrow(
      /simulada/,
    );
    expect(provider.sent).toHaveLength(0);
  });

  it("recusa payload cifrado para outra finalidade", async () => {
    const provider = new SandboxEmailProvider();
    await expect(
      processEmailJob({ provider, encryptor }, encryptedJob(message, "outro-contexto")),
    ).rejects.toThrow();
    expect(provider.sent).toHaveLength(0);
  });

  it("recusa dados fora do formato", async () => {
    const provider = new SandboxEmailProvider();
    await expect(processEmailJob({ provider, encryptor }, { qualquer: 1 })).rejects.toThrow();
    await expect(
      processEmailJob({ provider, encryptor }, encryptedJob({ ...message, to: "invalido" })),
    ).rejects.toThrow();
    expect(provider.sent).toHaveLength(0);
  });
});
