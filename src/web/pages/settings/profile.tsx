/**
 * `/settings/profile` (SPEC.md §2.3.2, FR-PROF-02 to 07): name, handle, bio,
 * crest, photo and visibility.
 */
import { zodResolver } from "@hookform/resolvers/zod";
import { Dices } from "lucide-react";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { useOutletContext } from "react-router";
import { z } from "zod";
import { bioSchema, displayNameSchema, handleSchema, type Me } from "../../../shared/schemas/me.ts";
import { HandleSuggestions } from "../../components/domain/handle-suggestions.tsx";
import { PageHeader } from "../../components/layout/page-header.tsx";
import { Avatar } from "../../components/ui/avatar.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Field } from "../../components/ui/field.tsx";
import { Input } from "../../components/ui/input.tsx";
import { RadioGroup } from "../../components/ui/radio-group.tsx";
import { Switch } from "../../components/ui/switch.tsx";
import { Textarea } from "../../components/ui/textarea.tsx";
import { usePageTitle } from "../../hooks/use-page-title.ts";
import { useUpdateMe } from "../../hooks/use-update-me.ts";
import { t } from "../../i18n/t.ts";
import { isApiError } from "../../lib/api.ts";
import { newCrestSeed } from "../../lib/crest-art.ts";
import { SettingsBackLink } from "./back-link.tsx";

const formSchema = z.object({
  displayName: displayNameSchema,
  handle: handleSchema,
  bio: bioSchema,
  profileVisibility: z.enum(["public", "members", "hidden"]),
  shelfPublic: z.boolean(),
  useGooglePhoto: z.boolean(),
  crestSeed: z.number().int(),
});
type FormInput = z.input<typeof formSchema>;
type FormOutput = z.output<typeof formSchema>;

const dateFormat = new Intl.DateTimeFormat("en-CA", { dateStyle: "long" });

export function ProfileSettingsPage() {
  usePageTitle(t("profileSettings.title"));
  const user = useOutletContext<Me>();
  const update = useUpdateMe();
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const form = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      displayName: user.displayName,
      handle: user.handle,
      bio: user.bio ?? "",
      profileVisibility: user.profileVisibility,
      shelfPublic: user.shelfPublic,
      useGooglePhoto: user.useGooglePhoto,
      crestSeed: user.avatar.crestSeed,
    },
  });
  const { errors } = form.formState;
  const crestSeed = form.watch("crestSeed");
  const handleLocked = user.handleChangeAvailableAt !== null;

  const onSubmit = form.handleSubmit((values) => {
    const dirty = form.formState.dirtyFields;
    const patch = Object.fromEntries(
      (Object.keys(values) as (keyof FormOutput)[])
        .filter((key) => dirty[key])
        .map((key) => [key, key === "bio" && values.bio === "" ? null : values[key]]),
    );
    if (Object.keys(patch).length === 0) return;
    update.mutate(patch, {
      onSuccess: (me) => {
        setSuggestions([]);
        form.reset({
          displayName: me.displayName,
          handle: me.handle,
          bio: me.bio ?? "",
          profileVisibility: me.profileVisibility,
          shelfPublic: me.shelfPublic,
          useGooglePhoto: me.useGooglePhoto,
          crestSeed: me.avatar.crestSeed,
        });
      },
      onError: (error) => {
        if (isApiError(error, "HANDLE_TAKEN")) {
          setSuggestions(
            (error.details as { suggestions?: string[] } | undefined)?.suggestions ?? [],
          );
          form.setError("handle", { message: error.message }, { shouldFocus: true });
        } else if (isApiError(error, "HANDLE_COOLDOWN")) {
          form.setError("handle", { message: error.message }, { shouldFocus: true });
        } else if (isApiError(error, "VALIDATION_FAILED")) {
          for (const [path, message] of Object.entries(error.fieldErrors())) {
            if (path in formSchema.shape) form.setError(path as keyof FormInput, { message });
          }
        }
      },
    });
  });

  const generalError =
    update.error &&
    !["HANDLE_TAKEN", "HANDLE_COOLDOWN", "VALIDATION_FAILED"].includes(
      isApiError(update.error) ? update.error.code : "",
    )
      ? isApiError(update.error)
        ? update.error.message
        : t("errors.INTERNAL")
      : null;

  return (
    <>
      <meta name="robots" content="noindex" />
      <SettingsBackLink />
      <PageHeader title={t("settings.profile")} />
      <form noValidate onSubmit={onSubmit} className="flex max-w-xl flex-col gap-6">
        <Field
          label={t("onboarding.displayName")}
          required
          error={errors.displayName?.message ?? null}
        >
          {(control) => <Input maxLength={40} {...control} {...form.register("displayName")} />}
        </Field>

        <div className="flex flex-col gap-2">
          <Field
            label={t("onboarding.handle")}
            description={
              handleLocked && user.handleChangeAvailableAt
                ? t("profileSettings.handleCooldown", {
                    date: dateFormat.format(new Date(user.handleChangeAvailableAt)),
                  })
                : t("profileSettings.handleHelp")
            }
            required
            disabled={handleLocked}
            error={errors.handle?.message ?? null}
          >
            {(control) => (
              <Input
                autoCapitalize="none"
                spellCheck={false}
                maxLength={20}
                {...control}
                {...form.register("handle")}
              />
            )}
          </Field>
          <HandleSuggestions
            suggestions={suggestions}
            onPick={(handle) =>
              form.setValue("handle", handle, { shouldDirty: true, shouldValidate: true })
            }
          />
        </div>

        <Field
          label={t("profileSettings.bio")}
          description={t("profileSettings.bioHelp")}
          error={errors.bio?.message ?? null}
        >
          {(control) => <Textarea maxLength={280} {...control} {...form.register("bio")} />}
        </Field>

        <fieldset className="flex flex-col gap-3">
          <legend className="mb-1 font-medium text-ink">{t("profileSettings.crest")}</legend>
          <p className="text-ink-muted text-sm">{t("profileSettings.crestHelp")}</p>
          <div className="flex items-center gap-4">
            <Avatar
              avatar={{ kind: "crest", crestSeed, photoUrl: null }}
              displayName={user.displayName}
              size="lg"
            />
            <Button
              type="button"
              variant="secondary"
              icon={<Dices aria-hidden="true" className="size-4" />}
              onClick={() => form.setValue("crestSeed", newCrestSeed(), { shouldDirty: true })}
            >
              {t("profileSettings.reroll")}
            </Button>
          </div>
          <Controller
            control={form.control}
            name="useGooglePhoto"
            render={({ field }) => (
              <Switch
                label={t("profileSettings.useGooglePhoto")}
                description={t("profileSettings.useGooglePhotoHelp")}
                checked={field.value}
                onCheckedChange={field.onChange}
              />
            )}
          />
        </fieldset>

        <Controller
          control={form.control}
          name="profileVisibility"
          render={({ field }) => (
            <RadioGroup
              legend={t("profileSettings.visibility")}
              value={field.value}
              onValueChange={field.onChange}
              options={[
                {
                  value: "public",
                  label: t("profileSettings.visibilityPublic"),
                  description: t("profileSettings.visibilityPublicHelp"),
                },
                {
                  value: "members",
                  label: t("profileSettings.visibilityMembers"),
                  description: t("profileSettings.visibilityMembersHelp"),
                },
                {
                  value: "hidden",
                  label: t("profileSettings.visibilityHidden"),
                  description: t("profileSettings.visibilityHiddenHelp"),
                },
              ]}
            />
          )}
        />
        <Controller
          control={form.control}
          name="shelfPublic"
          render={({ field }) => (
            <Switch
              label={t("profileSettings.shelfPublic")}
              description={t("profileSettings.shelfPublicHelp")}
              checked={field.value}
              onCheckedChange={field.onChange}
            />
          )}
        />

        {generalError ? (
          <p role="alert" className="font-medium text-danger">
            {generalError}
          </p>
        ) : null}
        <Button
          type="submit"
          loading={update.isPending}
          loadingText={t("common.saving")}
          disabled={!form.formState.isDirty}
          className="self-start"
        >
          {t("settings.save")}
        </Button>
      </form>
    </>
  );
}
