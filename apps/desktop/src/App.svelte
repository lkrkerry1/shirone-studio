<script lang="ts">
  import { onMount, tick } from 'svelte'
  import type {
    CollectionEdit,
    DataCollection,
    PageSettings,
    PageSettingsEdit,
    ContestProblem,
    ContentDocument,
    ContentSummary,
    ContentTypeDefinition,
    PlatformAdapter,
    ProjectLayout,
  } from '@shirone-studio/contracts'
  import type { ContentTemplate } from '@shirone-studio/runtime'
  import type { Extension } from '@codemirror/state'
  import { applyAppearance } from '@shirone-studio/plugin-appearance'
  import { clearDraftFlag } from '@shirone-studio/plugin-frontmatter'
  import { convertFileSrc } from '@tauri-apps/api/core'
  import { getCurrentWindow } from '@tauri-apps/api/window'
  import { createApp, detectLayout, previewFontSize as previewSize, type StudioApp } from './boot'
  import { resolveAssetPath } from './assets'
  import { canApplyDocumentRead, confirmSavedHash, reconcileSavedBuffer } from './document-save'
  import { relativeToRoot } from './publication-check'
  import { matchesContent } from './content-search'
  import { appendContestProblems, inspectContestArticle } from './contest-article'
  import { activeOutlineHeading, outlineBodyOffset, readDocumentOutline } from './document-outline'
  import {
    loadAutosave,
    loadAutosaveDelay,
    loadInfoPanel,
    loadLuoguCookie,
    loadProjectRoot,
    loadRichEditing,
    saveAutosave,
    saveAutosaveDelay,
    saveInfoPanel,
    saveProjectRoot,
    saveRichEditing,
  } from './settings'
  import { documentDirectory, pastedImageName, readFileBase64 } from './paste-image'
  import CodeEditor from './CodeEditor.svelte'
  import DocumentOutline from './DocumentOutline.svelte'
  import DataCollectionEditor from './DataCollectionEditor.svelte'
  import PageSettingsEditor from './PageSettingsEditor.svelte'
  import ContentInfoPanel from './ContentInfoPanel.svelte'
  import NewContentDialog from './NewContentDialog.svelte'
  import PreviewPane from './PreviewPane.svelte'
  import GitDialog from './GitDialog.svelte'
  import PublicationDialog from './PublicationDialog.svelte'
  import SettingsDialog from './SettingsDialog.svelte'

  let projectRoot = $state(loadProjectRoot())
  let context = $state<StudioApp['context'] | null>(null)
  let plugins = $state<StudioApp['plugins'] | null>(null)
  let layout = $state<ProjectLayout | null>(null)
  let types = $state<ContentTypeDefinition[]>([])
  let editorExtensions = $state<Extension[]>([])
  let summaries = $state<Record<string, ContentSummary[]>>({})
  let searchOpen = $state(false)
  let searchQuery = $state('')
  let draftsOnly = $state(false)
  let searchIndex = $state(0)
  let searchInput = $state<HTMLInputElement>()
  let templates = $state<ContentTemplate[]>([])
  let platforms = $state<PlatformAdapter[]>([])
  let showNew = $state(false)
  let appendPath = $state('')
  let showGit = $state(false)
  let gitDiffPath = $state<string>()
  let publicationPath = $state('')
  let showSettings = $state(false)
  let current = $state<ContentDocument | null>(null)
  let body = $state('')
  let dirty = $state(false)
  let loading = $state(true)
  let error = $state('')
  let saveState = $state('')
  let showInfo = $state(loadInfoPanel())
  let rightTab = $state<'info' | 'preview' | 'outline'>('info')
  let editor = $state<ReturnType<typeof CodeEditor>>()
  let editorCursor = $state(0)
  let richEditing = $state(loadRichEditing())
  let originalBody = $state('')
  let frontmatterDirty = $state(false)
  /** Raw frontmatter block (`---\n…\n---`) as read from disk. */
  let rawFrontmatter = $state('')
  let originalRaw = $state('')
  /** Whole-file text used by source mode; kept separate so typing never fights the split. */
  let sourceText = $state('')

  function composeSource(raw: string, text: string): string {
    return raw ? `${raw}\n${text}` : text
  }
  let updatedAuto = $state(true)
  let autosave = $state(loadAutosave())
  let saving = $state(false)
  let conflict = $state(false)
  let savedMtime = $state(0)
  let openVersion = 0
  let closing = $state(false)
  /** Set when a close attempt could not save; the next close discards instead. */
  let discardOnClose = false
  let deleteTarget = $state<{ type: ContentTypeDefinition; item: ContentSummary } | null>(null)
  let contextMenu = $state<{
    x: number
    y: number
    type: ContentTypeDefinition
    item: ContentSummary
  } | null>(null)
  let deleting = $state(false)
  let deleteError = $state('')

  const groups = $derived([...new Set(types.map((type) => type.group))])
  const displayedSummaries = $derived(
    searchOpen
      ? Object.fromEntries(Object.entries(summaries).map(([id, items]) => [
          id, items.filter((item) => matchesContent(item, searchQuery, draftsOnly)),
        ]))
      : summaries,
  )
  const searchResults = $derived(groups.flatMap((group) =>
    types.filter((type) => type.group === group)
      .flatMap((type) => (displayedSummaries[type.id] ?? []).map((item) => ({ type, item }))),
  ))
  const searchSelection = $derived(searchOpen ? searchResults[searchIndex]?.item : undefined)
  const currentType = $derived(
    current ? types.find((candidate) => candidate.id === current?.type) : undefined,
  )
  const collection = $derived(currentType?.collection ? current?.data as DataCollection | undefined : undefined)
  const pageSettings = $derived(currentType?.pageSettings ? current?.data as PageSettings | undefined : undefined)
  const supportsOutline = $derived(currentType?.kind === 'markdown-frontmatter' || currentType?.kind === 'markdown-plain')
  const activeRightTab = $derived(rightTab === 'outline' && !supportsOutline ? 'info' : rightTab)
  const outlineHeadings = $derived(showInfo && activeRightTab === 'outline' ? readDocumentOutline(body) : [])
  const bodyOffset = $derived(outlineBodyOffset(rawFrontmatter, richEditing))
  const activeOutline = $derived(activeOutlineHeading(outlineHeadings, editorCursor - bodyOffset))
  const lintCategory = $derived(
    typeof current?.frontmatter?.category === 'string' ? current.frontmatter.category : '',
  )
  const contestUrl = $derived(appendPath && current?.path === appendPath
    ? inspectContestArticle(body, current.id).url
    : '')
  const canAppendContest = $derived(current?.type === 'posts' &&
    (lintCategory === '题解' || /^(cf-\d+|lg-\d+|at-(?:abc|arc|agc|ahc)-?\d+)$/.test(current.id)) &&
    platforms.some((adapter) => adapter.supportsContest) &&
    templates.some((template) => template.contest))
  let settingsVersion = $state(0)
  let autosaveDelay = $state(loadAutosaveDelay())
  const editorLineWrapping = $derived.by(() => {
    void settingsVersion
    return context?.settings.read('appearance', 'editorLineWrapping') !== false
  })
  const editorTabSize = $derived.by(() => {
    void settingsVersion
    const value = context?.settings.read('appearance', 'editorTabSize')
    return value === '2' || value === '8' ? Number(value) : 4
  })
  const lintEnabled = $derived.by(() => {
    // Recompute when the settings dialog writes a value.
    void settingsVersion
    return context ? context.settings.read('lint', 'enabled') !== false : false
  })
  const lintDiagnostics = $derived.by(() => {
    void settingsVersion
    return lintEnabled && context && current
      ? context.lint.check(body, current.type, { category: lintCategory })
      : []
  })
  const fixableLint = $derived(lintDiagnostics.filter((item) => item.fix !== undefined))

  const previewFontSize = $derived.by(() => {
    void settingsVersion
    const value = context?.settings.read('preview', 'fontSize')
    return typeof value === 'number' && Number.isInteger(value) && value >= previewSize.min && value <= previewSize.max
      ? value
      : previewSize.default
  })
  const previewHighlightCode = $derived.by(() => {
    void settingsVersion
    return context?.settings.read('preview', 'highlightCode') !== false
  })

  const previewHtml = $derived.by(() => {
    if (!context || !current || !currentType?.supports.preview) return ''
    try {
      return context.preview.render(body, { highlightCode: previewHighlightCode })
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      return `<p>预览失败：${message}</p>`
    }
  })

  onMount(() => {
    void boot()
    // Coming back to the window is the moment to notice edits made elsewhere.
    window.addEventListener('focus', () => void checkExternalChange())
    let unlisten: (() => void) | undefined
    void getCurrentWindow()
      .onCloseRequested(async (event) => {
        if (saving) {
          event.preventDefault()
          return
        }
        // Nothing to lose: let the window close normally.
        if (!dirty) return
        event.preventDefault()
        // A second attempt (or a stuck save) must never trap the user.
        if (closing || discardOnClose) {
          await getCurrentWindow().destroy()
          return
        }
        closing = true
        try {
          await save({ silent: true })
        } finally {
          closing = false
        }
        if (!dirty) {
          discardOnClose = false
          await getCurrentWindow().destroy()
        } else {
          discardOnClose = true
          error = '内容未能保存。再次点击关闭将丢弃未保存的改动。'
        }
      })
      .then((stop) => {
        unlisten = stop
      })
    return () => unlisten?.()
  })

  async function boot() {
    loading = true
    error = ''
    try {
      const app = await createApp()
      context = app.context
      plugins = app.plugins
      // The plugins that composed this context own the look; apply whatever
      // they registered before the first window gets painted with content.
      applyAppearance(app.context.appearance.list())
      editorExtensions = app.context.appearance.editorExtensions() as Extension[]
      const legacyCookie = loadLuoguCookie()
      if (legacyCookie && !app.context.settings.read('platforms', 'luoguCookie')) {
        app.context.settings.write('platforms', 'luoguCookie', legacyCookie)
      }
      applySettings()
      layout = null
      summaries = {}
      const root = projectRoot.trim()
      if (!root) return
      layout = await detectLayout(app.context, root)
      types = app.context.contentTypes.list()
      templates = app.context.templates.list()
      platforms = app.context.platforms.list()
      await refresh()
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause)
    } finally {
      loading = false
    }
  }

  async function refresh() {
    if (!context) return
    const next: Record<string, ContentSummary[]> = {}
    const failures: string[] = []
    for (const type of types) {
      try {
        next[type.id] = await type.list(context)
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : String(cause)
        failures.push(`${type.label}：${message}`)
        console.error(`[shirone] 无法列出 ${type.id}`, cause)
        next[type.id] = []
      }
    }
    summaries = next
    // Every type failing means the project layout is unusable. Say so instead
    // of showing four empty groups and leaving the user guessing.
    if (types.length > 0 && failures.length === types.length) {
      error = `无法读取项目内容：${failures[0]}`
    }
  }

  async function open(
    type: ContentTypeDefinition,
    item: ContentSummary,
    options: { discard?: boolean } = {},
  ) {
    if (!context) return false
    if (saving || deleting) {
      error = '正在保存，请稍候再切换文档。'
      return false
    }
    // Switching documents must not silently drop an unsaved buffer. Try to save
    // it first; if that fails (a conflict), refuse to switch.
    if (dirty && current && !options.discard) {
      await save({ silent: true })
      if (dirty) {
        error = conflict
          ? '当前文档有未保存的改动（文件已在外部修改），请先处理冲突。'
          : '当前文档未能保存，请先处理上方错误。'
        return false
      }
    }
    const version = ++openVersion
    const activeContext = context
    const activeLayout = layout
    const previous = { body, raw: rawFrontmatter, frontmatter: current?.frontmatter }
    try {
      const doc = await type.read(activeContext, item.id)
      let mtime = 0
      if (activeLayout) {
        // A failed stat should not prevent opening the document.
        try {
          mtime = (await activeContext.host.stat(activeLayout.root, doc.path)).mtimeMs
        } catch {}
      }
      if (!canApplyDocumentRead(version, openVersion, saving || deleting) || context !== activeContext) return false
      if (body !== previous.body || rawFrontmatter !== previous.raw ||
        current?.frontmatter !== previous.frontmatter) {
        error = '读取期间当前文档有新改动，请再次切换。'
        return false
      }
      current = doc
      body = doc.body ?? ''
      originalBody = body
      rawFrontmatter = doc.rawFrontmatter ?? ''
      originalRaw = rawFrontmatter
      sourceText = composeSource(rawFrontmatter, body)
      dirty = false
      frontmatterDirty = false
      updatedAuto = true
      saveState = ''
      error = ''
      conflict = false
      discardOnClose = false
      savedMtime = mtime
      return true
    } catch (cause) {
      if (version === openVersion) error = cause instanceof Error ? cause.message : String(cause)
      return false
    }
  }

  function dateString(value: unknown): string {
    if (value instanceof Date) return value.toISOString().slice(0, 10)
    return typeof value === 'string' ? value.slice(0, 10) : ''
  }

  function today(): string {
    const now = new Date()
    const pad = (value: number) => String(value).padStart(2, '0')
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
  }

  function updateFrontmatter(next: Record<string, unknown>) {
    if (!current) return
    if (next.updated !== current.frontmatter?.updated) updatedAuto = false
    current = { ...current, frontmatter: next }
    frontmatterDirty = true
    dirty = true
  }

  async function editCollection(edit: CollectionEdit) {
    if (!current || !currentType?.collection || saving) throw new Error('页面正在保存，请稍候。')
    const document = current
    const next = await currentType.collection.edit(document, edit)
    if (current !== document || saving) throw new Error('当前页面已变更，请重试。')
    current = next
    body = next.body ?? ''
    dirty = body !== originalBody
  }

  async function editSettings(edit: PageSettingsEdit) {
    if (!current || !context || !currentType?.pageSettings || saving) throw new Error('页面正在保存，请稍候。')
    const document = current
    const next = await currentType.pageSettings.edit(context, document, edit)
    if (current !== document || saving) throw new Error('当前页面已变更，请重试。')
    current = next
    body = next.body ?? ''
    dirty = body !== originalBody
  }

  /**
   * Apply every quick fix the linter offers, last position first so earlier
   * offsets stay valid, and skip fixes that overlap one already applied.
   */
  function fixAllLint() {
    const fixes = fixableLint
      .map((item) => item.fix!)
      .sort((a, b) => b.from - a.from || b.to - a.to)
    if (fixes.length === 0) return

    const applied: Array<{ from: number; to: number }> = []
    let next = body
    for (const fix of fixes) {
      const overlaps = applied.some(
        (range) => fix.from < range.to && fix.to > range.from,
      )
      if (overlaps) continue
      next = `${next.slice(0, fix.from)}${fix.insert}${next.slice(fix.to)}`
      applied.push({ from: fix.from, to: fix.to })
    }

    if (next !== body) {
      updateFromEditor(richEditing ? next : composeSource(rawFrontmatter, next))
    }
  }

  async function save(options: { silent?: boolean; force?: boolean; publish?: boolean } = {}) {
    if (!context || !current || saving || deleting) return
    const type = types.find((candidate) => candidate.id === current?.type)
    if (!type) return
    const document = current
    const snapshot = { body, raw: rawFrontmatter, frontmatter: current.frontmatter, frontmatterDirty }
    openVersion++
    saving = true
    try {
      let frontmatter = snapshot.frontmatter ?? {}
      let serializeFrontmatter = snapshot.frontmatterDirty
      let publicationRaw: string | undefined
      if (options.publish) {
        if (document.type !== 'posts' || frontmatter.draft !== true || conflict) return false
        frontmatter = { ...frontmatter, draft: false }
        if (!snapshot.frontmatterDirty) publicationRaw = clearDraftFlag(snapshot.raw)
        serializeFrontmatter = !publicationRaw
      }
      const bodyChanged = snapshot.body !== originalBody
      // A raw edit in source mode is authoritative: never rewrite frontmatter.
      const rawChanged = !options.publish && snapshot.raw !== originalRaw
      if (
        !rawChanged && !options.publish &&
        document.type === 'posts' &&
        bodyChanged &&
        updatedAuto &&
        frontmatter.draft !== true
      ) {
        const published = dateString(frontmatter.published)
        if (published === '' || published <= today()) {
          const nextUpdated = today()
          if (dateString(frontmatter.updated) !== nextUpdated) {
            frontmatter = { ...frontmatter, updated: nextUpdated }
            serializeFrontmatter = true
          }
        }
      }
      const result = await type.save(context, {
        ...document,
        body: snapshot.body,
        frontmatter,
        frontmatterDirty: rawChanged ? false : serializeFrontmatter,
        rawFrontmatter: publicationRaw ?? (rawChanged ? snapshot.raw : document.rawFrontmatter),
        force: options.force ?? false,
      })
      // Read the file back: it is the only source of truth for the raw block.
      const fresh = await type.read(context, document.id)
      confirmSavedHash(result.hash, fresh.hash)
      originalBody = fresh.body ?? ''
      originalRaw = fresh.rawFrontmatter ?? ''
      const next = reconcileSavedBuffer(
        snapshot,
        { body, raw: rawFrontmatter, frontmatter: current.frontmatter, frontmatterDirty },
        { body: originalBody, raw: originalRaw, frontmatter: fresh.frontmatter },
      )
      current = { ...fresh, frontmatter: next.frontmatter }
      body = next.body
      rawFrontmatter = next.raw
      sourceText = composeSource(rawFrontmatter, body)
      dirty = next.dirty
      frontmatterDirty = next.frontmatterDirty
      conflict = false
      discardOnClose = false
      saveState = options.silent ? '已自动保存' : '已保存'
      if (!options.silent) await refresh()
      try {
        if (layout) {
          const stat = await context.host.stat(layout.root, document.path)
          savedMtime = stat.mtimeMs
        }
      } catch {
        savedMtime = 0
      }
      return true
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      if (message.includes('CONFLICT')) {
        // Another program wrote this file: keep the buffer and ask the user.
        conflict = true
        saveState = ''
      } else {
        error = message
      }
    } finally {
      saving = false
    }
  }

  /** Reflect stored plugin settings in the running UI (editor font size …). */
  function applySettings() {
    if (!context) return
    const size = Number(context.settings.read('appearance', 'editorFontSize'))
    if (Number.isFinite(size) && size > 6) {
      document.documentElement.style.setProperty('--editor-font-size', `${size}px`)
    } else {
      document.documentElement.style.removeProperty('--editor-font-size')
    }
  }

  function toggleAutosave() {
    autosave = !autosave
    saveAutosave(autosave)
  }

  function reloadFromDisk() {
    if (!currentType || !current) return
    void open(currentType, current.meta, { discard: true })
  }

  function requestDelete(type: ContentTypeDefinition, item: ContentSummary) {
    contextMenu = null
    deleteError = ''
    deleteTarget = { type, item }
  }

  async function confirmDelete() {
    if (!deleteTarget || !context || !layout || saving) return
    const { type, item } = deleteTarget
    if (!type.remove) {
      deleteError = '该内容类型不支持在应用内删除。'
      return
    }
    deleting = true
    openVersion++
    deleteError = ''
    try {
      await type.remove(context, item.id)
      if (current?.type === type.id && current.id === item.id) {
        current = null
        body = ''
        originalBody = ''
        dirty = false
        saveState = ''
      }
      deleteTarget = null
      await refresh()
    } catch (cause) {
      deleteError = cause instanceof Error ? cause.message : String(cause)
    } finally {
      deleting = false
    }
  }

  async function checkExternalChange(): Promise<void> {
    if (!context || !current || !currentType || !layout || saving || closing || deleting) return
    const document = current
    const activeContext = context
    const activeLayout = layout
    try {
      const stat = await activeContext.host.stat(activeLayout.root, document.path)
      const changed = document.hash && stat.exists
        ? (await activeContext.host.readText(activeLayout.root, document.path)).hash !== document.hash
        : !stat.exists || (savedMtime !== 0 && stat.mtimeMs !== savedMtime)
      if (!changed || current !== document || context !== activeContext || saving || closing || deleting) return
      if (dirty || !stat.exists) {
        conflict = true
        return
      }
      if (await open(currentType, document.meta)) saveState = '已重新载入外部改动'
    } catch {
      // Detection is best effort; a failed stat must not disturb the editor.
    }
  }

  async function insertImageFile(file: File): Promise<string | null> {
    if (!context || !current || !layout) return null
    const name = pastedImageName(file)
    const base64 = await readFileBase64(file)
    // Moments are flat files whose images live in the site's public folder, so
    // the Markdown must use the absolute /images/... URL.
    if (current.type === 'moments') {
      const publicRelative = relativeToRoot(layout.root, layout.publicRoot)
      if (publicRelative) {
        const directory = `${publicRelative}/images/moments/${current.id}`
        await context.host.writeAsset(layout.root, `${directory}/${name}`, base64)
        saveState = '图片已插入'
        return `![](${`/images/moments/${current.id}/${name}`})`
      }
    }
    const docRelative = `img/${name}`
    const directory = documentDirectory(current.path)
    const rootRelative = directory ? `${directory}/${docRelative}` : docRelative
    await context.host.writeAsset(layout.root, rootRelative, base64)
    saveState = '图片已插入'
    return `![](${docRelative})`
  }

  function imageError(cause: unknown) {
    error = cause instanceof Error ? cause.message : String(cause)
  }

  // Debounced autosave: reset the timer on every keystroke and stay out of the
  // way while another save or a conflict is pending.
  $effect(() => {
    void body
    void rawFrontmatter
    void frontmatterDirty
    if (!autosave || !dirty || saving || conflict || !current) return
    const timer = setTimeout(() => void save({ silent: true }), autosaveDelay)
    return () => clearTimeout(timer)
  })

  // The preview pipeline is heavy and the rich editor rebuilds decorations on
  // every keystroke; cache rendered tables by their source.
  const tableCache = new Map<string, string>()

  function renderTableSnippet(markdown: string): string {
    if (!context) return ''
    const cached = tableCache.get(markdown)
    if (cached !== undefined) return cached
    let html: string
    try {
      html = context.preview.render(markdown)
    } catch {
      // Keep the source visible rather than showing an empty block.
      const escaped = markdown.replace(/[&<>]/g, (char) => `&#${char.charCodeAt(0)};`)
      html = `<pre>${escaped}</pre>`
    }
    if (tableCache.size >= 40) {
      const oldest = tableCache.keys().next().value
      if (oldest !== undefined) tableCache.delete(oldest)
    }
    tableCache.set(markdown, html)
    return html
  }

  function resolvePreviewAsset(src: string): string {
    if (!layout || !current) return src
    const path = resolveAssetPath({
      src,
      layoutRoot: layout.root,
      contentPath: current.path,
      publicRoot: layout.publicRoot,
    })
    if (!path) return src
    try {
      return convertFileSrc(path)
    } catch {
      return src
    }
  }

  function handleKey(event: KeyboardEvent) {
    if ((event.ctrlKey || event.metaKey) && ['p', 's'].includes(event.key.toLowerCase()) &&
      event.composedPath().some((target) => target instanceof HTMLDialogElement)) {
      event.preventDefault()
      return
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'p' &&
      !showNew && !appendPath && !showGit && !publicationPath && !showSettings && !deleteTarget) {
      event.preventDefault()
      if (layout && !loading) void showSearch()
      return
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault()
      void save()
    }
  }

  function appendProblems(problems: ContestProblem[], platform: string) {
    if (!appendPath || current?.path !== appendPath) throw new Error('当前文章已切换。')
    const next = appendContestProblems(body, problems, platform, context)
    if (next !== body) updateFromEditor(richEditing ? next : composeSource(rawFrontmatter, next))
    appendPath = ''
  }

  async function showSearch() {
    searchOpen = true
    await tick()
    searchInput?.focus()
    searchInput?.select()
  }

  function closeSearch() {
    searchOpen = false
    searchQuery = ''
    draftsOnly = false
    searchIndex = 0
  }

  async function openFromSidebar(type: ContentTypeDefinition, item: ContentSummary) {
    if (await open(type, item)) {
      if (searchOpen) closeSearch()
      await tick()
      document.querySelector<HTMLElement>('.cm-content')?.focus()
    }
  }

  function handleSearchKey(event: KeyboardEvent) {
    if (event.isComposing) return
    if (event.key === 'Escape') {
      event.preventDefault()
      closeSearch()
      return
    }
    if (!searchResults.length) return
    if (event.key === 'Enter') {
      event.preventDefault()
      const result = searchResults[Math.min(searchIndex, searchResults.length - 1)]!
      void openFromSidebar(result.type, result.item)
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const offset = event.key === 'ArrowDown' ? 1 : -1
      searchIndex = (searchIndex + offset + searchResults.length) % searchResults.length
      void tick().then(() => document.getElementById('content-search-selection')?.scrollIntoView({ block: 'nearest' }))
    }
  }

  function toggleRichEditing() {
    richEditing = !richEditing
    if (!richEditing) sourceText = composeSource(rawFrontmatter, body)
    saveRichEditing(richEditing)
  }

  /**
   * One change handler for both modes: rich mode edits the body, source mode
   * edits the whole file and splits it back into frontmatter and body.
   */
  function updateFromEditor(next: string) {
    if (richEditing || !context) {
      body = next
      dirty = frontmatterDirty || next !== originalBody || rawFrontmatter !== originalRaw
      return
    }
    sourceText = next
    const split = context.frontmatter.split(next)
    if (current && split.raw !== rawFrontmatter) {
      current = { ...current, frontmatter: split.data }
      frontmatterDirty = false
    }
    rawFrontmatter = split.raw
    body = split.body
    dirty = frontmatterDirty || body !== originalBody || rawFrontmatter !== originalRaw
  }

  function toggleInfoPanel() {
    showInfo = !showInfo
    saveInfoPanel(showInfo)
  }

  async function reloadRoot() {
    if (saving || deleting) return
    if (dirty) {
      await save({ silent: true })
      if (dirty) return
    }
    saveProjectRoot(projectRoot.trim())
    openVersion++
    current = null
    body = ''
    rawFrontmatter = ''
    originalRaw = ''
    sourceText = ''
    dirty = false
    conflict = false
    discardOnClose = false
    savedMtime = 0
    void boot()
  }
</script>

<svelte:window onkeydown={handleKey} onclick={() => (contextMenu = null)} />

<div class="app">
  <header class="topbar">
    <div class="brand">Shirone Studio</div>
    <div class="workspace">
      <input
        class="root-input"
        bind:value={projectRoot}
        aria-label="项目根目录"
        spellcheck="false"
      />
      <button class="secondary" onclick={reloadRoot}>重新加载</button>
    </div>
    <div class="actions">
      <button class="secondary" disabled={!layout || loading} onclick={() => (showNew = true)}>新建</button>
      <button
        class="secondary"
        disabled={!layout || !context}
        onclick={() => (showGit = true)}
      >
        Git
      </button>
      <button class="secondary" disabled={!context} onclick={() => (showSettings = true)}>设置</button>
      <button class="primary" disabled={!current || !dirty} onclick={() => void save()}>保存</button>
    </div>
  </header>

  <div class="body">
    <aside class="sidebar">
      {#if searchOpen}
        <div class="sidebar-search">
          <input
            bind:this={searchInput}
            bind:value={searchQuery}
            oninput={() => (searchIndex = 0)}
            onkeydown={handleSearchKey}
            aria-label="查找标题、题号或标签"
            placeholder="标题、题号或标签"
            spellcheck="false"
          />
          <div class="search-actions">
            <button class="secondary compact" aria-pressed={draftsOnly} class:active={draftsOnly}
              onclick={() => { draftsOnly = !draftsOnly; searchIndex = 0; searchInput?.focus() }}>只看草稿</button>
            <button class="secondary compact" onclick={closeSearch}>关闭</button>
          </div>
        </div>
      {:else}
        <button class="secondary sidebar-find" disabled={loading || !layout} onclick={showSearch}
          title="Ctrl+P" aria-keyshortcuts="Control+P">查找内容</button>
      {/if}
      {#if loading}
        <div class="loading">加载中…</div>
      {:else if searchOpen && searchResults.length === 0}
        <p class="loading">没有匹配的内容</p>
      {:else}
        {#each groups as group}
          {@const groupTypes = types.filter(
            (type) => type.group === group && (displayedSummaries[type.id]?.length ?? 0) > 0,
          )}
          {#if groupTypes.length > 0}
            <section class="group">
              <h2>{group}</h2>
              {#each groupTypes as type}
                <div class="type">
                  <div class="type-label">{type.label}</div>
                  {#each displayedSummaries[type.id] ?? [] as item}
                    <button
                      class:active={current?.type === type.id && current?.id === item.id}
                      class:search-selection={searchSelection === item}
                      id={searchSelection === item ? 'content-search-selection' : undefined}
                      class="item"
                      onclick={() => void openFromSidebar(type, item)}
                      oncontextmenu={(event) => {
                        if (!type.remove) return
                        event.preventDefault()
                        contextMenu = {
                          x: event.clientX,
                          y: event.clientY,
                          type,
                          item,
                        }
                      }}
                    >
                      <span class="item-title">{item.title}</span>
                      {#if item.date}<span class="item-date">{item.date.slice(0, 10)}</span>{/if}
                    </button>
                  {/each}
                </div>
              {/each}
            </section>
          {/if}
        {/each}
      {/if}
    </aside>

    <main class="main">
      {#if error}
        <div class="error">{error}</div>
      {/if}
      {#if conflict}
        <div class="conflict">
          <span>文件已在外部被修改，当前内容尚未保存。</span>
          <button class="compact" onclick={reloadFromDisk}>重新加载</button>
          <button class="compact primary" onclick={() => void save({ force: true })}>覆盖保存</button>
        </div>
      {/if}
      {#if !layout && !loading && !error}
        <p class="loading">请在「设置 → 通用」填写博客项目根目录，再点击「重新加载」。</p>
      {/if}
      {#if current}
        <div class="docbar">
          <div class="docmeta">
            <div class="doctitle">{current.title}</div>
            <div class="docpath">{current.path}</div>
          </div>
          <div class="docstatus">
            {dirty ? '未保存' : saveState || '已同步'}
            {#if current.type === 'posts'}
              <button class="secondary compact" onclick={() => (publicationPath = current?.path ?? '')}>
                发布检查
              </button>
            {/if}
            {#if canAppendContest}
              <button class="secondary compact" onclick={() => (appendPath = current?.path ?? '')}>
                追加比赛题目
              </button>
            {/if}
            {#if !collection && !pageSettings}
            <button
              class="secondary compact"
              class:active={richEditing}
              onclick={toggleRichEditing}
            >
              {richEditing ? '切到源码' : '切到富文本'}
            </button>
            <button
              class="secondary compact"
              class:active={showInfo}
              onclick={toggleInfoPanel}
            >
              {showInfo ? '收起属性' : '属性'}
            </button>
            {/if}
            {#if currentType?.remove}
            <button
              class="secondary compact danger"
              onclick={() => {
                if (current && currentType) requestDelete(currentType, current.meta)
              }}
            >
              删除
            </button>
            {/if}
          </div>
        </div>
        {#if pageSettings}
          {#key current.path}
            <PageSettingsEditor settings={pageSettings} onapply={editSettings} />
          {/key}
        {:else if collection}
          {#key current.path}
            <DataCollectionEditor {collection} onedit={editCollection} />
          {/key}
        {:else}
        <div class="docbody" class:with-info={showInfo && !!currentType}>
          <div class="editor-column">
            <div class="editor">
              <CodeEditor
                lineWrapping={editorLineWrapping}
                tabSize={editorTabSize}
                lintVersion={settingsVersion}
                bind:this={editor}
                value={richEditing ? body : sourceText}
                docId={current.path}
                onChange={updateFromEditor}
                onCursorChange={(position) => (editorCursor = position)}
                lintSource={lintEnabled
                  ? (text) =>
                      context?.lint.check(text, current?.type ?? 'posts', { category: lintCategory }) ??
                      []
                  : undefined}
                extensions={editorExtensions}
                rich={richEditing}
                resolveAsset={resolvePreviewAsset}
                renderTable={renderTableSnippet}
                onImageFile={insertImageFile}
                onImageError={imageError}
              />
            </div>
          </div>
          {#if showInfo && currentType}
            <aside class="info-column">
              <div class="right-tabs">
                <button
                  class:active={activeRightTab === 'info'}
                  aria-pressed={activeRightTab === 'info'}
                  onclick={() => (rightTab = 'info')}>内容信息</button
                >
                <button
                  class:active={activeRightTab === 'preview'}
                  aria-pressed={activeRightTab === 'preview'}
                  disabled={!currentType.supports.preview}
                  onclick={() => (rightTab = 'preview')}>预览</button
                >
                {#if supportsOutline}
                  <button
                    class:active={activeRightTab === 'outline'}
                    aria-pressed={activeRightTab === 'outline'}
                    onclick={() => (rightTab = 'outline')}
                  >目录</button>
                {/if}
              </div>
              {#if activeRightTab === 'info'}
                <div class="info-head">
                  <strong>{currentType.label}</strong>
                  {#if currentType.fields?.some((field) => field.key === 'updated')}
                    <label class="auto-toggle">
                      <input type="checkbox" bind:checked={updatedAuto} />
                      自动修改于
                    </label>
                  {/if}
                </div>
                <ContentInfoPanel
                  fields={currentType.fields ?? []}
                  value={current.frontmatter ?? {}}
                  onChange={updateFrontmatter}
                  {context}
                />
              {:else if activeRightTab === 'outline'}
                <DocumentOutline
                  headings={outlineHeadings}
                  active={activeOutline}
                  onjump={(position) => editor?.jumpTo(bodyOffset + position)}
                />
              {:else}
                <PreviewPane html={previewHtml} resolveAsset={resolvePreviewAsset} fontSize={previewFontSize} />
              {/if}
            </aside>
          {/if}
        </div>
        {/if}
      {/if}
    </main>
  </div>

  <footer class="statusbar">
    {#if lintDiagnostics.length > 0}
      <span>{lintDiagnostics.length} 条排版提示</span>
      {#if fixableLint.length > 0}
        <button class="compact" title="应用所有可自动修复的排版问题" onclick={fixAllLint}>
          一键修复
        </button>
      {/if}
    {/if}
    <button
      class="compact autosave"
      class:active={autosave}
      title="停止输入后自动保存"
      onclick={toggleAutosave}>自动保存</button
    >
  </footer>

  {#if showSettings && context && plugins}
    <SettingsDialog
      {context}
      {plugins}
      {projectRoot}
      {autosave}
      {autosaveDelay}
      onprojectroot={(value) => (projectRoot = value)}
      onautosave={(value) => {
        autosave = value
        saveAutosave(value)
      }}
      onreload={reloadRoot}
      onautosavedelay={(value) => {
        autosaveDelay = value
        saveAutosaveDelay(value)
      }}
      onsaved={() => {
        settingsVersion += 1
        applySettings()
      }}
      onclose={() => (showSettings = false)}
    />
  {/if}

  {#if showGit && context && layout}
    <GitDialog {context} root={layout.root} initialDiffPath={gitDiffPath}
      onclose={() => { showGit = false; gitDiffPath = undefined }} />
  {/if}
  {#if current && publicationPath === current.path && context && layout}
    <PublicationDialog
      host={context.host} {layout} path={current.path} title={current.title}
      {body} frontmatter={current.frontmatter} {dirty} {saving} {conflict}
      lintCount={lintDiagnostics.length}
      onpublish={async () => (await save({ publish: true })) === true}
      ongit={(path) => { publicationPath = ''; gitDiffPath = path; showGit = true }}
      onclose={() => (publicationPath = '')}
    />
  {/if}

  {#if (showNew || appendPath) && context}
    <NewContentDialog
      {context}
      {types}
      {templates}
      {platforms}
      detectPlatform={(input) => context?.platforms.detect(input)?.id ?? null}
      appendTo={appendPath ? { body, contestUrl } : undefined}
      onappend={appendProblems}
      onclose={() => { showNew = false; appendPath = '' }}
      oncreated={async (type, id) => {
        showNew = false
        await refresh()
        const summary = (summaries[type.id] ?? []).find((item) => item.id === id)
        if (summary) await open(type, summary)
      }}
    />
  {/if}

  {#if contextMenu}
    <div class="context-menu" style="left: {contextMenu.x}px; top: {contextMenu.y}px" role="menu">
      <button
        class="danger"
        role="menuitem"
        onclick={() => {
          if (contextMenu) requestDelete(contextMenu.type, contextMenu.item)
        }}
      >
        删除
      </button>
    </div>
  {/if}

  {#if deleteTarget}
    <div
      class="overlay"
      role="presentation"
      onclick={(event) => {
        if (event.target === event.currentTarget && !deleting) deleteTarget = null
      }}
    >
      <div class="dialog" role="dialog" aria-modal="true" aria-label="删除内容">
        <h2>删除「{deleteTarget.item.title}」？</h2>
        <p>文件会从磁盘删除，无法撤销。</p>
        {#if deleteError}<p class="delete-error">{deleteError}</p>{/if}
        <div class="buttons">
          <button disabled={deleting} onclick={() => (deleteTarget = null)}>取消</button>
          <button class="danger" disabled={deleting} onclick={() => void confirmDelete()}>
            {deleting ? '删除中…' : '删除'}
          </button>
        </div>
      </div>
    </div>
  {/if}
</div>

<style>
  .app {
    display: flex;
    flex-direction: column;
    height: 100vh;
    background: var(--surface);
  }

  .topbar {
    display: grid;
    grid-template-columns: auto minmax(280px, 1fr) auto;
    align-items: center;
    gap: 16px;
    padding: 10px 16px;
    border-bottom: 1px solid var(--border);
    background: var(--surface-2);
  }

  .brand {
    font-weight: 800;
    letter-spacing: 0.02em;
  }

  .workspace {
    display: flex;
    gap: 8px;
    min-width: 0;
  }

  .root-input {
    flex: 1;
    min-width: 0;
    padding: 7px 10px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--surface);
    color: var(--text);
    font: inherit;
    font-size: 12px;
  }

  .actions {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  button {
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 7px 12px;
    font: inherit;
    font-size: 12px;
    cursor: pointer;
    background: var(--surface);
    color: var(--text);
  }

  button:disabled {
    cursor: default;
    opacity: 0.45;
  }

  button.primary {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--on-accent, white);
  }

  .body {
    display: grid;
    grid-template-columns: 280px minmax(0, 1fr);
    min-height: 0;
    flex: 1;
  }

  .sidebar {
    border-right: 1px solid var(--border);
    overflow: auto;
    padding: 12px;
    background: var(--surface-2);
  }

  .sidebar-find {
    width: 100%;
  }

  .sidebar-search {
    display: grid;
    gap: 6px;
  }

  .sidebar-search input {
    width: 100%;
    min-width: 0;
    padding: 7px 9px;
    background: var(--surface);
    color: var(--text);
    border: 1px solid var(--border);
    border-radius: 8px;
    font: inherit;
  }

  .search-actions {
    display: flex;
    justify-content: space-between;
    gap: 6px;
  }

  .item.search-selection {
    border-color: var(--accent);
    background: var(--surface);
  }

  .group h2 {
    margin: 14px 6px 6px;
    font-size: 11px;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--muted);
  }

  .type-label {
    padding: 4px 8px;
    font-size: 12px;
    color: var(--muted);
  }

  .item {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    width: 100%;
    margin: 2px 0;
    padding: 7px 9px;
    border: 1px solid transparent;
    border-radius: 8px;
    background: transparent;
    text-align: left;
  }

  .item:hover {
    background: var(--surface);
  }

  .item.active {
    background: color-mix(in srgb, var(--accent) 12%, transparent);
    border-color: color-mix(in srgb, var(--accent) 35%, var(--border));
  }

  .item-title {
    font-size: 13px;
    font-weight: 600;
  }

  .item-date {
    font-size: 11px;
    color: var(--muted);
  }

  .main {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
  }

  .docbar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    padding: 10px 20px;
    border-bottom: 1px solid var(--border);
  }

  .doctitle {
    font-size: 14px;
    font-weight: 700;
  }

  .docpath {
    margin-top: 2px;
    font-size: 11px;
    color: var(--muted);
  }

  .docstatus {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 11px;
    color: var(--muted);
  }

  .compact {
    padding: 4px 8px;
    font-size: 11px;
  }

  /* Flat toggles in the document bar show whether their panel is open. */
  .docstatus button.active {
    border-color: color-mix(in srgb, var(--accent) 45%, var(--border));
    background: color-mix(in srgb, var(--accent) 12%, transparent);
    color: var(--text);
  }

  .docbody {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    flex: 1;
    min-height: 0;
  }

  .docbody.with-info {
    grid-template-columns: minmax(0, 1fr) 340px;
  }

  .editor-column {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
  }

  .info-column {
    display: flex;
    flex-direction: column;
    min-height: 0;
    border-left: 1px solid var(--border);
    background: var(--surface-2);
  }

  .right-tabs {
    display: flex;
    gap: 4px;
    padding: 8px 10px 0;
    border-bottom: 1px solid var(--border);
  }

  .right-tabs button {
    border: 0;
    border-bottom: 2px solid transparent;
    border-radius: 0;
    padding: 6px 10px;
    background: transparent;
    color: var(--muted);
  }

  .right-tabs button.active {
    border-bottom-color: var(--accent);
    color: var(--text);
  }

  .info-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    padding: 10px 14px;
    border-bottom: 1px solid var(--border);
    font-size: 12px;
  }

  .auto-toggle {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--muted);
    font-size: 11px;
    font-weight: 400;
  }

  .editor {
    flex: 1;
    min-height: 0;
  }

  .error {
    margin: 12px 20px 0;
    padding: 10px 12px;
    border: 1px solid color-mix(in oklab, var(--danger) 45%, var(--border));
    border-radius: 8px;
    background: var(--danger-bg);
    color: var(--danger);
    font-size: 12px;
    white-space: pre-wrap;
  }

  .conflict {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 12px 20px 0;
    padding: 10px 12px;
    border: 1px solid color-mix(in oklab, var(--accent) 45%, var(--border));
    border-radius: 8px;
    background: color-mix(in oklab, var(--accent) 10%, transparent);
    color: var(--text);
    font-size: 12px;
  }

  .conflict span {
    flex: 1;
  }

  .conflict button.primary {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--on-accent, white);
  }

  .loading {
    padding: 20px;
    color: var(--muted);
    font-size: 12px;
  }

  .statusbar {
    display: flex;
    align-items: center;
    gap: 18px;
    padding: 5px 12px;
    border-top: 1px solid var(--border);
    background: var(--surface-2);
    color: var(--muted);
    font-size: 11px;
  }

  .statusbar .autosave {
    margin-left: auto;
  }

  .statusbar button.active {
    border-color: color-mix(in srgb, var(--accent) 45%, var(--border));
    color: var(--accent);
  }

  @media (max-width: 1100px) {
    .docbody,
    .docbody.with-info {
      grid-template-columns: minmax(0, 1fr);
    }

    .info-column {
      display: none;
    }
  }

  @media (max-width: 900px) {
    .body {
      grid-template-columns: 220px minmax(0, 1fr);
    }

    .topbar {
      grid-template-columns: auto minmax(0, 1fr);
    }

    .actions {
      grid-column: 1 / -1;
      justify-content: flex-end;
    }
  }

  .context-menu {
    position: fixed;
    z-index: 40;
    min-width: 96px;
    padding: 4px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--surface-2);
    box-shadow: 0 10px 24px rgb(0 0 0 / 0.35);
  }

  .context-menu button {
    display: block;
    width: 100%;
    padding: 5px 10px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--text);
    font: inherit;
    font-size: 12px;
    text-align: left;
    cursor: pointer;
  }

  .context-menu button.danger:hover {
    background: var(--danger-bg);
    color: var(--danger);
  }

  .docstatus button.danger {
    border-color: color-mix(in srgb, var(--danger) 55%, var(--border));
    color: var(--danger);
  }

  .overlay {
    position: fixed;
    inset: 0;
    z-index: 40;
    display: grid;
    place-items: center;
    padding: 24px;
    background: var(--overlay);
  }

  .dialog {
    width: min(420px, 100%);
    padding: 16px;
    border: 1px solid var(--border);
    border-radius: 14px;
    background: var(--surface-2);
    box-shadow: 0 24px 60px rgb(0 0 0 / 0.25);
  }

  .dialog h2 {
    margin: 0 0 8px;
    font-size: 15px;
  }

  .dialog p {
    margin: 0 0 10px;
    color: var(--muted);
    font-size: 12px;
  }

  .dialog .delete-error {
    color: var(--danger);
  }

  .dialog .buttons {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }

  .dialog button {
    padding: 7px 12px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--surface);
    color: var(--text);
    font: inherit;
    font-size: 12px;
    cursor: pointer;
  }

  .dialog button.danger {
    border-color: var(--danger);
    background: var(--danger);
    color: var(--on-danger, white);
  }

  .dialog button:disabled {
    opacity: 0.5;
    cursor: default;
  }
</style>
