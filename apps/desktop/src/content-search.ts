import type { ContentSummary } from '@shirone-studio/contracts'

export function matchesContent(item: ContentSummary, query: string, draftsOnly: boolean): boolean {
  if (draftsOnly && item.status !== 'draft') return false
  const fields = [item.title, item.id, ...(item.tags ?? [])]
  const text = fields.join(' ').normalize('NFKC').toLowerCase()
  const compact = text.replace(/[\s_-]+/g, '')
  return query.normalize('NFKC').toLowerCase().trim().split(/\s+/).every((term) => {
    if (text.includes(term)) return true
    return /^[a-z]+\d+[a-z\d]*$/.test(term) && compact.includes(term)
  })
}
