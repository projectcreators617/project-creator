/**
 * Comissão da plataforma (D30): global e por criador, com histórico. Valores em pontos-base
 * (1500 = 15%), nunca Float. A regra vigente é decidida no servidor.
 */
import { z } from "zod";
import { BASIS_POINTS_TOTAL } from "#src/money";

export const COMMISSION_MESSAGES = {
  basisPointsInvalid: "Informe um percentual entre 0 e 100, com até duas casas decimais.",
  reasonRequired: "Explique o motivo da mudança (mínimo de 3 caracteres).",
  reasonTooLong: "O motivo pode ter no máximo 500 caracteres.",
  unchanged: "Esse já é o percentual em vigor.",
  noOverride: "Esse criador já segue a comissão global.",
} as const;

const basisPointsSchema = z
  .number()
  .int(COMMISSION_MESSAGES.basisPointsInvalid)
  .min(0, COMMISSION_MESSAGES.basisPointsInvalid)
  .max(BASIS_POINTS_TOTAL, COMMISSION_MESSAGES.basisPointsInvalid);

const reasonSchema = z
  .string()
  .trim()
  .min(3, COMMISSION_MESSAGES.reasonRequired)
  .max(500, COMMISSION_MESSAGES.reasonTooLong);

export const commissionScopeSchema = z.enum(["GLOBAL", "CREATOR"]);
export type CommissionScope = z.infer<typeof commissionScopeSchema>;

export const globalCommissionInputSchema = z.object({
  basisPoints: basisPointsSchema,
  reason: reasonSchema,
});
export type GlobalCommissionInput = z.infer<typeof globalCommissionInputSchema>;

/** `basisPoints: null` remove a exceção: o criador volta a seguir a comissão global. */
export const creatorCommissionInputSchema = z.object({
  basisPoints: basisPointsSchema.nullable(),
  reason: reasonSchema,
});
export type CreatorCommissionInput = z.infer<typeof creatorCommissionInputSchema>;

export const commissionRuleSchema = z.object({
  id: z.uuid(),
  scope: commissionScopeSchema,
  basisPoints: z.number().int().nullable(),
  effectiveFrom: z.iso.datetime(),
  reason: z.string(),
  /** Nome de quem mudou; nulo na regra inicial do sistema. */
  createdBy: z.string().nullable(),
});
export type CommissionRuleView = z.infer<typeof commissionRuleSchema>;

export const effectiveCommissionSchema = z.object({
  basisPoints: z.number().int(),
  source: commissionScopeSchema,
});
export type EffectiveCommission = z.infer<typeof effectiveCommissionSchema>;

const commissionCreatorSchema = z.object({
  id: z.uuid(),
  handle: z.string(),
  publicName: z.string(),
});

export const adminCommissionResponseSchema = z.object({
  global: z.object({ basisPoints: z.number().int(), effectiveFrom: z.iso.datetime() }),
  globalHistory: z.array(commissionRuleSchema),
  /** Criadores com comissão própria em vigor. */
  overrides: z.array(
    z.object({
      creator: commissionCreatorSchema,
      basisPoints: z.number().int(),
      effectiveFrom: z.iso.datetime(),
    }),
  ),
});
export type AdminCommissionResponse = z.infer<typeof adminCommissionResponseSchema>;

export const adminCreatorCommissionResponseSchema = z.object({
  creator: commissionCreatorSchema,
  effective: effectiveCommissionSchema,
  history: z.array(commissionRuleSchema),
});
export type AdminCreatorCommissionResponse = z.infer<typeof adminCreatorCommissionResponseSchema>;
