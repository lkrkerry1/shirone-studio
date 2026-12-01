import { definePlugin, type Context } from '@shirone-studio/kernel'
import '@shirone-studio/runtime'
import type { FieldDefinition, FieldOption } from '@shirone-studio/contracts'
import { categoryOptions, siteCollectionType } from './collection'

function fields(options: FieldOption[]): FieldDefinition[] {
  return [
    { key: 'title', label: '标题', type: 'string', required: true, group: '基础' },
    { key: 'date', label: '时间', type: 'string', required: true, group: '基础', placeholder: '2026.06 或 2024.09 – 至今' },
    { key: 'category', label: '分类', type: 'select', options, group: '基础' },
    { key: 'subtitle', label: '副标题', type: 'string', group: '基础' },
    { key: 'location', label: '地点', type: 'string', group: '基础' },
    { key: 'description', label: '描述', type: 'text', group: '基础' },
    { key: 'featured', label: '重点里程碑', type: 'boolean', group: '状态' },
  ]
}

function normalizeDate(date: string): string | undefined {
  const parts = date.split(/\s*(?:[–—~]|至(?=\s*\d))\s*|\s+(?:-|to)\s+/i)
  if (parts.length > 2) return
  const normalized: string[] = []
  for (const [index, part] of parts.entries()) {
    if (index === 1 && /^(?:至今|今|现在|present|now|current)$/i.test(part)) {
      normalized.push(part)
      continue
    }
    const match = /^(\d{4})(?:[./-](\d{1,2})(?:[./-](\d{1,2}))?)?$/.exec(part)
    if (!match) return
    const year = Number(match[1])
    const month = Number(match[2] ?? 1)
    const day = Number(match[3] ?? 1)
    if (month < 1 || month > 12 || day < 1 || day > new Date(Date.UTC(year, month, 0)).getUTCDate()) return
    normalized.push([match[1], match[2]?.padStart(2, '0'), match[3]?.padStart(2, '0')].filter(Boolean).join('.'))
  }
  if (normalized.length === 2 && /^\d/.test(normalized[1]!)) {
    const [year, month = 1, day = 1] = normalized[0]!.split('.').map(Number)
    const [endYear, endMonth = 12, endDay = 31] = normalized[1]!.split('.').map(Number)
    if (year! * 10000 + month * 100 + day > endYear! * 10000 + endMonth * 100 + endDay) return
  }
  return normalized.join(' – ')
}

export const timelineType = siteCollectionType({
  id: 'timeline',
  label: '时间线',
  order: 41,
  async fields(context) {
    return fields(await categoryOptions(context, 'timeline', '时间线'))
  },
  validate(values) {
    if (typeof values.date !== 'string') return
    const date = normalizeDate(values.date)
    if (!date) throw new Error('请输入有效时间，例如 2026.06 或 2024.09 – 至今。')
    values.date = date
  },
})

export default definePlugin({
  name: 'content-timeline',
  inject: ['contentTypes', 'host', 'frontmatter'],
  apply(ctx: Context) {
    ctx.effect(() => ctx.contentTypes.register(timelineType))
  },
})
