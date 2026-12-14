<script lang="ts">
  import { onMount } from 'svelte'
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
  import Icon from './Icon.svelte'
  import ContentSidebar from './ContentSidebar.svelte'
  import appIcon from '../src-tauri/icons/128x128.png'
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
  let sidebar: ReturnType<typeof ContentSidebar>
  let showSidebar = $state(true)
  let projectMenu: HTMLDivElement
  let documentMenu = $state<HTMLDivElement>()
  let newType = $state<string>()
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
  let deleting = $state(false)
  let deleteError = $state('')

  const projectName = $derived(layout?.root.split(/[\\/]/).filter(Boolean).at(-1) || 'Shirone Studio')
  const documentPath = $derived(current && layout
    ? layout.root.replace(/[\\/]+$/, '') + '/' + current.path
    : '')
  const currentType = $derived(
    current ? types.find((candidate) => candidate.id === current?.type) : undefined,
  )
  const collection = $derived(currentType?.collection ? current?.data as DataCollection | undefined : undefined)
  const pageSettings = $derived(currentType?.pageSettings ? current?.data as PageSettings | undefined : undefined)
  const supportsOutline = $derived(currentType?.kind === 'markdown-frontmatter' || currentType?.kind === 'markdown-plain')
  const activeRightTab = $derived.by(() => {
    if (rightTab === 'outline' && supportsOutline) return 'outline'
    if (currentType?.supports.preview && (rightTab === 'preview' || !currentType.fields?.length)) return 'preview'
    return 'info'
  })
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
      if (options.silent) {
        // Keep the draft filter and sidebar in sync without listing the whole project on each autosave.
        const items = summaries[type.id]
        const index = items?.findIndex((item) => item.path === fresh.path) ?? -1
        if (items && index >= 0) items[index] = fresh.meta
      } else await refresh()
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
        conflict = false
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

  function showSearch() {
    projectMenu.hidePopover()
    documentMenu?.hidePopover()
    showSidebar = true
    void sidebar.showSearch()
  }

  function newContent(type?: string) {
    newType = type
    showNew = true
  }

  function showModal(dialog: HTMLDialogElement) {
    dialog.showModal()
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
    showSettings = false
    if (dirty) {
      await save({ silent: true })
      if (dirty) return
    }
    sidebar.closeSearch()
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

<svelte:window onkeydown={handleKey} />

<div class="app" class:with-sidebar={showSidebar}>
  <header class="topbar">
    <div class="project-actions">
      <button class="icon-button" aria-expanded={showSidebar} aria-controls="content-sidebar"
        title={showSidebar ? '收起侧栏' : '展开侧栏'} aria-label={showSidebar ? '收起侧栏' : '展开侧栏'}
        onclick={() => {
          if (showSidebar) sidebar.closeSearch()
          showSidebar = !showSidebar
        }}>
        <Icon name="sidebar" size={17} />
      </button>
      <button class="studio-button project" popovertarget="project-menu" disabled={!context || loading}
        title={layout?.root || '项目设置'}>
        <span>{projectName}</span><Icon name="chevronDown" size={13} />
      </button>
      <div class="studio-menu" id="project-menu" popover="auto" bind:this={projectMenu}>
        {#if layout}<div class="path">{layout.root}</div>{/if}
        <button class="studio-button" onclick={() => { projectMenu.hidePopover(); showSettings = true }}>
          <Icon name="settings" />项目设置
        </button>
        {#if layout}
          <button class="studio-button" disabled={saving || deleting}
            onclick={() => { projectMenu.hidePopover(); void reloadRoot() }}>
            <Icon name="reload" />重新加载
          </button>
        {/if}
      </div>
    </div>

    <div class="doctitle" title={current?.title}>
      {#if current}
        {#if pageSettings}<span>页面配置 / </span>{/if}{current.title}
      {/if}
    </div>

    <div class="doc-actions">
      {#if current}
        {#if !collection && !pageSettings}
          <button class="studio-button compact mode" onclick={toggleRichEditing}
            aria-label={richEditing ? '切到源码' : '切到富文本'} title={richEditing ? '切到源码' : '切到富文本'}>
            <Icon name={richEditing ? 'source' : 'edit'} />{richEditing ? '源码' : '富文本'}
          </button>
          <button class="icon-button" class:active={showInfo} aria-expanded={showInfo}
            aria-label={showInfo ? '收起右侧面板' : '展开右侧面板'} title={showInfo ? '收起右侧面板' : '属性、预览与目录'}
            onclick={toggleInfoPanel}><Icon name="inspector" size={17} /></button>
        {/if}
        <button class="icon-button" aria-label="更多操作" title="更多操作" popovertarget="document-menu">
          <Icon name="more" size={18} />
        </button>
        <div class="studio-menu" id="document-menu" popover="auto" bind:this={documentMenu}>
          <div class="path">{documentPath}</div>
          {#if current.type === 'posts'}
            <button class="studio-button" onclick={() => {
              documentMenu?.hidePopover()
              publicationPath = current?.path ?? ''
            }}><Icon name="publish" />发布检查</button>
          {/if}
          {#if canAppendContest}
            <button class="studio-button" onclick={() => {
              documentMenu?.hidePopover()
              appendPath = current?.path ?? ''
            }}><Icon name="plus" />追加比赛题目</button>
          {/if}
          {#if currentType?.remove}
            <button class="studio-button destructive" onclick={() => {
              documentMenu?.hidePopover()
              if (current && currentType) requestDelete(currentType, current.meta)
            }}><Icon name="trash" />删除</button>
          {/if}
        </div>
      {/if}
    </div>
  </header>

  <div class="body">
    <aside class="sidebar" id="content-sidebar" hidden={!showSidebar}>
      <ContentSidebar bind:this={sidebar} {types} {summaries} {current} {loading} ready={!!layout && !loading}
        onopen={open} onnew={newContent} onremove={requestDelete}
        onsettings={() => showSettings = true} ongit={() => showGit = true} />
    </aside>

    <main class="main">
      {#if error}
        <div class="notice error" role="alert"><Icon name="alert" /><span>{error}</span></div>
      {/if}
      {#if conflict}
        <div class="notice conflict" role="alert">
          <Icon name="alert" /><span>文件已在外部被修改，当前内容尚未保存。</span>
          <button class="studio-button compact" onclick={reloadFromDisk}>重新加载</button>
          <button class="studio-button compact primary" onclick={() => void save({ force: true })}>覆盖保存</button>
        </div>
      {/if}
      {#if !current && !loading}
        <div class="empty">
          <img src={appIcon} alt="" width="54" height="54" />
          <h1>Shirone Studio</h1>
          {#if layout}
            <button class="studio-button" onclick={() => newContent()}><Icon name="edit" />新建内容</button>
            <button class="studio-button" onclick={showSearch}><Icon name="search" />查找内容 <kbd>Ctrl+P</kbd></button>
          {:else if context}
            <button class="studio-button" onclick={() => showSettings = true}><Icon name="folder" />打开项目</button>
            <p>在设置中填写博客项目根目录，然后点击「重新加载」。</p>
          {/if}
        </div>
      {:else if current}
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
            {#if showInfo && currentType}
              <aside class="info-column" aria-label={currentType.label + '面板'}>
                <div class="right-tabs">
                  {#if currentType.fields?.length}
                    <button
                      class:active={activeRightTab === 'info'}
                      aria-pressed={activeRightTab === 'info'}
                      onclick={() => (rightTab = 'info')}>属性</button>
                  {/if}
                  <button
                    class:active={activeRightTab === 'preview'}
                    aria-pressed={activeRightTab === 'preview'}
                    disabled={!currentType.supports.preview}
                    onclick={() => (rightTab = 'preview')}>预览</button>
                  {#if supportsOutline}
                    <button
                      class:active={activeRightTab === 'outline'}
                      aria-pressed={activeRightTab === 'outline'}
                      onclick={() => (rightTab = 'outline')}
                    >目录</button>
                  {/if}
                  {#if activeRightTab === 'info' && currentType.fields?.some((field) => field.key === 'updated')}
                    <label class="auto-toggle">
                      <input type="checkbox" bind:checked={updatedAuto} />
                      自动修改于
                    </label>
                  {/if}
                </div>
                {#if activeRightTab === 'info'}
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
      <span class="lint-count"><Icon name="alert" size={13} />{lintDiagnostics.length} 条排版提示</span>
      {#if fixableLint.length > 0}
        <button class="studio-button" title="应用所有可自动修复的排版问题" onclick={fixAllLint}>一键修复</button>
      {/if}
    {/if}
    <div class="save-actions">
      {#if current}
        <span aria-live="polite" class:dirty>{saving ? '保存中…' : dirty ? '未保存' : saveState || '已同步'}</span>
        {#if dirty}
          <button class="studio-button" title="保存 (Ctrl+S)" aria-keyshortcuts="Control+S"
            disabled={saving || deleting} onclick={() => void save()}>保存</button>
        {/if}
      {/if}
      <button class="studio-button autosave" title="停止输入后自动保存"
        aria-pressed={autosave} onclick={toggleAutosave}>
        {#if autosave}<Icon name="check" size={13} />{/if}自动保存{autosave ? '' : '已关'}
      </button>
    </div>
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
      onclose={() => {
        showSettings = false
        if (layout) projectRoot = layout.root
      }}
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
      initialType={newType}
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
        if (summary && await open(type, summary)) await sidebar.revealCurrent(type.id)
      }}
    />
  {/if}

  {#if deleteTarget}
    <dialog class="studio-dialog" use:showModal closedby="any" aria-labelledby="delete-heading"
      onclose={() => deleteTarget = null} oncancel={(event) => { if (deleting) event.preventDefault() }}>
      <header class="dialog-header"><h2 id="delete-heading">删除内容</h2></header>
      <div class="dialog-content">
        删除「{deleteTarget.item.title}」？文件会从磁盘删除，无法撤销。
        {#if deleteError}<p class="studio-error" role="alert">{deleteError}</p>{/if}
      </div>
      <footer class="dialog-footer">
        <button class="studio-button" disabled={deleting} onclick={() => deleteTarget = null}>取消</button>
        <button class="studio-button danger" disabled={deleting || saving} onclick={() => void confirmDelete()}>
          {deleting ? '删除中…' : '删除'}
        </button>
      </footer>
    </dialog>
  {/if}
</div>

<style>
  .app {
    --sidebar-width: clamp(212px, 18.5vw, 260px);
    --side-bg: color-mix(in srgb, var(--surface) 70%, var(--surface-2));
    display: grid;
    grid-template-rows: 42px minmax(0, 1fr) 26px;
    height: 100vh;
    background: var(--surface-2);
  }

  .topbar {
    display: grid;
    grid-template-columns: var(--sidebar-width) minmax(0, 1fr) var(--sidebar-width);
    border-bottom: 1px solid var(--line);
    user-select: none;
  }

  .project-actions, .doc-actions, .right-tabs, .notice, .statusbar, .save-actions, .lint-count {
    display: flex;
    align-items: center;
    gap: 5px;
  }

  .project-actions, .doc-actions { padding: 0 12px; min-width: 0; }
  .with-sidebar .project-actions, .sidebar {
    background: var(--side-bg);
    border-right: 1px solid var(--line);
  }
  .project {
    min-width: 0;
    gap: 6px;
    padding: 4px 7px;
    font-size: 14px;
    font-weight: 500;
  }

  .project > span, .doctitle {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .doctitle {
    padding: 0 14px;
    align-self: center;
    text-align: center;
    font-size: 14px;
    font-weight: 500;
  }

  .doctitle span { color: var(--muted); }
  .doc-actions { justify-content: flex-end; color: var(--muted); }
  .doc-actions .active { color: var(--accent); background: var(--selected); }
  .mode { gap: 5px; }
  #project-menu, #document-menu {
    top: 38px;
    width: max-content;
    min-width: 196px;
    max-width: 340px;
  }
  #project-menu { left: 44px; }
  #document-menu { right: 12px; }
  .path {
    padding: 7px 9px;
    color: var(--muted);
    overflow-wrap: anywhere;
    user-select: text;
    line-height: 1.5;
    font-size: 12px;
  }
  .path:not(:only-child) { border-bottom: 1px solid var(--line); margin-bottom: 4px; }

  .body, .docbody {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
    min-height: 0;
  }
  .with-sidebar .body { grid-template-columns: var(--sidebar-width) minmax(0, 1fr); }
  .main, .sidebar:not([hidden]), .info-column {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
  }

  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    flex: 1;
    gap: 4px;
    padding-bottom: 8vh;
  }
  .empty img { border-radius: 11px; }
  h1 { margin: 6px 0 15px; font-size: 22px; font-weight: 500; }
  .empty .studio-button {
    min-width: 164px;
    justify-content: flex-start;
    gap: 10px;
    color: var(--accent);
    font-size: 14px;
    padding: 9px 12px;
  }
  .empty .studio-button:only-of-type { min-width: 0; }
  .empty kbd { margin-left: auto; font: inherit; font-size: 12px; color: var(--muted); }
  .empty p { margin: 5px 0; font-size: 12px; color: var(--muted); }

  .docbody { flex: 1; }
  .docbody.with-info { grid-template-columns: minmax(0, 1fr) clamp(296px, 24vw, 340px); }
  .info-column {
    border-left: 1px solid var(--line);
    background: color-mix(in srgb, var(--surface) 34%, var(--surface-2));
  }
  .right-tabs {
    gap: 17px;
    flex: none;
    padding: 0 16px;
    border-bottom: 1px solid var(--line);
  }
  .right-tabs button {
    height: 40px;
    border: 0;
    padding: 0 2px;
    border-bottom: 2px solid transparent;
    background: transparent;
    font-size: 13px;
    color: var(--muted);
  }
  .right-tabs button:enabled:hover { color: var(--text); }
  .right-tabs button.active {
    border-bottom-color: var(--accent);
    color: var(--accent);
  }
  .auto-toggle {
    display: flex;
    align-items: center;
    margin-left: auto;
    gap: 6px;
    cursor: pointer;
    color: var(--muted);
    font-size: 12px;
  }
  .auto-toggle input { margin: 0; }

  .notice {
    gap: 10px;
    flex: none;
    padding: 7px 16px;
    font-size: 12px;
    background: var(--selected);
  }
  .error {
    white-space: pre-wrap;
    color: var(--danger);
    background: var(--danger-bg);
    overflow: auto;
    max-height: 25vh;
  }
  .notice span { flex: 1; overflow-wrap: anywhere; }

  .statusbar {
    padding: 0 10px 0 17px;
    border-top: 1px solid var(--line);
    background: var(--side-bg);
    font-size: 11px;
    color: var(--muted);
  }
  .statusbar button { font-size: inherit; padding: 0 6px; gap: 4px; border-radius: 3px; }
  .save-actions { margin-left: auto; }
  .dirty, .autosave[aria-pressed='true'] { color: var(--accent); }
  .studio-dialog { --dialog-width: 420px; overflow-wrap: anywhere; }
</style>
