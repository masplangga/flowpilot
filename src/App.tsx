import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react"
import { getVersion } from "@tauri-apps/api/app"
import { getCurrentWindow } from "@tauri-apps/api/window"
import { invoke } from "@tauri-apps/api/core"
import { PhysicalSize } from "@tauri-apps/api/dpi"
import { relaunch } from "@tauri-apps/plugin-process"
import { check, type Update } from "@tauri-apps/plugin-updater"
import packageJson from "../package.json"
import { loadAccounts, saveAccounts } from "./services/account-store"
import { canPersistAccountList } from "./services/account-store-core.js"

type Provider = "google-flow" | "dola" | "migoo" | "gemini" | "suno" | "chatgpt" | "claude" | "elevenlabs" | "muse"
type Account = {
  provider: Provider
  id: string
  name: string
  email: string | null
  avatarUrl: string | null
  avatar: string
  favorite: boolean
  order: number
  note?: string
  limitUntil?: string
}
type PromptItem = { id: string; title: string; prompt: string; category: string; pinned?: boolean; cardColor?: string; created_at: string; updated_at: string; order?: number }
type UpdatePhase = "checking" | "upToDate" | "available" | "downloading" | "installing" | "relaunching" | "error"
const UPDATE_STATUS: Record<UpdatePhase, string> = {
  checking: "Checking for updates",
  upToDate: "Up to date",
  available: "Update available",
  downloading: "Downloading",
  installing: "Installing",
  relaunching: "Relaunching",
  error: "Update unavailable",
}
const PROMPT_CARD_COLORS = [{ id: "default", label: "Default / Dark" }, { id: "blue", label: "Dark Blue" }, { id: "purple", label: "Dark Purple" }, { id: "green", label: "Dark Green" }, { id: "orange", label: "Dark Orange" }, { id: "red", label: "Dark Red" }]
const LICENSE_PURCHASE_URL = "https://tokotelegram.com/toko/flowpilot"
const TELEGRAM_CHANNEL_URL = "https://t.me/+Z-7gujGSHxNiY2Rl"
const APP_VERSION = packageJson.version
const providerLabel = (provider: Provider) => provider === "dola" ? "Dola" : provider === "migoo" ? "Migoo" : provider === "gemini" ? "Gemini" : provider === "suno" ? "Suno" : provider === "chatgpt" ? "ChatGPT" : provider === "claude" ? "Claude" : provider === "elevenlabs" ? "ElevenLabs" : provider === "muse" ? "Muse" : "Google Flow"
const providerAvatar = (provider: Provider, avatarUrl: string | null) => provider === "dola" ? "/dola.png" : provider === "migoo" ? "/unnamed.png" : provider === "gemini" ? "/gemini.webp" : provider === "suno" ? "/suno.jpg" : provider === "chatgpt" ? "/chatgpt.jpg" : provider === "claude" ? "/claude-ai-icon.webp" : provider === "elevenlabs" ? "/elevenlabs.png" : provider === "muse" ? "/muse-logo.svg" : (avatarUrl || "/google-flow.png")
const PROVIDERS: Provider[] = ["claude", "google-flow", "muse", "dola", "gemini", "suno", "chatgpt", "elevenlabs"]
type LicenseState = { plan: string; status: string; expires_at: string | null; lifetime: boolean; last_validated_at: string; device_id: string }
const licensePlanLabel = (plan: string) => ({ five_minutes: "5 Minutes", one_day: "1 Day", seven_days: "7 Days", thirty_days: "30 Days", one_year: "1 Year", lifetime: "Lifetime" }[plan] || plan)
const licenseStatusLabel = (status: string) => status ? status.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase()) : "Unavailable"
const licenseExpiryLabel = (state: LicenseState | null) => state?.lifetime ? "Lifetime" : state?.expires_at ? new Date(state.expires_at).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : "—"
const plans = [
  {
    provider: "google-flow",
    name: "30 Days",
    originalPrice: "Rp50.000",
    price: "Rp25.000",
    description: "Flowpilot access for 30 days",
  },
  {
    provider: "google-flow",
    name: "1 Year",
    originalPrice: "Rp149.000",
    price: "Rp99.000",
    description: "Flowpilot access for 1 year",
  },
  {
    provider: "google-flow",
    name: "Lifetime",
    originalPrice: "Rp249.000",
    price: "Rp149.000",
    description: "Flowpilot access with no expiration",
  },
]
const starter: Account[] = [
  {
    provider: "google-flow",
    id: "main",
    name: "Flow Main",
    email: null,
    avatarUrl: "/google-flow.png",
    avatar: "YK",
    favorite: true,
    order: 0,
  },
  {
    provider: "google-flow",
    id: "client",
    name: "Client A",
    email: null,
    avatarUrl: "/google-flow.png",
    avatar: "CA",
    favorite: false,
    order: 1,
  },
  {
    provider: "google-flow",
    id: "backup",
    name: "Backup",
    email: null,
    avatarUrl: "/google-flow.png",
    avatar: "B",
    favorite: false,
    order: 2,
  },
]

export default function App() {
  const [licensed, setLicensed] = useState(false)
  const [licenseChecking, setLicenseChecking] = useState(true)
  const activationPendingRef = useRef(false)
  const [licenseError, setLicenseError] = useState("")
  const [licenseState, setLicenseState] = useState<LicenseState | null>(null)
  const [deviceId, setDeviceId] = useState("")
  const [serverDown, setServerDown] = useState(false)
  const [expiryDismissed, setExpiryDismissed] = useState(false)
  const [noteAccount, setNoteAccount] = useState<Account | null>(null)
  const [noteText, setNoteText] = useState("")
  const [quotaAccount, setQuotaAccount] = useState<Account | null>(null)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000)
    return () => window.clearInterval(timer)
  }, [])
  const [key, setKey] = useState("")
  const [accounts, setAccounts] = useState<Account[]>([])
  const [provider, setProvider] = useState<Provider>("claude")
  const [accountsLoaded, setAccountsLoaded] = useState(false)
  const [accountsLoadError, setAccountsLoadError] = useState<string | null>(null)
  const [accountsLoadAttempt, setAccountsLoadAttempt] = useState(0)
  const [profile, setProfile] = useState<{
    name: string
    avatar: string | null
  }>(() => {
    try {
      return JSON.parse(
        localStorage.getItem("flowpilot-profile") ||
          '{"name":"Flowpilot","avatar":null}'
      )
    } catch {
      return { name: "Flowpilot", avatar: null }
    }
  })
  const [query, setQuery] = useState("")
  const [view, setView] = useState<
    | "accounts"
    | "favorites"
    | "settings"
    | "prompts"
    | "flow"
    | "storyboard"
    | "tts"
  >("accounts")
  const [active, setActive] = useState<Account | null>(null)
  const [selectedGoogleFlowAccountId, setSelectedGoogleFlowAccountId] = useState<string | null>(null)
  const [selectedGeminiAccountId, setSelectedGeminiAccountId] = useState<string | null>(null)
  const [storyboardForceNavigation, setStoryboardForceNavigation] = useState(false)
  const storyboardInitializedRef = useRef(new Set<string>())
  const [fullView, setFullView] = useState(false)
  const [navigatorOpen, setNavigatorOpen] = useState(false)
  const [dialog, setDialog] = useState<Account | null>(null)
  const [menu, setMenu] = useState<string | null>(null)
  const [addAccountOpen, setAddAccountOpen] = useState(false)
  const [newAccountName, setNewAccountName] = useState("")
  const [newAccountProvider, setNewAccountProvider] = useState<Provider>("google-flow")
  const [addAccountError, setAddAccountError] = useState("")
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [dragPoint, setDragPoint] = useState({ x: 0, y: 0 })
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 })
  const [dragTargetId, setDragTargetId] = useState<string | null>(null)
  const [prompts, setPrompts] = useState<PromptItem[]>([])
  const [updatePhase, setUpdatePhase] = useState<UpdatePhase>("checking")
  const [currentVersion, setCurrentVersion] = useState(packageJson.version)
  const [latestVersion, setLatestVersion] = useState("—")
  const [releaseNotes, setReleaseNotes] = useState<string[]>([])
  const [availableUpdate, setAvailableUpdate] = useState<Update | null>(null)
  const [updateNoticeOpen, setUpdateNoticeOpen] = useState(false)
  const [updateError, setUpdateError] = useState("")
  const [downloaded, setDownloaded] = useState(0)
  const [contentLength, setContentLength] = useState<number | null>(null)
  const updateCheckInProgress = useRef(false)
  const [dragPreviewIds, setDragPreviewIds] = useState<string[] | null>(null)
  const uiAccounts = useMemo(() => accounts.filter((account) => account.provider !== "migoo"), [accounts])
  const geminiAccounts = useMemo(() => uiAccounts.filter((account) => (account.provider || "google-flow") === "gemini"), [uiAccounts])
  const selectedGeminiAccount = geminiAccounts.find((account) => account.id === selectedGeminiAccountId) || null
  const defaultGeminiAccount = [...geminiAccounts].sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.order - b.order)[0] || null
  const ttsAccount = active?.provider === "gemini" && geminiAccounts.some((account) => account.id === active.id)
    ? active
    : selectedGeminiAccount || defaultGeminiAccount
  const checkForUpdates = async () => {
    if (updateCheckInProgress.current) return
    updateCheckInProgress.current = true
    setUpdatePhase("checking")
    setUpdateError("")
    try {
      const installedVersion = await getVersion()
      setCurrentVersion(installedVersion)
      const update = await check()
      setAvailableUpdate(update)
      if (!update) {
        setLatestVersion(installedVersion)
        setReleaseNotes([])
        setUpdateNoticeOpen(false)
        setUpdatePhase("upToDate")
        return
      }
      setLatestVersion(update.version)
      setReleaseNotes(update.body ? update.body.split(/\r?\n/).filter(Boolean) : [])
      setUpdatePhase("available")
      setUpdateNoticeOpen(true)
    } catch (error) {
      setAvailableUpdate(null)
      setUpdateError(error instanceof Error ? error.message : String(error))
      setUpdatePhase("error")
    } finally {
      updateCheckInProgress.current = false
    }
  }
  const installAvailableUpdate = async () => {
    if (!availableUpdate) return
    setDownloaded(0)
    setContentLength(null)
    setUpdateError("")
    setUpdatePhase("downloading")
    try {
      await availableUpdate.downloadAndInstall((event) => {
        if (event.event === "Started") {
          setContentLength(event.data.contentLength ?? null)
          setDownloaded(0)
        } else if (event.event === "Progress") {
          setDownloaded((value) => value + event.data.chunkLength)
        } else if (event.event === "Finished") {
          setUpdatePhase("installing")
        }
      })
      setUpdatePhase("relaunching")
      await relaunch()
    } catch (error) {
      setUpdateError(error instanceof Error ? error.message : String(error))
      setUpdatePhase("error")
    }
  }
  useEffect(() => { void checkForUpdates() }, [])
  const [quickOpen, setQuickOpen] = useState(false)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "k") return
      event.preventDefault()
      // Halaman platform menutupi aplikasi, jadi kembali ke daftar akun dulu.
      setView((current) => (current === "flow" || current === "storyboard" || current === "tts" ? "accounts" : current))
      setQuickOpen(true)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])
  const checkSavedLicense = async () => {
    setLicenseChecking(true)
    setLicenseError("")
    let hasSavedLicense = false
    try {
      setDeviceId(await invoke<string>("get_device_id"))
      const saved = await invoke<LicenseState | null>("get_license_state")
      if (!saved?.status) {
        setServerDown(false)
        return
      }
      hasSavedLicense = true
      setLicenseState(saved)
      const validated = await invoke<LicenseState>("validate_license")
      setLicenseState(validated)
      setServerDown(false)
      setLicensed(true)
      await invoke("expand_main_window")
      const w = getCurrentWindow()
      await w.show()
      await w.setFocus()
    } catch (error) {
      const message = typeof error === "string" ? error : "Server Unavailable"
      setLicenseError(message)
      // Lisensi tersimpan tapi server tidak terjangkau: jangan minta kunci lagi.
      setServerDown(hasSavedLicense && message.startsWith("Server Unavailable"))
    } finally {
      setLicenseChecking(false)
    }
  }
  useEffect(() => { void checkSavedLicense() }, [])
  useEffect(() => { if (licensed) void invoke<PromptItem[]>("list_prompts").then(setPrompts).catch(() => setPrompts([])) }, [licensed])
  const dragSourceRef = useRef<HTMLElement | null>(null)
  const dragPointerIdRef = useRef<number | null>(null)
  const dragSourceIdRef = useRef<string | null>(null)
  const dragTargetIdRef = useRef<string | null>(null)
  const dragInsertAfterRef = useRef(false)
  const handleRename = (a: Account) => {
    const n = prompt("Rename account", a.name)
    if (n)
      setAccounts(accounts.map((x) => (x.id === a.id ? { ...x, name: n } : x)))
    setMenu(null)
  }
  const handleNote = (a: Account) => {
    setNoteAccount(a)
    setNoteText(a.note || "")
    setMenu(null)
  }
  const saveNote = (text: string) => {
    if (!noteAccount) return
    const id = noteAccount.id
    const note = text.trim()
    setAccounts((current) => current.map((x) => (x.id === id ? { ...x, note } : x)))
    setNoteAccount(null)
  }
  const setQuota = (id: string, hours: number | null) => {
    const current = Date.now()
    const limitUntil = hours === null ? undefined : hours === 0 ? QUOTA_UNKNOWN : new Date(current + hours * 3600000).toISOString()
    setNow(current)
    setAccounts((list) => list.map((x) => (x.id === id ? { ...x, limitUntil } : x)))
    setActive((x) => (x && x.id === id ? { ...x, limitUntil } : x))
    setQuotaAccount(null)
    setMenu(null)
  }
  const handleDelete = (a: Account) => {
    setDialog(a)
    setMenu(null)
  }
  const confirmDelete = async () => {
    if (!dialog) return
    const removing = dialog
    try {
      const profileCleaned = await invoke<boolean>("remove_google_flow_account", {
        accountId: removing.id,
      })
      setAccounts((current) => current.filter((account) => account.id !== removing.id))
      if (active?.id === removing.id) {
        setActive(null)
        setFullView(false)
        setNavigatorOpen(false)
        setView("accounts")
      }
      if (!profileCleaned) console.warn("Account removed; profile cleanup is pending")
      setDialog(null)
    } catch (error) {
      console.error("Unable to remove account", error)
    }
  }
  const handleToggleFavorite = (a: Account) => {
    setAccounts(
      accounts.map((x) => (x.id === a.id ? { ...x, favorite: !x.favorite } : x))
    )
    setMenu(null)
  }
  const handleAddAccount = () => {
    setNewAccountName("")
    setAddAccountError("")
    setNewAccountProvider(provider)
    setAddAccountOpen(true)
  }
  const createAccount = () => {
    const name = newAccountName.trim()
    if (!name) {
      setAddAccountError("Please enter an account name.")
      return
    }
    if (name.length > 80) {
      setAddAccountError("Account name must be 80 characters or fewer.")
      return
    }
    const a: Account = {
      id: crypto.randomUUID(),
      provider: newAccountProvider,
      name,
      email: null,
      avatarUrl: providerAvatar(newAccountProvider, null),
      avatar: "NF",
      favorite: false,
      order: accounts.length,
    }
    setAccounts([...accounts, a])
    setAddAccountOpen(false)
  }
  const updateProfileAvatar = (avatar: string) => {
    const next = { ...profile, avatar }
    setProfile(next)
    localStorage.setItem("flowpilot-profile", JSON.stringify(next))
  }
  useEffect(() => {
    if (!licensed || accountsLoaded) return
    let cancelled = false
    setAccountsLoadError(null)
    void loadAccounts()
      .then((saved) => {
        if (cancelled) return
        setAccounts(saved as Account[])
        setAccountsLoaded(true)
      })
      .catch((error) => {
        if (cancelled) return
        console.error("Flowpilot account data could not be loaded", error)
        setAccountsLoadError(error instanceof Error ? error.message : String(error))
      })
    return () => { cancelled = true }
  }, [licensed, accountsLoaded, accountsLoadAttempt])
  useEffect(() => {
    if (canPersistAccountList(licensed, accountsLoaded)) {
      void saveAccounts(accounts).catch((error) => console.error("Flowpilot account data could not be saved", error))
    }
  }, [accounts, licensed, accountsLoaded])
  useEffect(() => {
    const webviewView = view === "flow" || view === "storyboard" || (view === "tts" && ttsAccount !== null)
    const activeStillExists = active !== null && accounts.some((account) => account.id === active.id && account.provider !== "migoo")
    if (!webviewView && active) {
      void invoke("close_google_flow", { accountId: active.id, provider: active.provider })
    }
    const activeProvider = active ? (active.provider || "google-flow") : null
    if (view === "storyboard" && (!activeStillExists || activeProvider !== "google-flow")) {
      setActive(null)
      setFullView(false)
      setNavigatorOpen(false)
    } else if (view === "flow" && !activeStillExists) {
      setActive(null)
      setFullView(false)
      setNavigatorOpen(false)
      setView("accounts")
    } else if (!webviewView && (fullView || navigatorOpen)) {
      setFullView(false)
      setNavigatorOpen(false)
    }
  }, [active, accounts, view, fullView, navigatorOpen, ttsAccount])
  const favoriteCount = uiAccounts.filter((a) => a.favorite).length
  const expiryDaysLeft = (() => {
    if (!licenseState || licenseState.lifetime || !licenseState.expires_at) return null
    if (licenseState.plan === "five_minutes" || licenseState.plan === "one_day") return null
    const days = Math.ceil((new Date(licenseState.expires_at).getTime() - Date.now()) / 86400000)
    return days > 0 && days <= 3 ? days : null
  })()
  const providerAccounts = uiAccounts.filter((account) => (account.provider || "google-flow") === provider)
  const selectedStoryboardAccount = uiAccounts.find((account) => account.id === selectedGoogleFlowAccountId && (account.provider || "google-flow") === "google-flow")
    || uiAccounts.filter((account) => (account.provider || "google-flow") === "google-flow").sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.order - b.order)[0]
  const openStoryboard = () => {
    if (!selectedStoryboardAccount) {
      if (active) void invoke("close_google_flow", { accountId: active.id, provider: active.provider })
      setActive(null)
      setStoryboardForceNavigation(false)
      setView("storyboard")
      return
    }
    setSelectedGoogleFlowAccountId(selectedStoryboardAccount.id)
    setStoryboardForceNavigation(!storyboardInitializedRef.current.has(selectedStoryboardAccount.id))
    storyboardInitializedRef.current.add(selectedStoryboardAccount.id)
    setActive(selectedStoryboardAccount)
    setFullView(false)
    setNavigatorOpen(false)
    setView("storyboard")
  }
  const openFlowpilotTts = () => {
    const account = active?.provider === "gemini" ? active : ttsAccount
    if (account) {
      setSelectedGeminiAccountId(account.id)
      setActive(account)
    }
    setFullView(false)
    setNavigatorOpen(false)
    setView("tts")
  }
  const selectTtsAccount = (account: Account) => {
    setSelectedGeminiAccountId(account.id)
    setActive(account)
  }
  const visible = useMemo(
    () =>
      uiAccounts.filter(
        (a) =>
          (view !== "favorites" || a.favorite) &&
          `${a.name} ${a.email} ${a.note || ""}`.toLowerCase().includes(query.toLowerCase())
      ),
    [uiAccounts, query, view]
  )
  const displayed = useMemo(() => {
    if (!dragPreviewIds || view !== "accounts") return visible
    const byId = new Map(uiAccounts.map((account) => [account.id, account]))
    return dragPreviewIds.map((id) => byId.get(id)).filter(Boolean) as Account[]
  }, [uiAccounts, dragPreviewIds, view, visible])
  const finishPointerDrag = (commit: boolean) => {
    const sourceId = dragSourceIdRef.current
    const targetId = dragTargetIdRef.current
    if (commit && sourceId && targetId && sourceId !== targetId) {
      setAccounts((current) => {
        const sourceIndex = current.findIndex((a) => a.id === sourceId)
        const targetIndex = current.findIndex((a) => a.id === targetId)
        if (sourceIndex < 0 || targetIndex < 0) return current
        const next = [...current]
        const [source] = next.splice(sourceIndex, 1)
        const insertionIndex = next.findIndex((a) => a.id === targetId)
        next.splice(insertionIndex + (dragInsertAfterRef.current ? 1 : 0), 0, source)
        return next.map((a, index) => ({ ...a, order: index }))
      })
    }
    if (dragSourceRef.current && dragPointerIdRef.current !== null) {
      try { dragSourceRef.current.releasePointerCapture(dragPointerIdRef.current) } catch { /* already released */ }
    }
    dragSourceRef.current = null
    dragPointerIdRef.current = null
    dragSourceIdRef.current = null
    dragTargetIdRef.current = null
    setDraggingId(null)
    setDragTargetId(null)
    setDragPreviewIds(null)
  }
  useEffect(() => {
    const accountAtPoint = (x: number, y: number) => {
      const candidates = Array.from(document.querySelectorAll<HTMLElement>("[data-account-id]"))
        .filter((element) => element.dataset.accountId !== dragSourceIdRef.current)
        .map((element) => ({ element, rect: element.getBoundingClientRect() }))
      const hit = candidates.find(({ rect }) =>
        x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom
      )
      if (hit) return { id: hit.element.dataset.accountId || null, after: x > (hit.rect.left + hit.rect.right) / 2 }
      // Use the nearest card center when the pointer crosses a grid gap or a new row.
      const nearest = candidates
        .map(({ element, rect }) => ({
          element,
          rect,
          distance: Math.hypot((rect.left + rect.right) / 2 - x, (rect.top + rect.bottom) / 2 - y),
        }))
        .sort((a, b) => a.distance - b.distance)[0]
      if (!nearest) return null
      return { id: nearest.element.dataset.accountId || null, after: x > (nearest.rect.left + nearest.rect.right) / 2 }
    }
    const onMove = (event: PointerEvent) => {
      if (dragPointerIdRef.current !== event.pointerId) return
      event.preventDefault()
      setDragPoint({ x: event.clientX, y: event.clientY })
      const hit = accountAtPoint(event.clientX, event.clientY)
      const targetId = hit?.id || null
      dragInsertAfterRef.current = hit?.after || false
      dragTargetIdRef.current = targetId
      setDragTargetId(targetId)
      if (targetId) setDragPreviewIds((current) => {
        const ids = current || uiAccounts.map((a) => a.id)
        const from = ids.indexOf(dragSourceIdRef.current || "")
        const to = ids.indexOf(targetId)
        if (from < 0 || to < 0 || from === to) return ids
        const next = [...ids]
        const [moved] = next.splice(from, 1)
        const targetIndex = next.indexOf(targetId)
        next.splice(targetIndex + (dragInsertAfterRef.current ? 1 : 0), 0, moved)
        return next
      })
    }
    const onUp = (event: PointerEvent) => {
      if (dragPointerIdRef.current === event.pointerId) finishPointerDrag(true)
    }
    const onCancel = (event: PointerEvent) => {
      if (dragPointerIdRef.current === event.pointerId) finishPointerDrag(false)
    }
    window.addEventListener("pointermove", onMove, { passive: false })
    window.addEventListener("pointerup", onUp)
    window.addEventListener("pointercancel", onCancel)
    return () => {
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("pointerup", onUp)
      window.removeEventListener("pointercancel", onCancel)
    }
  }, [accounts, uiAccounts])
  const beginPointerDrag = (id: string, event: React.PointerEvent<HTMLElement>) => {
    if (event.button !== 0 || view !== "accounts" || query.trim()) return
    if ((event.target as HTMLElement).closest("button, a, input, textarea, select")) return
    const rect = event.currentTarget.getBoundingClientRect()
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    dragSourceRef.current = event.currentTarget
    dragPointerIdRef.current = event.pointerId
    dragSourceIdRef.current = id
    dragTargetIdRef.current = null
    dragInsertAfterRef.current = false
    setDraggingId(id)
    setDragTargetId(null)
    setDragPreviewIds(uiAccounts.map((a) => a.id))
    setDragOffset({ x: event.clientX - rect.left, y: event.clientY - rect.top })
    setDragPoint({ x: event.clientX, y: event.clientY })
  }
  const activateLicense = async () => {
    if (activationPendingRef.current) return
    if (!key.trim() || !deviceId) { setLicenseError("Invalid License"); return }
    activationPendingRef.current = true
    setLicenseChecking(true); setLicenseError("")
    try { const activated=await invoke<LicenseState>("activate_license", { licenseKey: key }); setLicenseState(activated); const w = getCurrentWindow(); setKey(""); setLicensed(true)
      await invoke("expand_main_window"); await w.show(); await w.setFocus(); return
    } catch (error) {
      setLicenseError(typeof error === "string" ? error : "Server Unavailable")
    } finally { activationPendingRef.current = false; setLicenseChecking(false) }
  }
  // Kunci lama tetap tersimpan kalau aktivasi kunci baru gagal (lihat activate_license).
  const replaceLicense = async (licenseKey: string): Promise<string | null> => {
    if (activationPendingRef.current) return null
    activationPendingRef.current = true
    try {
      const activated = await invoke<LicenseState>("activate_license", { licenseKey })
      setLicenseState(activated)
      setExpiryDismissed(false)
      return null
    } catch (error) {
      return typeof error === "string" ? error : "Server Unavailable"
    } finally {
      activationPendingRef.current = false
    }
  }
  const openLicensePurchase = () =>
    invoke("open_external_url", { url: LICENSE_PURCHASE_URL })
  if (licenseChecking && !licensed)
    return (
      <Gate>
        <div className="gate-status">
          <span className="spinner" aria-hidden="true" />
          <h1>Checking your license</h1>
          <p>Connecting securely to the Flowpilot license server…</p>
        </div>
      </Gate>
    )
  if (!licensed && serverDown)
    return (
      <Gate>
        <div className="gate-heading">
          <h1>Can't reach the license server</h1>
          <p>Your license is still saved on this device. Check your internet connection, then try again.</p>
        </div>
        <p className="dialog-error" role="alert">{licenseError}</p>
        <button className="primary wide" onClick={() => void checkSavedLicense()}>Try again</button>
        <button className="secondary wide" onClick={() => { setServerDown(false); setLicenseError("") }}>Enter a different key</button>
      </Gate>
    )
  if (!licensed)
    return (
      <Gate>
        <div className="gate-heading">
          <h1>Welcome to Flowpilot</h1>
          <p>Enter your license key to activate this device.</p>
        </div>
        <label className="field">
          <span className="field-label">License key</span>
          <span className="input-with-icon">
            <Icon name="key" />
            <input
              autoFocus
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder="Enter your license key"
              onKeyDown={(e) => e.key === "Enter" && activateLicense()}
            />
          </span>
        </label>
        <button className="primary wide" onClick={activateLicense} disabled={licenseChecking}>
          {licenseChecking ? "Activating…" : <>Activate Flowpilot <Icon name="arrow" /></>}
        </button>
        {licenseError && <p className="dialog-error" role="alert">{licenseError}</p>}
        <div className="gate-divider"><span>No license yet?</span></div>
        <button className="purchase-link" onClick={() => void openLicensePurchase()}>
          <span>Buy a Lifetime license</span>
          <b>30% OFF</b>
        </button>
        <small className="gate-note">
          <Icon name="lock" />
          <span>Your Google login stays inside Google Flow. We never store your login details.</span>
        </small>
      </Gate>
    )
  if (!accountsLoaded)
    return (
      <Gate>
        {accountsLoadError ? (
          <div className="gate-heading">
            <h1>Accounts could not be loaded</h1>
            <p role="alert" className="dialog-error">{accountsLoadError}</p>
            <p>Your saved account file has been left unchanged. Retry after checking that it is accessible and valid.</p>
            <button className="primary wide" onClick={() => setAccountsLoadAttempt((attempt) => attempt + 1)}>
              Retry loading accounts
            </button>
            <button
              className="secondary wide"
              disabled={updatePhase === "checking" || updatePhase === "downloading" || updatePhase === "installing" || updatePhase === "relaunching"}
              onClick={() => void (availableUpdate ? installAvailableUpdate() : checkForUpdates())}
            >
              {updatePhase === "checking" ? "Checking for updates…"
                : updatePhase === "downloading" ? "Downloading…"
                : updatePhase === "installing" ? "Installing…"
                : updatePhase === "relaunching" ? "Relaunching…"
                : availableUpdate ? `Update to ${latestVersion}`
                : "Check for Updates"}
            </button>
            {updateError && <p className="dialog-error">{updateError}</p>}
            {updatePhase === "upToDate" && <p>You already have the latest version.</p>}
          </div>
        ) : (
          <div className="gate-status">
            <span className="spinner" aria-hidden="true" />
            <h1>Loading saved accounts</h1>
            <p>Flowpilot is reading your account list. Account editing is paused until the saved data is verified.</p>
          </div>
        )}
      </Gate>
    )
  if ((view === "flow" || view === "storyboard") && active || (view === "tts" && ttsAccount))
    return (
      <div className={`app ${fullView ? "full" : ""}`}>
        {!fullView && <Sidebar view={view} setView={setView} profile={profile} licenseState={licenseState} onStoryboard={openStoryboard} onTts={openFlowpilotTts} />}
        <main className="content flow-content">
          <FlowShell
            now={now}
            prompts={prompts}
            onQuota={setQuota}
            account={view === "tts" ? ttsAccount! : active!}
            accounts={view === "tts" ? geminiAccounts : uiAccounts.filter((candidate) => (candidate.provider || "google-flow") === active!.provider)}
            provider={view === "tts" ? "gemini" : active!.provider}
            storyboard={view === "storyboard"}
            tts={view === "tts"}
            forceNavigation={view === "storyboard" && storyboardForceNavigation}
            fullView={fullView}
            navigatorOpen={navigatorOpen}
            onToggleFullView={() => {
              setNavigatorOpen(false)
              setFullView((current) => !current)
            }}
            onToggleNavigator={() => setNavigatorOpen((current) => !current)}
            onSelectAccount={(account) => {
              setNavigatorOpen(false)
              if (account.provider === "google-flow") setSelectedGoogleFlowAccountId(account.id)
              if (account.provider === "gemini") setSelectedGeminiAccountId(account.id)
              if (account.id !== active?.id) setActive(account)
            }}
            onRetry={() => {
              if (view === "storyboard") {
                setStoryboardForceNavigation(true)
              }
            }}
            onBack={() => {
              void invoke("close_google_flow")
              setFullView(false)
              setNavigatorOpen(false)
              setView("accounts")
            }}
          />
        </main>
        {updateNoticeOpen && availableUpdate && (
          <UpdateNotice
            currentVersion={currentVersion}
            latestVersion={latestVersion}
            phase={updatePhase}
            downloaded={downloaded}
            contentLength={contentLength}
            error={updateError}
            onUpdate={() => void installAvailableUpdate()}
            onLater={() => setUpdateNoticeOpen(false)}
          />
        )}
      </div>
    )
  return (
    <div className="app" onContextMenu={(event) => event.preventDefault()}>
      <Sidebar view={view} setView={setView} profile={profile} licenseState={licenseState} onStoryboard={openStoryboard} onTts={openFlowpilotTts} />
      <main className={`content view-${view}`}>
        <header className="page-header">
          <div className="page-title">
            <div className="eyebrow">
              {view === "settings" ? "General" : "Workspace"}
              <span aria-hidden="true">/</span>
              {view === "tts"
                ? "Flowpilot TTS"
                : view === "settings"
                ? "Settings"
                : view === "favorites"
                ? "Favorites"
                : view === "prompts" ? "Prompt Library" : view === "storyboard" ? "Storyboard" : "Accounts"}
            </div>
            <h1>
              {view === "tts"
                ? "Flowpilot TTS"
                : view === "settings"
                ? "Settings"
                : view === "favorites"
                ? "Favorite Accounts"
                : view === "prompts"
                ? "Prompt Library"
                : view === "storyboard"
                ? "Storyboard"
                : `${providerLabel(provider)} Accounts`}
              {view === "accounts" && <span className="title-count">{providerAccounts.length}</span>}
              {view === "favorites" && <span className="title-count">{favoriteCount}</span>}
            </h1>
            <p>
              {view === "tts"
                ? "Create speech with Gemini using the selected Gemini account."
                : view === "settings"
                ? "Manage your profile, license, updates, and app information in one place."
                : view === "favorites"
                ? "Your favorite Google Flow accounts in one place."
                : view === "prompts"
                ? "Create, organize, and reuse your prompts."
                : view === "storyboard"
                ? "Open Storyboard Studio with your selected Google Flow account."
                : `Manage your ${providerLabel(provider)} accounts in one place.`}
            </p>
          </div>
          {view === "accounts" && (
            <div className="header-actions">
              <label className="search">
                <Icon name="search" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search accounts..."
                />
              </label>
              <button className="secondary quick-button" onClick={() => setQuickOpen(true)} title="Search all platforms">Ctrl+K</button>
              <button className="primary" onClick={handleAddAccount}>
                <Icon name="plus" /> Add Account
              </button>
            </div>
          )}
        </header>
        {(view === "accounts" || view === "favorites") && expiryDaysLeft !== null && !expiryDismissed && (
          <div className="expiry-banner" role="status">
            <span>Your license expires {expiryDaysLeft <= 1 ? "within 24 hours" : `in ${expiryDaysLeft} days`}.</span>
            <button className="primary" onClick={() => void openLicensePurchase()}>Renew license</button>
            <button className="secondary" onClick={() => setExpiryDismissed(true)}>Later</button>
          </div>
        )}
        {view === "accounts" && (
          <div className="toolbar">
            <div className="provider-tabs" role="tablist" aria-label="Providers">
              {PROVIDERS.map((item) => (
                <button
                  key={item}
                  role="tab"
                  aria-selected={provider === item}
                  className={provider === item ? "active" : ""}
                  onClick={() => setProvider(item)}
                >
                  <img src={providerAvatar(item, null)} alt="" />
                  <span>{providerLabel(item)}</span>
                  <em>{uiAccounts.filter((account) => (account.provider || "google-flow") === item).length}</em>
                </button>
              ))}
            </div>
          </div>
        )}
        {view === "tts" ? (
          <FlowpilotTts account={null} accounts={geminiAccounts} onSelectAccount={selectTtsAccount} onAddAccount={() => { setProvider("gemini"); setView("accounts") }} />
        ) : view === "storyboard" ? (
          <div className="feature-page">
            <section className="info-card">
              <div className="eyebrow">GOOGLE FLOW TOOL</div>
              <h2>Storyboard</h2>
              <p>Add or select a Google Flow account first, then retry Storyboard.</p>
              <button className="primary" onClick={() => setView("accounts")}>Open Accounts</button>
            </section>
          </div>
        ) : view === "prompts" ? (
          <PromptLibrary items={prompts} onChange={setPrompts} />
        ) : view === "settings" ? (
          <Settings
            profile={profile}
            onAvatarChange={updateProfileAvatar}
            currentVersion={currentVersion}
            latestVersion={latestVersion}
            phase={updatePhase}
            available={Boolean(availableUpdate)}
            downloaded={downloaded}
            contentLength={contentLength}
            error={updateError}
            onCheck={() => void checkForUpdates()}
            onUpdate={() => void installAvailableUpdate()}
            licenseState={licenseState}
            onBuy={() => void openLicensePurchase()}
            onActivate={replaceLicense}
            releaseNotes={releaseNotes}
          />
        ) : (
          <>
            <div className="grid">
              {displayed.filter((a) => view === "favorites" || (a.provider || "google-flow") === provider).map((a) => (
                <Card
                  key={a.id}
                  a={a}
                  menuOpen={menu === a.id}
                  onMenu={() => setMenu(menu === a.id ? null : a.id)}
                  onOpen={() => {
                    if (a.provider === "google-flow") setSelectedGoogleFlowAccountId(a.id)
                    if (a.provider === "gemini") setSelectedGeminiAccountId(a.id)
                    setActive(a)
                    setView("flow")
                  }}
                  onFavorite={() => handleToggleFavorite(a)}
                  onDelete={() => handleDelete(a)}
                  onRename={() => handleRename(a)}
                  onNote={() => handleNote(a)}
                  quotaMs={quotaLeft(a, now)}
                  onQuota={() => { setQuotaAccount(a); setMenu(null) }}
                  onQuotaClear={() => setQuota(a.id, null)}
                  dragEnabled={view === "accounts" && !query.trim()}
                  isDragging={draggingId === a.id}
                  isDropTarget={dragTargetId === a.id}
                  onPointerDown={(event) => beginPointerDrag(a.id, event)}
                />
              ))}
              {view === "accounts" && (
                <AddAccountCard label={providerLabel(provider)} onAdd={handleAddAccount} />
              )}
            </div>
            {view === "favorites" && favoriteCount === 0 && (
              <div className="empty-state">
                <span className="empty-icon"><Icon name="favorites" /></span>
                <h2>No favorites yet</h2>
                <p>Tap the star on any account card to pin it here.</p>
                <button className="secondary" onClick={() => setView("accounts")}>Browse accounts</button>
              </div>
            )}
            {draggingId && <DragPreview account={accounts.find((a) => a.id === draggingId) || null} point={dragPoint} offset={dragOffset} />}
          </>
        )}
        {dialog && (
          <div className="overlay">
            <div className="dialog">
              <h2>Delete {dialog.name}?</h2>
              <p>
                This removes the account card from Flowpilot. Your Google
                account is not affected.
              </p>
              <div className="dialog-actions">
                <button className="secondary" onClick={() => setDialog(null)}>
                  Cancel
                </button>
                <button
                  className="danger"
                  onClick={() => void confirmDelete()}
                >
                  Delete account
                </button>
              </div>
            </div>
          </div>
        )}
        {quickOpen && (
          <QuickSearch
            accounts={uiAccounts}
            now={now}
            onClose={() => setQuickOpen(false)}
            onPick={(a) => {
              setQuickOpen(false)
              if (a.provider === "google-flow") setSelectedGoogleFlowAccountId(a.id)
              if (a.provider === "gemini") setSelectedGeminiAccountId(a.id)
              setActive(a)
              setView("flow")
            }}
          />
        )}
        {quotaAccount && (
          <div className="overlay">
            <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="quota-title">
              <h2 id="quota-title">Quota empty: {quotaAccount.name}</h2>
              <p>When does the quota reset?</p>
              <div className="quota-options">
                {QUOTA_OPTIONS.map((option) => (
                  <button key={option.hours} className={`secondary ${option.hours === 0 ? "quota-unknown" : ""}`} onClick={() => setQuota(quotaAccount.id, option.hours)}>{option.label}</button>
                ))}
              </div>
              <div className="dialog-actions">
                <button className="secondary" onClick={() => setQuotaAccount(null)}>Cancel</button>
              </div>
            </div>
          </div>
        )}
        {noteAccount && (
          <div className="overlay">
            <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="note-title">
              <h2 id="note-title">Note for {noteAccount.name}</h2>
              <p>For example: "Client A" or "Work email".</p>
              <input
                autoFocus
                value={noteText}
                onChange={(event) => setNoteText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") saveNote(noteText)
                  if (event.key === "Escape") setNoteAccount(null)
                }}
                placeholder="Write a short note"
                maxLength={80}
              />
              <div className="dialog-actions">
                {noteAccount.note && <button className="secondary" onClick={() => saveNote("")}>Remove note</button>}
                <button className="secondary" onClick={() => setNoteAccount(null)}>Cancel</button>
                <button className="primary" onClick={() => saveNote(noteText)}>Save</button>
              </div>
            </div>
          </div>
        )}
        {addAccountOpen && (
          <div className="overlay">
            <div className="dialog add-account-dialog" role="dialog" aria-modal="true" aria-labelledby="add-account-title">
              <h2 id="add-account-title">Add Account</h2>
              <p>Choose a provider and enter an account name.</p>
              <div className="provider-picker" role="radiogroup" aria-label="Provider">
                {PROVIDERS.map((item) => (
                  <button
                    key={item}
                    role="radio"
                    aria-checked={newAccountProvider === item}
                    className={newAccountProvider === item ? "active" : ""}
                    onClick={() => setNewAccountProvider(item)}
                  >
                    <img src={providerAvatar(item, null)} alt="" />
                    <span>{providerLabel(item)}</span>
                  </button>
                ))}
              </div>
              <input
                autoFocus
                value={newAccountName}
                onChange={(event) => {
                  setNewAccountName(event.target.value)
                  setAddAccountError("")
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") createAccount()
                }}
                placeholder="Enter account name"
                maxLength={80}
              />
              {addAccountError && <p className="dialog-error">{addAccountError}</p>}
              <div className="dialog-actions">
                <button className="secondary" onClick={() => setAddAccountOpen(false)}>
                  Cancel
                </button>
                <button className="primary" onClick={createAccount}>
                  Add Account
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
      {updateNoticeOpen && availableUpdate && (
        <UpdateNotice
          currentVersion={currentVersion}
          latestVersion={latestVersion}
          phase={updatePhase}
          downloaded={downloaded}
          contentLength={contentLength}
          error={updateError}
          onUpdate={() => void installAvailableUpdate()}
          onLater={() => setUpdateNoticeOpen(false)}
        />
      )}
    </div>
  )
}
function Brand() {
  return (
    <div className="brand">
      <span className="brand-logo"><img className="brand-image" src="/foursquare.png" alt="Flowpilot logo" /></span>
      <span className="brand-name">Flowpilot</span>
      <small className="brand-version">v{APP_VERSION}</small>
    </div>
  )
}
const QUOTA_OPTIONS = [
  { label: "1 hour", hours: 1 },
  { label: "3 hours", hours: 3 },
  { label: "5 hours", hours: 5 },
  { label: "12 hours", hours: 12 },
  { label: "24 hours", hours: 24 },
  { label: "7 days", hours: 168 },
  { label: "I don't know", hours: 0 },
]
// Jam reset tidak diketahui: disimpan sebagai tanggal jauh di depan, dihapus manual.
const QUOTA_UNKNOWN = "9999-12-31T00:00:00.000Z"
// Sisa waktu kuota habis dalam milidetik; 0 kalau tidak ditandai atau sudah lewat.
function quotaLeft(account: Account, now: number) {
  if (!account.limitUntil) return 0
  const left = new Date(account.limitUntil).getTime() - now
  return left > 0 ? left : 0
}
const isUnknownReset = (ms: number) => ms > 365 * 86400000
function formatLeft(ms: number) {
  if (isUnknownReset(ms)) return "Empty"
  const minutes = Math.ceil(ms / 60000)
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor((minutes % 1440) / 60)
  if (days) return `${days}d ${hours}h`
  if (hours) return `${hours}h ${minutes % 60}m`
  return `${minutes}m`
}
function QuickSearch({ accounts, now, onPick, onClose }: { accounts: Account[]; now: number; onPick: (account: Account) => void; onClose: () => void }) {
  const [text, setText] = useState("")
  const [index, setIndex] = useState(0)
  const words = text.toLowerCase().split(/\s+/).filter(Boolean)
  const results = accounts
    .filter((a) => {
      const haystack = `${a.name} ${providerLabel(a.provider)} ${a.note || ""} ${a.email || ""}`.toLowerCase()
      return words.every((word) => haystack.includes(word))
    })
    .sort((a, b) => Number(b.favorite) - Number(a.favorite) || PROVIDERS.indexOf(a.provider) - PROVIDERS.indexOf(b.provider) || a.order - b.order)
  const selected = Math.min(index, Math.max(results.length - 1, 0))
  const listRef = useRef<HTMLDivElement>(null)
  useEffect(() => { listRef.current?.querySelector(".selected")?.scrollIntoView({ block: "nearest" }) }, [selected, text])
  return (
    <div className="overlay quick-overlay" onClick={onClose}>
      <div className="dialog quick-dialog" role="dialog" aria-modal="true" aria-label="Quick search" onClick={(event) => event.stopPropagation()}>
        <input
          autoFocus
          value={text}
          onChange={(event) => { setText(event.target.value); setIndex(0) }}
          onKeyDown={(event) => {
            if (event.key === "Escape") onClose()
            if (event.key === "ArrowDown") { event.preventDefault(); setIndex(Math.min(selected + 1, results.length - 1)) }
            if (event.key === "ArrowUp") { event.preventDefault(); setIndex(Math.max(selected - 1, 0)) }
            if (event.key === "Enter" && results[selected]) onPick(results[selected])
          }}
          placeholder="Search all accounts, e.g. claude klien"
        />
        <div className="quick-list" ref={listRef}>
          {results.map((a, i) => {
            const left = quotaLeft(a, now)
            return (
              <button key={a.id} className={i === selected ? "selected" : ""} onMouseMove={() => setIndex(i)} onClick={() => onPick(a)}>
                <img src={providerAvatar(a.provider, a.avatarUrl)} alt="" />
                <span>
                  <b>{a.name}</b>
                  <small>{providerLabel(a.provider)}{a.note ? ` · ${a.note}` : ""}</small>
                </span>
                {left > 0 && <em>{formatLeft(left)}</em>}
              </button>
            )
          })}
          {results.length === 0 && <p>No matching accounts.</p>}
        </div>
        <p className="quick-hint">↑ ↓ to choose · Enter to open · Esc to close</p>
      </div>
    </div>
  )
}
function Gate({ children }: { children: React.ReactNode }) {
  return (
    <div className="gate" onContextMenu={(event) => event.preventDefault()}>
      <div className="gate-glow" aria-hidden="true" />
      <div className="gate-card">
        <Brand />
        {children}
      </div>
    </div>
  )
}
function PromptLibrary({ items, onChange }: { items: PromptItem[]; onChange: (items: PromptItem[]) => void }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");

  const [editing, setEditing] = useState<PromptItem | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [detail, setDetail] = useState<PromptItem | null>(null);
  const [pendingDelete, setPendingDelete] = useState<PromptItem | null>(null);
  const [colorPickerId, setColorPickerId] = useState<string | null>(null);
  const [saveError, setSaveError] = useState("");
  const [form, setForm] = useState({ title: "", category: "", prompt: "" });
  const [pinningIds, setPinningIds] = useState<Set<string>>(new Set());
  const promptCardRefs = useRef(new Map<string, HTMLElement>());
  const previousCardRects = useRef(new Map<string, DOMRect>());
  const flipFrame = useRef<number | null>(null);
  const pinningIdsRef = useRef(new Set<string>());
  const categories = Array.from(new Set(items.map((item) => item.category).filter(Boolean)));
  const ordered = [...items].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || (a.order ?? items.indexOf(a)) - (b.order ?? items.indexOf(b)));
  const shown = ordered.filter((item) => (category === "all" || item.category === category) && `${item.title} ${item.prompt}`.toLowerCase().includes(query.toLowerCase()));
  useEffect(() => { if (!detail) return; const detailBox = document.querySelector<HTMLElement>(".prompt-detail"); const actions = detailBox?.parentElement?.querySelector<HTMLElement>(".dialog-actions"); if (!actions) return; const button = document.createElement("button"); button.className = "secondary prompt-detail-copy"; button.type = "button"; button.textContent = "Copy"; const onClick = () => { void navigator.clipboard?.writeText(detail.prompt).then(() => { button.textContent = "Copied"; window.setTimeout(() => { button.textContent = "Copy"; }, 1200); }); }; button.addEventListener("click", onClick); actions.insertBefore(button, actions.firstChild); return () => { button.removeEventListener("click", onClick); button.remove(); }; }, [detail]);
  useLayoutEffect(() => {
    if (flipFrame.current !== null) cancelAnimationFrame(flipFrame.current);
    const nextRects = new Map<string, DOMRect>();
    promptCardRefs.current.forEach((element, id) => nextRects.set(id, element.getBoundingClientRect()));
    const moved: HTMLElement[] = [];
    nextRects.forEach((nextRect, id) => {
      const previousRect = previousCardRects.current.get(id);
      const element = promptCardRefs.current.get(id);
      if (!previousRect || !element) return;
      const x = previousRect.left - nextRect.left;
      const y = previousRect.top - nextRect.top;
      if (Math.abs(x) < 0.5 && Math.abs(y) < 0.5) return;
      element.style.transition = "none";
      element.style.transform = `translate(${x}px, ${y}px)`;
      moved.push(element);
    });
    previousCardRects.current = nextRects;
    if (moved.length === 0) return;
    flipFrame.current = requestAnimationFrame(() => {
      moved.forEach((element) => {
        element.style.transition = "transform 280ms cubic-bezier(0.22, 1, 0.36, 1)";
        element.style.transform = "";
      });
      flipFrame.current = null;
    });
  });

  const togglePinned = async (item: PromptItem) => {
    if (pinningIdsRef.current.size > 0) return;
    const nextPinningIds = new Set(pinningIdsRef.current).add(item.id);
    pinningIdsRef.current = nextPinningIds;
    setPinningIds(nextPinningIds);
    try {
      const next = await invoke<PromptItem[]>("toggle_prompt_pinned", { id: item.id });
      onChange(next);
    } catch (error) {
      console.error("Prompt pin failed", error);
    } finally {
      const remainingPinningIds = new Set(pinningIdsRef.current);
      remainingPinningIds.delete(item.id);
      pinningIdsRef.current = remainingPinningIds;
      setPinningIds(remainingPinningIds);
    }
  };
  const save = async () => { if (!form.title.trim() || !form.prompt.trim()) { setSaveError("Title and prompt are required."); return; } setSaveError(""); try { const next = editing ? await invoke<PromptItem>("update_prompt", { id: editing.id, ...form }) : await invoke<PromptItem>("create_prompt", form); onChange(editing ? items.map((item) => item.id === next.id ? next : item) : [...items, next]); setEditing(null); setEditorOpen(false); setForm({ title: "", category: "", prompt: "" }); } catch (error) { const message = typeof error === "string" ? error : error instanceof Error ? error.message : "Unable to save prompt."; setSaveError(message); console.error("Prompt save failed", error); } };
  const openEditor = (item?: PromptItem) => { setEditing(item || null); setEditorOpen(true); setForm(item ? { title: item.title, category: item.category, prompt: item.prompt } : { title: "", category: "", prompt: "" }); };
  const setCardColor = async (item: PromptItem, cardColor: string) => { try { const next = await invoke<PromptItem>("set_prompt_card_color", { id: item.id, cardColor }); onChange(items.map((old) => old.id === next.id ? next : old)); setColorPickerId(null); } catch (error) { console.error("Prompt card color failed", error); } };
  const confirmDelete = async () => { if (!pendingDelete) return; const id = pendingDelete.id; try { await invoke("delete_prompt", { id }); onChange(items.filter((old) => old.id !== id)); setPendingDelete(null); } catch (error) { console.error("Prompt delete failed", error); } };
  return <section className="feature-page prompts-library"><div className="prompt-toolbar"><button className="primary" onClick={() => openEditor()}><Icon name="plus" /> New Prompt</button><select className="prompt-category-select" value={category} onChange={(e) => setCategory(e.target.value)}><option value="all">All Categories</option>{categories.map((value) => <option key={value}>{value}</option>)}</select><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search prompts..." /></div>{shown.length === 0 && <div className="empty-state"><span className="empty-icon"><Icon name="prompts" /></span><h2>{items.length === 0 ? "No prompts yet" : "No matching prompts"}</h2><p>{items.length === 0 ? "Save prompts you use often and copy them in one click." : "Try another search or category."}</p>{items.length === 0 && <button className="primary" onClick={() => openEditor()}><Icon name="plus" /> New Prompt</button>}</div>}{shown.length > 0 && <div className="prompt-grid">{shown.map((item) => <article ref={(element) => { if (element) promptCardRefs.current.set(item.id, element); else promptCardRefs.current.delete(item.id); }} className={`prompt-card prompt-card-color-${item.cardColor || "default"}`} key={item.id} onClick={() => setDetail(item)}><button className={`prompt-pin-button ${item.pinned ? "is-pinned" : ""}`} type="button" title={item.pinned ? "Unpin prompt" : "Pin prompt"} aria-label={item.pinned ? "Unpin prompt" : "Pin prompt"} aria-busy={pinningIds.size > 0} disabled={pinningIds.size > 0} onClick={(e) => { e.stopPropagation(); void togglePinned(item); }}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3h8l-1 5 3 3v2h-4v8l-2-2-2 2v-8H6v-2l3-3-1-5Z" /></svg></button><h3>{item.title}</h3><small>{item.category || "Uncategorized"}</small><p className="prompt-preview">{item.prompt}</p><div className="prompt-card-actions"><button onClick={(e) => { e.stopPropagation(); void navigator.clipboard?.writeText(item.prompt); }}>Copy</button> <button onClick={(e) => { e.stopPropagation(); openEditor(item); }}>Edit</button> <button onClick={(e) => { e.stopPropagation(); setPendingDelete(item); }}>Delete</button> <button className="prompt-color-trigger" title="Choose card color" aria-label="Choose card color" onClick={(e) => { e.stopPropagation(); setColorPickerId(colorPickerId === item.id ? null : item.id); }}>Color</button></div>{colorPickerId === item.id && <div className="prompt-color-menu" onClick={(e) => e.stopPropagation()} role="group" aria-label="Card colors">{PROMPT_CARD_COLORS.map((color) => <button key={color.id} className={item.cardColor === color.id || (!item.cardColor && color.id === "default") ? "selected" : ""} title={color.label} aria-label={color.label} onClick={() => void setCardColor(item, color.id)}><span className={`prompt-color-swatch prompt-color-swatch-${color.id}`} /></button>)}</div>}</article>)}</div>}{editorOpen && <div className="overlay"><div className="dialog"><h2>{editing ? "Edit Prompt" : "New Prompt"}</h2><input placeholder="Title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /><input placeholder="Category" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} /><textarea placeholder="Prompt" value={form.prompt} onChange={(e) => setForm({ ...form, prompt: e.target.value })} />{saveError && <p className="dialog-error">{saveError}</p>}<div className="dialog-actions"><button className="secondary" onClick={() => { setEditing(null); setEditorOpen(false); setSaveError(""); setForm({ title: "", category: "", prompt: "" }) }}>Cancel</button><button className="primary" onClick={() => void save()}>Save</button></div></div></div>}{detail && <div className="overlay"><div className="dialog"><h2>{detail.title}</h2><small className="prompt-detail-meta">{detail.category || "Uncategorized"}</small><div className="prompt-detail">{detail.prompt}</div><div className="dialog-actions"><button className="secondary" onClick={() => setDetail(null)}>Close</button></div></div></div>}{pendingDelete && <div className="overlay"><div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="delete-prompt-title"><h2 id="delete-prompt-title">Delete {pendingDelete.title}?</h2><p>This removes the prompt card from Flowpilot. Your saved prompt is not affected.</p><div className="dialog-actions"><button className="secondary" onClick={() => setPendingDelete(null)}>Cancel</button><button className="danger" onClick={() => void confirmDelete()}>Delete prompt</button></div></div></div>}</section>;
}

function Sidebar({
  view,
  setView,
  profile,
  licenseState,
  onStoryboard,
  onTts,
}: {
  view: string
  setView: (v: any) => void
  profile: { name: string; avatar: string | null }
  licenseState: LicenseState | null
  onStoryboard: () => void
  onTts: () => void
}) {
  const [clockNow, setClockNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setClockNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  const expiryTime = licenseState?.expires_at ? new Date(licenseState.expires_at).getTime() : null
  const remainingMs = expiryTime !== null && Number.isFinite(expiryTime) ? Math.max(0, expiryTime - clockNow) : null
  const countdown = licenseState?.lifetime
    ? "Lifetime"
    : remainingMs === null
    ? "—"
    : remainingMs <= 0
    ? "Expired"
    : (() => {
        const seconds = Math.floor(remainingMs / 1000)
        const days = Math.floor(seconds / 86400)
        const hours = Math.floor((seconds % 86400) / 3600)
        const minutes = Math.floor((seconds % 3600) / 60)
        const secs = seconds % 60
        return days > 0
          ? `${days}d ${String(hours).padStart(2, "0")}h ${String(minutes).padStart(2, "0")}m`
          : `${String(hours).padStart(2, "0")}h ${String(minutes).padStart(2, "0")}m ${String(secs).padStart(2, "0")}s`
      })()
  const planDurationMs: Record<string, number> = {
    five_minutes: 5 * 60 * 1000,
    one_day: 24 * 60 * 60 * 1000,
    seven_days: 7 * 24 * 60 * 60 * 1000,
    thirty_days: 30 * 24 * 60 * 60 * 1000,
    one_year: 365 * 24 * 60 * 60 * 1000,
  }
  const durationMs = licenseState ? planDurationMs[licenseState.plan] : undefined
  const timeProgress = remainingMs !== null && durationMs
    ? Math.max(0, Math.min(100, (remainingMs / durationMs) * 100))
    : remainingMs === null && licenseState?.lifetime
    ? 100
    : null
  return (
    <aside onContextMenu={(event) => event.preventDefault()}>
      <Brand />
      <nav className="side-nav" aria-label="Main">
        <div className="side-label">Workspace</div>
        <button className={view === "accounts" || view === "flow" ? "active" : ""} onClick={() => setView("accounts")} title="Accounts">
          <Icon name="accounts" /> <span>Accounts</span>
        </button>
        <button className={view === "favorites" ? "active" : ""} onClick={() => setView("favorites")} title="Favorites">
          <Icon name="favorites" /> <span>Favorites</span>
        </button>
        <button className={view === "prompts" ? "active" : ""} onClick={() => setView("prompts")} title="Prompt Library">
          <Icon name="prompts" /> <span>Prompt Library</span>
        </button>
        <button className={view === "storyboard" ? "active" : ""} onClick={onStoryboard} title="Storyboard">
          <Icon name="storyboard" /> <span>Storyboard</span>
        </button>
        <button className={view === "tts" ? "active" : ""} onClick={onTts} title="Flowpilot TTS">
          <Icon name="tts" /> <span>Flowpilot TTS</span>
        </button>
        <div className="side-label">General</div>
        <button className={view === "settings" ? "active" : ""} onClick={() => setView("settings")} title="Settings">
          <Icon name="settings" /> <span>Settings</span>
        </button>
      </nav>
      <div className="side-bottom">
        <div className="side-license-info">
          <div className="license-summary">
            <span className={`license-status ${(licenseState?.status || "unavailable").toLowerCase()}`}>
              <i aria-hidden="true" />{licenseState ? licenseStatusLabel(licenseState.status) : "Unavailable"}
            </span>
            <strong>{licenseState ? licensePlanLabel(licenseState.plan) : "No license"}</strong>
          </div>
          <div className="license-countdown-row">
            <span>{licenseState?.lifetime ? "Access" : "Time left"}</span>
            <strong>{countdown}</strong>
          </div>
          {timeProgress !== null && <div className="license-timer-track" role="progressbar" aria-label="License time remaining" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(timeProgress)}>
            <span className="license-timer-fill" style={{ width: `${timeProgress}%` }} />
          </div>}
          <span className="license-expiry">{licenseState?.lifetime ? "Lifetime access" : `Expires ${licenseExpiryLabel(licenseState)}`}</span>
        </div>
        <button className="side-profile" onClick={() => setView("settings")} title="Profile and settings">
          <span className="avatar">
            {profile.avatar ? <img src={profile.avatar} alt="Flowpilot profile" /> : (profile.name || "F").slice(0, 1).toUpperCase()}
          </span>
          <span className="side-profile-text">
            <b>{profile.name || "Flowpilot"}</b>
            <small>Local profile</small>
          </span>
        </button>
      </div>
    </aside>
  )
}
type IconName = "accounts" | "favorites" | "license" | "updates" | "info" | "settings" | "prompts" | "storyboard" | "tts" | "plus" | "search" | "arrow" | "back" | "expand" | "shrink" | "edit" | "trash" | "more" | "key" | "lock" | "shield" | "user" | "laptop" | "check" | "send" | "sparkle" | "chevron"
function Icon({ name }: { name: IconName }) {
  const common = { width: 16, height: 16, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true }
  const paths: Record<IconName, React.ReactNode> = {
    plus: <path d="M12 5v14M5 12h14" />,
    search: <><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></>,
    arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
    back: <path d="M15 6l-6 6 6 6" />,
    chevron: <path d="m6 9 6 6 6-6" />,
    expand: <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />,
    shrink: <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />,
    edit: <path d="M4 20h4L19 9l-4-4L4 16v4ZM13.5 6.5l4 4" />,
    trash: <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" />,
    more: <><circle cx="5" cy="12" r="1.3" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none" /><circle cx="19" cy="12" r="1.3" fill="currentColor" stroke="none" /></>,
    key: <><circle cx="8" cy="15" r="4" /><path d="m11 12 9-9M17 6l3 3M14 9l2 2" /></>,
    lock: <><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>,
    shield: <path d="M12 3 5 6v6c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6l-7-3Z" />,
    user: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>,
    laptop: <><rect x="5" y="5" width="14" height="10" rx="1.5" /><path d="M3 19h18" /></>,
    check: <path d="m5 12 5 5 9-10" />,
    send: <path d="m21 3-9 18-2-8-8-2 19-8ZM10 13l4-4" />,
    sparkle: <path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6" />,
    accounts: <><rect x="4" y="4" width="6" height="6" rx="1" /><rect x="14" y="4" width="6" height="6" rx="1" /><rect x="4" y="14" width="6" height="6" rx="1" /><rect x="14" y="14" width="6" height="6" rx="1" /></>,
    favorites: <path d="m12 4 2.5 5.1 5.6.8-4 4 1 5.6-5.1-2.7-5.1 2.7 1-5.6-4-4 5.6-.8L12 4Z" />,
    license: <><path d="M7 4h10l2 3v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7l2-3Z" /><path d="M9 4v4h6V4M9 13h6M9 17h4" /></>,
    updates: <><path d="M20 11a8 8 0 0 0-14.7-4L4 9" /><path d="M4 4v5h5M4 13a8 8 0 0 0 14.7 4L20 15" /><path d="M20 20v-5h-5" /></>,
    info: <><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5M12 8h.01" /></>,
    settings: <><path d="M4 6h16M4 12h16M4 18h16" /><circle cx="9" cy="6" r="1.8" fill="currentColor" stroke="none" /><circle cx="15" cy="12" r="1.8" fill="currentColor" stroke="none" /><circle cx="10" cy="18" r="1.8" fill="currentColor" stroke="none" /></>,
    prompts: <><path d="M5 4h14v16H5z" /><path d="M8 8h8M8 12h8M8 16h5" /></>,
    storyboard: <><rect x="4" y="5" width="16" height="14" rx="2" /><path d="m9 5 2 4h4l2-4M8 14h8M8 17h5" /></>,
    tts: <><path d="M12 3v12a3 3 0 1 1-2.8-3" /><path d="M12 5c2 2 4 2 6 2v8a6 6 0 0 1-6 6" /></>,
  }
  return <svg className="icon" {...common}>{paths[name]}</svg>
}
function FlowpilotTts({
  account,
  accounts,
  onSelectAccount,
  onAddAccount,
}: {
  account: Account | null
  accounts: Account[]
  onSelectAccount: (account: Account) => void
  onAddAccount: () => void
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [status, setStatus] = useState("Opening Gemini TTS…")
  useEffect(() => {
    if (!account) return
    let cancelled = false
    const rect = containerRef.current?.getBoundingClientRect()
    if (!rect) return
    const syncBounds = () => {
      const bounds = containerRef.current?.getBoundingClientRect()
      if (!bounds) return
      void invoke("resize_google_flow", {
        accountId: account.id,
        provider: "gemini-tts",
        x: bounds.left,
        y: bounds.top,
        width: bounds.width,
        height: bounds.height,
      })
    }
    void invoke("open_google_flow", {
      accountId: account.id,
      provider: "gemini-tts",
      forceNavigation: false,
      x: rect.left,
      y: rect.top,
      width: rect.width,
      height: rect.height,
    })
      .then(() => {
        if (!cancelled) setStatus("Gemini TTS opened. Complete Google sign-in here if prompted.")
        containerRef.current?.dispatchEvent(new Event("flowpilot-tts-ready"))
      })
      .catch((error) => {
        console.error("Flowpilot TTS WebView failed", error)
        if (!cancelled) setStatus("Unable to open Flowpilot TTS. Please try again.")
      })
    const container = containerRef.current
    const onReady = () => syncBounds()
    container?.addEventListener("flowpilot-tts-ready", onReady)
    const observer = container ? new ResizeObserver(syncBounds) : null
    if (container) observer?.observe(container)
    return () => {
      cancelled = true
      observer?.disconnect()
      container?.removeEventListener("flowpilot-tts-ready", onReady)
      void invoke("close_google_flow", { accountId: account.id, provider: "gemini-tts" })
    }
  }, [account?.id])

  if (!account) {
    return (
      <section className="feature-page flowpilot-tts-page">
        <div className="info-card">
          <div className="eyebrow">GEMINI ACCOUNT</div>
          <h2>{accounts.length ? "Choose a Gemini account" : "Add a Gemini account"}</h2>
          <p>{accounts.length ? "Flowpilot TTS will use this account’s existing Gemini profile." : "Add a Gemini account first so Flowpilot TTS can use its own saved Gemini session."}</p>
          {accounts.length ? (
            <div className="tts-account-choices">
              {accounts.map((candidate) => (
                <button key={candidate.id} className="secondary" onClick={() => onSelectAccount(candidate)}>
                  {candidate.name}{candidate.email ? ` · ${candidate.email}` : ""}
                </button>
              ))}
            </div>
          ) : (
            <button className="primary" onClick={onAddAccount}>Open Gemini accounts</button>
          )}
        </div>
      </section>
    )
  }

  return (
    <section className="feature-page flowpilot-tts-page">
      <div className="tts-toolbar">
        <div>
          <div className="eyebrow">GEMINI TEXT TO SPEECH</div>
          <p>{status}</p>
        </div>
        {accounts.length > 1 && (
          <label className="tts-account-picker">
            <span>Gemini account</span>
            <select value={account.id} onChange={(event) => {
              const next = accounts.find((candidate) => candidate.id === event.target.value)
              if (next) onSelectAccount(next)
            }}>
              {accounts.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}
            </select>
          </label>
        )}
      </div>
      <div className="tts-webview-frame">
        <div ref={containerRef} className="tts-webview-host" aria-label={`Gemini TTS WebView for ${account.name}`} />
      </div>
    </section>
  )
}
function LicensePage({ licenseState, onBuy, onActivate }: { licenseState: LicenseState | null; onBuy: () => void; onActivate: (key: string) => Promise<string | null> }) {
  const [newKey, setNewKey] = useState("")
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null)
  const submit = async () => {
    if (!newKey.trim() || busy) return
    setBusy(true)
    setResult(null)
    const error = await onActivate(newKey.trim())
    setBusy(false)
    if (error) {
      setResult({ ok: false, text: `${error}. Your current license is unchanged.` })
      return
    }
    setNewKey("")
    setResult({ ok: true, text: "New license activated." })
  }
  return (
    <div className="feature-page license-settings-panel">
      <section className="license-info">
        <div className="current-license-heading">
          <div className="eyebrow">Current license</div>
          <h2>{licenseState ? `${licensePlanLabel(licenseState.plan)} plan` : "No active license"}</h2>
        </div>
        <div className="license-stats">
          <span>
            <b>Plan</b>
            {licenseState ? licensePlanLabel(licenseState.plan) : "—"}
          </span>
          <span>
            <b>Status</b>
            <em className={`license-status ${(licenseState?.status || "unavailable").toLowerCase()}`}><i aria-hidden="true" />{licenseState ? licenseStatusLabel(licenseState.status) : "Unavailable"}</em>
          </span>
          <span>
            <b>Expires</b>
            {licenseExpiryLabel(licenseState)}
          </span>
        </div>
        <button className="secondary license-manage-button" onClick={onBuy}>Manage License</button>
      </section>
      {!licenseState?.lifetime && (
        <section className="info-card new-license">
          <h2>Have a new license key?</h2>
          <p>Enter it here to renew or upgrade. It replaces your current license right away, and any time left is not added.</p>
          <div className="new-license-row">
            <span className="input-with-icon">
              <Icon name="key" />
              <input
                value={newKey}
                onChange={(event) => { setNewKey(event.target.value); setResult(null) }}
                onKeyDown={(event) => { if (event.key === "Enter") void submit() }}
                placeholder="Enter new license key"
              />
            </span>
            <button className="primary" onClick={() => void submit()} disabled={busy || !newKey.trim()}>
              {busy ? "Activating…" : "Activate"}
            </button>
          </div>
          {result && <p className={result.ok ? "new-license-ok" : "dialog-error"} role="status">{result.text}</p>}
        </section>
      )}
      {licenseState?.lifetime && result?.ok && <p className="new-license-ok" role="status">{result.text}</p>}
      <div className="section-heading">
        <h3>Plans</h3>
        <p>Extend or upgrade your access at any time.</p>
      </div>
      <div className="plan-grid">
        {plans.map((plan) => (
          <section className={`plan-card ${plan.name === "Lifetime" ? "featured" : ""}`} key={plan.name}>
            <div className="plan-card-head">
              <div className="eyebrow">{plan.name}</div>
              {plan.name === "Lifetime" && <span className="badge">Best value</span>}
            </div>
            <div className="plan-price">
              <strong>{plan.price}</strong>
              <s>{plan.originalPrice}</s>
            </div>
            <p>{plan.description}.</p>
            <button className={plan.name === "Lifetime" ? "primary" : "secondary"} onClick={onBuy}>Get {plan.name}</button>
          </section>
        ))}
      </div>
    </div>
  )
}
type UpdatePanelProps = {
  currentVersion: string
  latestVersion: string
  phase: UpdatePhase
  available: boolean
  downloaded: number
  contentLength: number | null
  error: string
  onCheck: () => void
  onUpdate: () => void
}
function UpdatePanel({ currentVersion, latestVersion, phase, available, downloaded, contentLength, error, onCheck, onUpdate }: UpdatePanelProps) {
  const busy = phase === "checking" || phase === "downloading" || phase === "installing" || phase === "relaunching"
  const progress = contentLength ? Math.min(100, Math.round((downloaded / contentLength) * 100)) : null
  const updateLabel = phase === "downloading" ? "Downloading…" : phase === "installing" ? "Installing…" : phase === "relaunching" ? "Relaunching…" : "Update Now"
  return (
    <section className="info-card update-panel" aria-label="Application Update">
      <div className="update-version-row">
        <div><div className="eyebrow">Current version</div><h2>{currentVersion}</h2></div>
        <div><div className="eyebrow">Latest version</div><h2>{latestVersion}</h2></div>
        <span className={`badge update-badge ${phase}`} role="status">{UPDATE_STATUS[phase]}</span>
      </div>
      {phase === "downloading" && <UpdateProgress progress={progress} downloaded={downloaded} />}
      <div className="update-action-row">
        <button className="secondary" onClick={onCheck} disabled={busy}><Icon name="updates" /> Check for Updates</button>
        {available && <button className="primary" onClick={onUpdate} disabled={busy}>{updateLabel}</button>}
      </div>
      {phase === "error" && <p className="update-error" role="alert">{error || "The update check or installation failed. Check your connection and try again."}</p>}
    </section>
  )
}

function UpdateProgress({ progress, downloaded }: { progress: number | null; downloaded: number }) {
  return (
    <div className="update-progress" role="status">
      <span className="progress-track"><span className={`progress-fill ${progress === null ? "indeterminate" : ""}`} style={progress === null ? undefined : { width: `${progress}%` }} /></span>
      <span>{progress === null ? `${Math.round(downloaded / 1024)} KB downloaded` : `${progress}% downloaded`}</span>
    </div>
  )
}
function UpdatesPage(props: UpdatePanelProps & { releaseNotes: string[] }) {
  return (
    <div className="feature-page">
      <UpdatePanel {...props} />
      <section className="info-card release-notes">
        <div className="eyebrow">WHAT'S NEW</div>
        {props.releaseNotes.length === 0 && <p>{props.phase === "upToDate" ? "You are using the latest version." : "Release notes are not available."}</p>}
        {props.releaseNotes.map((note) => <p key={note}>• {note}</p>)}
      </section>
    </div>
  )
}

function UpdateNotice({ currentVersion, latestVersion, phase, downloaded, contentLength, error, onUpdate, onLater }: {
  currentVersion: string
  latestVersion: string
  phase: UpdatePhase
  downloaded: number
  contentLength: number | null
  error: string
  onUpdate: () => void
  onLater: () => void
}) {
  const busy = phase === "checking" || phase === "downloading" || phase === "installing" || phase === "relaunching"
  const progress = contentLength ? Math.min(100, Math.round((downloaded / contentLength) * 100)) : null
  return (
    <div className="overlay update-notice-overlay">
      <div className="dialog update-notice" role="dialog" aria-modal="true" aria-labelledby="update-notice-title">
        <span className="dialog-icon"><Icon name="sparkle" /></span>
        <h2 id="update-notice-title">Update available</h2>
        <p>Flowpilot {currentVersion} can be updated to version {latestVersion}. Your accounts and license stay as they are.</p>
        {phase === "downloading" && <UpdateProgress progress={progress} downloaded={downloaded} />}
        {phase === "error" && <p className="update-error" role="alert">{error || "The update could not be installed. Check your connection and try again."}</p>}
        <div className="dialog-actions">
          <button className="secondary" onClick={onLater} disabled={busy}>Later</button>
          <button className="primary" onClick={onUpdate} disabled={busy}>{phase === "downloading" ? "Downloading…" : phase === "installing" ? "Installing…" : phase === "relaunching" ? "Relaunching…" : "Update Now"}</button>
        </div>
      </div>
    </div>
  )
}
function InfoPage() {
  const steps = [
    [
      "Enter Your License",
      "Enter your Flowpilot license on the initial screen to activate the application.",
    ],
    [
      "Add an Account",
      "Click + Add Account to add another Google Flow account.",
    ],
    [
      "Sign In to Google Flow",
      "Sign in directly through Google Flow. Flowpilot does not ask for or store your Google password.",
    ],
    [
      "Manage Your Accounts",
      "Use Account Cards to open, rename, favorite, remove, and reorder your Google Flow accounts.",
    ],
    [
      "Open Google Flow",
      "Click Open Google Flow to open the selected account.",
    ],
    [
      "Switch Between Accounts",
      "Use the mini navigation while Google Flow is open to quickly switch between your accounts.",
    ],
  ]
  return (
    <div className="feature-page info-page">
      <div className="info-steps">
        {steps.map((step, i) => (
          <section className="info-step" key={step[0]}>
            <div className="step-number">{String(i + 1).padStart(2, "0")}</div>
            <div>
              <h2>{step[0]}</h2>
              <p>{step[1]}</p>
            </div>
          </section>
        ))}
      </div>
      <section className="privacy-info info-card">
        <div className="privacy-heading">
          <div className="eyebrow">Privacy &amp; security</div>
          <h2>Your accounts stay under your control.</h2>
          <span className="badge">Local account data</span>
        </div>
        <div className="privacy-row">
          <span><Icon name="lock" /></span>
          <div>
            <h3>Google Login Stays in Google Flow</h3>
            <p>
              Your Google account login is handled directly inside Google Flow.
              Flowpilot does not ask you to enter your Google password into
              Flowpilot.
            </p>
          </div>
        </div>
        <div className="privacy-row">
          <span><Icon name="key" /></span>
          <div>
            <h3>No Password Storage</h3>
            <p>
              Flowpilot does not store your Google password or ask you to
              provide it to the application.
            </p>
          </div>
        </div>
        <div className="privacy-row">
          <span><Icon name="laptop" /></span>
          <div>
            <h3>Local Account Management</h3>
            <p>
              Flowpilot stores account-management metadata locally on your
              device so you can organize your Google Flow accounts.
            </p>
          </div>
        </div>
        <div className="privacy-row">
          <span><Icon name="shield" /></span>
          <div>
            <h3>No Unnecessary Account Data Collection</h3>
            <p>
              Flowpilot is designed to manage account shortcuts without
              requiring unnecessary Google account information. Your Google
              account remains managed through Google Flow.
            </p>
          </div>
        </div>
      </section>
      <section className="info-card telegram-card">
        <h2>Need help or want the latest updates?</h2>
        <p>
          Join the Flowpilot Telegram group for help, discussions, and updates.
        </p>
        <button className="secondary" onClick={() => void invoke("open_external_url", { url: TELEGRAM_CHANNEL_URL })}>
          <Icon name="send" /> Join Telegram Group
        </button>
      </section>
    </div>
  )
}

function AddAccountCard({ label, onAdd }: { label: string; onAdd: () => void }) {
  return (
    <button className="add-card" onClick={onAdd}>
      <span className="add-icon"><Icon name="plus" /></span>
      <b>Add Account</b>
      <small>Add another {label} account</small>
    </button>
  )
}

function Card({
  a,
  menuOpen,
  onMenu,
  onOpen,
  onFavorite,
  onDelete,
  onRename,
  onNote,
  quotaMs,
  onQuota,
  onQuotaClear,
  dragEnabled,
  isDragging,
  isDropTarget,
  onPointerDown,
}: {
  a: Account
  menuOpen: boolean
  onMenu: () => void
  onOpen: () => void
  onFavorite: () => void
  onDelete: () => void
  onRename: () => void
  onNote: () => void
  quotaMs: number
  onQuota: () => void
  onQuotaClear: () => void
  dragEnabled: boolean
  isDragging: boolean
  isDropTarget: boolean
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void
}) {
  return (
    <article data-account-id={a.id} onPointerDown={onPointerDown} className={`card ${dragEnabled ? "is-draggable" : ""} ${isDragging ? "is-dragging" : ""} ${isDropTarget ? "is-drop-target" : ""} ${quotaMs ? "is-limited" : ""}`}>
      <div className="card-top">
        <div className={`avatar large provider-avatar-${a.provider}`}>
          <img
            src={providerAvatar(a.provider, a.avatarUrl)}
            alt={`${providerLabel(a.provider)} account`}
            draggable={false}
          />
        </div>
        <div className="card-top-actions">
        <button
          className={`star ${a.favorite ? "fav" : ""}`}
          onClick={onFavorite}
          aria-label={a.favorite ? "Remove from Favorites" : "Add to Favorites"}
          title={a.favorite ? "Remove from Favorites" : "Add to Favorites"}
        >
          <Icon name="favorites" />
        </button>
        <div className="menu-wrap">
          <button className="more" onClick={onMenu} aria-label="More actions" title="More actions">
            <Icon name="more" />
          </button>
          {menuOpen && (
            <div className="account-menu">
              <button onClick={onRename}>Rename</button>
              <button onClick={onNote}>{a.note ? "Edit note" : "Add note"}</button>
              <button onClick={quotaMs ? onQuotaClear : onQuota}>{quotaMs ? "Quota is back" : "Mark quota empty"}</button>
              <button onClick={onFavorite}>
                {a.favorite ? "Remove from Favorites" : "Add to Favorites"}
              </button>
              <div className="menu-rule" />
              <button className="menu-danger" onClick={onDelete}>
                Delete Account
              </button>
            </div>
          )}
        </div>
        </div>
      </div>
      <div className="card-body">
        <h2 title={a.name}>{a.name}</h2>
        <p className="card-provider"><i aria-hidden="true" />{providerLabel(a.provider)}</p>
        {quotaMs ? (
          <button className="card-quota is-empty-now" onClick={onQuotaClear} title="Click to clear">{isUnknownReset(quotaMs) ? "Quota empty · click when it's back" : `Quota empty · resets in ${formatLeft(quotaMs)}`}</button>
        ) : (
          <button className="card-quota" onClick={onQuota}>Mark quota empty</button>
        )}
        {a.note ? (
          <button className="card-note" onClick={onNote} title={a.note}>{a.note}</button>
        ) : (
          <button className="card-note is-empty" onClick={onNote}><Icon name="plus" /> Add note</button>
        )}
      </div>
      <button className="primary wide" onClick={onOpen}>
        Open {providerLabel(a.provider)} <Icon name="arrow" />
      </button>
      <div className="card-links">
        <button onClick={onRename}><Icon name="edit" /> Rename</button>
        <button onClick={onDelete}><Icon name="trash" /> Remove</button>
      </div>
    </article>
  )
}
function DragPreview({ account, point, offset }: { account: Account | null; point: { x: number; y: number }; offset: { x: number; y: number } }) {
  if (!account) return null
  return (
    <div className="custom-drag-layer" aria-hidden="true">
      <article className="drag-preview-card" style={{ transform: `translate3d(${point.x - offset.x}px, ${point.y - offset.y}px, 0) scale(1.04) rotate(2deg)` }}>
        <div className="card-top">
          <div className={`avatar large provider-avatar-${account.provider}`}><img src={providerAvatar(account.provider, account.avatarUrl)} alt="" /></div>
          <div className="card-top-actions"><span className={`star ${account.favorite ? "fav" : ""}`}><Icon name="favorites" /></span><span className="more"><Icon name="more" /></span></div>
        </div>
        <div className="card-body"><h2>{account.name}</h2><p className="card-provider"><i aria-hidden="true" />{providerLabel(account.provider)}</p></div>
        <div className="primary wide">Open {providerLabel(account.provider)} <Icon name="arrow" /></div>
      </article>
    </div>
  )
}
function Settings({
  profile,
  onAvatarChange,
  currentVersion,
  latestVersion,
  phase,
  available,
  downloaded,
  contentLength,
  error,
  onCheck,
  onUpdate,
  licenseState,
  onBuy,
  onActivate,
  releaseNotes,
}: {
  profile: { name: string; avatar: string | null }
  onAvatarChange: (avatar: string) => void
  currentVersion: string
  latestVersion: string
  phase: UpdatePhase
  available: boolean
  downloaded: number
  contentLength: number | null
  error: string
  onCheck: () => void
  onUpdate: () => void
  licenseState: LicenseState | null
  onBuy: () => void
  onActivate: (key: string) => Promise<string | null>
  releaseNotes: string[]
}) {
  const [tab, setTab] = useState<"general" | "license" | "updates" | "help">(available ? "updates" : "general")
  const tabs: { id: typeof tab; label: string; icon: IconName }[] = [
    { id: "general", label: "General", icon: "user" },
    { id: "license", label: "License", icon: "license" },
    { id: "updates", label: "Updates", icon: "updates" },
    { id: "help", label: "Help", icon: "info" },
  ]
  return (
    <div className="settings">
      <div className="settings-tabs" role="tablist" aria-label="Settings sections">
        {tabs.map((item) => (
          <button key={item.id} role="tab" aria-selected={tab === item.id} className={tab === item.id ? "active" : ""} onClick={() => setTab(item.id)}>
            <Icon name={item.icon} /> <span>{item.label}</span>
            {item.id === "updates" && available && <i className="tab-dot" aria-label="Update available" />}
          </button>
        ))}
      </div>
      {tab === "general" && (
      <div className="settings-grid">
      <section className="settings-profile-panel">
        <label className="setting-icon profile-avatar-input">
          {profile.avatar ? (
            <img src={profile.avatar} alt="Flowpilot profile" />
          ) : (
            (profile.name || "F").slice(0, 1).toUpperCase()
          )}
          <input
            id="profile-avatar-input"
            type="file"
            accept="image/*"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (!file) return
              const reader = new FileReader()
              reader.onload = () =>
                typeof reader.result === "string" &&
                onAvatarChange(reader.result)
              reader.readAsDataURL(file)
            }}
          />
          <button
            type="button"
            className="profile-avatar-edit"
            aria-label="Change profile photo"
            title="Change profile photo"
            onClick={(e) => {
              e.preventDefault()
              document.getElementById("profile-avatar-input")?.click()
            }}
          >
            ✎
          </button>
        </label>
        <div>
          <div className="eyebrow">Profile</div>
          <h2>Your Flowpilot profile</h2>
          <p>Local desktop profile used for your account manager. Click the photo to change it.</p>
        </div>
      </section>
      <section className="settings-privacy-panel">
        <span className="setting-icon"><Icon name="shield" /></span>
        <div>
          <div className="eyebrow">Privacy &amp; security <span className="badge">Local only</span></div>
          <h2>Your data stays local</h2>
          <p>
            Flowpilot stores account metadata on this device. Google passwords
            and credentials are never captured.
          </p>
        </div>
      </section>
      <section className="settings-about-panel">
        <span className="setting-icon"><Icon name="info" /></span>
        <div>
          <div className="eyebrow">About</div>
          <h2>
            Flowpilot <span className="muted">v{APP_VERSION}</span>
          </h2>
          <p>Desktop workspace and multi-account manager for your AI tools.</p>
        </div>
      </section>
      </div>
      )}
      {tab === "license" && <LicensePage licenseState={licenseState} onBuy={onBuy} onActivate={onActivate} />}
      {tab === "updates" && (
      <div className="settings-grid">
      <UpdatePanel
        currentVersion={currentVersion}
        latestVersion={latestVersion}
        phase={phase}
        available={available}
        downloaded={downloaded}
        contentLength={contentLength}
        error={error}
        onCheck={onCheck}
        onUpdate={onUpdate}
      />
      <section className="release-notes">
        <div>
          <div className="eyebrow">What's new</div>
          {releaseNotes.length === 0 && <p>{phase === "upToDate" ? "You are using the latest version." : "Release notes will appear here after checking for updates."}</p>}
          {releaseNotes.length > 0 && <ul>{releaseNotes.map((note) => <li key={note}><Icon name="check" /> {note}</li>)}</ul>}
        </div>
      </section>
      </div>
      )}
      {tab === "help" && <InfoPage />}
    </div>
  )
}
function FlowShell({
  account,
  accounts,
  fullView,
  navigatorOpen,
  onToggleFullView,
  onToggleNavigator,
  onSelectAccount,
  onRetry,
  onBack,
  provider,
  storyboard,
  tts,
  forceNavigation,
  now,
  prompts,
  onQuota,
}: {
  now: number
  prompts: PromptItem[]
  onQuota: (id: string, hours: number | null) => void
  account: Account
  accounts: Account[]
  fullView: boolean
  navigatorOpen: boolean
  onToggleFullView: () => void
  onToggleNavigator: () => void
  onSelectAccount: (account: Account) => void
  onRetry: () => void
  onBack: () => void
  provider: Provider
  storyboard: boolean
  tts: boolean
  forceNavigation: boolean
}) {
  const providerName = storyboard ? "Storyboard" : tts ? "Flowpilot TTS" : providerLabel(provider)
  const [status, setStatus] = useState(`Loading ${providerName}...`)
  const containerRef = useRef<HTMLDivElement>(null)
  const [quotaOpen, setQuotaOpen] = useState(false)
  const [promptsOpen, setPromptsOpen] = useState(false)
  const [promptQuery, setPromptQuery] = useState("")
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [openPromptId, setOpenPromptId] = useState<string | null>(null)
  useEffect(() => { setQuotaOpen(false) }, [account.id])
  // prompts.json dan accounts tidak diubah di sini; panel hanya membaca.
  const currentLeft = quotaLeft(accounts.find((x) => x.id === account.id) || account, now)
  const nextAccount = (() => {
    const at = accounts.findIndex((x) => x.id === account.id)
    const rest = [...accounts.slice(at + 1), ...accounts.slice(0, Math.max(at, 0))]
    return rest.find((x) => x.id !== account.id && !quotaLeft(x, now)) || null
  })()
  const shownPrompts = [...prompts]
    .sort((x, y) => Number(Boolean(y.pinned)) - Number(Boolean(x.pinned)) || (x.order ?? 0) - (y.order ?? 0))
    .filter((item) => `${item.title} ${item.prompt}`.toLowerCase().includes(promptQuery.toLowerCase()))
  const copyPrompt = (item: PromptItem) => {
    void navigator.clipboard?.writeText(item.prompt).then(() => {
      setCopiedId(item.id)
      window.setTimeout(() => setCopiedId(null), 1500)
    })
  }
  useEffect(() => {
    let cancelled = false
    const rect = containerRef.current?.getBoundingClientRect()
    if (!rect) return
    invoke("open_google_flow", {
      accountId: account.id,
      provider: storyboard ? "storyboard" : tts ? "gemini-tts" : provider,
      forceNavigation,
      x: rect.left,
      y: rect.top,
      width: rect.width,
      height: rect.height,
    })
      .then(() => {
        if (!cancelled) setStatus(storyboard ? "Storyboard opened. If access is denied, retry or switch account." : tts ? "Gemini TTS ready" : `${providerName} ready`)
        containerRef.current?.dispatchEvent(new Event("flowpilot-webview-ready"))
      })
      .catch((error) => {
        console.error("Google Flow WebView failed", error)
        if (!cancelled) setStatus(`Unable to open ${providerName}. Please try again.`)
      })
    return () => {
      cancelled = true
      void invoke("close_google_flow", { accountId: account.id, provider: storyboard ? "storyboard" : tts ? "gemini-tts" : provider })
    }
  }, [account.id, provider, providerName, storyboard, tts, forceNavigation])
  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const syncBounds = () => {
      const rect = container.getBoundingClientRect()
      void invoke("resize_google_flow", { accountId: account.id, provider: tts ? "gemini-tts" : storyboard ? "storyboard" : provider, x: rect.left, y: rect.top, width: rect.width, height: rect.height })
    }
    const onReady = () => syncBounds()
    container.addEventListener("flowpilot-webview-ready", onReady)
    const observer = new ResizeObserver(syncBounds)
    observer.observe(container)
    window.addEventListener("resize", syncBounds)
    window.addEventListener("scroll", syncBounds, true)
    syncBounds()
    return () => {
      observer.disconnect()
      container.removeEventListener("flowpilot-webview-ready", onReady)
      window.removeEventListener("resize", syncBounds)
      window.removeEventListener("scroll", syncBounds, true)
    }
  }, [navigatorOpen, fullView, account.id, provider, storyboard, tts])
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && fullView) onToggleFullView()
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [fullView, onToggleFullView])
  return (
    <div className={`flow-shell ${navigatorOpen ? "navigator-open" : ""}`}>
      <div className="flow-bar">
        <button className="back" onClick={onBack}><Icon name="back" /> Accounts</button>
        <span className="flow-status"><i aria-hidden="true" />{status}</span>
        <div className={`flow-controls ${quotaOpen ? "is-picking" : ""}`}>
          {storyboard && <button className="secondary" onClick={onRetry}>Retry Storyboard</button>}
          {quotaOpen ? (
            <>
              <span className="flow-quota-label">Resets in</span>
              {QUOTA_OPTIONS.map((option) => (
                <button key={option.hours} className="secondary" onClick={() => { onQuota(account.id, option.hours); setQuotaOpen(false) }} title={option.label}>{option.hours === 0 ? "Not sure" : option.hours > 24 ? `${option.hours / 24}d` : `${option.hours}h`}</button>
              ))}
              <button className="secondary" onClick={() => setQuotaOpen(false)}>Cancel</button>
            </>
          ) : (
            <>
              <button className={`secondary ${currentLeft ? "is-limited-now" : ""}`} onClick={() => (currentLeft ? onQuota(account.id, null) : setQuotaOpen(true))} title={currentLeft ? "Click to clear" : "Mark this account's quota as empty"}>
                {!currentLeft ? "Quota empty" : isUnknownReset(currentLeft) ? "Empty · clear" : `Empty · ${formatLeft(currentLeft)}`}
              </button>
              <button className="secondary" onClick={() => nextAccount && onSelectAccount(nextAccount)} disabled={!nextAccount} title={nextAccount ? `Switch to ${nextAccount.name}` : "No other account with quota"}>Next account</button>
              <button className="secondary" onClick={() => setPromptsOpen((open) => !open)} aria-pressed={promptsOpen}>Prompts</button>
            </>
          )}
          <div className="mini-navigator">
            <button className="navigator-trigger" onClick={onToggleNavigator} aria-expanded={navigatorOpen}>
              <img src={providerAvatar(account.provider, account.avatarUrl)} alt="" />
              <span>{account.name}</span>
              <span aria-hidden="true"><Icon name="chevron" /></span>
            </button>
            {navigatorOpen && (
              <div className="navigator-menu">
                {accounts.map((candidate) => (
                  <button
                    key={candidate.id}
                    className={candidate.id === account.id ? "selected" : ""}
                    onClick={() => onSelectAccount(candidate)}
                  >
                    <img src={providerAvatar(candidate.provider, candidate.avatarUrl)} alt="" />
                    <span>{candidate.name}</span>
                    {quotaLeft(candidate, now) > 0 && <em className="navigator-limit">{formatLeft(quotaLeft(candidate, now))}</em>}
                  </button>
                ))}
              </div>
            )}
          </div>
          <button className="fullscreen" onClick={onToggleFullView}>
            <Icon name={fullView ? "shrink" : "expand"} /> {fullView ? "Exit Full View" : "Full View"}
          </button>
        </div>
      </div>
      <div className="flow-body">
        <div ref={containerRef} className="webview-host" aria-label={`${providerName} WebView`} />
        {promptsOpen && (
          <div className="prompt-panel">
            <input value={promptQuery} onChange={(event) => setPromptQuery(event.target.value)} placeholder="Search prompts..." />
            <div className="prompt-panel-list">
              {shownPrompts.map((item) => {
                const open = openPromptId === item.id
                return (
                  <div key={item.id} className={`prompt-item ${open ? "is-open" : ""}`}>
                    <button className="prompt-item-body" onClick={() => setOpenPromptId(open ? null : item.id)} aria-expanded={open}>
                      <b>{item.title}</b>
                      {item.category && <small>{item.category}</small>}
                      <span>{item.prompt}</span>
                    </button>
                    <div className="prompt-item-actions">
                      <button onClick={() => setOpenPromptId(open ? null : item.id)}>{open ? "Hide" : "Read all"}</button>
                      <button className="prompt-item-copy" onClick={() => copyPrompt(item)}>{copiedId === item.id ? "Copied ✓" : "Copy"}</button>
                    </div>
                  </div>
                )
              })}
              {shownPrompts.length === 0 && <p>{prompts.length === 0 ? "No prompts yet. Add them in Prompt Library." : "No matching prompts."}</p>}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
