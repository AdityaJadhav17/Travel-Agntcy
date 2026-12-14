import { useLayoutEffect, type RefObject } from "react"
import type { ChatHistoryItem, ChatView } from "@/stores/chatDisplay"
import type { ChatRequestToken } from "@/stores/chatRequests"
import type { TravelResult } from "@/types/travelResult"
import {
  markFinalTravelResponseRendered,
  markFirstUsefulTravelCard,
  markFirstOutboundPreview,
} from "@/utils/travelLatency"

export type RenderAttempt = {
  id: string
  chatId: string
  token: ChatRequestToken
  renderEligible: boolean
}

const hasUsefulTravelResult = (result: TravelResult | null | undefined) => {
  if (!result) return false
  if (result.kind === "airport_comparison")
    return (result.airport_alternatives?.length ?? 0) > 0
  if (result.kind === "date_comparison")
    return (result.date_alternatives?.length ?? 0) > 0
  return (
    result.flights.length + result.hotels.length + result.activities.length > 0
  )
}

// A measurement belongs to the attempt that was visible across both frames.
// Text chunks must not repeatedly reschedule a pending card measurement.
function usePaintMarker(
  active: RefObject<RenderAttempt | null>,
  chatId: string | null,
  eligible: boolean,
  token: ChatRequestToken | null,
  mark: (id: string) => void,
) {
  useLayoutEffect(() => {
    const attempt = active.current
    if (
      !eligible ||
      !attempt?.renderEligible ||
      attempt.chatId !== chatId ||
      (token && attempt.token !== token) ||
      document.visibilityState !== "visible"
    )
      return
    let second = 0
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        if (
          active.current === attempt &&
          attempt.renderEligible &&
          document.visibilityState === "visible"
        )
          mark(attempt.id)
      })
    })
    return () => {
      cancelAnimationFrame(first)
      if (second) cancelAnimationFrame(second)
    }
  }, [active, chatId, eligible, token, mark])
}

export function useTravelRenderTiming(
  active: RefObject<RenderAttempt | null>,
  chatId: string | null,
  view: ChatView,
  messages: ChatHistoryItem["messages"],
) {
  const pending = view.phase === "pending" ? view : null
  const token = pending?.token ?? null
  const last = messages.at(-1)
  const complete = view.phase === "succeeded" && last?.role === "assistant"
  const useful = pending
    ? Boolean(pending.verifiedFlightPreview) ||
      hasUsefulTravelResult(pending.partial)
    : complete && hasUsefulTravelResult(last?.travel_result)
  usePaintMarker(
    active,
    chatId,
    Boolean(pending?.outboundPreview),
    token,
    markFirstOutboundPreview,
  )
  usePaintMarker(active, chatId, useful, token, markFirstUsefulTravelCard)
  usePaintMarker(
    active,
    chatId,
    complete,
    null,
    markFinalTravelResponseRendered,
  )
}
