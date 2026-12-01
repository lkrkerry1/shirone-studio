import { EditorState } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { activeOutlineHeading, outlineBodyOffset, readDocumentOutline } from './document-outline'

describe('document outline', () => {
  const article = [
    '比赛记录',
    '========',
    '',
    '## [D2. **困难版**](https://codeforces.com/contest/2289/problem/D2)',
    '',
    '```cpp',
    '#include <bits/stdc++.h>',
    '## 示例里写的标题',
    '```',
    '',
    '    # 缩进代码',
    '',
    '### 核心代码 `solve()` ###',
    '',
    '### 核心代码 `solve()`',
    '',
    '> ## 引用内的标题',
  ].join('\n')

  it('extracts document headings and their visible labels from Markdown', () => {
    const headings = readDocumentOutline(article)
    expect(headings.map(({ level, title }) => [level, title])).toEqual([
      [1, '比赛记录'],
      [2, 'D2. 困难版'],
      [3, '核心代码 solve()'],
      [3, '核心代码 solve()'],
    ])
    expect(headings.map(({ from }) => article.slice(from, from + 3))).toEqual(['比赛记', '## ', '###', '###'])
    expect(headings[2]!.from).not.toBe(headings[3]!.from)
  })

  it('maps the same heading and tracked section in rich and full-source editors', () => {
    const raw = '---\r\ntitle: 比赛记录\r\n# YAML 注释\r\n---'
    const body = article.replace(/\n/g, '\r\n')
    const headings = readDocumentOutline(body)
    for (const rich of [true, false]) {
      const state = EditorState.create({ doc: rich ? body : raw + '\r\n' + body })
      const bodyStart = outlineBodyOffset(raw, rich)
      const target = headings[1]!.from + bodyStart
      expect(state.doc.lineAt(target).text).toMatch(/^## \[D2\./)
      expect(activeOutlineHeading(headings, target - bodyStart)).toBe(1)
      expect(activeOutlineHeading(headings, target - bodyStart - 1)).toBe(0)
    }
    expect(activeOutlineHeading(headings, -1)).toBe(-1)
    expect(activeOutlineHeading([], 0)).toBe(-1)
  })

  it('uses new offsets and labels after inserting and editing headings', () => {
    const text = '## 新章节\n\n' + article.replace('困难版', '补题版')
    const headings = readDocumentOutline(text)
    expect(headings.map(({ title }) => title).slice(0, 3)).toEqual(['新章节', '比赛记录', 'D2. 补题版'])
    expect(headings[2]!.from).toBe(text.indexOf('## [D2.'))
  })
})
