/**
 * Copyright AGNTCY Contributors (https://github.com/agntcy)
 * SPDX-License-Identifier: Apache-2.0
 **/

import React, { useId, useLayoutEffect } from "react"
import type { TripContext } from "@/types/tripContext"
import {
  ArrowUp,
  Pencil,
  Square,
  PlaneTakeoff,
  BedDouble,
  Luggage,
} from "lucide-react"
import TripSummary from "./TripSummary"
import "./ChatComposer.css"

interface ChatAreaProps {
  textareaRef: React.RefObject<HTMLTextAreaElement | null>
  content: string
  setContent: (draft: string) => void
  compact: boolean
  showTravelStarters: boolean
  trip: TripContext | null
  tripEditorKey: string
  showTripDetails: boolean
  onTripSearch: (prompt: string) => void
  onUserInput: (query: string) => boolean
  isAgentLoading: boolean
  onStop?: () => void
}

const starters = [
  {
    label: "Find flights",
    icon: PlaneTakeoff,
    example: "Dallas → San Francisco",
    draft:
      "Find a weekend flight from Dallas to San Francisco for three adults.",
  },
  {
    label: "Find a hotel",
    icon: BedDouble,
    example: "Boston for two",
    draft: "Find a hotel in Boston for two adults next weekend.",
  },
  {
    label: "Flights + hotel",
    icon: Luggage,
    example: "Seattle → Chicago",
    draft:
      "Find flights and a hotel for two adults from Seattle to Chicago next weekend.",
  },
]

function composerPlaceholder(trip: TripContext | null | undefined) {
  switch (trip?.search_type) {
    case "flight_only":
    case "full_trip":
      return "Arrive before noon"
    case "hotel_only":
      return "Stay near the city center"
    case "activity_only":
      return "Find outdoor activities"
    default:
      return trip
        ? "Ask about these results or change your trip"
        : "Enter a city, route or dates"
  }
}

const ChatArea: React.FC<ChatAreaProps> = ({
  textareaRef,
  content,
  setContent,
  compact,
  showTravelStarters = false,
  trip,
  tripEditorKey,
  showTripDetails = true,
  onTripSearch,
  onUserInput,
  isAgentLoading,
  onStop,
}) => {
  const inputId = useId()
  useLayoutEffect(() => {
    const textarea = textareaRef.current
    if (!textarea || CSS.supports("field-sizing", "content")) return
    textarea.style.height = "0"
    textarea.style.height = `${textarea.scrollHeight}px`
  }, [content, textareaRef])

  const processMessage = () => {
    if (!isAgentLoading && content.trim() && onUserInput(content))
      setContent("")
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      processMessage()
    }
  }

  const showSendLabel = showTravelStarters && !compact && !onStop
  const isDisabled = isAgentLoading
  const canSend = Boolean(content.trim()) && !isDisabled
  const canApplyStarter =
    !isDisabled &&
    (!content.trim() || starters.some(({ draft }) => content === draft))
  const label = (
    <label htmlFor={inputId} className="text-sm font-medium text-travel-text">
      {trip ? "Refine this trip" : "Where would you like to go?"}
    </label>
  )

  const examples = showTravelStarters && (
    <div
      role="group"
      aria-label="Search starters"
      className="trip-examples mt-3 mb-auto pb-5 md:mt-8 md:mb-0 md:pb-0"
    >
      <p className="mb-2 text-sm text-travel-muted">
        Choose an example to edit
      </p>
      {starters.map(({ label, draft, icon: Icon, example }) => (
        <button
          key={label}
          aria-pressed={content === draft}
          type="button"
          disabled={!canApplyStarter}
          onClick={() => {
            setContent(draft)
            textareaRef.current?.focus()
          }}
          className="trip-starter group flex min-h-12 w-full items-center gap-2 border-t border-travel-border py-3 text-left text-sm text-travel-text hover:bg-travel-raised focus-visible:outline-2 disabled:opacity-60 aria-pressed:bg-travel-accent-soft sm:min-h-14 sm:gap-4 sm:px-2 sm:text-base"
        >
          <Icon
            aria-hidden="true"
            className="size-4 shrink-0 text-travel-accent sm:size-5"
          />
          <span className="font-medium sm:w-36">{label}</span>
          <span className="example-route ml-auto text-right text-xs text-travel-muted sm:ml-0 sm:text-left sm:text-sm">
            {example}
          </span>
          <Pencil
            aria-hidden="true"
            className="example-edit size-3.5 shrink-0 text-travel-muted group-hover:text-travel-accent sm:ml-auto"
          />
        </button>
      ))}
    </div>
  )

  return (
    <div
      className={`@container flex w-full grow flex-col bg-travel-canvas py-2 ${compact && trip ? "compact-trip-composer" : ""}`}
    >
      {compact && examples}
      {trip ? (
        <TripSummary
          key={tripEditorKey}
          compact={compact}
          trip={trip}
          composerLabel={label}
          showDetails={showTripDetails}
          disabled={isDisabled}
          onSearch={onTripSearch}
        />
      ) : (
        <div className="mb-1.5">{label}</div>
      )}
      <div className="travel-composer relative flex flex-col rounded-[1.75rem] border">
        <textarea
          id={inputId}
          ref={textareaRef}
          className={
            "w-full resize-none bg-transparent px-4 py-4 text-base leading-6 text-travel-text outline-hidden placeholder:text-travel-muted " +
            (showSendLabel ? "pr-32" : "pr-16")
          }
          placeholder={composerPlaceholder(trip)}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={isDisabled && !onStop}
          rows={1}
        />

        <div className="absolute right-1.5 bottom-1.5">
          <button
            type="button"
            aria-label={onStop ? "Stop" : "Send message"}
            title={onStop ? "Stop search" : "Send message"}
            onClick={() => {
              if (onStop) {
                onStop()
              } else if (canSend) {
                processMessage()
              }
            }}
            disabled={!onStop && !canSend}
            className={
              "travel-composer-action flex h-11 items-center justify-center gap-2 rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-travel-accent motion-reduce:transition-none " +
              (showSendLabel ? "px-4" : "w-11")
            }
          >
            {showSendLabel && (
              <span className="text-sm font-semibold">Send</span>
            )}
            {onStop ? (
              <Square aria-hidden="true" className="size-3.5 fill-current" />
            ) : (
              <ArrowUp
                aria-hidden="true"
                className="size-5"
                strokeWidth={2.5}
              />
            )}
          </button>
        </div>
      </div>
      {!compact && examples}
    </div>
  )
}

export default ChatArea
