/**
 * Copyright AGNTCY Contributors (https://github.com/agntcy)
 * SPDX-License-Identifier: Apache-2.0
 **/

import { useRef, useEffect } from "react"
import { v4 as uuid } from "uuid"
import { travelApiUrl } from "@/utils/travelApi"
import { signalAuthExpired, accountHeaders } from "@/utils/authSession"

import {
  readTravelStream,
  searchFailure,
  TravelStreamError,
  type ApiResponse,
  type TravelStreamEvent,
} from "@/utils/travelStream"
export type { ApiResponse } from "@/utils/travelStream"

interface UseAgentAPIReturn {
  streamMessage: (
    prompt: string,
    conversationId: string,
    onEvent: (event: TravelStreamEvent) => void,
    requestId?: string,
    onTimingId?: (timingId: string | null) => void,
  ) => Promise<ApiResponse>
  cancelStream: (conversationId: string) => void
  deleteConversation: (conversationId: string) => Promise<void>
}

export const useAgentAPI = (): UseAgentAPIReturn => {
  const streamControllers = useRef(new Map<string, AbortController>())
  const cancelStream = (conversationId: string) => {
    streamControllers.current.get(conversationId)?.abort()
  }

  useEffect(() => {
    const controllers = streamControllers.current
    return () => {
      controllers.forEach((controller) => controller.abort())
    }
  }, [])

  const streamMessage = async (
    prompt: string,
    conversationId: string,
    onEvent: (event: TravelStreamEvent) => void,
    requestId = uuid(),
    onTimingId?: (timingId: string | null) => void,
  ): Promise<ApiResponse> => {
    const controller = new AbortController()
    const timeout = AbortSignal.timeout(120_000)
    streamControllers.current.set(conversationId, controller)
    try {
      const response = await fetch(`${travelApiUrl}/agent/prompt/stream`, {
        method: "POST",
        headers: { ...accountHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt,
          conversation_id: conversationId,
          request_id: requestId,
        }),
        signal: AbortSignal.any([controller.signal, timeout]),
        credentials: "include",
      })
      onTimingId?.(response.headers.get("X-Travel-Timing-Id"))
      if (!response.ok || !response.body) {
        if (response.status === 401) signalAuthExpired()
        throw searchFailure(response)
      }
      return await readTravelStream(response.body, onEvent)
    } catch (error) {
      if (timeout.aborted && !controller.signal.aborted)
        throw new TravelStreamError(
          "This search took too long. You can retry or edit your request.",
        )
      if (error instanceof TravelStreamError || controller.signal.aborted)
        throw error
      throw new TravelStreamError(
        "The travel connection was interrupted. Please retry your last message.",
        { cause: error },
      )
    } finally {
      if (streamControllers.current.get(conversationId) === controller) {
        streamControllers.current.delete(conversationId)
      }
    }
  }

  const deleteConversation = async (conversationId: string) => {
    const response = await fetch(
      travelApiUrl + "/conversations/" + encodeURIComponent(conversationId),
      { method: "DELETE", headers: accountHeaders(), credentials: "include" },
    )
    if (response.status === 401) signalAuthExpired()
    if (!response.ok) throw new Error("Failed to delete conversation")
  }
  return { deleteConversation, streamMessage, cancelStream }
}
