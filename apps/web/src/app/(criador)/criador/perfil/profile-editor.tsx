"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useCallback, useState } from "react";
import { useFieldArray, useForm } from "react-hook-form";
import { z } from "zod";
import {
  bioSchema,
  creatorCategorySlugsSchema,
  externalLinksSchema,
  IMAGE_MIME_TYPES,
  publicNameSchema,
  type Category,
  type OwnCreatorProfile,
  type UpdateCreatorProfileRequest,
} from "@pc/contracts";
import { Button, ButtonLink } from "@/components/ds/button";
import { Alert, Avatar, Card, ErrorState, LoadingRegion, Skeleton } from "@/components/ds/display";
import { Uploader, type UploadController } from "@/components/ds/data";
import {
  Checkbox,
  FieldError,
  FieldHint,
  FormField,
  Input,
  Switch,
  Textarea,
} from "@/components/ds/form";
import { useToast } from "@/components/ds/toast";
import { CreatorOnly } from "@/components/creator-only";
import { api, errorMessage } from "@/lib/api";
import { applyApiError } from "@/lib/forms";
import { uploadMedia } from "@/lib/upload";
import { useLoader } from "@/lib/use-loader";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.creatorPanel.profile;
const MAX_LINKS = 5;
const IMAGE_ACCEPT = IMAGE_MIME_TYPES.join(",");
/** Conferência antecipada no navegador; o limite vigente é o da API (configuração). */
const IMAGE_MAX_BYTES = 20 * 1024 * 1024;

const profileFormSchema = z.object({
  publicName: publicNameSchema,
  bio: bioSchema,
  links: externalLinksSchema,
  categorySlugs: creatorCategorySlugsSchema,
  showSubscriberCount: z.boolean(),
});
type ProfileForm = z.infer<typeof profileFormSchema>;

type SetProfile = (next: OwnCreatorProfile) => void;

function patchProfile(body: UpdateCreatorProfileRequest): Promise<OwnCreatorProfile> {
  return api<OwnCreatorProfile>("/me/creator/profile", { method: "PATCH", body });
}

export function ProfileEditor() {
  return (
    <CreatorOnly>
      {(profile, setProfile) => (
        <div className="flex w-full max-w-3xl flex-col gap-6">
          <div className="flex flex-col gap-2">
            <h1 className="font-display text-title-md font-bold">{t.title}</h1>
            <p className="text-text-muted">{t.lead}</p>
            <div>
              <ButtonLink href={`/@${profile.handle}`} variant="ghost" size="sm">
                {MESSAGES.creatorPanel.overview.viewProfile}
              </ButtonLink>
            </div>
          </div>
          <ProfileImages profile={profile} setProfile={setProfile} />
          <DetailsLoader profile={profile} setProfile={setProfile} />
        </div>
      )}
    </CreatorOnly>
  );
}

function ProfileImages({
  profile,
  setProfile,
}: {
  profile: OwnCreatorProfile;
  setProfile: SetProfile;
}) {
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  /** Envia, espera o processamento e liga a imagem ao perfil. */
  const uploadFor =
    (purpose: "AVATAR" | "COVER") => async (file: File, controller: UploadController) => {
      setError(null);
      const asset = await uploadMedia(file, purpose, controller);
      const next = await patchProfile(
        purpose === "AVATAR" ? { avatarId: asset.id } : { coverId: asset.id },
      );
      setProfile(next);
      toast.show({ tone: "success", title: t.imageSaved });
    };

  async function remove(field: "avatarId" | "coverId") {
    setBusy(true);
    setError(null);
    try {
      setProfile(await patchProfile({ [field]: null }));
      toast.show({ tone: "success", title: t.imageRemoved });
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card padding="lg" className="flex flex-col gap-6">
      <h2 className="font-display text-title-sm font-bold">{t.imagesTitle}</h2>
      {error ? <Alert kind="error">{error}</Alert> : null}
      <div className="grid gap-4 sm:grid-cols-[auto_1fr] sm:items-start">
        <div className="flex flex-col items-center gap-3">
          <Avatar name={profile.publicName} src={profile.avatar?.url ?? null} size="lg" />
          {profile.avatar ? (
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => void remove("avatarId")}
            >
              {t.removeAvatar}
            </Button>
          ) : null}
        </div>
        <Uploader
          id="profile-avatar"
          label={t.avatar}
          hint={t.avatarHint}
          accept={IMAGE_ACCEPT}
          maxBytes={IMAGE_MAX_BYTES}
          upload={uploadFor("AVATAR")}
        />
      </div>
      <div className="flex flex-col gap-3">
        {profile.cover ? (
          <figure className="flex flex-col gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element -- endereço do armazenamento, servido pela própria API */}
            <img
              src={profile.cover.url}
              alt={t.coverPreview}
              className="aspect-[3/1] w-full rounded-lg border border-border object-cover"
            />
            <div>
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => void remove("coverId")}
              >
                {t.removeCover}
              </Button>
            </div>
          </figure>
        ) : (
          <div className="flex aspect-[3/1] w-full items-center justify-center rounded-lg border border-dashed border-border-strong bg-surface-muted text-text-muted">
            {t.noCover}
          </div>
        )}
        <Uploader
          id="profile-cover"
          label={t.cover}
          hint={t.coverHint}
          accept={IMAGE_ACCEPT}
          maxBytes={IMAGE_MAX_BYTES}
          upload={uploadFor("COVER")}
        />
      </div>
    </Card>
  );
}

function DetailsLoader({
  profile,
  setProfile,
}: {
  profile: OwnCreatorProfile;
  setProfile: SetProfile;
}) {
  const fetcher = useCallback(() => api<{ categories: Category[] }>("/categories"), []);
  const { data, failed, reload } = useLoader(fetcher);
  if (failed) {
    return (
      <ErrorState
        title={MESSAGES.creatorPanel.loadError}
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
      <LoadingRegion>
        <Skeleton className="h-96 w-full rounded-lg" />
      </LoadingRegion>
    );
  }
  return <DetailsForm profile={profile} setProfile={setProfile} categories={data.categories} />;
}

function DetailsForm({
  profile,
  setProfile,
  categories,
}: {
  profile: OwnCreatorProfile;
  setProfile: SetProfile;
  categories: Category[];
}) {
  const toast = useToast();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ProfileForm>({
    resolver: zodResolver(profileFormSchema),
    defaultValues: {
      publicName: profile.publicName,
      bio: profile.bio ?? "",
      links: profile.links,
      categorySlugs: profile.categorySlugs,
      showSubscriberCount: profile.showSubscriberCount,
    },
  });
  const links = useFieldArray({ control, name: "links" });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      setProfile(await patchProfile(values));
      toast.show({ tone: "success", title: t.saved });
    } catch (error) {
      setFormError(
        applyApiError(error, setError, [
          "publicName",
          "bio",
          "links",
          "categorySlugs",
          "showSubscriberCount",
        ]),
      );
    }
  });

  const categoriesError = errors.categorySlugs?.message ?? errors.categorySlugs?.root?.message;
  return (
    <Card padding="lg">
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
        <h2 className="font-display text-title-sm font-bold">{t.detailsTitle}</h2>
        {formError ? <Alert kind="error">{formError}</Alert> : null}
        <FormField id="pf-name" label={t.publicName} error={errors.publicName?.message} required>
          {(controlProps) => (
            <Input {...controlProps} autoComplete="off" {...register("publicName")} />
          )}
        </FormField>
        <FormField id="pf-bio" label={t.bio} hint={t.bioHint} error={errors.bio?.message}>
          {(controlProps) => <Textarea {...controlProps} rows={5} {...register("bio")} />}
        </FormField>
        <fieldset
          className="flex flex-col gap-3"
          aria-describedby={`pf-categories-hint${categoriesError ? " pf-categories-error" : ""}`}
        >
          <legend className="mb-1 text-sm font-semibold">{t.categories}</legend>
          <FieldHint id="pf-categories-hint">{t.categoriesHint}</FieldHint>
          <div className="grid gap-2 sm:grid-cols-2">
            {categories.map((category) => (
              <Checkbox
                key={category.slug}
                id={`pf-cat-${category.slug}`}
                label={category.name}
                value={category.slug}
                {...register("categorySlugs")}
              />
            ))}
          </div>
          {categoriesError ? (
            <FieldError id="pf-categories-error">{categoriesError}</FieldError>
          ) : null}
        </fieldset>
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-1 text-sm font-semibold">{t.links}</legend>
          <FieldHint id="pf-links-hint">{t.linksHint}</FieldHint>
          {links.fields.map((field, index) => (
            <div
              key={field.id}
              className="grid gap-3 rounded-md border border-border p-3 sm:grid-cols-[1fr_2fr_auto] sm:items-start"
            >
              <FormField
                id={`pf-link-label-${index}`}
                label={MESSAGES.becomeCreator.linkLabel(index + 1)}
                error={errors.links?.[index]?.label?.message}
              >
                {(controlProps) => (
                  <Input {...controlProps} {...register(`links.${index}.label`)} />
                )}
              </FormField>
              <FormField
                id={`pf-link-url-${index}`}
                label={MESSAGES.becomeCreator.linkUrl(index + 1)}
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
                {MESSAGES.becomeCreator.removeLink(index + 1)}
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
                {MESSAGES.becomeCreator.addLink}
              </Button>
            </div>
          ) : null}
        </fieldset>
        <Switch
          id="pf-show-count"
          label={t.showSubscriberCount}
          hint={t.showSubscriberCountHint}
          {...register("showSubscriberCount")}
        />
        <div>
          <Button type="submit" loading={isSubmitting}>
            {t.save}
          </Button>
        </div>
      </form>
    </Card>
  );
}
