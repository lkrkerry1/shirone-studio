import { expect, it } from 'vitest'
import { matchesContent } from './content-search'

const article = {
  type: 'posts',
  id: 'at-abc-485',
  title: 'ABC 485 做题记录',
  tags: ['并查集'],
  status: 'draft',
  path: 'posts/at-abc-485/index.md',
}

it('matches compact contest IDs, full-width characters and multiple terms', () => {
  expect(matchesContent(article, 'ＡＢＣ４８５ 并查集', true)).toBe(true)
  expect(matchesContent(article, 'at-abc-485', false)).toBe(true)
  expect(matchesContent(article, 'abc 486', false)).toBe(false)
})

it('filters published content when only drafts are requested', () => {
  expect(matchesContent({ ...article, status: 'published' }, '', true)).toBe(false)
  expect(matchesContent(article, '', true)).toBe(true)
})
