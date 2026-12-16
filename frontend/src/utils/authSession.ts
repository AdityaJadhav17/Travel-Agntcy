export const AUTH_EXPIRED_EVENT = "travel-auth-expired"

export const signalAuthExpired = () => {
  if (typeof window !== "undefined")
    window.dispatchEvent(new Event(AUTH_EXPIRED_EVENT))
}

let account: string | undefined

export function selectAccount(data: unknown) {
  const name = (data as { account?: unknown })?.account
  if (
    name !== undefined &&
    (typeof name !== "string" || !/^[a-z][a-z0-9_-]{0,31}$/.test(name))
  )
    throw new Error("Invalid account")
  account = name
}

export function accountHeaders(): Record<string, string> {
  return account ? { "X-Travel-Account": account } : {}
}

export function accountKey(key: string) {
  return !account || account === "owner" ? key : `travel:${account}:${key}`
}
