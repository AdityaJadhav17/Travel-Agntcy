import { accountKey } from "@/utils/authSession"
import { useLayoutEffect, useReducer, useState } from "react"
import {
  chatDisplayReducer,
  restoreChatDisplay,
  type ChatHistoryItem,
} from "@/stores/chatDisplay"

const historyKey = "travel_chat_history"

function readHistory() {
  try {
    const raw = localStorage.getItem(accountKey(historyKey))
    const parsed: unknown = raw === null ? [] : JSON.parse(raw)
    const display = restoreChatDisplay(parsed)
    return {
      display,
      unreadable:
        !Array.isArray(parsed) || parsed.length !== display.history.length,
    }
  } catch {
    return { display: restoreChatDisplay(null), unreadable: true }
  }
}

async function storeHistory(history: ChatHistoryItem[]) {
  localStorage.setItem(accountKey(historyKey), JSON.stringify(history))
}

export function useTripHistory() {
  const [initial] = useState(readHistory)
  const [display, dispatch] = useReducer(chatDisplayReducer, initial.display)
  const [writeFailed, setWriteFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  const history = display.history

  // Write before paint so a reload of a completed search restores the final turn.
  // Never replace unreadable history with a partially restored list.
  useLayoutEffect(() => {
    if (initial.unreadable || history === initial.display.history) return
    let current = true
    void storeHistory(history).then(
      () => {
        if (current) setWriteFailed(false)
      },
      () => {
        if (current) setWriteFailed(true)
      },
    )
    return () => {
      current = false
    }
  }, [history, initial, retry])

  return {
    display,
    dispatch,
    storageWarning: initial.unreadable
      ? "Some trips could not be read. To protect your existing history, new changes will only last in this tab."
      : writeFailed
        ? "This browser could not save your trips. Keep this tab open and free up storage."
        : "",
    retrySave: writeFailed ? () => setRetry((n) => n + 1) : null,
  }
}
