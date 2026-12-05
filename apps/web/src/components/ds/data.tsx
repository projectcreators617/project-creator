"use client";

/**
 * Componentes de dados (PRODUCT_SPEC §5.3): Table com ordenação, Pagination, BarChart,
 * Stepper e Uploader. A ordenação e a página são controladas por quem usa, porque nas
 * telas reais quem ordena e pagina é a API.
 */
import { useId, useRef, useState, type ReactNode } from "react";
import { MESSAGES } from "@/messages/pt-BR";
import { Button, IconButton } from "./button";
import { cx } from "./cx";
import { FieldError, FieldHint } from "./form";
import {
  IconArrowDown,
  IconArrowUp,
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconClose,
  IconSort,
  IconUpload,
} from "./icons";

const T = MESSAGES.ds;

/* Table ----------------------------------------------------------------- */

export type SortDirection = "asc" | "desc";
export interface SortState {
  column: string;
  direction: SortDirection;
}

export interface Column<Row> {
  key: string;
  header: string;
  cell: (row: Row) => ReactNode;
  sortable?: boolean;
  align?: "start" | "end";
  /** Esconde a coluna em telas estreitas (a informação deve existir em outra coluna ou tela). */
  hideOnMobile?: boolean;
}

export function Table<Row>({
  caption,
  columns,
  rows,
  rowKey,
  sort,
  onSortChange,
  empty,
}: {
  /** Título da tabela, lido por leitores de tela (pode ficar visível ou não). */
  caption: { text: string; visible?: boolean };
  columns: readonly Column<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  sort?: SortState;
  onSortChange?: (sort: SortState) => void;
  /** Mostrado no lugar das linhas quando não há nenhuma. */
  empty: ReactNode;
}) {
  if (rows.length === 0) return <>{empty}</>;

  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-surface">
      <table className="w-full border-collapse text-left text-[0.9375rem]">
        <caption
          className={
            caption.visible
              ? "px-4 pt-4 pb-2 text-left font-display text-title-sm font-bold"
              : "sr-only"
          }
        >
          {caption.text}
        </caption>
        <thead>
          <tr className="border-b border-border bg-surface-muted">
            {columns.map((column) => {
              const active = sort?.column === column.key;
              const ariaSort = active
                ? sort.direction === "asc"
                  ? "ascending"
                  : "descending"
                : undefined;
              return (
                <th
                  key={column.key}
                  scope="col"
                  aria-sort={column.sortable ? (ariaSort ?? "none") : undefined}
                  className={cx(
                    "px-4 py-2.5 text-sm font-semibold text-text-muted",
                    column.align === "end" && "text-right",
                    column.hideOnMobile && "hidden md:table-cell",
                  )}
                >
                  {column.sortable && onSortChange ? (
                    <button
                      type="button"
                      onClick={() =>
                        onSortChange({
                          column: column.key,
                          direction: active && sort.direction === "asc" ? "desc" : "asc",
                        })
                      }
                      className={cx(
                        "-mx-1.5 inline-flex min-h-9 items-center gap-1 rounded-sm px-1.5 hover:text-text",
                        active && "text-text",
                        column.align === "end" && "flex-row-reverse",
                      )}
                    >
                      {column.header}
                      {active ? (
                        sort.direction === "asc" ? (
                          <IconArrowUp size={16} />
                        ) : (
                          <IconArrowDown size={16} />
                        )
                      ) : (
                        <IconSort size={16} className="text-text-subtle" />
                      )}
                    </button>
                  ) : (
                    column.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={rowKey(row)} className="border-b border-border last:border-b-0">
              {columns.map((column) => (
                <td
                  key={column.key}
                  className={cx(
                    "px-4 py-3 text-text",
                    column.align === "end" && "tabular text-right",
                    column.hideOnMobile && "hidden md:table-cell",
                  )}
                >
                  {column.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* Pagination ------------------------------------------------------------ */

/** Páginas a mostrar: primeira, última, vizinhas da atual e reticências no meio. */
export function pageWindow(page: number, pageCount: number): Array<number | "gap"> {
  const pages = new Set([1, pageCount, page - 1, page, page + 1]);
  const sorted = [...pages].filter((p) => p >= 1 && p <= pageCount).sort((a, b) => a - b);
  const result: Array<number | "gap"> = [];
  sorted.forEach((p, index) => {
    const previous = sorted[index - 1];
    if (previous !== undefined && p - previous > 1) result.push("gap");
    result.push(p);
  });
  return result;
}

export function Pagination({
  page,
  pageCount,
  onPageChange,
  label = T.pagination.label,
}: {
  page: number;
  pageCount: number;
  onPageChange: (page: number) => void;
  label?: string;
}) {
  if (pageCount <= 1) return null;
  const pageButton =
    "inline-flex min-h-11 min-w-11 items-center justify-center rounded-md text-[0.9375rem]";
  return (
    <nav aria-label={label}>
      <ul className="flex flex-wrap items-center gap-1">
        <li>
          <IconButton
            label={T.pagination.previous}
            icon={<IconChevronLeft />}
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
          />
        </li>
        {pageWindow(page, pageCount).map((item, index) =>
          item === "gap" ? (
            <li key={`gap-${index}`} aria-hidden="true" className="px-1 text-text-muted">
              …
            </li>
          ) : (
            <li key={item}>
              <button
                type="button"
                aria-current={item === page ? "page" : undefined}
                aria-label={T.pagination.page(item)}
                onClick={() => onPageChange(item)}
                className={cx(
                  pageButton,
                  item === page
                    ? "bg-brand font-semibold text-on-brand"
                    : "text-text hover:bg-surface-muted",
                )}
              >
                {item}
              </button>
            </li>
          ),
        )}
        <li>
          <IconButton
            label={T.pagination.next}
            icon={<IconChevronRight />}
            disabled={page >= pageCount}
            onClick={() => onPageChange(page + 1)}
          />
        </li>
      </ul>
    </nav>
  );
}

/* BarChart -------------------------------------------------------------- */

export interface ChartPoint {
  label: string;
  value: number;
}

/** Valor "redondo" de escala acima do máximo (1, 1,5, 2, 2,5, 5 × potência de 10). */
export function niceMax(value: number): number {
  if (value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  const step = [1, 1.5, 2, 2.5, 5, 10].find((m) => m * power >= value) ?? 10;
  return step * power;
}

/**
 * Colunas simples de uma série (ex.: assinantes por mês). Uma cor só, sem legenda (o
 * título diz o que é), valor do último ponto escrito no gráfico, dica ao passar o mouse
 * ou focar a coluna, e a tabela com todos os valores sempre ao alcance.
 */
export function BarChart({
  title,
  description,
  data,
  formatValue = (value) => String(value),
  height = 220,
}: {
  title: string;
  description?: string;
  data: readonly ChartPoint[];
  formatValue?: (value: number) => string;
  height?: number;
}) {
  const [active, setActive] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);
  const tableId = useId();
  const titleId = useId();

  const max = niceMax(Math.max(0, ...data.map((point) => point.value)));
  const ticks = [0, max / 2, max];
  const plotTop = 20;
  const plotBottom = height - 28;
  const plotHeight = plotBottom - plotTop;
  const axisWidth = 44;
  const slot = 34;
  const barWidth = 20;
  const width = axisWidth + slot * data.length + 16;
  const y = (value: number) => plotBottom - (value / max) * plotHeight;
  const last = data.length - 1;

  return (
    <figure className="flex flex-col gap-3" aria-labelledby={titleId}>
      <figcaption className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="flex flex-col">
          <span id={titleId} className="font-display text-base font-bold text-text">
            {title}
          </span>
          {description ? <span className="text-caption text-text-muted">{description}</span> : null}
        </span>
        <Button
          variant="ghost"
          size="sm"
          aria-expanded={showTable}
          aria-controls={tableId}
          onClick={() => setShowTable((value) => !value)}
        >
          {showTable ? T.chart.hideTable : T.chart.showTable}
        </Button>
      </figcaption>

      {/* Leitura do ponto em foco/sob o mouse. Texto comum, sem posicionar por estilo inline (a CSP bloqueia). */}
      <p aria-hidden="true" className="tabular min-h-5 text-caption text-text-muted">
        {active !== null && data[active] ? (
          <>
            {data[active].label}:{" "}
            <strong className="text-text">{formatValue(data[active].value)}</strong>
          </>
        ) : null}
      </p>
      <div className="relative overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          width={width}
          height={height}
          className="max-w-none text-text-muted"
          role="group"
          aria-label={title}
          onPointerLeave={() => setActive(null)}
        >
          {ticks.map((tick) => (
            <g key={tick}>
              <line
                x1={axisWidth}
                x2={width}
                y1={y(tick)}
                y2={y(tick)}
                className="stroke-border"
                strokeWidth={1}
              />
              <text
                x={axisWidth - 8}
                y={y(tick)}
                textAnchor="end"
                dominantBaseline="middle"
                className="fill-text-muted text-[11px]"
              >
                {formatValue(tick)}
              </text>
            </g>
          ))}
          {data.map((point, index) => {
            const x = axisWidth + index * slot + (slot - barWidth) / 2;
            const top = y(point.value);
            const barHeight = Math.max(0, plotBottom - top);
            const radius = Math.min(4, barHeight);
            const path =
              barHeight === 0
                ? ""
                : `M${x},${plotBottom} V${top + radius} Q${x},${top} ${x + radius},${top} ` +
                  `H${x + barWidth - radius} Q${x + barWidth},${top} ${x + barWidth},${top + radius} V${plotBottom} Z`;
            return (
              <g
                key={point.label}
                tabIndex={0}
                role="img"
                aria-label={`${point.label}: ${formatValue(point.value)}`}
                onPointerEnter={() => setActive(index)}
                onFocus={() => setActive(index)}
                onBlur={() => setActive(null)}
                className="outline-none [&:focus-visible>rect.hit]:stroke-focus"
              >
                {/* Área de toque maior que a coluna. */}
                <rect
                  className="hit fill-transparent"
                  x={axisWidth + index * slot + 2}
                  y={plotTop}
                  width={slot - 4}
                  height={plotHeight}
                  strokeWidth={2}
                  rx={4}
                />
                {path ? (
                  <path
                    d={path}
                    className={cx(
                      "fill-chart-1",
                      active !== null && active !== index && "opacity-60",
                    )}
                  />
                ) : null}
                {index === last ? (
                  <text
                    x={x + barWidth / 2}
                    y={top - 6}
                    textAnchor="middle"
                    className="fill-text text-[11px] font-semibold"
                  >
                    {formatValue(point.value)}
                  </text>
                ) : null}
                <text
                  x={x + barWidth / 2}
                  y={height - 8}
                  textAnchor="middle"
                  className="fill-text-muted text-[11px]"
                >
                  {point.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <div id={tableId} hidden={!showTable}>
        <table className="w-full max-w-sm text-left text-sm">
          <caption className="sr-only">{title}</caption>
          <thead>
            <tr className="border-b border-border">
              <th scope="col" className="py-1.5 font-semibold text-text-muted">
                {T.chart.period}
              </th>
              <th scope="col" className="py-1.5 text-right font-semibold text-text-muted">
                {T.chart.value}
              </th>
            </tr>
          </thead>
          <tbody>
            {data.map((point) => (
              <tr key={point.label} className="border-b border-border last:border-b-0">
                <td className="py-1.5 text-text">{point.label}</td>
                <td className="tabular py-1.5 text-right text-text">{formatValue(point.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}

/* Stepper --------------------------------------------------------------- */

export interface Step {
  id: string;
  label: string;
  status: "done" | "current" | "todo";
}

/** Progresso de um fluxo em etapas (ex.: onboarding do criador). */
export function Stepper({ label, steps }: { label: string; steps: readonly Step[] }) {
  const done = steps.filter((step) => step.status === "done").length;
  return (
    <nav aria-label={label} className="flex flex-col gap-3">
      <p className="text-sm text-text-muted">{T.stepper.progress(done, steps.length)}</p>
      <ol className="flex flex-col gap-2">
        {steps.map((step, index) => (
          <li
            key={step.id}
            aria-current={step.status === "current" ? "step" : undefined}
            className="flex items-center gap-3"
          >
            <span
              aria-hidden="true"
              className={cx(
                "inline-flex size-8 shrink-0 items-center justify-center rounded-full border-2 text-sm font-semibold",
                step.status === "done" && "border-brand bg-brand text-on-brand",
                step.status === "current" && "border-brand bg-surface text-brand",
                step.status === "todo" && "border-border-strong bg-surface text-text-muted",
              )}
            >
              {step.status === "done" ? <IconCheck size={16} /> : index + 1}
            </span>
            <span
              className={cx(
                "text-[0.9375rem]",
                step.status === "current" ? "font-semibold text-text" : "text-text-muted",
              )}
            >
              {step.label}
              <span className="sr-only"> — {T.stepper.status[step.status]}</span>
            </span>
          </li>
        ))}
      </ol>
    </nav>
  );
}

/* Uploader -------------------------------------------------------------- */

/** Falha com mensagem para quem envia (ex.: "O arquivo não corresponde ao tipo"). */
export class UploadFailure extends Error {
  override name = "UploadFailure";
}

export interface UploadController {
  onProgress: (fraction: number) => void;
  signal: AbortSignal;
}

type UploadItem = {
  key: number;
  name: string;
  size: number;
  progress: number;
  status: "uploading" | "done" | "error" | "canceled";
  error?: string;
  controller: AbortController;
};

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} ${units[unit]}`;
}

/**
 * Seleção de arquivos com progresso e cancelamento. Confere tipo e tamanho antes de
 * enviar (o servidor confere de novo). O envio em si é a função `upload`, de quem usa.
 */
export function Uploader({
  id,
  label,
  hint,
  accept,
  maxBytes,
  multiple = false,
  upload,
}: {
  id: string;
  label: string;
  hint?: string;
  /** Tipos aceitos, ex.: "image/jpeg,image/png". */
  accept: string;
  maxBytes: number;
  multiple?: boolean;
  upload: (file: File, controller: UploadController) => Promise<void>;
}) {
  const [items, setItems] = useState<UploadItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const nextKey = useRef(1);
  const accepted = accept.split(",").map((type) => type.trim());

  const update = (key: number, patch: Partial<UploadItem>) =>
    setItems((current) => current.map((item) => (item.key === key ? { ...item, ...patch } : item)));

  const start = (files: FileList | null) => {
    setError(null);
    if (!files) return;
    for (const file of Array.from(files)) {
      if (!accepted.includes(file.type)) {
        setError(T.uploader.wrongType(file.name));
        continue;
      }
      if (file.size > maxBytes) {
        setError(T.uploader.tooLarge(file.name, formatBytes(maxBytes)));
        continue;
      }
      const key = nextKey.current++;
      const controller = new AbortController();
      setItems((current) => [
        ...current,
        { key, name: file.name, size: file.size, progress: 0, status: "uploading", controller },
      ]);
      upload(file, {
        signal: controller.signal,
        onProgress: (fraction) => update(key, { progress: Math.min(1, Math.max(0, fraction)) }),
      }).then(
        () => update(key, { status: "done", progress: 1 }),
        (reason: unknown) =>
          update(
            key,
            controller.signal.aborted
              ? { status: "canceled" }
              : {
                  status: "error",
                  error: reason instanceof UploadFailure ? reason.message : T.uploader.failed,
                },
          ),
      );
    }
    if (inputRef.current) inputRef.current.value = "";
  };

  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;

  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-semibold text-text" id={`${id}-label`}>
        {label}
      </span>
      <div
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          start(event.dataTransfer.files);
        }}
        className={cx(
          "flex flex-col items-center gap-2 rounded-lg border-2 border-dashed px-6 py-8 text-center",
          dragging ? "border-brand bg-brand-soft" : "border-border-strong bg-surface",
        )}
      >
        <IconUpload size={24} className="text-text-muted" />
        <p className="text-[0.9375rem] text-text-muted">{T.uploader.drop}</p>
        <label
          htmlFor={id}
          className="inline-flex min-h-11 cursor-pointer items-center rounded-md border border-brand bg-surface px-5 font-medium text-brand hover:bg-brand-soft hover:text-text has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus"
        >
          {T.uploader.choose}
          <input
            ref={inputRef}
            id={id}
            type="file"
            accept={accept}
            multiple={multiple}
            aria-labelledby={`${id}-label ${id}`}
            aria-describedby={[hintId, errorId].filter(Boolean).join(" ") || undefined}
            onChange={(event) => start(event.target.files)}
            className="sr-only"
          />
        </label>
      </div>
      {hint && hintId ? <FieldHint id={hintId}>{hint}</FieldHint> : null}
      {error && errorId ? <FieldError id={errorId}>{error}</FieldError> : null}
      {items.length > 0 ? (
        <ul className="flex flex-col gap-2" aria-label={T.uploader.listLabel}>
          {items.map((item) => (
            <li
              key={item.key}
              className="flex items-center gap-3 rounded-md border border-border bg-surface p-3"
            >
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-sm font-medium text-text">{item.name}</span>
                  <span className="shrink-0 text-caption text-text-muted">
                    {formatBytes(item.size)}
                  </span>
                </div>
                {item.status === "uploading" ? (
                  <progress
                    value={item.progress}
                    max={1}
                    aria-label={T.uploader.progress(item.name)}
                    className="h-1.5 w-full overflow-hidden rounded-full [&::-moz-progress-bar]:bg-brand [&::-webkit-progress-bar]:bg-surface-sunken [&::-webkit-progress-value]:bg-brand"
                  />
                ) : (
                  <span
                    role="status"
                    className={cx(
                      "text-caption font-medium",
                      item.status === "done" && "text-success",
                      item.status === "error" && "text-error",
                      item.status === "canceled" && "text-text-muted",
                    )}
                  >
                    {item.status === "error" ? item.error : T.uploader.status[item.status]}
                  </span>
                )}
              </div>
              {item.status === "uploading" ? (
                <IconButton
                  label={T.uploader.cancel(item.name)}
                  icon={<IconClose size={18} />}
                  size="sm"
                  onClick={() => item.controller.abort()}
                />
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
