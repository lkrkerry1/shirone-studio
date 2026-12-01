import { markdownLanguage } from '@codemirror/lang-markdown'

export interface OutlineHeading {
  level: number
  title: string
  from: number
}

// CodeMirror stores all line breaks as one character, including in Windows files.
function normalizeLines(text: string): string {
  return text.replace(/\r\n?/g, '\n')
}

export function outlineBodyOffset(rawFrontmatter: string, rich: boolean): number {
  return !rich && rawFrontmatter ? normalizeLines(rawFrontmatter).length + 1 : 0
}

export function readDocumentOutline(body: string): OutlineHeading[] {
  const text = normalizeLines(body)
  const headings: OutlineHeading[] = []
  for (let heading = markdownLanguage.parser.parse(text).topNode.firstChild; heading; heading = heading.nextSibling) {
    const match = /^(?:ATX|Setext)Heading([1-6])$/.exec(heading.name)
    if (!match) continue

    // Keep the text inside links and emphasis while omitting their Markdown markers.
    const cursor = heading.cursor()
    let title = ''
    let position = heading.from
    cursor.iterate((node) => {
      const name = node.name
      const hidden = name.endsWith('Mark') || name === 'HTMLTag' ||
        name === 'LinkTitle' || name === 'LinkLabel' ||
        (name === 'URL' && node.node.parent?.name !== 'Autolink')
      if (!hidden && name !== 'Escape') return
      title += text.slice(position, node.from)
      if (name === 'Escape') title += text.slice(node.from + 1, node.to)
      position = node.to
      return false
    })
    title += text.slice(position, heading.to)
    headings.push({
      level: Number(match[1]),
      title: title.trim().replace(/\s+/g, ' '),
      from: heading.from,
    })
  }
  return headings
}

export function activeOutlineHeading(headings: OutlineHeading[], bodyPosition: number): number {
  let left = 0
  let right = headings.length
  while (left < right) {
    const middle = Math.floor((left + right) / 2)
    if (headings[middle]!.from <= bodyPosition) left = middle + 1
    else right = middle
  }
  return left - 1
}
