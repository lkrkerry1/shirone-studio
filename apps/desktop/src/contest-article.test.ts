import { expect, it } from 'vitest'
import { appendContestProblems, inspectContestArticle } from './contest-article'

it('recognizes old contest articles and honors an explicit source over a custom slug', () => {
  expect(inspectContestArticle('', 'lg-296670').url).toBe('https://www.luogu.com.cn/contest/296670')
  expect(inspectContestArticle('', 'at-abc-485').url).toBe('https://atcoder.jp/contests/abc485')
  expect(inspectContestArticle(
    '> 比赛：[洛谷](https://www.luogu.com.cn/contest/296670)',
    'my-contest',
  ).url).toBe('https://www.luogu.com.cn/contest/296670')
})

it('skips equivalent problem links and keeps the existing body byte-for-byte', () => {
  const body = [
    '## [D2. Existing](https://www.codeforces.com/problemset/problem/2289/D2?from=blog)',
    '已写好的题解',
    '```text',
    '## [E. Example](https://codeforces.com/contest/2289/problem/E)',
    '```',
  ].join('\r\n')
  const problems = [
    { index: 'D2', title: 'Existing', url: 'https://codeforces.com/contest/2289/problem/D2' },
    { index: 'E', title: 'New', url: 'https://codeforces.com/contest/2289/problem/E' },
  ]
  const updated = appendContestProblems(body, problems, 'codeforces')
  expect(updated.startsWith(body + '\r\n\r\n')).toBe(true)
  expect(updated.slice(body.length)).toContain('## [E. New]')
  expect(updated.slice(body.length)).not.toContain('D2')
  expect(appendContestProblems(updated, problems, 'codeforces')).toBe(updated)
  const settings = { read: () => 'rust' }
  const configured = appendContestProblems(body, problems, 'codeforces', { settings })
  expect(configured.slice(body.length)).toContain('```rust\r\n')
  expect(inspectContestArticle(body).url).toBe('https://codeforces.com/contest/2289')
})

it('rejects appending sections inside an unfinished code fence', () => {
  expect(() => appendContestProblems('```cpp\n', [], 'atcoder')).toThrow('代码块')
})
