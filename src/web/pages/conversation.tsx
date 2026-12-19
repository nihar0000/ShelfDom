/**
 * `/messages/:conversationId` (SPEC.md §2.1, FR-MSG-02 to 08, FR-SAFE-01/03/06):
 * the thread, polled on the FR-MSG-04 cadence, with the safety banner, the
 * read marker, and report and block for the other member.
 */
import { Ban, Flag } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { BlockDialog } from "../components/domain/block-dialog.tsx";
import { MessageComposer } from "../components/domain/message-composer.tsx";
import { MessageThread } from "../components/domain/message-thread.tsx";
import { partyName } from "../components/domain/offer-card.tsx";
import { ReportDialog } from "../components/domain/report-dialog.tsx";
import { SafetyBanner } from "../components/domain/safety-banner.tsx";
import { ListSkeleton, QueryError } from "../components/layout/page-states.tsx";
import { Button, buttonClasses } from "../components/ui/button.tsx";
import { EmptyState } from "../components/ui/empty-state.tsx";
import { useToast } from "../components/ui/toast.tsx";
import {
  useConversation,
  useMarkConversationRead,
  useMessageThread,
  useSendMessage,
} from "../hooks/use-messages.ts";
import { usePageTitle } from "../hooks/use-page-title.ts";
import { usePageVisible } from "../hooks/use-page-visible.ts";
import { t } from "../i18n/t.ts";
import { isApiError } from "../lib/api.ts";

export function ConversationPage() {
  const { conversationId = "" } = useParams();
  const navigate = useNavigate();
  const { toast } = useToast();
  const conversation = useConversation(conversationId);
  const thread = useMessageThread(conversationId);
  const sender = useSendMessage(conversationId, (message) => thread.append([message]));
  const markRead = useMarkConversationRead(conversationId);
  const visible = usePageVisible();
  const [dialog, setDialog] = useState<"report" | "block" | null>(null);
  const counterpart = conversation.data?.counterpart;
  usePageTitle(counterpart ? partyName(counterpart) : t("messages.title"));

  // FR-MSG-05: move the read marker when a newer message from the other member is on screen.
  const lastIncoming = thread.items.findLast((message) => !message.mine)?.id ?? null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: mark once per new incoming message
  useEffect(() => {
    if (lastIncoming && visible) markRead.mutate(lastIncoming);
  }, [lastIncoming, visible]);

  if (conversation.isPending || thread.isPending) return <ListSkeleton rows={5} />;
  const error = conversation.error ?? thread.error;
  if (error) {
    return isApiError(error, "NOT_FOUND") ? (
      <EmptyState
        headingLevel="h1"
        title={t("messages.notFound")}
        description=""
        action={
          <Link to="/messages" className={buttonClasses("primary", "md", "no-underline")}>
            {t("messages.title")}
          </Link>
        }
      />
    ) : (
      <QueryError
        headingLevel="h1"
        error={error}
        onRetry={() => {
          void conversation.refetch();
          void thread.refetch();
        }}
      />
    );
  }
  if (!conversation.data || !counterpart) return null;

  const { copy, readOnly } = conversation.data;
  const handle = counterpart.handle;
  const name = partyName(counterpart);
  const send = (body: string) =>
    sender.send(body).catch((err: unknown) => {
      if (isApiError(err, "CONVERSATION_READ_ONLY")) void conversation.refetch();
      else if (isApiError(err) && err.status === 429) toast({ title: err.message, tone: "error" });
    });

  return (
    <>
      <meta name="robots" content="noindex" />
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 tabIndex={-1}>{name}</h1>
          <p className="text-ink-muted">
            {t("messages.aboutBook", { title: copy.work.title })}{" "}
            <Link to={`/l/${copy.id}`}>{t("messages.viewListing")}</Link>
          </p>
        </div>
        {handle ? (
          <div className="flex gap-2">
            <Button
              variant="ghost"
              size="sm"
              icon={<Flag className="size-4" />}
              onClick={() => setDialog("report")}
            >
              {t("profile.report")}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              icon={<Ban className="size-4" />}
              onClick={() => setDialog("block")}
            >
              {t("profile.block")}
            </Button>
          </div>
        ) : null}
      </header>
      <SafetyBanner className="mb-4" />

      {thread.data?.hasMoreBefore ? (
        <div className="mb-3 flex justify-center">
          <Button
            variant="ghost"
            size="sm"
            loading={thread.loadingOlder}
            onClick={() => void thread.loadOlder()}
          >
            {t("messages.olderLoad")}
          </Button>
        </div>
      ) : null}

      {thread.items.length === 0 && sender.outbox.length === 0 ? (
        <EmptyState
          title={t("messages.threadEmptyHeading")}
          description={t("messages.threadEmptyBody")}
        />
      ) : null}
      <MessageThread
        messages={thread.items}
        outbox={sender.outbox}
        counterpart={name}
        onRetry={(clientId) => void sender.retry(clientId).catch(() => undefined)}
      />

      <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] mt-4 border-border border-t bg-bg py-3 lg:bottom-0">
        {readOnly ? (
          <p role="status" className="text-ink-muted">
            {t("messages.readOnly")}
          </p>
        ) : (
          <MessageComposer onSend={(body) => void send(body)} />
        )}
      </div>

      {dialog === "report" && counterpart.id ? (
        <ReportDialog targetType="user" targetId={counterpart.id} onClose={() => setDialog(null)} />
      ) : null}
      {dialog === "block" && handle ? (
        <BlockDialog
          handle={handle}
          onClose={() => setDialog(null)}
          onBlocked={() => void navigate("/messages")}
        />
      ) : null}
    </>
  );
}
