import type {
  CollectionEdit, ContentContext, ContentTypeDefinition, DataCollection,
  FieldDefinition, FieldOption, ProjectLayout,
} from '@shirone-studio/contracts'

interface SiteCollection {
  id: string
  label: string
  order: number
  fields(context: ContentContext): Promise<FieldDefinition[]>
  notice?(context: ContentContext): Promise<string>
  validate?(values: Record<string, unknown>, collection: DataCollection, index: number): void
}

function dataDirectory(layout: ProjectLayout): string {
  return layout.mode === 'npm' ? 'shirones/config/data' : 'src/data'
}

export async function readSiteConfig(context: ContentContext, id: string) {
  const { host, layout } = context
  const configDirectory = layout.mode === 'npm' ? 'shirones/config' : 'src/config'
  const configName = id + 'Config'
  const local = configDirectory + '/' + configName + '.ts'
  const path = (await host.stat(layout.root, local)).exists ? local :
    layout.mode === 'npm' ? 'node_modules/shirones/src/config/' + configName + '.ts' : undefined
  const source = path && (path === local || (await host.stat(layout.root, path)).exists)
    ? (await host.readText(layout.root, path)).content : undefined
  return { source, configName, override: await readSiteOverride(context, id) }
}

export async function readSiteOverride(context: ContentContext, id: string): Promise<Record<string, unknown>> {
  const { host, layout } = context
  const directory = layout.mode === 'npm' ? 'shirones/config' : 'src/config'
  const overridePath = directory + '/' + id + '.yaml'
  if ((await host.stat(layout.root, overridePath)).exists) {
    const { content } = await host.readText(layout.root, overridePath)
    return context.frontmatter.split('---\n' + content.replace(/^\uFEFF/, '') + '\n---\n').data
  }
  return {}
}

export async function categoryOptions(context: ContentContext, id: string, label: string): Promise<FieldOption[]> {
  const { source, configName, override } = await readSiteConfig(context, id)
  const config = source === undefined ? { hasCustomItems: false, categories: undefined } :
    (await import('./source')).readConfig(source, configName)
  if (config.hasCustomItems || override.items != null) {
    throw new Error('站点配置提供了自定义' + label + '条目，页面不会使用 ' + id + 'Data。')
  }
  const values = override.categories ?? config.categories ?? []
  if (!Array.isArray(values)) throw new Error(label + '分类配置必须为数组。')
  return values.map((entry) => {
    if (!entry || typeof entry.key !== 'string' || typeof entry.label !== 'string') {
      throw new Error('每个' + label + '分类都需要 key 和 label。')
    }
    return { value: entry.key, label: entry.label }
  })
}

function validatedEdit(definition: SiteCollection, collection: DataCollection, edit: CollectionEdit): CollectionEdit {
  if (edit.kind === 'remove') return edit
  const index = edit.kind === 'update' ? edit.index : -1
  const previous = collection.entries[index]
  const values: Record<string, unknown> = {}
  for (const field of collection.fields) {
    const { key } = field
    const input = edit.values[key]
    let value: unknown = typeof input === 'string' ? input.trim() || undefined : input
    if (field.type === 'boolean') {
      value = input === true || typeof previous?.[key] === 'boolean' ? input === true : undefined
    } else if (field.type === 'number') {
      if (value !== undefined && (typeof value !== 'number' || !Number.isFinite(value))) {
        throw new Error(field.label + '必须是有效数字。')
      }
    } else if (field.type === 'tags') {
      if (value !== undefined && (!Array.isArray(value) || !value.every((tag) => typeof tag === 'string'))) {
        throw new Error(field.label + '必须是文字列表。')
      }
      if (Array.isArray(value) && value.length === 0 && !previous?.[key] && !field.required) value = undefined
    } else if (typeof value !== 'string') {
      value = undefined
    }
    if (value === undefined && field.required) throw new Error('请填写' + field.label + '。')
    if (previous && JSON.stringify(input) === JSON.stringify(previous[key])) continue
    if (field.type === 'select' && value !== undefined &&
      !field.options?.some((option) => (typeof option === 'string' ? option : option.value) === value)) {
      throw new Error('请选择站点配置支持的' + field.label + '。')
    }
    if (value !== undefined || previous && key in previous) values[key] = value
  }
  definition.validate?.(values, collection, index)
  return { ...edit, values }
}

export function siteCollectionType(definition: SiteCollection): ContentTypeDefinition {
  const { id, label, order } = definition
  const filename = id + '.ts'
  const exportName = id + 'Data'
  const dataPath = (layout: ProjectLayout) => dataDirectory(layout) + '/' + filename
  return {
    id, label, group: '页面', order, kind: 'data-ts',
    storage: {
      base: (layout) => layout.root.replace(/[\\/]+$/, '') + '/' + dataDirectory(layout),
      layout: 'flat', pattern: filename, idFrom: 'filename',
    },
    supports: { body: false, frontmatter: false, preview: false, lint: false },
    async list(ctx) {
      const { host, layout } = ctx as ContentContext
      const path = dataPath(layout)
      const file = await host.stat(layout.root, path)
      return file.exists && !file.isDirectory ? [{ type: id, id, title: label, path }] : []
    },
    async read(ctx) {
      const context = ctx as ContentContext
      const path = dataPath(context.layout)
      const file = await context.host.readText(context.layout.root, path)
      const fields = await definition.fields(context)
      const notice = await definition.notice?.(context)
      const { readEntries } = await import('./source')
      return {
        type: id, id, title: label, path, body: file.content, hash: file.hash,
        data: { fields, entries: readEntries(file.content, exportName, fields), notice } satisfies DataCollection,
        meta: { type: id, id, title: label, path },
      }
    },
    async create() {
      throw new Error('请在' + label + '页面添加条目。')
    },
    async save(ctx, doc) {
      const { host, layout } = ctx as ContentContext
      const path = dataPath(layout)
      if (doc.path !== path || doc.body === undefined || !doc.hash) throw new Error(label + '文件尚未加载。')
      const result = await host.writeText(layout.root, path, doc.body, doc.force ? undefined : doc.hash)
      return { path, hash: result.hash }
    },
    collection: {
      async edit(doc, change) {
        const data = doc.data as DataCollection
        const { editEntries, readEntries } = await import('./source')
        const body = editEntries(doc.body!, exportName, validatedEdit(definition, data, change), data.fields)
        return { ...doc, body, data: { ...data, entries: readEntries(body, exportName, data.fields) } }
      },
    },
  }
}
