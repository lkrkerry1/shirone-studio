import { definePlugin, type Context } from '@shirone-studio/kernel'
import '@shirone-studio/runtime'
import type {
  ContentContext, ContentTypeDefinition, FieldDefinition, PageSettings, PageSettingsEdit,
  ProjectLayout,
} from '@shirone-studio/contracts'
import { readSiteOverride } from './collection'

const pages = [
  { id: 'timeline', label: '时间线', categories: true },
  { id: 'games', label: '游戏', categories: true },
  { id: 'anime', label: '番剧', categories: false },
]
const fields: FieldDefinition[] = [
  { key: 'enable', label: '启用页面', type: 'boolean', group: '基础' },
  { key: 'title', label: '页面标题', type: 'string', group: '基础', placeholder: '留空使用主题默认标题' },
  { key: 'description', label: '页面描述', type: 'text', group: '基础', placeholder: '留空使用主题默认描述' },
]
const timelineOrder: FieldDefinition = {
  key: 'order', label: '网页排序方向', type: 'select', group: '基础',
  options: [{ value: 'desc', label: '最新在前' }, { value: 'asc', label: '最早在前' }],
  description: '按事件日期排序。未设置时为最新在前。',
}

function fieldsFor(id: string) {
  return id === 'timeline' ? [...fields, timelineOrder] : fields
}

function pageFor(id: string) {
  const page = pages.find((candidate) => candidate.id === id)
  if (!page) throw new Error('未知的页面配置。')
  return page
}

function directory(layout: ProjectLayout) {
  return layout.mode === 'npm' ? 'shirones/config' : 'src/config'
}

function pathFor(layout: ProjectLayout, id: string) {
  return directory(layout) + '/' + id + 'Config.ts'
}

function summary(layout: ProjectLayout, page: (typeof pages)[number]) {
  return { type: 'page-settings', id: page.id, title: page.label, path: pathFor(layout, page.id) }
}

function validateCategories(edit: NonNullable<PageSettingsEdit['categories']>, previous: PageSettings['categories']) {
  const keys = new Set<string>()
  const originalKeys = new Set(previous?.map((category) => category.key))
  const seenOriginals = new Set<string>()
  return edit.map((category) => {
    const original = category.originalKey
    const old = previous?.find(({ key }) => key === original)
    const key = category.key === old?.key ? category.key : category.key.trim()
    const label = category.label === old?.label ? category.label : category.label.trim()
    if (!key || /\s/.test(key) || !label) throw new Error('分类需要不含空格的标识和显示名称。')
    if (keys.has(key)) throw new Error('分类标识已存在：' + key)
    keys.add(key)
    if (original && (!originalKeys.has(original) || seenOriginals.has(original))) {
      throw new Error('分类列表已变更，请重新打开页面设置。')
    }
    if (original) seenOriginals.add(original)
    const icon = category.icon === old?.icon ? category.icon : category.icon?.trim() || undefined
    const description = category.description === old?.description ? category.description : category.description?.trim() || undefined
    return { key, label, originalKey: original, icon, description }
  })
}

async function checkCategoryReferences(
  context: ContentContext,
  id: string,
  config: string,
  removed: Set<string>,
  override: Record<string, unknown>,
) {
  if (!removed.size) return
  const parser = await import('./source')
  const references = parser.referencedConfigCategories(config, id + 'Config')
  const { host, layout } = context
  const dataPath = (layout.mode === 'npm' ? 'shirones/config/data' : 'src/data') + '/' + id + '.ts'
  if ((await host.stat(layout.root, dataPath)).exists) {
    const { content } = await host.readText(layout.root, dataPath)
    const categories = parser.readEntries(content, id + 'Data', [{ key: 'category', label: '分类', type: 'string' }])
    for (const { category } of categories) if (typeof category === 'string') references.push(category)
  }
  if (Array.isArray(override.items)) {
    for (const entry of override.items) if (typeof entry?.category === 'string') references.push(entry.category)
  }
  const blocked = [...new Set(references.filter((key) => removed.has(key)))]
  if (blocked.length) throw new Error('以下分类仍被条目引用，请先调整条目的分类：' + blocked.join('、'))
}

export const pageSettingsType: ContentTypeDefinition = {
  id: 'page-settings', label: '页面配置', group: '配置', order: 44, kind: 'data-ts',
  storage: { base: (layout) => layout.root + '/' + directory(layout), layout: 'flat', pattern: '*Config.ts', idFrom: 'filename' },
  supports: { body: false, frontmatter: false, preview: false, lint: false },
  async list(ctx) {
    const { host, layout } = ctx as ContentContext
    const entries = pages.map((page) => summary(layout, page))
    const stats = await Promise.all(entries.map(({ path }) => host.stat(layout.root, path)))
    return entries.filter((_, index) => stats[index]?.exists && !stats[index]?.isDirectory)
  },
  async read(ctx, id) {
    const context = ctx as ContentContext
    const page = pageFor(id)
    const meta = summary(context.layout, page)
    const { content, hash } = await context.host.readText(context.layout.root, meta.path)
    const override = await readSiteOverride(context, id)
    const available = fieldsFor(id)
    const visible = available.filter((field) => !Object.hasOwn(override, field.key))
    const withCategories = page.categories && !Object.hasOwn(override, 'categories')
    const parser = await import('./source')
    const data = parser.readPageSettings(content, id + 'Config', withCategories)
    const hiddenFields = visible.length !== available.length || page.categories && !withCategories
    const settings: PageSettings = {
      fields: visible,
      values: data.values,
      categories: data.categories?.map((category) => ({ ...category, originalKey: category.key })),
      categoryDescription: id === 'games',
      notice: hiddenFields ? '部分设置由 ' + id + '.yaml 覆盖，请在该文件中修改。' : undefined,
    }
    return { ...meta, body: content, hash, data: settings, meta }
  },
  async create() { throw new Error('请打开站点现有的页面配置。') },
  async save(ctx, doc) {
    const context = ctx as ContentContext
    const { host, layout } = context
    const page = pageFor(doc.id)
    const path = pathFor(layout, page.id)
    if (doc.path !== path || doc.body === undefined || !doc.hash) throw new Error('页面配置尚未加载。')
    const disk = await host.readText(layout.root, path)
    if (!doc.force && disk.hash !== doc.hash) throw new Error('CONFLICT')
    const parser = await import('./source')
    const override = await readSiteOverride(context, page.id)
    const withCategories = page.categories && !Object.hasOwn(override, 'categories')
    const before = parser.readPageSettings(disk.content, page.id + 'Config', withCategories)
    const after = parser.readPageSettings(doc.body, page.id + 'Config', withCategories)
    for (const { key } of fieldsFor(page.id)) {
      if (Object.hasOwn(override, key) && before.values[key] !== after.values[key]) {
        throw new Error('该设置已由 ' + page.id + '.yaml 覆盖，请重新加载。')
      }
    }
    if (page.categories && !withCategories && (doc.data as PageSettings).categories !== undefined) {
      throw new Error('分类已由 ' + page.id + '.yaml 覆盖，请重新加载。')
    }
    const nextKeys = new Set(after.categories?.map(({ key }) => key))
    const removed = new Set(before.categories?.map(({ key }) => key).filter((key) => !nextKeys.has(key)))
    await checkCategoryReferences(context, page.id, disk.content, removed, override)
    const result = await host.writeText(layout.root, path, doc.body, disk.hash)
    return { path, hash: result.hash }
  },
  pageSettings: {
    async edit(ctx, doc, edit) {
      const context = ctx as ContentContext
      const page = pageFor(doc.id)
      const data = doc.data as PageSettings
      const values: Record<string, unknown> = {}
      for (const { key } of data.fields) {
        const value = edit.values[key]
        if (key === 'order') {
          if (value === 'asc' || value === 'desc') values[key] = value
          if (value === '') values[key] = undefined
        } else if (key === 'enable') {
          if (typeof value === 'boolean') values[key] = value
        } else if (typeof value === 'string') {
          const fallback = '$t:' + page.id + (key === 'description' ? 'Banner' : '')
          values[key] = value === data.values[key] ? value : value.trim() || fallback
        }
      }
      const categories = data.categories && edit.categories
        ? validateCategories(edit.categories, data.categories) : undefined
      if (categories) {
        const finalKeys = new Set(categories.map(({ key }) => key))
        const removed = new Set(data.categories!.map(({ key }) => key).filter((key) => !finalKeys.has(key)))
        if (removed.size) {
          await checkCategoryReferences(context, page.id, doc.body!, removed, await readSiteOverride(context, page.id))
        }
      }
      const parser = await import('./source')
      const body = parser.editPageSettings(doc.body!, page.id + 'Config', { values, categories })
      const next = parser.readPageSettings(body, page.id + 'Config', data.categories !== undefined)
      return {
        ...doc, body,
        data: { ...data, ...next, categories: next.categories?.map((category) => ({ ...category, originalKey: category.key })) },
      }
    },
  },
}

export default definePlugin({
  name: 'content-page-settings',
  inject: ['contentTypes', 'host', 'frontmatter'],
  apply(ctx: Context) {
    ctx.effect(() => ctx.contentTypes.register(pageSettingsType))
  },
})
