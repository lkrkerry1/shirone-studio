import { syntaxTree } from '@codemirror/language'
import { StateField, type EditorState, type Extension, type Range } from '@codemirror/state'
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view'
import katex from 'katex'

export interface RichMarkdownOptions {
  /** Resolve a Markdown image target to something the webview can load. */
  resolveAsset?: (src: string) => string
  /** Render a Markdown table snippet to HTML; the preview pipeline provides it. */
  renderTable?: (markdown: string) => string
}

const strong = Decoration.mark({ class: 'lp-strong' })
const emphasis = Decoration.mark({ class: 'lp-em' })
const strikethrough = Decoration.mark({ class: 'lp-strike' })
const inlineCode = Decoration.mark({ class: 'lp-code' })
const codeLine = Decoration.line({ class: 'lp-code-line' })
const quoteLine = Decoration.line({ class: 'lp-quote' })
const linkText = Decoration.mark({ class: 'lp-link' })
const hidden = Decoration.replace({})

/** A span that is not rendered while the Markdown source is shown. */
interface Hidden {
  from: number
  to: number
}

class ImageWidget extends WidgetType {
  constructor(
    readonly src: string,
    readonly alt: string,
  ) {
    super()
  }

  override eq(other: ImageWidget): boolean {
    return other.src === this.src && other.alt === this.alt
  }

  override toDOM(): HTMLElement {
    const holder = document.createElement('span')
    holder.className = 'lp-image'
    const image = document.createElement('img')
    image.src = this.src
    image.alt = this.alt
    image.loading = 'lazy'
    holder.append(image)
    return holder
  }
}

class MathWidget extends WidgetType {
  constructor(
    readonly latex: string,
    readonly display: boolean,
  ) {
    super()
  }

  override eq(other: MathWidget): boolean {
    return other.latex === this.latex && other.display === this.display
  }

  override toDOM(): HTMLElement {
    const holder = document.createElement('span')
    holder.className = this.display ? 'lp-math lp-math-block' : 'lp-math'
    try {
      holder.innerHTML = katex.renderToString(this.latex, {
        displayMode: this.display,
        throwOnError: false,
        output: 'html',
      })
    } catch {
      holder.textContent = this.display ? `$$${this.latex}$$` : `$${this.latex}$`
    }
    return holder
  }

  override ignoreEvent(): boolean {
    return true
  }
}

class RuleWidget extends WidgetType {
  override eq(): boolean {
    return true
  }

  override toDOM(): HTMLElement {
    const rule = document.createElement('span')
    rule.className = 'lp-hr'
    return rule
  }

  /** Let a click land in the document so the rule reveals its source. */
  override ignoreEvent(): boolean {
    return false
  }
}

class TableWidget extends WidgetType {
  constructor(readonly html: string) {
    super()
  }

  override eq(other: TableWidget): boolean {
    return other.html === this.html
  }

  override toDOM(): HTMLElement {
    const holder = document.createElement('div')
    holder.className = 'lp-table'
    holder.innerHTML = this.html.trim()
    return holder
  }

  /** Let clicks land in the document so the table reveals its source. */
  override ignoreEvent(): boolean {
    return false
  }
}

const HEADINGS: Record<string, string> = {
  ATXHeading1: 'lp-h1',
  ATXHeading2: 'lp-h2',
  ATXHeading3: 'lp-h3',
  ATXHeading4: 'lp-h4',
  ATXHeading5: 'lp-h5',
  ATXHeading6: 'lp-h6',
  SetextHeading1: 'lp-h1',
  SetextHeading2: 'lp-h2',
}

/** `$...$` / `$$...$$` spans, ignoring escaped dollars. */
export function findMathSpans(text: string): Array<{ from: number; to: number; latex: string; display: boolean }> {
  const spans: Array<{ from: number; to: number; latex: string; display: boolean }> = []
  const pattern = /\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g
  for (const match of text.matchAll(pattern)) {
    const from = match.index ?? 0
    if (from > 0 && text[from - 1] === '\\') continue
    const display = match[1] !== undefined
    const latex = (display ? match[1] : match[2]) ?? ''
    if (latex.trim().length === 0) continue
    spans.push({ from, to: from + match[0].length, latex, display })
  }
  return spans
}

function selectionTouches(state: EditorState, from: number, to: number): boolean {
  return state.selection.ranges.some((range) => range.from <= to && range.to >= from)
}

function buildDecorations(state: EditorState, options: RichMarkdownOptions): DecorationSet {
  const decorations: Range<Decoration>[] = []
  const codeRanges: Hidden[] = []
  const tableRanges: Hidden[] = []
  const add = (from: number, to: number, value: Decoration): void => {
    if (to < from) return
    decorations.push(value.range(from, to))
  }
  const addLines = (from: number, to: number, value: Decoration): void => {
    const last = state.doc.lineAt(to).number
    for (let number = state.doc.lineAt(from).number; number <= last; number += 1) {
      const start = state.doc.line(number).from
      add(start, start, value)
    }
  }

  syntaxTree(state).iterate({
    enter: (node) => {
        const name = node.name

        // A table is replaced as a whole (or shown verbatim), so nothing inside
        // it may add its own decorations.
        if (tableRanges.some((range) => node.from >= range.from && node.to <= range.to)) return

        if (name === 'Table') {
          tableRanges.push({ from: node.from, to: node.to })
          if (options.renderTable && !selectionTouches(state, node.from, node.to)) {
            const source = state.doc.sliceString(node.from, node.to)
            try {
              add(
                node.from,
                node.to,
                Decoration.replace({ widget: new TableWidget(options.renderTable(source)) }),
              )
            } catch {
              // A renderer failure must leave the source readable, not break the field.
            }
          }
          return
        }

        const heading = HEADINGS[name]
        if (heading) {
          const line = state.doc.lineAt(node.from)
          add(line.from, line.from, Decoration.line({ class: heading }))
          return
        }

        if (name === 'Blockquote') {
          addLines(node.from, node.to, quoteLine)
          return
        }

        if (name === 'InlineCode' || name === 'FencedCode' || name === 'CodeBlock') {
          codeRanges.push({ from: node.from, to: node.to })
          if (name === 'InlineCode') {
            // Revealing backticks must not change the font under the cursor.
            add(node.from, node.to, inlineCode)
            if (selectionTouches(state, node.from, node.to)) return
            for (const child of children(node.node)) {
              if (child.name === 'CodeMark') add(child.from, child.to, hidden)
            }
          } else {
            // Include indentation, empty lines and fences. Nested syntax
            // highlighting still supplies the token colours.
            addLines(node.from, node.to, codeLine)
          }
          return
        }

        if (name === 'StrongEmphasis' || name === 'Emphasis' || name === 'Strikethrough') {
          if (selectionTouches(state, node.from, node.to)) return
          const mark =
            name === 'StrongEmphasis' ? strong : name === 'Emphasis' ? emphasis : strikethrough
          add(node.from, node.to, mark)
          for (const child of children(node.node)) {
            if (child.name === 'EmphasisMark' || child.name === 'StrikethroughMark') {
              add(child.from, child.to, hidden)
            }
          }
          return
        }

        if (name === 'Link') {
          if (selectionTouches(state, node.from, node.to)) return
          for (const child of children(node.node)) {
            if (child.name === 'LinkMark' || child.name === 'URL' || child.name === 'LinkTitle') {
              add(child.from, child.to, hidden)
            }
            if (child.name === 'LinkLabel') add(child.from, child.to, linkText)
          }
          return
        }

        if (name === 'Image') {
          if (selectionTouches(state, node.from, node.to)) return
          const label = children(node.node).find((child) => child.name === 'LinkLabel')
          const target = children(node.node).find((child) => child.name === 'URL')
          if (!target) return
          const src = state.doc.sliceString(target.from, target.to)
          const alt = label ? state.doc.sliceString(label.from, label.to) : ''
          const resolved = options.resolveAsset ? options.resolveAsset(src) : src
          add(
            node.from,
            node.to,
            Decoration.replace({ widget: new ImageWidget(resolved, alt) }),
          )
          return
        }

        if (name === 'HorizontalRule') {
          // `****` or `---` typed while starting emphasis is a rule already;
          // keep the source visible while the cursor is on it so it stays
          // editable instead of turning into a line that swallows the caret.
          if (selectionTouches(state, node.from, node.to)) return
          add(node.from, node.to, Decoration.replace({ widget: new RuleWidget() }))
          return
        }

        if (name === 'HeaderMark' || name === 'QuoteMark') {
          // Reveal the marker while the cursor is anywhere on its line, not
          // only inside the marker itself.
          const line = state.doc.lineAt(node.from)
          if (selectionTouches(state, line.from, line.to)) return
          const after = state.doc.sliceString(node.to, Math.min(node.to + 1, state.doc.length))
          add(node.from, node.to + (after === ' ' ? 1 : 0), hidden)
        }
    },
  })

  // Inline and display math, skipping code spans collected above.
  const text = state.doc.toString()
  for (const span of findMathSpans(text)) {
    const from = span.from
    const to = span.to
    if (codeRanges.some((range) => from >= range.from && to <= range.to)) continue
    if (tableRanges.some((range) => from >= range.from && to <= range.to)) continue
    if (selectionTouches(state, from, to)) continue
    add(from, to, Decoration.replace({ widget: new MathWidget(span.latex, span.display) }))
  }

  // CodeMirror orders co-located line, mark and replacement decorations by side.
  return Decoration.set(decorations, true)
}

function children(node: { firstChild: SyntaxChild | null }): SyntaxChild[] {
  const out: SyntaxChild[] = []
  for (let child = node.firstChild; child; child = child.nextSibling) out.push(child)
  return out
}

interface SyntaxChild {
  name: string
  from: number
  to: number
  firstChild: SyntaxChild | null
  nextSibling: SyntaxChild | null
}

/** Test seam: the decorations the editor would show for a given document. */
export function richMarkdownDecorations(
  state: EditorState,
  options: RichMarkdownOptions = {},
): DecorationSet {
  return buildDecorations(state, options)
}

/**
 * Rich-text editing for Markdown: headings, emphasis, links, images and math
 * render in place; the source reappears for the block the selection is inside.
 *
 * The decorations live in a state field (not a view plugin) because display
 * math is replaced across line breaks, which plugins are not allowed to do.
 */
export function richMarkdown(options: RichMarkdownOptions = {}): Extension {
  const field = StateField.define<DecorationSet>({
    create: (state) => buildDecorations(state, options),
    update: (decorations, transaction) => {
      const syntaxChanged =
        syntaxTree(transaction.startState) !== syntaxTree(transaction.state)
      if (transaction.docChanged || transaction.selection || syntaxChanged) {
        return buildDecorations(transaction.state, options)
      }
      return decorations
    },
    provide: (current) => EditorView.decorations.from(current),
  })
  return [EditorView.editorAttributes.of({ class: 'cm-rich' }), field]
}
