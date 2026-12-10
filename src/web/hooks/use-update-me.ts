import { useMutation } from "@tanstack/react-query";
import { type Me, meSchema, type PatchMe } from "../../shared/schemas/me.ts";
import { useToast } from "../components/ui/toast.tsx";
import { t } from "../i18n/t.ts";
import { api } from "../lib/api.ts";
import { useSetMe } from "./use-session.ts";

/** `PATCH /me` (§4.7.4); the cached account is replaced with the response. */
export function useUpdateMe() {
  const setMe = useSetMe();
  const { toast } = useToast();
  return useMutation({
    mutationFn: (patch: PatchMe) =>
      api<Me>("/me", { method: "PATCH", body: patch, schema: meSchema }),
    onSuccess: (me) => {
      setMe(me);
      toast({ title: t("settings.saved"), tone: "success" });
    },
  });
}
