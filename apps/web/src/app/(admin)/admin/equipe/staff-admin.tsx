"use client";

/**
 * Equipe administrativa (§4.4, ADR 0028): só SUPER_ADMIN vê e altera. A API confere a
 * permissão e audita cada mudança com o motivo.
 */
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import {
  adminRoleSchema,
  staffUpdateInputSchema,
  type AdminRole,
  type StaffListResponse,
  type StaffMember,
} from "@pc/contracts";
import { AdminOnly, useAdminPermission } from "@/components/admin-only";
import { Button } from "@/components/ds/button";
import { Table, type Column } from "@/components/ds/data";
import {
  Alert,
  Card,
  EmptyState,
  ErrorState,
  LoadingRegion,
  Skeleton,
} from "@/components/ds/display";
import { Checkbox, FormField, Input, Textarea } from "@/components/ds/form";
import { useToast } from "@/components/ds/toast";
import { api } from "@/lib/api";
import { applyApiError } from "@/lib/forms";
import { useLoader } from "@/lib/use-loader";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.admin.staff;
const ROLES = adminRoleSchema.options;
const loadStaff = () => api<StaffListResponse>("/admin/staff");

export function StaffAdmin() {
  return (
    <AdminOnly>
      <div className="flex w-full max-w-4xl flex-col gap-8">
        <div className="flex flex-col gap-2">
          <h1 className="font-display text-title-md font-bold">{t.title}</h1>
          <p className="text-text-muted">{t.lead}</p>
        </div>
        <StaffBody />
      </div>
    </AdminOnly>
  );
}

function StaffBody() {
  const canManage = useAdminPermission("staff.manage");
  if (!canManage) return <Alert kind="info">{t.superAdminOnly}</Alert>;
  return <StaffList />;
}

function rolesText(member: StaffMember): string {
  if (member.role === "SUPER_ADMIN") return t.superAdmin;
  if (member.adminRoles.length === 0) return t.noRoles;
  return member.adminRoles.map((role) => t.roleLabels[role]).join(", ");
}

const columns: readonly Column<StaffMember>[] = [
  { key: "name", header: t.name, cell: (row) => row.displayName },
  { key: "email", header: t.email, cell: (row) => row.email, hideOnMobile: true },
  { key: "roles", header: t.roles, cell: rolesText },
  {
    key: "twoFactor",
    header: t.twoFactor,
    cell: (row) => (row.twoFactorEnabled ? t.twoFactorOn : t.twoFactorOff),
  },
];

function StaffList() {
  const { data, failed, reload } = useLoader(loadStaff);
  return (
    <>
      {failed ? (
        <ErrorState
          title={t.loadError}
          action={
            <Button variant="secondary" onClick={reload}>
              {MESSAGES.common.retry}
            </Button>
          }
        />
      ) : !data ? (
        <LoadingRegion>
          <Skeleton className="h-40 w-full rounded-lg" />
        </LoadingRegion>
      ) : (
        <Table
          caption={{ text: t.tableCaption }}
          rowKey={(row) => row.id}
          rows={data.items}
          columns={columns}
          empty={<EmptyState title={t.empty} />}
        />
      )}
      <StaffForm onSaved={reload} />
    </>
  );
}

function StaffForm({ onSaved }: { onSaved: () => void }) {
  const toast = useToast();
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(staffUpdateInputSchema),
    defaultValues: { email: "", adminRoles: [] as AdminRole[], reason: "" },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      await api("/admin/staff", { method: "PUT", body: values });
      reset();
      toast.show({ tone: "success", title: t.saved });
      onSaved();
    } catch (error) {
      const message = applyApiError(error, setError, ["email", "adminRoles", "reason"]);
      if (message) setError("root", { message });
    }
  });

  return (
    <Card padding="lg">
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
        <div className="flex flex-col gap-1">
          <h2 className="font-display text-title-sm font-bold">{t.formTitle}</h2>
          <p className="text-sm text-text-muted">{t.formLead}</p>
        </div>
        {errors.root?.message ? <Alert kind="error">{errors.root.message}</Alert> : null}
        <FormField id="staff-email" label={t.emailLabel} error={errors.email?.message} required>
          {(control) => (
            <Input {...control} type="email" autoComplete="off" {...register("email")} />
          )}
        </FormField>
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-1 font-medium">{t.rolesLegend}</legend>
          {ROLES.map((role) => (
            <Checkbox
              key={role}
              id={`staff-role-${role}`}
              label={t.roleLabels[role]}
              value={role}
              {...register("adminRoles")}
            />
          ))}
        </fieldset>
        <FormField
          id="staff-reason"
          label={t.reasonLabel}
          hint={t.reasonHint}
          error={errors.reason?.message}
          required
        >
          {(control) => <Textarea {...control} rows={3} {...register("reason")} />}
        </FormField>
        <div>
          <Button type="submit" loading={isSubmitting}>
            {t.submit}
          </Button>
        </div>
      </form>
    </Card>
  );
}
