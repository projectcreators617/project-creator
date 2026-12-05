"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useCallback, useState } from "react";
import { useFieldArray, useForm } from "react-hook-form";
import {
  creatorApplicationRequestSchema,
  type Category,
  type CreatorApplication,
  type CreatorApplicationRequest,
  type CreatorStatusResponse,
} from "@pc/contracts";
import { Button, ButtonLink } from "@/components/ds/button";
import { ConfirmDialog } from "@/components/ds/dialog";
import { Alert, Badge, Card, ErrorState, LoadingRegion, Skeleton } from "@/components/ds/display";
import { Checkbox, FieldError, FieldHint, FormField, Input, Textarea } from "@/components/ds/form";
import { SignedIn } from "@/components/signed-in";
import { TextLink } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { applyApiError } from "@/lib/forms";
import { useLoader } from "@/lib/use-loader";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.becomeCreator;
const MAX_LINKS = 5;

const STATUS_TONE = {
  PENDING: "info",
  APPROVED: "success",
  REJECTED: "error",
  WITHDRAWN: "neutral",
} as const;

export function BecomeCreatorView() {
  return (
    <SignedIn>
      {(user) => (
        <div className="flex w-full max-w-3xl flex-col gap-6">
          <div className="flex flex-col gap-2">
            <h1 className="font-display text-title-md font-bold">{t.title}</h1>
            <p className="text-text-muted">{t.lead}</p>
          </div>
          {user.emailVerified ? (
            <CreatorStatus />
          ) : (
            <Alert kind="warning">
              {t.verifyFirst} <TextLink href="/conta">{t.goToAccount}</TextLink>
            </Alert>
          )}
        </div>
      )}
    </SignedIn>
  );
}

function CreatorStatus() {
  const [notice, setNotice] = useState<string | null>(null);
  const fetcher = useCallback(
    () =>
      Promise.all([
        api<CreatorStatusResponse>("/me/creator"),
        api<{ categories: Category[] }>("/categories"),
      ]),
    [],
  );
  const { data, failed, reload } = useLoader(fetcher);

  if (failed) {
    return (
      <ErrorState
        title={t.loadError}
        action={
          <Button variant="secondary" onClick={reload}>
            {MESSAGES.common.retry}
          </Button>
        }
      />
    );
  }
  if (!data) {
    return (
      <LoadingRegion className="flex flex-col gap-4">
        <Skeleton className="h-40 w-full rounded-lg" />
      </LoadingRegion>
    );
  }
  const [status, { categories }] = data;
  if (status.creatorHandle) {
    return (
      <Card padding="lg" className="flex flex-col items-start gap-4">
        <p>{t.alreadyCreator(status.creatorHandle)}</p>
        <ButtonLink href="/criador">{t.openPanel}</ButtonLink>
      </Card>
    );
  }

  const application = status.application;
  const canApply = !application || application.status !== "PENDING";
  return (
    <>
      {notice ? <Alert kind="success">{notice}</Alert> : null}
      {application ? (
        <ApplicationCard
          application={application}
          categories={categories}
          onWithdrawn={() => {
            setNotice(t.withdrawn);
            reload();
          }}
        />
      ) : null}
      {canApply ? (
        <ApplicationForm
          categories={categories}
          showAgainHint={Boolean(application)}
          onSubmitted={() => {
            setNotice(t.submitted);
            reload();
          }}
        />
      ) : null}
    </>
  );
}

function ApplicationCard({
  application,
  categories,
  onWithdrawn,
}: {
  application: CreatorApplication;
  categories: Category[];
  onWithdrawn: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const names = new Map(categories.map((c) => [c.slug, c.name]));

  async function withdraw() {
    setBusy(true);
    setError(null);
    try {
      await api("/me/creator/application/withdraw", { method: "POST" });
      setConfirming(false);
      onWithdrawn();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card padding="lg" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-title-sm font-bold">{t.statusTitle}</h2>
        <Badge tone={STATUS_TONE[application.status]}>{t.status[application.status]}</Badge>
      </div>
      {error ? <Alert kind="error">{error}</Alert> : null}
      <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-[auto_1fr]">
        <dt className="font-medium text-text-muted">{t.handle}</dt>
        <dd>@{application.desiredHandle}</dd>
        <dt className="font-medium text-text-muted">{t.categories}</dt>
        <dd>{application.categorySlugs.map((slug) => names.get(slug) ?? slug).join(", ")}</dd>
        <dt className="font-medium text-text-muted">{t.sentOn}</dt>
        <dd>{formatDate(application.createdAt)}</dd>
        {application.decisionReason ? (
          <>
            <dt className="font-medium text-text-muted">{t.reason}</dt>
            <dd>{application.decisionReason}</dd>
          </>
        ) : null}
      </dl>
      {application.status === "PENDING" ? (
        <div>
          <Button variant="secondary" onClick={() => setConfirming(true)}>
            {t.withdraw}
          </Button>
        </div>
      ) : null}
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={() => void withdraw()}
        title={t.withdrawConfirmTitle}
        consequence={t.withdrawConfirmBody}
        confirmLabel={t.withdraw}
        busy={busy}
      />
    </Card>
  );
}

function ApplicationForm({
  categories,
  showAgainHint,
  onSubmitted,
}: {
  categories: Category[];
  showAgainHint: boolean;
  onSubmitted: () => void;
}) {
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<CreatorApplicationRequest>({
    resolver: zodResolver(creatorApplicationRequestSchema),
    defaultValues: { desiredHandle: "", pitch: "", links: [], categorySlugs: [] },
  });
  const links = useFieldArray({ control, name: "links" });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await api("/me/creator/application", { body: values });
      onSubmitted();
    } catch (error) {
      setFormError(
        applyApiError(error, setError, ["desiredHandle", "pitch", "categorySlugs", "links"]),
      );
    }
  });

  const categoriesError = errors.categorySlugs?.message ?? errors.categorySlugs?.root?.message;
  return (
    <Card padding="lg">
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
        {showAgainHint ? <p className="text-text-muted">{t.applyAgain}</p> : null}
        {formError ? <Alert kind="error">{formError}</Alert> : null}
        <FormField
          id="ca-handle"
          label={t.handle}
          hint={t.handleHint}
          error={errors.desiredHandle?.message}
          required
        >
          {(controlProps) => (
            <Input
              {...controlProps}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              {...register("desiredHandle")}
            />
          )}
        </FormField>
        <FormField
          id="ca-pitch"
          label={t.pitch}
          hint={t.pitchHint}
          error={errors.pitch?.message}
          required
        >
          {(controlProps) => <Textarea {...controlProps} rows={5} {...register("pitch")} />}
        </FormField>
        <fieldset
          className="flex flex-col gap-3"
          aria-describedby={`ca-categories-hint${categoriesError ? " ca-categories-error" : ""}`}
        >
          <legend className="mb-1 text-sm font-semibold">{t.categories}</legend>
          <FieldHint id="ca-categories-hint">{t.categoriesHint}</FieldHint>
          <div className="grid gap-2 sm:grid-cols-2">
            {categories.map((category) => (
              <Checkbox
                key={category.slug}
                id={`ca-cat-${category.slug}`}
                label={category.name}
                value={category.slug}
                {...register("categorySlugs")}
              />
            ))}
          </div>
          {categoriesError ? (
            <FieldError id="ca-categories-error">{categoriesError}</FieldError>
          ) : null}
        </fieldset>
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-1 text-sm font-semibold">{t.links}</legend>
          <FieldHint id="ca-links-hint">{t.linksHint}</FieldHint>
          {links.fields.map((field, index) => (
            <div
              key={field.id}
              className="grid gap-3 rounded-md border border-border p-3 sm:grid-cols-[1fr_2fr_auto] sm:items-start"
            >
              <FormField
                id={`ca-link-label-${index}`}
                label={t.linkLabel(index + 1)}
                error={errors.links?.[index]?.label?.message}
              >
                {(controlProps) => (
                  <Input {...controlProps} {...register(`links.${index}.label`)} />
                )}
              </FormField>
              <FormField
                id={`ca-link-url-${index}`}
                label={t.linkUrl(index + 1)}
                error={errors.links?.[index]?.url?.message}
              >
                {(controlProps) => (
                  <Input
                    {...controlProps}
                    type="url"
                    inputMode="url"
                    placeholder="https://"
                    {...register(`links.${index}.url`)}
                  />
                )}
              </FormField>
              <Button
                variant="ghost"
                size="sm"
                className="sm:mt-7"
                onClick={() => links.remove(index)}
              >
                {t.removeLink(index + 1)}
              </Button>
            </div>
          ))}
          {links.fields.length < MAX_LINKS ? (
            <div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => links.append({ label: "", url: "" })}
              >
                {t.addLink}
              </Button>
            </div>
          ) : null}
        </fieldset>
        <div>
          <Button type="submit" loading={isSubmitting}>
            {t.submit}
          </Button>
        </div>
      </form>
    </Card>
  );
}
