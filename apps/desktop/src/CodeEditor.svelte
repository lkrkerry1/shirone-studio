<script lang="ts">
  import { onMount } from 'svelte'
  import { basicSetup } from 'codemirror'
  import { markdown } from '@codemirror/lang-markdown'
  import { markdownLanguage } from '@codemirror/lang-markdown'
  import { Compartment, EditorState, type Extension } from '@codemirror/state'
  import { EditorView } from '@codemirror/view'
  import { forceLinting, lintGutter, linter } from '@codemirror/lint'
  import 'katex/dist/katex.min.css'
  import type { LintDiagnostic } from '@shirone-studio/contracts'
  import { codeLanguages } from './languages'
  import { findImageFile } from './paste-image'
  import { richMarkdown } from './rich-markdown'

  let {
    value,
    docId,
    onChange,
    onCursorChange,
    lintSource,
    lintVersion = 0,
    extensions = [],
    lineWrapping = true,
    tabSize = 4,
    rich = false,
    resolveAsset,
    renderTable,
    onImageFile,
    onImageError,
  }: {
    value: string
    docId: string
    onChange: (value: string) => void
    onCursorChange?: (position: number) => void
    lintSource?: (value: string) => LintDiagnostic[]
    lintVersion?: number
    /** Theme and other extensions contributed by the appearance plugin. */
    extensions?: Extension[]
    lineWrapping?: boolean
    tabSize?: number
    /** Render Markdown in place instead of showing its source. */
    rich?: boolean
    /** Resolve image targets surfaced by the rich editor. */
    resolveAsset?: (src: string) => string
    /** Render a table snippet to HTML so tables show as tables while editing. */
    renderTable?: (markdown: string) => string
    /** Store a pasted or dropped image and return the Markdown to insert. */
    onImageFile?: (file: File) => Promise<string | null>
    onImageError?: (cause: unknown) => void
  } = $props()

  let host: HTMLDivElement
  let view: EditorView | undefined
  let lastDocId = ''
  const richCompartment = new Compartment()
  const richExtension = () => (rich ? richMarkdown({ resolveAsset, renderTable }) : [])
  const lintCompartment = new Compartment()
  const layoutCompartment = new Compartment()
  const layoutExtension = () => [lineWrapping ? EditorView.lineWrapping : [], EditorState.tabSize.of(tabSize)]
  let lintActive = false

  export function jumpTo(position: number) {
    if (!view) return
    const anchor = Math.min(Math.max(position, 0), view.state.doc.length)
    view.dispatch({
      selection: { anchor },
      effects: EditorView.scrollIntoView(anchor, { y: 'center' }),
    })
    view.focus()
  }

  const lintExtension = () => {
    const source = lintSource
    if (!source) return []
    return [
      lintGutter(),
      linter(
        (current) =>
          source(current.state.doc.toString()).map((item) => ({
            from: Math.min(item.from, item.to),
            to: Math.max(item.from, item.to),
            severity: item.severity,
            message: item.message,
            actions: item.fix
              ? [
                  {
                    name: item.fix.label,
                    apply: (target: EditorView) => {
                      target.dispatch({
                        changes: {
                          from: item.fix!.from,
                          to: item.fix!.to,
                          insert: item.fix!.insert,
                        },
                      })
                    },
                  },
                ]
              : undefined,
          })),
        { delay: 250 },
      ),
    ]
  }

  onMount(() => {
    // `extensions` comes after basicSetup so a theme can override its defaults.
    const editorExtensions = [
      basicSetup,
      // Fenced blocks get the language named on the fence; the highlight theme
      // itself comes from the appearance plugin via `extensions`. The GFM base
      // parser is what makes tables and strikethrough parse at all — the
      // default base is CommonMark.
      markdown({ base: markdownLanguage, codeLanguages }),
      richCompartment.of(richExtension()),
      lintCompartment.of(lintExtension()),
      ...extensions,
      layoutCompartment.of(layoutExtension()),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) onChange(update.state.doc.toString())
        if (update.docChanged || update.selectionSet) {
          onCursorChange?.(update.state.selection.main.head)
        }
      }),
    ]
    lintActive = lintSource !== undefined
    lastDocId = docId
    view = new EditorView({
      state: EditorState.create({ doc: value, extensions: editorExtensions }),
      parent: host,
    })
    const editor = view
    onCursorChange?.(editor.state.selection.main.head)

    // Images arrive as files, not text: store them and insert the Markdown the
    // callback returns. Clipboard images land at the cursor, drops where the
    // pointer is.
    const insertImage = async (file: File, from: number, to: number): Promise<void> => {
      if (!onImageFile) return
      try {
        const markdown = await onImageFile(file)
        if (!markdown) return
        // Replace whatever was selected, exactly like typing would.
        editor.dispatch({
          changes: { from, to, insert: markdown },
          selection: { anchor: from + markdown.length },
        })
      } catch (cause) {
        onImageError?.(cause)
      }
    }

    editor.dom.addEventListener('paste', (event) => {
      const file = findImageFile(event.clipboardData?.items)
      if (!file || !onImageFile) return
      event.preventDefault()
      const range = editor.state.selection.main
      void insertImage(file, range.from, range.to)
    })

    editor.dom.addEventListener('drop', (event) => {
      // A dropped file would otherwise navigate the webview away from the app.
      const file = findImageFile(event.dataTransfer?.items)
      if (!file || !onImageFile) return
      event.preventDefault()
      const range = editor.state.selection.main
      const position =
        editor.posAtCoords({ x: event.clientX, y: event.clientY }) ?? range.from
      void insertImage(file, position, position)
    })
    return () => view?.destroy()
  })

  // Turning the linter off must also remove its gutter markers, which requires
  // reconfiguring the extension rather than just ignoring its results.
  $effect(() => {
    void lintVersion
    const active = lintSource !== undefined
    if (!view) return
    if (active === lintActive) {
      if (active) forceLinting(view)
      return
    }
    lintActive = active
    view.dispatch({ effects: lintCompartment.reconfigure(lintExtension()) })
    if (active) forceLinting(view)
  })

  // Reconfigure instead of recreating the view, so toggling keeps undo history
  // and the cursor position.
  $effect(() => {
    const extension = layoutExtension()
    view?.dispatch({ effects: layoutCompartment.reconfigure(extension) })
  })

  $effect(() => {
    const enabled = rich
    const resolver = resolveAsset
    const tableRenderer = renderTable
    if (!view) return
    view.dispatch({
      effects: richCompartment.reconfigure(
        enabled ? richMarkdown({ resolveAsset: resolver, renderTable: tableRenderer }) : [],
      ),
    })
  })

  $effect(() => {
    if (!view) return
    if (docId !== lastDocId) {
      lastDocId = docId
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: value },
        selection: { anchor: 0 },
      })
      return
    }
    if (value !== view.state.doc.toString()) {
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: value },
      })
    }
  })
</script>

<div class="editor-host" bind:this={host}></div>

<!-- Size and overflow only; colours and typography come from the appearance plugin. -->
<style>
  .editor-host {
    min-height: 0;
    height: 100%;
    overflow: auto;
  }
</style>
