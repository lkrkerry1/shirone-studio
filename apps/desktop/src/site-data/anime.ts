import { definePlugin, type Context } from '@shirone-studio/kernel'
import '@shirone-studio/runtime'
import { readSiteConfig, siteCollectionType } from './collection'

export const animeType = siteCollectionType({
  id: 'anime',
  label: '番剧',
  order: 43,
  async fields() {
    return [
      { key: 'title', label: '标题', type: 'string', required: true, group: '基础' },
      { key: 'year', label: '放送年份', type: 'string', required: true, group: '基础' },
      { key: 'studio', label: '制作公司', type: 'string', group: '基础' },
      { key: 'genres', label: '题材标签', type: 'tags', group: '基础' },
      { key: 'description', label: '短评', type: 'text', group: '基础' },
      {
        key: 'status', label: '观看状态', type: 'select', required: true, group: '状态',
        options: [
          { value: 'watching', label: '在看' },
          { value: 'completed', label: '看完' },
          { value: 'planned', label: '想看' },
          { value: 'onHold', label: '搁置' },
          { value: 'dropped', label: '弃番' },
        ],
      },
      { key: 'rating', label: '评分（0–10）', type: 'number', step: 'any', required: true, group: '状态' },
      { key: 'watched', label: '已看集数', type: 'number', sourceObject: 'progress', group: '状态' },
      { key: 'total', label: '总集数', type: 'number', sourceObject: 'progress', group: '状态' },
      { key: 'cover', label: '封面路径或 URL', type: 'image', group: '内容关联' },
      { key: 'link', label: '相关链接', type: 'string', group: '内容关联' },
    ]
  },
  async notice(context) {
    try {
      const { source, override } = await readSiteConfig(context, 'anime')
      const defaults = source === undefined ? {} : (await import('./source')).readAnimeSource(source)
      const configured = { ...defaults, ...(override.source as Record<string, unknown> | undefined) }
      if (configured.kind === undefined || configured.kind === 'local') return '站点数据源：本地收藏。'
      if (configured.kind === 'snapshot') {
        const { provider, file } = configured
        const name = provider === 'bangumi' ? 'Bangumi' : provider === 'bilibili' ? 'Bilibili' :
          typeof file === 'string' && /^[\w-]+\.json$/.test(file.trim()) ? file.trim() : ''
        return name
          ? '站点优先读取外部快照（' + name + '）。这里编辑本地收藏，是否在站点显示取决于快照和回退设置。'
          : '站点配置了外部快照，但没有可识别的来源。这里编辑本地收藏。'
      }
    } catch {
      // A computed configuration does not prevent editing the local data file.
    }
    return '无法确认站点的数据源。这里编辑本地收藏。'
  },
  validate(values, collection, index) {
    const rating = values.rating
    if (typeof rating === 'number' && (rating < 0 || rating > 10)) throw new Error('番剧评分须为 0–10 分。')
    if (index < 0) values.genres ??= []
    if (!Object.hasOwn(values, 'watched') && !Object.hasOwn(values, 'total')) return
    const previous = collection.entries[index]
    const watched = Object.hasOwn(values, 'watched') ? values.watched : previous?.watched
    const total = Object.hasOwn(values, 'total') ? values.total : previous?.total
    if (watched === undefined && total === undefined) return
    if (typeof watched !== 'number' || typeof total !== 'number' ||
      !Number.isSafeInteger(watched) || !Number.isSafeInteger(total) ||
      watched < 0 || total <= 0 || watched > total) {
      throw new Error('请填写两个整数集数，总集数须大于 0，已看集数须在 0 到总集数之间。清空两项可移除进度。')
    }
  },
})

export default definePlugin({
  name: 'content-anime',
  inject: ['contentTypes', 'host', 'frontmatter'],
  apply(ctx: Context) {
    ctx.effect(() => ctx.contentTypes.register(animeType))
  },
})
