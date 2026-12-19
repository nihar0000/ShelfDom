/** Message box (SPEC.md §5.5, FR-MSG-03): Enter sends, Shift+Enter adds a line. */
import { Send } from "lucide-react";
import { useId, useState } from "react";
import { t } from "../../i18n/t.ts";
import { Button } from "../ui/button.tsx";
import { Textarea } from "../ui/textarea.tsx";

export function MessageComposer({
  onSend,
  disabled = false,
}: {
  onSend: (body: string) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const [body, setBody] = useState("");
  const submit = () => {
    const text = body.trim();
    if (!text) return;
    onSend(text);
    setBody("");
  };
  return (
    <form
      className="flex items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <label htmlFor={id} className="sr-only">
        {t("messages.composerLabel")}
      </label>
      <Textarea
        id={id}
        rows={2}
        maxLength={2000}
        value={body}
        disabled={disabled}
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            submit();
          }
        }}
        className="flex-1"
      />
      <Button
        type="submit"
        disabled={disabled || body.trim() === ""}
        icon={<Send className="size-4" />}
      >
        {t("messages.send")}
      </Button>
    </form>
  );
}
