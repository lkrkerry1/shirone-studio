import { expect, it } from 'vitest'
import { clearDraftFlag } from '@shirone-studio/plugin-frontmatter'
import { checkPublication, publicationTiming } from './publication-check'

it('clears only the draft scalar and preserves publication metadata and comments', () => {
  const source = '---\ntitle: "Draft"\ndraft: TRUE # keep this\npublished: 2030-01-01\n---'
  expect(clearDraftFlag(source)).toBe(source.replace('TRUE', 'false'))
  expect(publicationTiming('2030-01-01', new Date(2029, 11, 31)).scheduled).toBe(true)
  expect(publicationTiming('2030-01-01', new Date(2030, 0, 1)).scheduled).toBe(false)
  expect(publicationTiming('invalid').invalid).toBe(true)
})

it('checks local Markdown and HTML images and excludes unrelated Git changes', async () => {
  const body = [
    '![one][ref]',
    '<img src="/images/cover.png">',
    '![remote](https://example.com/a.png)',
    '`![example](ignore.png)`',
    '',
    '[ref]: img/new%20figure.png?size=2',
  ].join('\n')
  const entries = [
    'site/posts/draft/index.md',
    'site/posts/draft/img/new figure.png',
    'site/posts/drafts/index.md',
    'site/public/images/cover.png',
    'unrelated.md',
  ].map((path) => ({ path, index: '?', worktree: '?' }))
  const result = await checkPublication({
    async stat(_root, path) {
      return { exists: path.startsWith('public/'), isDirectory: false, size: 0, mtimeMs: 0 }
    },
    async gitStatus() {
      return { isRepo: true, branch: 'main', ahead: 0, behind: 0, truncated: false, entries, rootPrefix: 'site/' }
    },
  }, { root: '/repo/site', publicRoot: '/repo/site/public' }, 'posts/draft/index.md', body)
  expect(result.issues).toEqual([
    { url: 'img/new%20figure.png?size=2', path: 'posts/draft/img/new figure.png', issue: '文件不存在' },
  ])
  expect(result.git.entries).toEqual([entries[0], entries[1], entries[3]])
})
