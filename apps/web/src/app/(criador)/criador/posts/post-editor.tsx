"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import {
  detectPersonalData,
  IMAGE_MIME_TYPES,
  MEDIA_MIME_TYPES,
  PERSONAL_DATA_LABELS,
  POST_BODY_MAX,
  POST_MESSAGES,
  type ContentPolicyStatus,
  type MediaUrlResponse,
  type OwnPlansResponse,
  type ParticipantsResponse,
  type OwnPost,
  type PostInput,
} from "@pc/contracts";
import { Button, ButtonLink } from "@/components/ds/button";
import { Modal } from "@/components/ds/dialog";
import { Alert, Badge, Card } from "@/components/ds/display";
import { Uploader, type UploadController } from "@/components/ds/data";
import {
  Checkbox,
  FieldError,
  FieldHint,
  FormField,
  Input,
  RadioGroup,
  Textarea,
} from "@/components/ds/form";
import { useToast } from "@/components/ds/toast";
import { api, ApiError } from "@/lib/api";
import { brasiliaInputToIso } from "@/lib/brasilia-time";
import { formatDateTime } from "@/lib/format";
import { applyApiError } from "@/lib/forms";
import { uploadMedia } from "@/lib/upload";
import { useLoader } from "@/lib/use-loader";
import { MESSAGES } from "@/messages/pt-BR";
import { STATUS_TONE } from "./posts-list";

const t = MESSAGES.posts.editor;
const tp = MESSAGES.posts.policy;

const IMAGE_ACCEPT = IMAGE_MIME_TYPES.join(",");
const MEDIA_ACCEPT = MEDIA_MIME_TYPES.join(",");
/** Conferência antecipada no navegador; os limites vigentes são os da API (configuração). */
const IMAGE_MAX_BYTES = 20 * 1024 * 1024;
const VIDEO_MAX_BYTES = 1024 * 1024 * 1024;

const formSchema = z.object({
  title: z.string().trim().max(120, POST_MESSAGES.titleTooLong),
  body: z.string().max(POST_BODY_MAX, POST_MESSAGES.bodyTooLong),
  visibility: z.enum(["PUBLIC", "ALL_SUBSCRIBERS", "PLANS"]),
  planIds: z.array(z.string()),
  people: z.enum(["NO_OTHERS", "WITH_PARTICIPANTS"]),
  participantIds: z.array(z.string()),
  rating: z.enum(["GENERAL", "SENSITIVE"]),
  previewTitle: z.string().trim().max(120, POST_MESSAGES.previewTitleTooLong),
  previewText: z.string().trim().max(280, POST_MESSAGES.previewTextTooLong),
  scheduleAt: z.string(),
});
type PostForm = z.infer<typeof formSchema>;

type MediaItem = OwnPost["media"][number];
type Action = "save" | "publish" | "schedule";

const FORM_FIELDS = ["title", "body", "previewTitle", "previewText"] as const;

/** Editor de post (novo ou existente). Toda regra é conferida de novo pela API. */
export function PostEditor({ initial }: { initial: OwnPost | null }) {
  const router = useRouter();
  const toast = useToast();
  const [post, setPost] = useState<OwnPost | null>(initial);
  const [media, setMedia] = useState<MediaItem[]>(initial?.media ?? []);
  const [previewImage, setPreviewImage] = useState(initial?.previewImage ?? null);
  const [formError, setFormError] = useState<string | null>(null);
  // Falta de verificação de identidade é uma pendência, não um erro de preenchimento.
  const [kycHint, setKycHint] = useState(false);
  const [busy, setBusy] = useState<Action | "unschedule" | null>(null);
  const [policy, setPolicy] = useState<{ version: string; action: Action } | null>(null);

  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<PostForm>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      title: initial?.title ?? "",
      body: initial?.body ?? "",
      visibility: initial?.visibility ?? "PUBLIC",
      planIds: initial?.planIds ?? [],
      people: initial?.people ?? "NO_OTHERS",
      participantIds: initial?.participantIds ?? [],
      rating: initial?.rating ?? "GENERAL",
      previewTitle: initial?.previewTitle ?? "",
      previewText: initial?.previewText ?? "",
      scheduleAt: "",
    },
  });
  const [visibility, people, ...texts] = useWatch({
    control,
    name: ["visibility", "people", "title", "body", "previewTitle", "previewText"],
  });
  const warnings = detectPersonalData(texts.join("\n"));

  const status = post?.status ?? "DRAFT";
  const isDraft = status === "DRAFT";

  function toInput(values: PostForm): PostInput {
    return {
      title: values.title.trim() || null,
      body: values.body,
      visibility: values.visibility,
      planIds: values.visibility === "PLANS" ? values.planIds : [],
      people: values.people,
      participantIds: values.people === "WITH_PARTICIPANTS" ? values.participantIds : [],
      rating: values.rating,
      previewTitle: values.previewTitle.trim() || null,
      previewText: values.previewText.trim() || null,
      previewImageId: previewImage?.id ?? null,
      mediaIds: media.map((item) => item.id),
      posters: media.flatMap((item) =>
        item.kind === "VIDEO" && item.poster
          ? [{ mediaId: item.id, posterId: item.poster.id }]
          : [],
      ),
    };
  }

  async function save(values: PostForm): Promise<OwnPost> {
    const body = toInput(values);
    const saved = post
      ? await api<OwnPost>(`/me/posts/${post.id}`, { method: "PUT", body })
      : await api<OwnPost>("/me/posts", { body });
    setPost(saved);
    setMedia(saved.media);
    setPreviewImage(saved.previewImage);
    return saved;
  }

  async function run(action: Action, values: PostForm) {
    setFormError(null);
    setKycHint(false);
    let scheduledAt: string | null = null;
    if (action === "schedule") {
      scheduledAt = brasiliaInputToIso(values.scheduleAt);
      if (!scheduledAt) {
        setError(
          "scheduleAt",
          { type: "manual", message: t.scheduleRequired },
          { shouldFocus: true },
        );
        return;
      }
    }
    setBusy(action);
    try {
      if (action !== "save") {
        // Política de Conteúdo antes da primeira publicação (§15.3).
        const current = await api<ContentPolicyStatus>("/me/content-policy");
        if (!current.accepted) {
          setPolicy({ version: current.version, action });
          return;
        }
      }
      const saved = await save(values);
      if (action === "save") {
        toast.show({ tone: "success", title: isDraft ? t.saved : t.changesSaved });
        if (!post) router.replace(`/criador/posts/${saved.id}`);
        return;
      }
      // O rascunho já existe: se a publicação falhar, recarregar a página não cria outro.
      if (!post) window.history.replaceState(null, "", `/criador/posts/${saved.id}`);
      await api<OwnPost>(`/me/posts/${saved.id}/publish`, { body: { scheduledAt } });
      toast.show({ tone: "success", title: action === "publish" ? t.published : t.scheduled });
      router.push("/criador/posts");
    } catch (error) {
      setKycHint(error instanceof ApiError && error.code === "kyc_required");
      setFormError(
        applyApiError(error, setError, [...FORM_FIELDS, "scheduleAt", "planIds", "participantIds"]),
      );
    } finally {
      setBusy(null);
    }
  }

  async function acceptPolicy(values: PostForm) {
    if (!policy) return;
    const pending = policy.action;
    try {
      await api("/me/content-policy/accept", { body: { version: policy.version } });
    } catch (error) {
      setPolicy(null);
      setFormError(applyApiError(error, setError, []));
      return;
    }
    setPolicy(null);
    await run(pending, values);
  }

  async function unschedule() {
    if (!post) return;
    setBusy("unschedule");
    setFormError(null);
    try {
      const updated = await api<OwnPost>(`/me/posts/${post.id}/unschedule`, { method: "POST" });
      setPost(updated);
      toast.show({ tone: "success", title: t.unscheduled });
    } catch (error) {
      setFormError(applyApiError(error, setError, []));
    } finally {
      setBusy(null);
    }
  }

  async function uploadPostMedia(file: File, controller: UploadController) {
    const asset = await uploadMedia(file, "POST", controller);
    const url =
      asset.kind === "IMAGE"
        ? (await api<MediaUrlResponse>(`/media/${asset.id}/url?variant=thumb`)).url
        : null;
    setMedia((current) => [
      ...current,
      { id: asset.id, kind: asset.kind, status: asset.status, url, poster: null },
    ]);
  }

  /** Capa de um vídeo (D64): imagem enviada como mídia de post, ligada ao vídeo. */
  async function uploadVideoCover(videoId: string, file: File, controller: UploadController) {
    const asset = await uploadMedia(file, "POST", controller);
    const { url } = await api<MediaUrlResponse>(`/media/${asset.id}/url?variant=thumb`);
    setVideoCover(videoId, { id: asset.id, status: asset.status, url });
  }

  function setVideoCover(videoId: string, poster: MediaItem["poster"]) {
    setMedia((current) =>
      current.map((item) => (item.id === videoId ? { ...item, poster } : item)),
    );
  }

  async function uploadPreviewImage(file: File, controller: UploadController) {
    const asset = await uploadMedia(file, "POST_PREVIEW", controller);
    const { url } = await api<MediaUrlResponse>(`/media/${asset.id}/url?variant=medium`);
    setPreviewImage({ id: asset.id, url });
  }

  if (status === "REMOVED_BY_MODERATION") {
    return (
      <div className="flex flex-col items-start gap-4">
        <Alert kind="error">{t.removed}</Alert>
        <ButtonLink href="/criador/posts" variant="secondary">
          {t.back}
        </ButtonLink>
      </div>
    );
  }

  const imageCount = (index: number) =>
    media.slice(0, index + 1).filter((item) => item.kind === "IMAGE").length;
  const videos = media.filter((item) => item.kind === "VIDEO");

  return (
    <form
      noValidate
      onSubmit={handleSubmit((values) => run("save", values))}
      className="flex flex-col gap-6"
    >
      {post ? (
        <div className="flex flex-wrap items-center gap-3">
          <Badge tone={STATUS_TONE[status]}>{MESSAGES.posts.status[status]}</Badge>
          {status === "SCHEDULED" && post.scheduledAt ? (
            <span className="text-text-muted">
              {MESSAGES.posts.scheduledFor(formatDateTime(post.scheduledAt))}
            </span>
          ) : null}
        </div>
      ) : null}
      {formError ? (
        <Alert kind={kycHint ? "warning" : "error"}>
          {formError}
          {kycHint ? (
            <>
              {" "}
              <Link href="/criador/verificacao" className="font-semibold text-brand underline">
                {t.verifyIdentity}
              </Link>
            </>
          ) : null}
        </Alert>
      ) : null}

      <Card padding="lg" className="flex flex-col gap-5">
        <FormField id="post-title" label={t.title} error={errors.title?.message}>
          {(controlProps) => <Input {...controlProps} {...register("title")} />}
        </FormField>
        <FormField id="post-body" label={t.body} hint={t.bodyHint} error={errors.body?.message}>
          {(controlProps) => <Textarea {...controlProps} rows={10} {...register("body")} />}
        </FormField>
        {warnings.length > 0 ? (
          <Alert kind="warning">
            {t.personalData(warnings.map((kind) => PERSONAL_DATA_LABELS[kind]).join(", "))}
          </Alert>
        ) : null}
      </Card>

      <Card padding="lg" className="flex flex-col gap-4">
        {media.length > 0 ? (
          <ul aria-label={t.mediaListLabel} className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {media.map((item, index) => {
              const label = item.kind === "VIDEO" ? t.videoItem : t.imageItem(imageCount(index));
              return (
                <li
                  key={item.id}
                  className="flex flex-col gap-2 rounded-md border border-border p-2"
                >
                  {item.kind === "IMAGE" && item.url ? (
                    // eslint-disable-next-line @next/next/no-img-element -- URL assinada e curta da API
                    <img
                      src={item.url}
                      alt={label}
                      className="aspect-square w-full rounded object-cover"
                    />
                  ) : (
                    <div className="flex aspect-square items-center justify-center rounded bg-surface-muted text-sm text-text-muted">
                      {item.status === "READY" ? label : t.mediaProcessing}
                    </div>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setMedia((current) => current.filter((m) => m.id !== item.id))}
                  >
                    {t.removeMedia(label)}
                  </Button>
                </li>
              );
            })}
          </ul>
        ) : null}
        <Uploader
          id="post-media"
          label={t.media}
          hint={t.mediaHint}
          accept={MEDIA_ACCEPT}
          maxBytes={VIDEO_MAX_BYTES}
          multiple
          upload={uploadPostMedia}
        />
        {videos.length > 0 ? <Alert kind="warning">{t.videoMetadataWarning}</Alert> : null}
        {videos.map((video, index) => {
          const label = t.videoCover(videos.length > 1 ? index + 1 : null);
          return (
            <section
              key={video.id}
              aria-labelledby={`cover-${video.id}`}
              className="flex flex-col gap-3 border-t border-border pt-4"
            >
              <h3 id={`cover-${video.id}`} className="font-semibold text-text">
                {label}
              </h3>
              {video.poster ? (
                <div className="flex flex-wrap items-end gap-3">
                  {video.poster.url ? (
                    // eslint-disable-next-line @next/next/no-img-element -- URL assinada e curta da API
                    <img
                      src={video.poster.url}
                      alt={label}
                      className="aspect-video w-40 rounded-md border border-border object-cover"
                    />
                  ) : (
                    <span className="text-sm text-text-muted">{t.mediaProcessing}</span>
                  )}
                  <Button variant="ghost" size="sm" onClick={() => setVideoCover(video.id, null)}>
                    {t.removeVideoCover(label)}
                  </Button>
                </div>
              ) : (
                <p className="text-sm text-text-muted">{t.videoCoverEmpty}</p>
              )}
              <Uploader
                id={`post-cover-${video.id}`}
                label={video.poster ? t.replaceVideoCover : t.chooseVideoCover}
                hint={t.videoCoverHint}
                accept={IMAGE_ACCEPT}
                maxBytes={IMAGE_MAX_BYTES}
                upload={(file, controller) => uploadVideoCover(video.id, file, controller)}
              />
            </section>
          );
        })}
      </Card>

      <Card padding="lg" className="flex flex-col gap-5">
        <Controller
          control={control}
          name="visibility"
          render={({ field }) => (
            <RadioGroup
              name="post-visibility"
              legend={t.visibility}
              value={field.value}
              onChange={(value) => field.onChange(value)}
              options={[
                { value: "PUBLIC", label: t.visibilityPublic, hint: t.visibilityPublicHint },
                {
                  value: "ALL_SUBSCRIBERS",
                  label: t.visibilitySubscribers,
                  hint: t.visibilitySubscribersHint,
                },
                { value: "PLANS", label: t.visibilityPlans, hint: t.visibilityPlansHint },
              ]}
            />
          )}
        />
        {visibility === "PLANS" ? (
          <Controller
            control={control}
            name="planIds"
            render={({ field }) => (
              <PlanPicker
                value={field.value}
                onChange={field.onChange}
                error={errors.planIds?.message}
              />
            )}
          />
        ) : null}
        <Controller
          control={control}
          name="people"
          render={({ field }) => (
            <RadioGroup
              name="post-people"
              legend={t.people}
              value={field.value}
              onChange={(value) => field.onChange(value)}
              options={[
                { value: "NO_OTHERS", label: t.peopleNoOthers },
                { value: "WITH_PARTICIPANTS", label: t.peopleWith, hint: t.peopleWithHint },
              ]}
            />
          )}
        />
        {people === "WITH_PARTICIPANTS" ? (
          <Controller
            control={control}
            name="participantIds"
            render={({ field }) => (
              <ParticipantPicker
                value={field.value}
                onChange={field.onChange}
                error={errors.participantIds?.message}
              />
            )}
          />
        ) : null}
        <Controller
          control={control}
          name="rating"
          render={({ field }) => (
            <RadioGroup
              name="post-rating"
              legend={t.rating}
              value={field.value}
              onChange={(value) => field.onChange(value)}
              options={[
                { value: "GENERAL", label: t.ratingGeneral },
                { value: "SENSITIVE", label: t.ratingSensitive, hint: t.ratingSensitiveHint },
              ]}
            />
          )}
        />
      </Card>

      {visibility !== "PUBLIC" ? (
        <Card padding="lg" className="flex flex-col gap-5">
          <div className="flex flex-col gap-1">
            <h2 className="font-display text-title-sm font-bold">{t.previewTitle}</h2>
            <p className="text-text-muted">{t.previewLead}</p>
          </div>
          <FormField
            id="post-preview-title"
            label={t.previewTitleField}
            error={errors.previewTitle?.message}
          >
            {(controlProps) => <Input {...controlProps} {...register("previewTitle")} />}
          </FormField>
          <FormField
            id="post-preview-text"
            label={t.previewTextField}
            hint={t.previewTextHint}
            error={errors.previewText?.message}
          >
            {(controlProps) => <Textarea {...controlProps} rows={3} {...register("previewText")} />}
          </FormField>
          {previewImage ? (
            <figure className="flex flex-col items-start gap-2">
              {/* eslint-disable-next-line @next/next/no-img-element -- prévia pública servida pela API */}
              <img
                src={previewImage.url}
                alt={t.previewImageAlt}
                className="aspect-video w-full max-w-md rounded-md border border-border object-cover"
              />
              <Button variant="ghost" size="sm" onClick={() => setPreviewImage(null)}>
                {t.removePreviewImage}
              </Button>
            </figure>
          ) : (
            <Uploader
              id="post-preview-image"
              label={t.previewImage}
              hint={t.previewImageHint}
              accept={IMAGE_ACCEPT}
              maxBytes={IMAGE_MAX_BYTES}
              upload={uploadPreviewImage}
            />
          )}
        </Card>
      ) : null}

      <Card padding="lg" className="flex flex-col gap-4">
        {isDraft ? (
          <FormField
            id="post-schedule"
            label={t.scheduleField}
            hint={t.scheduleHint}
            error={errors.scheduleAt?.message}
          >
            {(controlProps) => (
              <Input {...controlProps} type="datetime-local" {...register("scheduleAt")} />
            )}
          </FormField>
        ) : null}
        <div className="flex flex-wrap gap-3">
          {isDraft ? (
            <>
              <Button
                loading={busy === "publish"}
                disabled={busy !== null}
                onClick={handleSubmit((values) => run("publish", values))}
              >
                {t.publishNow}
              </Button>
              <Button
                variant="secondary"
                loading={busy === "schedule"}
                disabled={busy !== null}
                onClick={handleSubmit((values) => run("schedule", values))}
              >
                {t.schedule}
              </Button>
              <Button
                type="submit"
                variant="ghost"
                loading={busy === "save"}
                disabled={busy !== null}
              >
                {t.saveDraft}
              </Button>
            </>
          ) : (
            <Button type="submit" loading={busy === "save"} disabled={busy !== null}>
              {t.saveChanges}
            </Button>
          )}
          {status === "SCHEDULED" ? (
            <Button
              variant="secondary"
              loading={busy === "unschedule"}
              disabled={busy !== null}
              onClick={() => void unschedule()}
            >
              {t.unschedule}
            </Button>
          ) : null}
        </div>
      </Card>

      <PolicyDialog
        open={policy !== null}
        onClose={() => setPolicy(null)}
        onAccept={handleSubmit((values) => acceptPolicy(values))}
      />
    </form>
  );
}

function PolicyDialog({
  open,
  onClose,
  onAccept,
}: {
  open: boolean;
  onClose: () => void;
  onAccept: () => void;
}) {
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={tp.title}
      description={tp.body}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {MESSAGES.common.cancel}
          </Button>
          <Button
            onClick={() => {
              if (!checked) {
                setError(tp.checkboxRequired);
                return;
              }
              onAccept();
            }}
          >
            {tp.accept}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <a
          href="/politica-de-conteudo"
          target="_blank"
          rel="noopener"
          className="font-medium text-brand underline underline-offset-2 hover:text-text"
        >
          {tp.read}
        </a>
        <Checkbox
          id="policy-accept"
          label={tp.checkbox}
          checked={checked}
          error={error ?? undefined}
          onChange={(event) => {
            setChecked(event.target.checked);
            setError(null);
          }}
        />
      </div>
    </Modal>
  );
}

const loadOwnPlans = () => api<OwnPlansResponse>("/me/plans");

/** Planos que liberam o post. Inativos aparecem: quem já assina continua com acesso. */
function PlanPicker({
  value,
  onChange,
  error,
}: {
  value: string[];
  onChange: (value: string[]) => void;
  error: string | undefined;
}) {
  const { data, failed, reload } = useLoader(loadOwnPlans);
  const hintId = "post-plans-hint";
  const errorId = "post-plans-error";
  return (
    <fieldset
      className="flex flex-col gap-2.5"
      aria-describedby={`${hintId}${error ? ` ${errorId}` : ""}`}
      aria-invalid={error ? true : undefined}
    >
      <legend className="mb-1 text-sm font-semibold text-text">{t.plansLegend}</legend>
      <FieldHint id={hintId}>{t.plansHint}</FieldHint>
      {failed ? (
        <Alert kind="error">
          {t.plansLoadError}{" "}
          <Button variant="ghost" size="sm" onClick={reload}>
            {MESSAGES.common.retry}
          </Button>
        </Alert>
      ) : !data ? (
        <p className="text-sm text-text-muted">{t.plansLoading}</p>
      ) : data.plans.length === 0 ? (
        <Alert kind="info">
          {t.plansEmpty}{" "}
          <Link href="/criador/planos/novo" className="font-semibold text-brand underline">
            {t.plansCreate}
          </Link>
        </Alert>
      ) : (
        data.plans.map((plan) => (
          <Checkbox
            key={plan.id}
            id={`post-plan-${plan.id}`}
            label={plan.status === "ACTIVE" ? plan.name : `${plan.name} (${t.planInactive})`}
            checked={value.includes(plan.id)}
            onChange={(event) =>
              onChange(
                event.target.checked ? [...value, plan.id] : value.filter((id) => id !== plan.id),
              )
            }
          />
        ))
      )}
      {error ? <FieldError id={errorId}>{error}</FieldError> : null}
    </fieldset>
  );
}

const loadParticipants = () => api<ParticipantsResponse>("/me/participants");

/**
 * Pessoas autorizadas que aparecem no post (§15.1). Revogadas só aparecem se já estavam
 * marcadas, para o criador poder tirá-las; a API recusa publicar com elas.
 */
function ParticipantPicker({
  value,
  onChange,
  error,
}: {
  value: string[];
  onChange: (value: string[]) => void;
  error: string | undefined;
}) {
  const { data, failed, reload } = useLoader(loadParticipants);
  const hintId = "post-participants-hint";
  const errorId = "post-participants-error";
  const shown = data?.participants.filter(
    (participant) => !participant.revokedAt || value.includes(participant.id),
  );
  return (
    <fieldset
      className="flex flex-col gap-2.5"
      aria-describedby={`${hintId}${error ? ` ${errorId}` : ""}`}
      aria-invalid={error ? true : undefined}
    >
      <legend className="mb-1 text-sm font-semibold text-text">{t.participantsLegend}</legend>
      <FieldHint id={hintId}>{t.participantsHint}</FieldHint>
      {failed ? (
        <Alert kind="error">
          {t.participantsLoadError}{" "}
          <Button variant="ghost" size="sm" onClick={reload}>
            {MESSAGES.common.retry}
          </Button>
        </Alert>
      ) : !shown ? (
        <p className="text-sm text-text-muted">{t.participantsLoading}</p>
      ) : shown.length === 0 ? (
        <Alert kind="info">{t.participantsEmpty}</Alert>
      ) : (
        shown.map((participant) => (
          <Checkbox
            key={participant.id}
            id={`post-participant-${participant.id}`}
            label={
              participant.revokedAt
                ? `${participant.participantName} (${t.participantRevoked})`
                : participant.participantName
            }
            checked={value.includes(participant.id)}
            onChange={(event) =>
              onChange(
                event.target.checked
                  ? [...value, participant.id]
                  : value.filter((id) => id !== participant.id),
              )
            }
          />
        ))
      )}
      <Link
        href="/criador/pessoas"
        className="self-start text-sm font-semibold text-brand underline"
      >
        {t.participantsManage}
      </Link>
      {error ? <FieldError id={errorId}>{error}</FieldError> : null}
    </fieldset>
  );
}
