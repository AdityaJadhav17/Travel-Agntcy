/**
 * Copyright AGNTCY Contributors (https://github.com/agntcy)
 * SPDX-License-Identifier: Apache-2.0
 **/

import React, {
  lazy,
  Suspense,
  useState,
  useEffect,
  useRef,
  useMemo,
  useLayoutEffect,
} from "react"
import {
  useTravelRenderTiming,
  type RenderAttempt,
} from "@/hooks/useTravelRenderTiming"
import { useTripHistory } from "@/hooks/useTripHistory"
import { useTripNavigation } from "@/hooks/useTripNavigation"
import { logger } from "@/utils/logger"
import Navigation from "@/components/Navigation/Navigation"
import { useAgentAPI, type ApiResponse } from "@/hooks/useAgentAPI"
import TripWelcome from "@/components/Chat/TripWelcome"
import SearchRecovery from "@/components/Chat/SearchRecovery"
import ChatArea from "@/components/Chat/ChatArea"
import {
  SavedFlightsProvider,
  SavedFlightsPanel,
} from "@/components/Chat/SavedFlights"
import { clearSavedFlights } from "@/stores/savedFlights"
import Sidebar from "@/components/Sidebar/Sidebar"
import { ThemeProvider } from "@/contexts/ThemeContext"
import TravelResponseCard from "@/components/Chat/TravelResponseCard"
import StructuredTravelResultCard from "@/components/Chat/StructuredTravelResultCard"
import OutboundPreviewCard from "@/components/Chat/OutboundPreviewCard"
import TravelFollowUpActions from "@/components/Chat/TravelFollowUpActions"
import { parseTravelResult } from "@/types/travelResult"
import { latestTripContext, parseTripContext } from "@/types/tripContext"
import { ChatRequests } from "@/stores/chatRequests"
import type { ChatRequestToken } from "@/stores/chatRequests"
import { TravelStreamError } from "@/utils/travelStream"
import { idleView, type ChatHistoryItem } from "@/stores/chatDisplay"
import AuthGate from "@/components/AuthGate"
import {
  excludeTravelRenderMeasurement,
  finishTravelMeasurement,
  setTravelBackendTimingId,
  startTravelMeasurement,
} from "@/utils/travelLatency"

const MainArea = lazy(() => import("@/components/MainArea/MainArea"))
const emptyMessages: ChatHistoryItem["messages"] = []

function useTripDetails(messages: ChatHistoryItem["messages"]) {
  return useMemo(() => {
    let latestResultIndex = -1
    for (let index = messages.length - 1; index >= 0; index--) {
      const message = messages[index]
      if (message.role !== "assistant") continue
      if (message.travel_result) {
        latestResultIndex = index
        break
      }
      if (message.trip_state !== undefined) break
    }
    return {
      tripContext: latestTripContext(messages),
      latestResultIndex,
      followUpResult: parseTravelResult(messages.at(-1)?.travel_result),
    }
  }, [messages])
}
const invalidateAttemptRender = (attempt: RenderAttempt) => {
  attempt.renderEligible = false
  excludeTravelRenderMeasurement(attempt.id)
}

const TravelApp: React.FC<{ onLogout: () => Promise<void> }> = ({
  onLogout,
}) => {
  const { streamMessage, cancelStream, deleteConversation } = useAgentAPI()
  const composer = useRef<HTMLTextAreaElement>(null)
  const activeChatRef = useRef<string | null>(null)
  const requests = useRef(new ChatRequests())
  const latencyAttempt = useRef<RenderAttempt | null>(null)
  const latencyMeasurementsByToken = useRef(new Map<ChatRequestToken, string>())
  const [historyError, setHistoryError] = useState("")
  const {
    isMobile,
    isSidebarOpen,
    sidebarToggle,
    handleToggleSidebar,
    closeDrawer,
  } = useTripNavigation()
  const [currentChatId, setCurrentChatId] = useState<string | null>(null)
  const [drafts, setDrafts] = useState<ReadonlyMap<string | null, string>>(
    () => new Map(),
  )
  const updateDraft = (id: string | null, value: string) => {
    setDrafts((previous) => {
      if ((previous.get(id) || "") === value) return previous
      const next = new Map(previous)
      if (value) next.set(id, value)
      else next.delete(id)
      return next
    })
  }
  const { display, dispatch, storageWarning, retrySave } = useTripHistory()
  const chatHistory = display.history
  const currentChat = chatHistory.find((chat) => chat.id === currentChatId)
  const view = currentChatId
    ? (display.views.get(currentChatId) ?? idleView)
    : idleView
  const conversationMessages = currentChat?.messages ?? emptyMessages
  const { tripContext, latestResultIndex, followUpResult } =
    useTripDetails(conversationMessages)
  const isAgentLoading = view.phase === "pending"
  const partialResult = view.phase === "pending" ? view.partial : null
  const outboundPreview = view.phase === "pending" ? view.outboundPreview : null
  const verifiedFlight =
    view.phase === "pending" ? view.verifiedFlightPreview : null
  const progressStatus =
    view.phase === "pending" && view.status !== "Starting search"
      ? view.status
      : "Thinking"
  const streamText = view.phase === "pending" ? view.text : ""
  const pendingToken = view.phase === "pending" ? view.token : null

  useTravelRenderTiming(
    latencyAttempt,
    currentChatId,
    view,
    conversationMessages,
  )

  useEffect(() => {
    const pendingMeasurements = latencyMeasurementsByToken.current
    const invalidateHiddenAttempt = () => {
      if (document.visibilityState === "hidden" && latencyAttempt.current)
        invalidateAttemptRender(latencyAttempt.current)
    }
    document.addEventListener("visibilitychange", invalidateHiddenAttempt)
    return () => {
      document.removeEventListener("visibilitychange", invalidateHiddenAttempt)
      pendingMeasurements.forEach((id) =>
        finishTravelMeasurement(id, "cancelled"),
      )
      pendingMeasurements.clear()
    }
  }, [])
  const conversationScrollRef = useRef<HTMLDivElement>(null)
  const followConversationRef = useRef(true)
  const latestResultRef = useRef<HTMLDivElement>(null)
  const [visibleHeading, setVisibleHeading] = useState("")
  const latestResultKey =
    latestResultIndex < 0 ? "" : `${currentChatId}-${latestResultIndex}`

  useEffect(() => {
    const scroller = conversationScrollRef.current
    const heading = latestResultRef.current?.querySelector(
      "[data-trip-result-heading]",
    )
    if (!scroller || !heading || !latestResultKey) return

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries.at(-1)
        if (entry)
          setVisibleHeading(
            entry.isIntersecting && entry.intersectionRatio >= 0.98
              ? latestResultKey
              : "",
          )
      },
      { root: scroller, threshold: 0.98 },
    )
    observer.observe(heading)
    return () => observer.disconnect()
  }, [latestResultKey, conversationMessages])

  const previousChatId = useRef(currentChatId)
  const previousPhase = useRef(view.phase)
  useLayoutEffect(() => {
    const switchedChat = previousChatId.current !== currentChatId
    previousChatId.current = currentChatId
    const completed =
      previousPhase.current === "pending" && view.phase === "succeeded"
    previousPhase.current = view.phase
    const scroller = conversationScrollRef.current
    if (!scroller) return
    if (switchedChat || pendingToken) followConversationRef.current = true

    // Anchor only this turn. A reader who scrolled away keeps their place.
    const reveal = switchedChat || (completed && followConversationRef.current)
    const result = latestResultRef.current
    if (
      reveal &&
      view.phase === "succeeded" &&
      result &&
      (switchedChat || followUpResult)
    ) {
      scroller.scrollTop +=
        result.getBoundingClientRect().top -
        scroller.getBoundingClientRect().top
    } else if (switchedChat || pendingToken || (reveal && completed)) {
      scroller.scrollTop = scroller.scrollHeight
    }
  }, [currentChatId, pendingToken, view.phase, followUpResult])

  useLayoutEffect(() => {
    const scroller = conversationScrollRef.current
    if (scroller && isAgentLoading && followConversationRef.current)
      scroller.scrollTop = scroller.scrollHeight
  }, [
    isAgentLoading,
    outboundPreview,
    partialResult,
    progressStatus,
    streamText,
    verifiedFlight,
  ])

  const handleUserInput = async (query: string, recover = false) => {
    if (!query.trim()) return
    const chatId = activeChatRef.current || crypto.randomUUID()
    const existingChat = chatHistory.find((chat) => chat.id === chatId)
    const conversationId = existingChat?.conversationId || crypto.randomUUID()
    const token = requests.current.start(chatId, conversationId)
    if (!token) return
    const measurementId = startTravelMeasurement()
    latencyAttempt.current = {
      id: measurementId,
      chatId,
      token,
      renderEligible: true,
    }
    latencyMeasurementsByToken.current.set(token, measurementId)
    const requestId =
      recover &&
      existingChat?.conversationId &&
      existingChat.pendingRequest?.prompt === query
        ? existingChat.pendingRequest.id
        : crypto.randomUUID()
    activeChatRef.current = chatId
    setCurrentChatId(chatId)
    setHistoryError("")
    const entry: ChatHistoryItem = {
      id: chatId,
      conversationId,
      title:
        existingChat?.title ||
        (query.length > 35 ? query.substring(0, 35) + "..." : query),
      timestamp: new Date(),
      messages: recover
        ? (existingChat?.messages ?? [])
        : [...(existingChat?.messages ?? []), { role: "user", content: query }],
      pendingRequest: { id: requestId, prompt: query },
    }
    dispatch({ type: "start", token, entry })
    let response: ApiResponse
    let failed = false
    let recovery: TravelStreamError | undefined
    try {
      response = await streamMessage(
        query,
        conversationId,
        (event) => {
          if (!requests.current.isCurrent(token)) return
          if (event.type === "status" || event.type === "error") {
            dispatch({ type: event.type, token, message: event.message })
          } else if (event.type === "outbound_preview") {
            dispatch({
              type: "outbound_preview",
              token,
              flights: event.flights,
            })
          } else if (event.type === "verified_flight_preview") {
            dispatch({ type: event.type, token, flight: event.flight })
          } else if (event.type === "result") {
            dispatch({
              type: "partial",
              token,
              result: parseTravelResult(event.travel_result),
            })
          } else if (event.type === "text") {
            dispatch({ type: "text", token, text: event.text })
          }
        },
        requestId,
        (timingId) => setTravelBackendTimingId(measurementId, timingId),
      )
    } catch (error) {
      failed = true
      if (error instanceof TravelStreamError && error.retryable)
        recovery = error
      logger.apiError("/agent/prompt", error)
      response = {
        response:
          error instanceof TravelStreamError
            ? error.message
            : "The search could not finish. Check your request and try again.",
      }
    }
    if (!requests.current.finish(token, failed ? "failed" : "succeeded")) {
      finishTravelMeasurement(measurementId, "cancelled")
      latencyMeasurementsByToken.current.delete(token)
      return
    }
    finishTravelMeasurement(measurementId, failed ? "error" : "success")
    latencyMeasurementsByToken.current.delete(token)
    if (recovery) {
      dispatch({
        type: "interrupt",
        token,
        message: recovery.message,
        retryAt: recovery.retryAt,
      })
      return
    }
    dispatch({
      type: "finish",
      token,
      outcome: failed ? "failed" : "succeeded",
      message: {
        role: "assistant",
        content: response.response,
        budget_assessment: response.budget_assessment,
        travel_result: response.travel_result,
        ...(response.trip_state !== undefined
          ? { trip_state: parseTripContext(response.trip_state) }
          : {}),
        retry_hotels: response.retry_hotels,
        retry_search: response.retry_search,
      },
    })
  }

  const stopChat = (chatId: string) => {
    const token = requests.current.stop(chatId)
    if (!token) return
    const measurementId = latencyMeasurementsByToken.current.get(token)
    if (measurementId) {
      finishTravelMeasurement(measurementId, "cancelled")
      latencyMeasurementsByToken.current.delete(token)
    }
    cancelStream(token.conversationId)
    dispatch({ type: "stop", token })
  }
  const handleStop = () => {
    if (activeChatRef.current) stopChat(activeChatRef.current)
  }
  const handleClearConversation = () => {
    if (latencyAttempt.current) invalidateAttemptRender(latencyAttempt.current)
    activeChatRef.current = null
    setHistoryError("")
    setCurrentChatId(null)
  }
  const handleNewChat = () => {
    updateDraft(null, "")
    handleClearConversation()
  }
  const handleSelectChat = (chatId: string) => {
    const chat = chatHistory.find((item) => item.id === chatId)
    if (!chat) return
    if (latencyAttempt.current && latencyAttempt.current.chatId !== chatId)
      invalidateAttemptRender(latencyAttempt.current)
    activeChatRef.current = chatId
    setCurrentChatId(chatId)
    setHistoryError(
      chat.conversationId
        ? ""
        : "You can read this saved trip. To search again, include the route and dates in your next message.",
    )
  }
  const handleDeleteChat = async (chatId: string) => {
    const chat = chatHistory.find((item) => item.id === chatId)
    stopChat(chatId)
    if (!requests.current.beginDelete(chatId)) return false
    dispatch({ type: "delete-start", chatId })
    try {
      if (chat?.conversationId) await deleteConversation(chat.conversationId)
      updateDraft(chatId, "")
      clearSavedFlights(chatId)
      requests.current.finishDelete(chatId, true)
      dispatch({ type: "delete-done", chatId })
      if (activeChatRef.current === chatId) handleClearConversation()
      return true
    } catch {
      requests.current.finishDelete(chatId, false)
      dispatch({ type: "delete-failed", chatId })
      setHistoryError(
        "Could not delete the saved conversation. Please try again.",
      )
      return false
    }
  }
  const showWelcome = conversationMessages.length === 0

  return (
    <div className="travel-ui flex h-dvh w-full flex-col overflow-hidden bg-travel-canvas text-travel-text">
      <Navigation
        onToggleSidebar={handleToggleSidebar}
        isSidebarOpen={isSidebarOpen}
        isMobile={isMobile}
        sidebarToggle={sidebarToggle}
        onLogout={onLogout}
        agentGraph={
          <Suspense fallback={<p role="status">Loading agent graph…</p>}>
            <MainArea />
          </Suspense>
        }
      />
      <div className="relative flex flex-1 overflow-hidden">
        {isSidebarOpen && (
          <Sidebar
            onNewChat={handleNewChat}
            onSelectChat={handleSelectChat}
            onDeleteChat={handleDeleteChat}
            chatHistory={chatHistory}
            currentChatId={currentChatId}
            isMobile={isMobile}
            onClose={closeDrawer}
            views={display.views}
          />
        )}
        <SavedFlightsProvider tripId={currentChatId}>
          <main className="flex min-w-0 flex-1 flex-col overflow-y-auto bg-travel-canvas">
            {!showWelcome && <h1 className="sr-only">Trip planner</h1>}
            {storageWarning && (
              <div
                role="alert"
                className="flex flex-wrap items-center gap-x-2 bg-travel-warning-soft px-4 py-2 text-sm text-travel-warning"
              >
                {storageWarning}
                {retrySave && (
                  <button
                    type="button"
                    onClick={retrySave}
                    className="min-h-11 font-medium underline"
                  >
                    Retry saving
                  </button>
                )}
              </div>
            )}
            {historyError && (
              <p
                role="status"
                className="px-4 py-2 text-sm text-travel-warning"
              >
                {historyError}
              </p>
            )}
            {/* Main content area - scrollable */}
            <SavedFlightsPanel compact={isMobile} />
            <div
              ref={conversationScrollRef}
              role="region"
              aria-label="Conversation"
              className={
                showWelcome
                  ? "mt-auto flex-none max-sm:flex max-sm:grow max-sm:items-end"
                  : "relative min-h-24 flex-1 overflow-y-auto"
              }
              onScroll={(event) => {
                const { scrollHeight, scrollTop, clientHeight } =
                  event.currentTarget
                followConversationRef.current =
                  scrollHeight - scrollTop - clientHeight <= 24
              }}
            >
              {showWelcome && (
                <div className="@container mx-auto w-full max-w-[840px] px-4 pt-4 sm:px-6">
                  <TripWelcome />
                </div>
              )}
              {conversationMessages.length > 0 && (
                <div className="mx-auto w-full max-w-[928px] px-4 py-3 sm:px-6 sm:py-6">
                  {conversationMessages.map((msg, index) => (
                    <div
                      key={`${currentChatId}-${index}`}
                      className="mb-4 max-[340px]:mb-2 sm:mb-6"
                    >
                      {msg.role === "user" ? (
                        /* User Message - right aligned bubble */
                        <div className="mx-auto flex max-w-[704px] justify-end">
                          <div className="max-w-[85%] rounded-3xl bg-travel-raised px-4 py-2.5 text-[15px] text-travel-text sm:px-5 sm:py-3">
                            {msg.content}
                          </div>
                        </div>
                      ) : (
                        <div
                          ref={
                            index === latestResultIndex
                              ? latestResultRef
                              : undefined
                          }
                          className="min-w-0 pt-1 text-[15px]"
                        >
                          <TravelResponseCard
                            turn={index + 1}
                            onRetryHotels={
                              msg.retry_hotels &&
                              index === conversationMessages.length - 1 &&
                              view.phase === "succeeded" &&
                              followUpResult
                                ? () => void handleUserInput("Retry hotels")
                                : undefined
                            }
                            content={msg.content}
                            budget={msg.budget_assessment}
                            travelResult={msg.travel_result}
                            onRetryFlights={
                              index === conversationMessages.length - 1 &&
                              view.phase !== "pending" &&
                              view.phase !== "deleting"
                                ? () => void handleUserInput("Retry flights")
                                : undefined
                            }
                          />
                          {index === conversationMessages.length - 1 &&
                            view.phase !== "deleting" && (
                              <TravelFollowUpActions
                                result={followUpResult}
                                retryHotels={
                                  msg.retry_hotels && !followUpResult
                                }
                                onAction={(prompt) =>
                                  void handleUserInput(prompt)
                                }
                              />
                            )}
                        </div>
                      )}
                    </div>
                  ))}

                  {currentChat && (
                    <SearchRecovery
                      key={currentChat.id}
                      chat={currentChat}
                      phase={view.phase}
                      draft={drafts.get(currentChatId) || ""}
                      onRetry={(query) =>
                        void handleUserInput(
                          query,
                          view.phase === "interrupted",
                        )
                      }
                      onEdit={(query) => {
                        updateDraft(currentChatId, query)
                        composer.current?.focus()
                      }}
                    />
                  )}
                  {view.phase === "deleting" && (
                    <p role="status" className="mb-6 text-sm text-travel-muted">
                      Deleting conversation...
                    </p>
                  )}
                  {isAgentLoading && (
                    <div className="mb-6 min-w-0 space-y-3 pt-1">
                      {[view.pendingFlights, partialResult].map(
                        (result) =>
                          result && (
                            <StructuredTravelResultCard
                              key={result.kind}
                              result={result}
                              allowFlightControls={
                                result.kind === "flight_only"
                              }
                            />
                          ),
                      )}
                      {(outboundPreview || verifiedFlight) && (
                        <OutboundPreviewCard
                          flights={outboundPreview}
                          checked={verifiedFlight}
                        />
                      )}
                      {streamText && (
                        <p className="text-sm whitespace-pre-wrap text-travel-muted">
                          {streamText}
                        </p>
                      )}
                      <p
                        role="status"
                        className="text-sm font-medium text-travel-muted"
                      >
                        <span className="travel-progress">
                          {progressStatus}
                        </span>
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div
              className={`mx-auto flex w-full flex-none flex-col items-center justify-end bg-travel-canvas px-4 pt-1 pb-2 sm:px-6 sm:pb-4 ${showWelcome ? "max-w-[840px] max-sm:grow sm:mb-auto" : "max-w-[928px]"}`}
            >
              <ChatArea
                textareaRef={composer}
                content={drafts.get(currentChatId) || ""}
                setContent={(value) => updateDraft(currentChatId, value)}
                compact={isMobile}
                showTravelStarters={showWelcome}
                trip={tripContext}
                tripEditorKey={`${currentChatId}-${conversationMessages.length}-${view.phase}`}
                showTripDetails={
                  !latestResultKey ||
                  (!isMobile && visibleHeading !== latestResultKey)
                }
                onTripSearch={(prompt) => {
                  if (activeChatRef.current === currentChatId)
                    void handleUserInput(prompt)
                }}
                onUserInput={(query) => {
                  const chatId = activeChatRef.current
                  if (
                    chatId &&
                    ["pending", "deleting", "deleted"].includes(
                      requests.current.phase(chatId),
                    )
                  )
                    return false
                  void handleUserInput(query)
                  return true
                }}
                isAgentLoading={isAgentLoading || view.phase === "deleting"}
                onStop={isAgentLoading ? handleStop : undefined}
              />
            </div>
          </main>
        </SavedFlightsProvider>
      </div>
    </div>
  )
}

const App: React.FC = () => (
  <ThemeProvider>
    <AuthGate>{(logout) => <TravelApp onLogout={logout} />}</AuthGate>
  </ThemeProvider>
)

export default App
