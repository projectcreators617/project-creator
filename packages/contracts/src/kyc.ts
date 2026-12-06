/**
 * Verificação de identidade do criador (§15.1, D66). Nenhum dado do documento passa por
 * aqui: só a situação e, se recusada, o motivo.
 */
import { z } from "zod";

export const kycStateSchema = z.enum(["NONE", "PENDING", "APPROVED", "REJECTED"]);
export type KycState = z.infer<typeof kycStateSchema>;

export const kycStatusResponseSchema = z.object({
  /** NONE: nunca iniciou. Os demais: situação da verificação mais recente. */
  state: kycStateSchema,
  rejectionReason: z.string().nullable(),
  startedAt: z.iso.datetime().nullable(),
  decidedAt: z.iso.datetime().nullable(),
  /** Página do provedor para enviar documento e fazer a prova de vida (null no sandbox). */
  nextUrl: z.string().nullable(),
  /** Provedor simulado: a tela mostra o simulador e avisa que não é verificação real. */
  sandbox: z.boolean(),
});
export type KycStatusResponse = z.infer<typeof kycStatusResponseSchema>;

/** Só no sandbox: simula a resposta que o provedor real enviaria. */
export const kycSandboxDecisionRequestSchema = z.object({
  decision: z.enum(["APPROVED", "REJECTED"]),
});
