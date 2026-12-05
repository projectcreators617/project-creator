"use client";

import { useState, type ReactNode } from "react";
import { Button, ButtonLink, IconButton } from "@/components/ds/button";
import { cx } from "@/components/ds/cx";
import {
  BarChart,
  Pagination,
  Stepper,
  Table,
  Uploader,
  type SortState,
} from "@/components/ds/data";
import { ConfirmDialog, Drawer, Modal } from "@/components/ds/dialog";
import {
  Avatar,
  Badge,
  Card,
  EmptyState,
  ErrorState,
  LoadingRegion,
  LockedContent,
  MoneyDisplay,
  Skeleton,
  StatCard,
} from "@/components/ds/display";
import {
  Checkbox,
  FormField,
  Input,
  RadioGroup,
  Select,
  Switch,
  Textarea,
} from "@/components/ds/form";
import {
  IconHome,
  IconInbox,
  IconMenu,
  IconMore,
  IconSearch,
  IconShield,
  IconUser,
} from "@/components/ds/icons";
import { Footer, Navbar } from "@/components/layout/navbar";
import { PanelShell } from "@/components/layout/panel-shell";
import { DropdownMenu, Tabs, Tooltip } from "@/components/ds/menu";
import { ToastProvider, useToast } from "@/components/ds/toast";
import { formatBRL, formatDate, formatNumber } from "@/lib/format";
import { MESSAGES } from "@/messages/pt-BR";
import { EXAMPLE } from "./examples";

const C = MESSAGES.catalog;

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4 border-t border-border pt-8">
      <h2 id={id} className="font-display text-title-md font-bold text-text">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Example({
  title,
  children,
  className,
}: {
  title: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className="flex flex-col gap-3">
      <h3 className="text-sm font-semibold text-text-muted">{title}</h3>
      <div className={cx("rounded-lg border border-border bg-surface p-5", className)}>
        {children}
      </div>
    </div>
  );
}

const SWATCHES = [
  ["brand", "bg-brand"],
  ["exclusive", "bg-exclusive"],
  ["text", "bg-text"],
  ["bg", "bg-bg"],
  ["surface", "bg-surface"],
  ["success", "bg-success"],
  ["warning", "bg-warning"],
  ["error", "bg-error"],
  ["info", "bg-info"],
  ["chart-1", "bg-chart-1"],
] as const;

function Foundations() {
  return (
    <Section id="fundamentos" title={C.sections.foundations}>
      <Example title={C.examples.palette}>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {SWATCHES.map(([name, swatch]) => (
            <li key={name} className="flex flex-col gap-1.5">
              <span className={cx("h-12 rounded-md border border-border", swatch)} />
              <code className="text-caption text-text-muted">{name}</code>
            </li>
          ))}
        </ul>
      </Example>
      <Example title={C.examples.type} className="flex flex-col gap-2">
        <p className="font-display text-title-lg font-extrabold">{C.type.title32}</p>
        <p className="font-display text-title-md font-bold">{C.type.title24}</p>
        <p className="font-display text-title-sm font-bold">{C.type.title18}</p>
        <p className="text-base">{C.type.body}</p>
        <p className="text-caption text-text-muted">{C.type.caption}</p>
      </Example>
    </Section>
  );
}

function Buttons() {
  const [loading, setLoading] = useState(false);
  return (
    <Section id="botoes" title={C.sections.buttons}>
      <Example title={C.examples.variants} className="flex flex-wrap items-center gap-3">
        <Button>{C.buttons.primary}</Button>
        <Button variant="secondary">{C.buttons.secondary}</Button>
        <Button variant="ghost">{C.buttons.ghost}</Button>
        <Button variant="danger">{C.buttons.danger}</Button>
        <Button disabled>{C.buttons.disabled}</Button>
        <Button
          loading={loading}
          onClick={() => {
            setLoading(true);
            setTimeout(() => setLoading(false), 1500);
          }}
        >
          {C.buttons.loading}
        </Button>
      </Example>
      <Example title={C.examples.sizesAndIcons} className="flex flex-wrap items-center gap-3">
        <Button size="sm">{C.buttons.small}</Button>
        <ButtonLink href="/catalogo#botoes" variant="secondary">
          {C.buttons.link}
        </ButtonLink>
        <IconButton label={MESSAGES.ds.openMenu} icon={<IconMenu />} />
        <IconButton label={C.buttons.search} icon={<IconSearch />} variant="secondary" />
      </Example>
    </Section>
  );
}

function Forms() {
  const [period, setPeriod] = useState("mensal");
  return (
    <Section id="formularios" title={C.sections.forms}>
      <div className="grid gap-4 md:grid-cols-2">
        <Example title={C.examples.textFields} className="flex flex-col gap-4">
          <FormField id="cat-email" label={C.forms.email} hint={C.forms.emailHint} required>
            {(control) => (
              <Input type="email" autoComplete="off" placeholder="voce@exemplo.com" {...control} />
            )}
          </FormField>
          <FormField id="cat-senha" label={C.forms.password} error={C.forms.passwordError}>
            {(control) => (
              <Input type="password" defaultValue="curta" autoComplete="off" {...control} />
            )}
          </FormField>
          <FormField id="cat-bio" label={C.forms.bio} optionalLabel={C.forms.optional}>
            {(control) => <Textarea {...control} />}
          </FormField>
          <FormField id="cat-desativado" label={C.forms.disabled}>
            {(control) => <Input disabled defaultValue={C.forms.disabledValue} {...control} />}
          </FormField>
        </Example>
        <Example title={C.examples.choices} className="flex flex-col gap-5">
          <FormField id="cat-categoria" label={C.forms.category}>
            {(control) => (
              <Select defaultValue="" {...control}>
                <option value="" disabled>
                  {C.forms.choose}
                </option>
                {C.forms.categories.map((category) => (
                  <option key={category}>{category}</option>
                ))}
              </Select>
            )}
          </FormField>
          <RadioGroup
            name="cat-periodo"
            legend={C.forms.billing}
            value={period}
            onChange={setPeriod}
            options={[
              { value: "mensal", label: C.forms.monthly },
              { value: "anual", label: C.forms.yearly, hint: C.forms.yearlyHint },
            ]}
          />
          <Checkbox id="cat-termos" label={C.forms.terms} error={C.forms.termsError} />
          <Checkbox id="cat-novidades" label={C.forms.news} defaultChecked />
          <Switch
            id="cat-avisos"
            label={C.forms.notifications}
            hint={C.forms.notificationsHint}
            defaultChecked
          />
        </Example>
      </div>
    </Section>
  );
}

function Display() {
  return (
    <Section id="exibicao" title={C.sections.display}>
      <div className="grid gap-4 md:grid-cols-2">
        <Example title={C.examples.badgesAndAvatars} className="flex flex-col gap-4">
          <div className="flex flex-wrap gap-2">
            <Badge>{C.badges.neutral}</Badge>
            <Badge tone="brand">{C.badges.brand}</Badge>
            <Badge tone="exclusive">{C.badges.exclusive}</Badge>
            <Badge tone="success">{C.badges.success}</Badge>
            <Badge tone="warning">{C.badges.warning}</Badge>
            <Badge tone="error">{C.badges.error}</Badge>
            <Badge tone="info">{C.badges.info}</Badge>
          </div>
          <div className="flex items-center gap-3">
            <Avatar name={EXAMPLE.creator} size="lg" />
            <Avatar name={EXAMPLE.creator} />
            <Avatar name={EXAMPLE.creator} size="sm" />
            <span className="text-[0.9375rem] font-medium">{EXAMPLE.creator}</span>
          </div>
        </Example>
        <Example title={C.examples.money} className="flex flex-col gap-3">
          <MoneyDisplay cents={1990} suffix={C.perMonth} size="lg" />
          <MoneyDisplay cents={123456} />
          <MoneyDisplay cents={990} size="sm" suffix={C.perMonth} />
        </Example>
      </div>
      <Example title={C.examples.plans} className="grid gap-4 sm:grid-cols-2">
        {EXAMPLE.plans.map((plan, index) => (
          <Card key={plan.id} highlighted={index === 1} className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-display text-base font-bold">{plan.name}</h4>
              {index === 1 ? <Badge tone="brand">{C.recommended}</Badge> : null}
            </div>
            <MoneyDisplay cents={plan.cents} suffix={C.perMonth} size="lg" />
            <p className="text-sm text-text-muted">{plan.description}</p>
            <Button>{C.subscribe}</Button>
          </Card>
        ))}
      </Example>
      <Example title={C.examples.stats} className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label={C.stats.active}
          value={formatNumber(120)}
          change={{ direction: "up", text: C.stats.activeChange, positive: true }}
        />
        <StatCard label={C.stats.revenue} value={formatBRL(284000)} />
        <StatCard
          label={C.stats.canceled}
          value={formatNumber(4)}
          change={{ direction: "down", text: C.stats.canceledChange, positive: true }}
        />
      </Example>
      <div className="grid gap-4 md:grid-cols-2">
        <Example title={C.examples.locked}>
          <LockedContent
            title={C.locked.title}
            teaser={C.locked.teaser}
            planName={EXAMPLE.plans[0].name}
            subscribeHref="/catalogo#exibicao"
            meta={formatDate("2026-12-01T12:00:00Z")}
          />
        </Example>
        <Example title={C.examples.loading}>
          <LoadingRegion className="flex flex-col gap-3">
            <div className="flex items-center gap-3">
              <Skeleton className="size-11 rounded-full" />
              <div className="flex flex-1 flex-col gap-2">
                <Skeleton className="h-4 w-1/2" />
                <Skeleton className="h-3 w-1/3" />
              </div>
            </div>
            <Skeleton className="h-24 w-full" />
          </LoadingRegion>
        </Example>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Example title={C.examples.empty}>
          <EmptyState
            headingLevel={3}
            title={C.empty.title}
            description={C.empty.description}
            action={<ButtonLink href="/catalogo#exibicao">{C.empty.action}</ButtonLink>}
          />
        </Example>
        <Example title={C.examples.error}>
          <ErrorState
            headingLevel={3}
            title={C.error.title}
            description={C.error.description}
            action={<Button variant="secondary">{C.error.action}</Button>}
          />
        </Example>
      </div>
    </Section>
  );
}

function Overlays() {
  const [modal, setModal] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const toast = useToast();

  return (
    <Section id="sobreposicoes" title={C.sections.overlays}>
      <Example title={C.examples.dialogs} className="flex flex-wrap gap-3">
        <Button variant="secondary" onClick={() => setModal(true)}>
          {C.overlays.openModal}
        </Button>
        <Button variant="secondary" onClick={() => setDrawer(true)}>
          {C.overlays.openDrawer}
        </Button>
        <Button variant="danger" onClick={() => setConfirm(true)}>
          {C.overlays.openConfirm}
        </Button>
      </Example>
      <Example title={C.examples.menusAndHints} className="flex flex-wrap items-center gap-3">
        <DropdownMenu
          align="start"
          items={[
            {
              kind: "action",
              label: C.overlays.menuEdit,
              onSelect: () => toast.show({ tone: "info", title: C.overlays.menuEdit }),
            },
            {
              kind: "action",
              label: C.overlays.menuDuplicate,
              onSelect: () => toast.show({ tone: "info", title: C.overlays.menuDuplicate }),
            },
            {
              kind: "action",
              label: C.overlays.menuArchive,
              disabled: true,
              onSelect: () => undefined,
            },
            {
              kind: "action",
              label: C.overlays.menuDelete,
              danger: true,
              onSelect: () => setConfirm(true),
            },
          ]}
          trigger={({ ref, ...props }) => (
            <button
              ref={ref}
              type="button"
              {...props}
              className="inline-flex min-h-11 items-center gap-2 rounded-md border border-border-strong bg-surface px-4 text-[0.9375rem] font-medium text-text hover:bg-surface-muted"
            >
              <IconMore />
              {MESSAGES.ds.moreActions}
            </button>
          )}
        />
        <Tooltip content={C.overlays.tooltip}>
          {(props) => (
            <Button variant="ghost" {...props}>
              {C.overlays.tooltipTrigger}
            </Button>
          )}
        </Tooltip>
        <Button
          variant="secondary"
          onClick={() =>
            toast.show({
              tone: "success",
              title: C.overlays.toastSuccess,
              description: C.overlays.toastSuccessDetail,
            })
          }
        >
          {C.overlays.showSuccess}
        </Button>
        <Button
          variant="secondary"
          onClick={() =>
            toast.show({
              tone: "error",
              title: C.overlays.toastError,
              description: C.overlays.toastErrorDetail,
            })
          }
        >
          {C.overlays.showError}
        </Button>
      </Example>
      <Example title={C.examples.tabs}>
        <Tabs
          label={C.overlays.tabsLabel}
          tabs={[
            {
              id: "posts",
              label: C.overlays.tabPosts,
              content: <p className="text-text-muted">{C.overlays.tabPostsContent}</p>,
            },
            {
              id: "planos",
              label: C.overlays.tabPlans,
              content: <p className="text-text-muted">{C.overlays.tabPlansContent}</p>,
            },
            {
              id: "sobre",
              label: C.overlays.tabAbout,
              content: <p className="text-text-muted">{C.overlays.tabAboutContent}</p>,
            },
          ]}
        />
      </Example>

      <Modal
        open={modal}
        onClose={() => setModal(false)}
        title={C.overlays.modalTitle}
        description={C.overlays.modalDescription}
        footer={
          <>
            <Button variant="secondary" onClick={() => setModal(false)}>
              {MESSAGES.common.cancel}
            </Button>
            <Button onClick={() => setModal(false)}>{C.overlays.modalConfirm}</Button>
          </>
        }
      >
        <FormField id="cat-modal-nome" label={C.overlays.modalField}>
          {(control) => <Input {...control} />}
        </FormField>
      </Modal>
      <Drawer open={drawer} onClose={() => setDrawer(false)} title={C.overlays.drawerTitle}>
        <p className="text-text-muted">{C.overlays.drawerContent}</p>
      </Drawer>
      <ConfirmDialog
        open={confirm}
        busy={confirming}
        onClose={() => setConfirm(false)}
        onConfirm={() => {
          setConfirming(true);
          setTimeout(() => {
            setConfirming(false);
            setConfirm(false);
            toast.show({ tone: "success", title: C.overlays.confirmDone });
          }, 1000);
        }}
        title={C.overlays.confirmTitle}
        consequence={C.overlays.confirmConsequence}
        confirmLabel={C.overlays.confirmAction}
      />
    </Section>
  );
}

const PAGE_SIZE = 3;

function DataSection() {
  const [sort, setSort] = useState<SortState>({ column: "since", direction: "desc" });
  const [page, setPage] = useState(1);
  const sorted = [...EXAMPLE.subscribers].sort((a, b) => {
    const key = sort.column as "name" | "since";
    const order = a[key].localeCompare(b[key], "pt-BR");
    return sort.direction === "asc" ? order : -order;
  });
  const pageCount = Math.ceil(sorted.length / PAGE_SIZE);
  const rows = sorted.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const statusTone = { Ativa: "success", Cancelada: "neutral", Atrasada: "warning" } as const;

  return (
    <Section id="dados" title={C.sections.data}>
      <Example title={C.examples.table} className="flex flex-col gap-4">
        <Table
          caption={{ text: C.data.tableCaption }}
          columns={[
            { key: "name", header: C.data.colName, sortable: true, cell: (row) => row.name },
            { key: "plan", header: C.data.colPlan, cell: (row) => row.plan },
            {
              key: "since",
              header: C.data.colSince,
              sortable: true,
              hideOnMobile: true,
              cell: (row) => formatDate(`${row.since}T12:00:00Z`),
            },
            {
              key: "status",
              header: C.data.colStatus,
              cell: (row) => <Badge tone={statusTone[row.status]}>{row.status}</Badge>,
            },
          ]}
          rows={rows}
          rowKey={(row) => row.id}
          sort={sort}
          onSortChange={(next) => {
            setSort(next);
            setPage(1);
          }}
          empty={<EmptyState title={C.empty.title} headingLevel={3} />}
        />
        <Pagination page={page} pageCount={pageCount} onPageChange={setPage} />
      </Example>
      <div className="grid gap-4 md:grid-cols-2">
        <Example title={C.examples.chart}>
          <BarChart
            title={C.data.chartTitle}
            description={C.data.chartDescription}
            data={EXAMPLE.growth}
            formatValue={(value) => formatNumber(value)}
          />
        </Example>
        <Example title={C.examples.stepper}>
          <Stepper
            label={C.data.stepperLabel}
            steps={C.data.steps.map((label, index) => ({
              id: String(index),
              label,
              status: index < 2 ? "done" : index === 2 ? "current" : "todo",
            }))}
          />
        </Example>
      </div>
      <Example title={C.examples.uploader}>
        <Uploader
          id="cat-upload"
          label={C.data.uploadLabel}
          hint={C.data.uploadHint}
          accept="image/jpeg,image/png,image/webp"
          maxBytes={5 * 1024 * 1024}
          multiple
          upload={(_file, { onProgress, signal }) =>
            // Simulação local para o catálogo: nada sai do navegador.
            new Promise<void>((resolve, reject) => {
              let progress = 0;
              const timer = setInterval(() => {
                progress += 0.1;
                onProgress(progress);
                if (progress >= 1) {
                  clearInterval(timer);
                  resolve();
                }
              }, 250);
              signal.addEventListener("abort", () => {
                clearInterval(timer);
                reject(new DOMException("Cancelado", "AbortError"));
              });
            })
          }
        />
      </Example>
    </Section>
  );
}

function LayoutsSection() {
  const preview = "overflow-hidden rounded-lg border border-border-strong bg-bg";
  const exampleNav = (labels: readonly string[], icons: readonly ReactNode[]) =>
    labels.map((label, index) => ({
      // Endereços distintos para o exemplo marcar só o primeiro como página atual.
      href: `/catalogo?exemplo=${index + 1}#layouts`,
      label,
      icon: icons[index],
    }));
  return (
    <Section id="layouts" title={C.sections.layouts}>
      <p className="max-w-2xl text-text-muted">{C.layouts.intro}</p>
      <Example title={C.layouts.public} className="p-0">
        <div className={preview}>
          <Navbar />
          <div className="px-4 py-8">
            <p className="font-display text-title-sm font-bold">{C.layouts.content}</p>
          </div>
          <Footer />
        </div>
      </Example>
      {(
        [
          ["subscriber", C.layouts.subscriber, C.layouts.subscriberNav, [<IconShield key="s" />]],
          [
            "creator",
            C.layouts.creator,
            C.layouts.creatorNav,
            [<IconHome key="h" />, <IconUser key="u" />, <IconInbox key="i" />],
          ],
          [
            "admin",
            C.layouts.admin,
            C.layouts.adminNav,
            [<IconHome key="h" />, <IconUser key="u" />, <IconShield key="s" />],
          ],
        ] as const
      ).map(([area, title, labels, icons]) => (
        <Example key={area} title={title} className="p-0">
          <div className={preview}>
            <PanelShell
              area={area}
              nav={exampleNav(labels, icons)}
              currentPath="/catalogo?exemplo=1#layouts"
              contentAs="div"
            >
              <p className="font-display text-title-sm font-bold">{C.layouts.content}</p>
              <p className="mt-2 text-text-muted">{C.layouts.panelNote}</p>
            </PanelShell>
          </div>
        </Example>
      ))}
    </Section>
  );
}

export function Catalog() {
  const [dark, setDark] = useState(false);
  return (
    <div data-theme={dark ? "dark" : "light"} className="-mx-4 -my-10 bg-bg px-4 py-10 text-text">
      <ToastProvider>
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-10">
          <header className="flex flex-col gap-3">
            <Badge tone="info" className="self-start">
              {C.internal}
            </Badge>
            <h1 className="font-display text-title-lg font-extrabold">{C.title}</h1>
            <p className="max-w-2xl text-text-muted">{C.intro}</p>
            <Switch
              id="cat-tema"
              label={C.darkMode}
              hint={C.darkModeHint}
              checked={dark}
              onChange={(event) => setDark(event.target.checked)}
              className="max-w-md"
            />
          </header>
          <nav aria-label={C.indexLabel}>
            <ul className="flex flex-wrap gap-x-4 gap-y-2 text-[0.9375rem]">
              {Object.entries(C.sections).map(([key, label]) => (
                <li key={key}>
                  <a
                    href={`#${C.anchors[key as keyof typeof C.anchors]}`}
                    className="font-medium text-brand underline underline-offset-2"
                  >
                    {label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <Foundations />
          <Buttons />
          <Forms />
          <Display />
          <Overlays />
          <DataSection />
          <LayoutsSection />
        </div>
      </ToastProvider>
    </div>
  );
}
