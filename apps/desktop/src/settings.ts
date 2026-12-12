const PROJECT_ROOT_KEY = 'shirone-studio.projectRoot'
const INFO_PANEL_KEY = 'shirone-studio.infoPanel'
const RICH_EDITING_KEY = 'shirone-studio.richEditing'
const AUTOSAVE_KEY = 'shirone-studio.autosave'
const AUTOSAVE_DELAY_KEY = 'shirone-studio.autosaveDelayMs'
const DEFAULT_AUTOSAVE_DELAY = 1200
export const MIN_AUTOSAVE_DELAY = 250
export const MAX_AUTOSAVE_DELAY = 10000
const LUOGU_COOKIE_KEY = 'shirone-studio.luoguCookie'

export function loadProjectRoot(): string {
  return localStorage.getItem(PROJECT_ROOT_KEY) ?? ''
}

export function saveProjectRoot(root: string): void {
  localStorage.setItem(PROJECT_ROOT_KEY, root)
}

/**
 * The frontmatter form is collapsed by default: it is wider than it is useful
 * while writing.
 */
export function loadInfoPanel(): boolean {
  return localStorage.getItem(INFO_PANEL_KEY) === 'true'
}

export function saveInfoPanel(enabled: boolean): void {
  localStorage.setItem(INFO_PANEL_KEY, String(enabled))
}

/**
 * Rich-text ("what you see") editing: Markdown renders in place and the source
 * only shows for the block the cursor is in.
 */
export function loadRichEditing(): boolean {
  return localStorage.getItem(RICH_EDITING_KEY) !== 'false'
}

export function saveRichEditing(enabled: boolean): void {
  localStorage.setItem(RICH_EDITING_KEY, String(enabled))
}

/** Autosave on by default: a blog draft is small and losing it costs more. */
export function loadAutosave(): boolean {
  return localStorage.getItem(AUTOSAVE_KEY) !== 'false'
}

export function saveAutosave(enabled: boolean): void {
  localStorage.setItem(AUTOSAVE_KEY, String(enabled))
}

export function isAutosaveDelay(value: number): boolean {
  return Number.isInteger(value) && value >= MIN_AUTOSAVE_DELAY && value <= MAX_AUTOSAVE_DELAY
}

export function loadAutosaveDelay(): number {
  const value = Number(localStorage.getItem(AUTOSAVE_DELAY_KEY))
  return isAutosaveDelay(value) ? value : DEFAULT_AUTOSAVE_DELAY
}

export function saveAutosaveDelay(value: number): void {
  if (isAutosaveDelay(value)) localStorage.setItem(AUTOSAVE_DELAY_KEY, String(value))
}

/**
 * Luogu login cookie (`__client_id=…; _uid=…`), stored locally so tag names can
 * be scraped. It never leaves the machine except in requests to luogu.com.cn.
 */
export function loadLuoguCookie(): string {
  return localStorage.getItem(LUOGU_COOKIE_KEY) ?? ''
}

export function saveLuoguCookie(value: string): void {
  localStorage.setItem(LUOGU_COOKIE_KEY, value)
}
