/**
 * Copyright AGNTCY Contributors (https://github.com/agntcy)
 * SPDX-License-Identifier: Apache-2.0
 **/

import { useEffect, useId, useRef, useState } from "react"
import { Ellipsis, Plus, Search, Trash2, X } from "lucide-react"
import ActionMenu from "@/components/Navigation/ActionMenu"
import type { ChatHistoryItem, ChatView } from "@/stores/chatDisplay"
import { filterTrips, tripGroups, tripLabel } from "./tripHistory"

const focusRing =
  "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-travel-accent"

function DeleteTripDialog({
  title,
  onClose,
  onConfirm,
}: {
  title: string
  onClose: () => void
  onConfirm: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const headingId = useId()
  const descriptionId = useId()
  useEffect(() => {
    const modal = dialog.current
    modal?.showModal()
    return () => modal?.close()
  }, [])

  return (
    <dialog
      ref={dialog}
      role="alertdialog"
      aria-labelledby={headingId}
      aria-describedby={descriptionId}
      onCancel={(event) => {
        event.preventDefault()
        dialog.current?.close()
        onClose()
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-xl border border-travel-border bg-travel-surface p-5 text-travel-text shadow-xl backdrop:bg-black/50"
    >
      <h2 id={headingId} className="text-base font-semibold">
        Delete trip?
      </h2>
      <p
        id={descriptionId}
        className="mt-2 text-sm break-words text-travel-muted"
      >
        Delete “{title}” from your recent trips? This action is permanent.
      </p>
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button
          type="button"
          autoFocus
          onClick={() => {
            dialog.current?.close()
            onClose()
          }}
          className={`min-h-11 rounded-lg border border-travel-control px-3 text-sm hover:bg-travel-selected ${focusRing}`}
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={() => {
            dialog.current?.close()
            onConfirm()
          }}
          className={`min-h-11 rounded-lg border border-travel-control px-3 text-sm font-semibold text-travel-warning hover:bg-travel-selected ${focusRing}`}
        >
          Delete trip
        </button>
      </div>
    </dialog>
  )
}

export default function Sidebar({
  onNewChat,
  onSelectChat,
  onDeleteChat,
  chatHistory,
  views,
  currentChatId,
  isMobile,
  onClose,
}: {
  onNewChat: () => void
  onSelectChat: (chatId: string) => void
  onDeleteChat: (chatId: string) => Promise<boolean>
  chatHistory: ChatHistoryItem[]
  views: ReadonlyMap<string, ChatView>
  currentChatId: string | null
  isMobile: boolean
  onClose: () => void
}) {
  const newTrip = useRef<HTMLButtonElement>(null)
  const drawer = useRef<HTMLDialogElement>(null)
  const [deleteCandidate, setDeleteCandidate] = useState<{
    id: string
    title: string
  } | null>(null)
  useEffect(() => {
    if (!isMobile) return
    const modal = drawer.current
    modal?.showModal()
    return () => modal?.close()
  }, [isMobile])

  const closeDrawer = () => {
    drawer.current?.close()
    onClose()
  }
  const [query, setQuery] = useState("")
  const search = useRef<HTMLInputElement>(null)
  const filtered = filterTrips(chatHistory, query)
  const groups = tripGroups(filtered)
  function selectTrip(id: string) {
    if (isMobile) closeDrawer()
    setQuery("")
    onSelectChat(id)
  }
  const clearSearch = () => {
    setQuery("")
    search.current?.focus()
  }

  const sidebar = (
    <aside
      id={isMobile ? undefined : "trip-sidebar"}
      className="flex h-full w-[min(280px,calc(100vw-3rem))] flex-none flex-col border-r border-travel-border bg-travel-surface"
    >
      {isMobile && (
        <div className="flex items-center justify-between border-b border-travel-border py-1 pr-2 pl-4">
          <h2 id="trip-drawer-heading" className="text-sm font-semibold">
            Trips
          </h2>
          <button
            type="button"
            autoFocus
            aria-label="Close sidebar"
            onClick={closeDrawer}
            className={`flex size-11 items-center justify-center rounded-md text-travel-muted hover:bg-travel-selected ${focusRing}`}
          >
            <X aria-hidden="true" className="size-5" />
          </button>
        </div>
      )}
      <div className="p-4">
        <button
          type="button"
          ref={newTrip}
          onClick={() => {
            if (isMobile) closeDrawer()
            setQuery("")
            onNewChat()
          }}
          className={`flex min-h-11 w-full items-center gap-2 rounded-xl bg-travel-raised px-3 text-sm font-semibold text-travel-text hover:bg-travel-selected ${focusRing}`}
        >
          <Plus aria-hidden="true" className="size-4" />
          New trip
        </button>
      </div>
      {(chatHistory.length > 1 || query) && (
        <div className="mx-4 mb-2 flex shrink-0 items-center rounded-lg border border-travel-control bg-travel-canvas pl-3 focus-within:ring-2 focus-within:ring-travel-accent">
          <Search
            aria-hidden="true"
            className="size-4 shrink-0 text-travel-muted"
          />
          <input
            ref={search}
            type="search"
            aria-label="Search trips"
            placeholder="Search trips"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && query) {
                e.preventDefault()
                e.stopPropagation()
                clearSearch()
              }
              if (
                e.key === "Enter" &&
                query.trim() &&
                filtered.length === 1 &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault()
                selectTrip(filtered[0].id)
              }
            }}
            className="h-11 min-w-0 flex-1 bg-transparent px-2 text-base text-travel-text outline-none placeholder:text-travel-muted md:text-sm [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <button
              type="button"
              aria-label="Clear trip search"
              onClick={clearSearch}
              className={`grid size-11 place-items-center text-travel-muted ${focusRing}`}
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          )}
        </div>
      )}
      <nav
        aria-label="Recent trips"
        className="flex-1 overflow-y-auto overscroll-contain px-3 pb-3"
      >
        <h2 className="px-3 py-2 text-sm font-medium text-travel-muted">
          {query.trim() ? "Matching trips" : "Recent trips"}
        </h2>
        {query.trim() && (
          <p
            role="status"
            className={
              filtered.length
                ? "sr-only"
                : "px-3 py-2 text-sm text-travel-muted"
            }
          >
            {filtered.length
              ? filtered.length + " matching trips"
              : "No matching trips. Try a city, airport code or month."}
          </p>
        )}
        {!query.trim() && chatHistory.length === 0 && (
          <p className="px-3 py-2 text-sm text-travel-muted">
            No saved trips yet
          </p>
        )}
        {groups.map(({ name, trips }) => (
          <section key={name} className="pb-2" aria-label={name || undefined}>
            {name && (
              <h3 className="px-3 py-1.5 text-xs font-medium text-travel-muted">
                {name}
              </h3>
            )}
            <ul className="space-y-1">
              {trips.map((chat) => {
                const { title, dates, details } = tripLabel(chat)
                const phase = views.get(chat.id)?.phase
                const progress =
                  phase === "pending"
                    ? "Searching…"
                    : phase === "interrupted"
                      ? "Retry available"
                      : phase === "failed"
                        ? "Search failed"
                        : null
                const selected = currentChatId === chat.id
                return (
                  <li
                    key={chat.id}
                    className={`trip-row relative rounded-lg ${selected ? "bg-travel-selected" : "hover:bg-travel-raised"}`}
                  >
                    <button
                      type="button"
                      aria-description={progress ?? undefined}
                      aria-current={selected ? "true" : undefined}
                      onClick={() => selectTrip(chat.id)}
                      className={`flex min-h-11 w-full flex-col justify-center gap-0.5 rounded-lg px-3 py-2 text-left text-sm text-travel-text ${focusRing}`}
                    >
                      <span
                        className="w-full truncate pr-9 font-medium"
                        title={title}
                      >
                        {title}
                      </span>
                      {(dates || details) && (
                        <span className="w-full text-xs text-travel-muted">
                          {dates && <span className="block">{dates}</span>}
                          {details && <span className="block">{details}</span>}
                        </span>
                      )}
                      {progress && (
                        <span
                          aria-hidden="true"
                          className={
                            phase === "pending"
                              ? "text-xs text-travel-accent"
                              : "text-xs text-travel-warning"
                          }
                        >
                          {progress}
                        </span>
                      )}
                    </button>
                    <div className="trip-row-actions absolute top-0 right-0">
                      <ActionMenu
                        label={`Trip actions: ${[title, dates, details].filter(Boolean).join(", ")}`}
                        icon={
                          <Ellipsis aria-hidden="true" className="size-4" />
                        }
                        buttonClassName={`flex size-11 items-center justify-center rounded-md text-travel-muted hover:bg-travel-selected hover:text-travel-text ${focusRing}`}
                        panelClassName="absolute top-10 right-1 z-10 min-w-32 rounded-lg border border-travel-border bg-travel-raised p-1 shadow-lg"
                        actions={[
                          {
                            label: "Delete trip",
                            icon: (
                              <Trash2 aria-hidden="true" className="size-4" />
                            ),
                            destructive: true,
                            onSelect: () =>
                              setDeleteCandidate({ id: chat.id, title }),
                          },
                        ]}
                      />
                    </div>
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
      </nav>
    </aside>
  )

  return (
    <>
      {isMobile ? (
        <dialog
          id="trip-sidebar"
          ref={drawer}
          aria-labelledby="trip-drawer-heading"
          onCancel={(event) => {
            event.preventDefault()
            closeDrawer()
          }}
          onClick={(event) => {
            if (event.target === event.currentTarget) closeDrawer()
          }}
          onKeyDown={(event) => {
            if (event.key !== "Tab") return
            const controls = Array.from(
              event.currentTarget.querySelectorAll<HTMLElement>(
                'input:not(:disabled), button:not(:disabled), a[href], [tabindex="0"]',
              ),
            ).filter(
              (control) =>
                control.tabIndex >= 0 && control.getClientRects().length,
            )
            const first = controls[0]
            const last = controls.at(-1)
            const boundary = event.shiftKey ? first : last
            if (document.activeElement !== boundary) return
            event.preventDefault()
            const next = event.shiftKey ? last : first
            next?.focus()
          }}
          className="fixed inset-0 h-dvh max-h-none w-full max-w-none overflow-hidden bg-transparent text-travel-text backdrop:bg-black/50"
        >
          {sidebar}
        </dialog>
      ) : (
        sidebar
      )}
      {deleteCandidate && (
        <DeleteTripDialog
          title={deleteCandidate.title}
          onClose={() => setDeleteCandidate(null)}
          onConfirm={() => {
            const trigger = document.activeElement
            const { id } = deleteCandidate
            setDeleteCandidate(null)
            void onDeleteChat(id).then((deleted) => {
              if (!deleted) return
              requestAnimationFrame(() => {
                if (
                  document.activeElement === trigger ||
                  document.activeElement === document.body
                )
                  newTrip.current?.focus()
              })
            })
          }}
        />
      )}
    </>
  )
}
