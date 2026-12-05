"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import QRCode from "qrcode";
import { useState } from "react";
import { useForm } from "react-hook-form";
import {
  twoFactorConfirmRequestSchema,
  twoFactorSensitiveRequestSchema,
  twoFactorSetupRequestSchema,
} from "@pc/contracts";
import { Alert, Button, Field } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth, type CurrentUser } from "@/lib/auth-context";
import { applyApiError } from "@/lib/forms";
import { MESSAGES } from "@/messages/pt-BR";
import { Section } from "./section";

const t = MESSAGES.account;
const ADMIN_ROLES = new Set<CurrentUser["role"]>(["ADMIN", "SUPER_ADMIN"]);

type Step =
  | { kind: "idle" }
  | { kind: "password" }
  | { kind: "scan"; secret: string; qrDataUrl: string }
  | { kind: "codes"; codes: string[] }
  | { kind: "disable" }
  | { kind: "regenerate" };

export function TwoFactorSection({ user }: { user: CurrentUser }) {
  const { refresh } = useAuth();
  const [step, setStep] = useState<Step>({ kind: "idle" });
  const [notice, setNotice] = useState<string | null>(null);

  function showCodes(codes: string[]) {
    setNotice(null);
    setStep({ kind: "codes", codes });
  }

  return (
    <Section title={t.twoFactor}>
      {notice ? <Alert kind="success">{notice}</Alert> : null}
      {step.kind === "codes" ? (
        <RecoveryCodes
          codes={step.codes}
          onDone={() => {
            setStep({ kind: "idle" });
            void refresh();
          }}
        />
      ) : step.kind === "password" ? (
        <StartSetup onCancel={() => setStep({ kind: "idle" })} onStarted={setStep} />
      ) : step.kind === "scan" ? (
        <ConfirmSetup
          secret={step.secret}
          qrDataUrl={step.qrDataUrl}
          onCancel={() => setStep({ kind: "idle" })}
          onConfirmed={showCodes}
        />
      ) : step.kind === "disable" || step.kind === "regenerate" ? (
        <SensitiveAction
          mode={step.kind}
          onCancel={() => setStep({ kind: "idle" })}
          onDisabled={(message) => {
            setStep({ kind: "idle" });
            setNotice(message);
            void refresh();
          }}
          onCodes={showCodes}
        />
      ) : user.twoFactorEnabled ? (
        <div className="flex flex-col items-start gap-3">
          <p>{t.twoFactorOn}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setStep({ kind: "regenerate" })}>
              {t.twoFactorRegenerate}
            </Button>
            {/* Contas administrativas não podem desativar (a API também recusa). */}
            {!ADMIN_ROLES.has(user.role) ? (
              <Button variant="secondary" onClick={() => setStep({ kind: "disable" })}>
                {t.twoFactorDisable}
              </Button>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-start gap-3">
          <p>{t.twoFactorOff}</p>
          <Button onClick={() => setStep({ kind: "password" })}>{t.twoFactorStart}</Button>
        </div>
      )}
    </Section>
  );
}

function StartSetup(props: { onCancel: () => void; onStarted: (step: Step) => void }) {
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(twoFactorSetupRequestSchema) });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const setup = await api<{ secret: string; otpauthUri: string }>("/auth/two-factor/setup", {
        body: values,
      });
      // QR gerado no próprio navegador: o segredo não vai para nenhum serviço externo.
      const qrDataUrl = await QRCode.toDataURL(setup.otpauthUri, { margin: 1, width: 224 });
      props.onStarted({ kind: "scan", secret: setup.secret, qrDataUrl });
    } catch (error) {
      setFormError(applyApiError(error, setError, ["currentPassword"]));
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex max-w-md flex-col gap-4">
      <p>{t.twoFactorStartLead}</p>
      {formError ? <Alert kind="error">{formError}</Alert> : null}
      <Field
        id="tf-password"
        label={t.currentPassword}
        type="password"
        autoComplete="current-password"
        error={errors.currentPassword?.message}
        {...register("currentPassword")}
      />
      <div className="flex gap-2">
        <Button type="submit" disabled={isSubmitting}>
          {t.twoFactorContinue}
        </Button>
        <Button variant="secondary" onClick={props.onCancel}>
          {MESSAGES.common.cancel}
        </Button>
      </div>
    </form>
  );
}

function ConfirmSetup(props: {
  secret: string;
  qrDataUrl: string;
  onCancel: () => void;
  onConfirmed: (codes: string[]) => void;
}) {
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(twoFactorConfirmRequestSchema) });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const result = await api<{ recoveryCodes: string[] }>("/auth/two-factor/confirm", {
        body: values,
      });
      props.onConfirmed(result.recoveryCodes);
    } catch (error) {
      setFormError(applyApiError(error, setError, ["code"]));
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex max-w-md flex-col gap-4">
      <p>{t.twoFactorScan}</p>
      {/* eslint-disable-next-line @next/next/no-img-element -- data: URL gerada no navegador; next/image não se aplica */}
      <img src={props.qrDataUrl} alt={t.twoFactorQrAlt} width={224} height={224} />
      <p className="text-sm">
        {t.twoFactorSecret}:{" "}
        <code className="break-all rounded bg-surface-muted px-1 font-mono">{props.secret}</code>
      </p>
      {formError ? <Alert kind="error">{formError}</Alert> : null}
      <Field
        id="tf-code"
        label={t.twoFactorConfirmCode}
        inputMode="numeric"
        autoComplete="one-time-code"
        error={errors.code?.message}
        {...register("code")}
      />
      <div className="flex gap-2">
        <Button type="submit" disabled={isSubmitting}>
          {t.twoFactorConfirm}
        </Button>
        <Button variant="secondary" onClick={props.onCancel}>
          {MESSAGES.common.cancel}
        </Button>
      </div>
    </form>
  );
}

function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  return (
    <div className="flex max-w-md flex-col gap-4">
      <h3 className="font-semibold">{t.recoveryTitle}</h3>
      <Alert kind="info">{t.recoveryLead}</Alert>
      <ul className="grid grid-cols-2 gap-2 font-mono">
        {codes.map((code) => (
          <li key={code} className="rounded bg-surface-muted px-2 py-1">
            {code}
          </li>
        ))}
      </ul>
      <div>
        <Button onClick={onDone}>{t.recoveryDone}</Button>
      </div>
    </div>
  );
}

function SensitiveAction(props: {
  mode: "disable" | "regenerate";
  onCancel: () => void;
  onDisabled: (message: string) => void;
  onCodes: (codes: string[]) => void;
}) {
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(twoFactorSensitiveRequestSchema) });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      if (props.mode === "disable") {
        const result = await api<{ message: string }>("/auth/two-factor/disable", { body: values });
        props.onDisabled(result.message);
      } else {
        const result = await api<{ recoveryCodes: string[] }>("/auth/two-factor/recovery-codes", {
          body: values,
        });
        props.onCodes(result.recoveryCodes);
      }
    } catch (error) {
      setFormError(applyApiError(error, setError, ["currentPassword", "code"]));
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex max-w-md flex-col gap-4">
      <h3 className="font-semibold">
        {props.mode === "disable" ? t.twoFactorDisableTitle : t.twoFactorRegenerate}
      </h3>
      {props.mode === "regenerate" ? <p className="text-sm">{t.twoFactorRegenerateLead}</p> : null}
      {formError ? <Alert kind="error">{formError}</Alert> : null}
      <Field
        id="tfs-password"
        label={t.currentPassword}
        type="password"
        autoComplete="current-password"
        error={errors.currentPassword?.message}
        {...register("currentPassword")}
      />
      <Field
        id="tfs-code"
        label={t.twoFactorCode}
        autoComplete="one-time-code"
        error={errors.code?.message}
        {...register("code")}
      />
      <div className="flex gap-2">
        <Button
          type="submit"
          variant={props.mode === "disable" ? "danger" : "primary"}
          disabled={isSubmitting}
        >
          {props.mode === "disable" ? t.twoFactorDisable : t.twoFactorContinue}
        </Button>
        <Button variant="secondary" onClick={props.onCancel}>
          {MESSAGES.common.cancel}
        </Button>
      </div>
    </form>
  );
}
