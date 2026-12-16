import { useEffect, useState } from "react"
import { Pencil, RotateCcw } from "lucide-react"
import type { ChatHistoryItem, ChatView } from "@/stores/chatDisplay"

function RetryButton({
  retryAt,
  retry,
}: {
  retryAt?: number
  retry: () => void
}) {
  const [waiting, setWaiting] = useState(() =>
    Boolean(retryAt && retryAt > Date.now()),
  )
  useEffect(() => {
    if (!retryAt) return
    const timer = window.setTimeout(
      () => setWaiting(false),
      Math.max(0, retryAt - Date.now()),
    )
    return () => window.clearTimeout(timer)
  }, [retryAt])
  return (
    <button
      type="button"
      disabled={waiting}
      onClick={retry}
      className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-travel-warning-border px-3 font-medium hover:bg-travel-surface disabled:opacity-70"
    >
      <RotateCcw aria-hidden="true" className="size-4" />
      {waiting && retryAt
        ? "Retry after " +
          new Date(retryAt).toLocaleString(undefined, {
            hour: "numeric",
            minute: "2-digit",
            second: "2-digit",
            month: "short",
            day: "numeric",
          })
        : "Retry search"}
    </button>
  )
}

export default function SearchRecovery({
  chat,
  phase,
  draft,
  onRetry,
  onEdit,
}: {
  chat: ChatHistoryItem
  phase: ChatView["phase"]
  draft: string
  onRetry: (prompt: string) => void
  onEdit: (prompt: string) => void
}) {
  const interrupted = phase === "interrupted"
  const providerFailure =
    phase === "succeeded" && chat.messages.at(-1)?.retry_search === true
  if (
    !providerFailure &&
    !interrupted &&
    phase !== "failed" &&
    phase !== "stopped"
  )
    return null
  const last = chat.messages.at(interrupted ? -1 : -2)
  if (last?.role !== "user") return null
  const hasDraft = Boolean(draft && draft !== last.content)
  return (
    <div
      className={
        interrupted
          ? "mb-6 space-y-2 rounded-lg border border-travel-warning-border bg-travel-warning-soft p-3 text-sm text-travel-warning"
          : "mb-4 text-sm text-travel-muted"
      }
    >
      {interrupted && (
        <p role="status">
          {chat.recoveryError?.replace(
            / Please retry your last message\.$/,
            "",
          ) || "Your search was interrupted."}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {(interrupted || providerFailure) && (
          <RetryButton
            retryAt={chat.retryAt}
            retry={() => onRetry(last.content)}
          />
        )}
        <button
          type="button"
          className="inline-flex min-h-11 items-center gap-2 rounded-lg px-3 font-medium hover:bg-travel-surface"
          onClick={() => onEdit(hasDraft ? draft : last.content)}
        >
          <Pencil aria-hidden="true" className="size-4" />
          {hasDraft ? "Continue draft" : "Edit request"}
        </button>
      </div>
    </div>
  )
}
