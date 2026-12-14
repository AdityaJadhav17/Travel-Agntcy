import { type ReactNode, type RefObject } from "react"
import { X } from "lucide-react"

export default function TripDialog({
  dialog,
  trigger,
  title,
  wide,
  onClose,
  children,
}: {
  dialog: RefObject<HTMLDialogElement | null>
  trigger: RefObject<HTMLButtonElement | null>
  title: string
  wide?: boolean
  onClose?: () => void
  children: ReactNode
}) {
  return (
    <dialog
      ref={dialog}
      aria-label={title}
      onClose={() => {
        onClose?.()
        trigger.current?.focus({ preventScroll: true })
      }}
      className={
        (wide ? "max-w-3xl " : "max-w-lg ") +
        "m-auto max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] overflow-y-auto overscroll-contain rounded-2xl border border-travel-border bg-travel-surface px-4 pb-4 text-travel-text shadow-xl backdrop:bg-black/60"
      }
    >
      <div className="sticky top-0 z-10 flex items-center justify-between bg-travel-surface py-1">
        <h2 className="text-lg font-semibold">{title}</h2>
        <button
          type="button"
          className="flex size-11 items-center justify-center rounded-lg hover:bg-travel-selected"
          aria-label={"Close " + title.toLowerCase()}
          onClick={() => dialog.current?.close()}
        >
          <X aria-hidden="true" className="size-5" />
        </button>
      </div>
      {children}
    </dialog>
  )
}
