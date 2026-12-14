import { useRef, useState, useSyncExternalStore } from "react"

const sidebarKey = "travel_sidebar_open"

function initialPreference() {
  try {
    return localStorage.getItem(sidebarKey) !== "false"
  } catch {
    return true
  }
}

const mobileLayoutQuery = "(width < 768px), (height < 540px)"
const isMobileLayout = () => window.matchMedia(mobileLayoutQuery).matches

function subscribeToMobileLayout(onChange: () => void) {
  const query = window.matchMedia(mobileLayoutQuery)
  query.addEventListener("change", onChange)
  return () => query.removeEventListener("change", onChange)
}

export function useTripNavigation() {
  const isMobile = useSyncExternalStore(subscribeToMobileLayout, isMobileLayout)
  const [desktopOpen, setDesktopOpen] = useState(initialPreference)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const sidebarToggle = useRef<HTMLButtonElement>(null)
  if (!isMobile && drawerOpen) setDrawerOpen(false)

  function handleToggleSidebar() {
    if (isMobile) {
      setDrawerOpen((open) => !open)
      return
    }
    setDesktopOpen(!desktopOpen)
    try {
      localStorage.setItem(sidebarKey, String(!desktopOpen))
    } catch {
      // Navigation still works for this session without browser storage.
    }
  }

  function closeDrawer() {
    setDrawerOpen(false)
    sidebarToggle.current?.focus()
  }

  return {
    isMobile,
    isSidebarOpen: isMobile ? drawerOpen : desktopOpen,
    sidebarToggle,
    handleToggleSidebar,
    closeDrawer,
  }
}
