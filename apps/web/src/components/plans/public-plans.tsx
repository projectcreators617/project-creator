/**
 * Planos à venda no perfil público (§4.1). Só chegam planos ativos de criador verificado;
 * a API decide. Preço em centavos, mostrado em reais. "Assinar" leva ao checkout (login antes).
 */
import type { PublicPlan } from "@pc/contracts";
import { ButtonLink } from "@/components/ds/button";
import { Card, MoneyDisplay } from "@/components/ds/display";
import { IconCheck } from "@/components/ds/icons";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.publicProfile;

export function PublicPlans({ plans }: { plans: PublicPlan[] }) {
  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {plans.map((plan) => (
        <li key={plan.id}>
          <Card padding="lg" className="flex h-full flex-col gap-3">
            <h3 className="font-display text-base font-bold">{plan.name}</h3>
            <MoneyDisplay cents={plan.priceCents} suffix={MESSAGES.plans.perMonth} size="lg" />
            {plan.description ? (
              <p className="text-sm text-text-muted">{plan.description}</p>
            ) : null}
            {plan.benefits.length > 0 ? (
              <ul aria-label={t.planBenefits(plan.name)} className="flex flex-col gap-1.5">
                {plan.benefits.map((benefit, index) => (
                  <li key={index} className="flex gap-2 text-sm">
                    <IconCheck size={18} className="mt-0.5 shrink-0 text-success" />
                    {benefit}
                  </li>
                ))}
              </ul>
            ) : null}
            <ButtonLink
              href={`/assinar/${plan.id}`}
              className="mt-auto self-start"
              aria-label={t.subscribe(plan.name)}
            >
              {t.subscribeShort}
            </ButtonLink>
          </Card>
        </li>
      ))}
    </ul>
  );
}
