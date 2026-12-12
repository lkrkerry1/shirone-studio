import ts from 'typescript'
import type { CollectionEdit, FieldDefinition, PageCategory, PageSettingsEdit } from '@shirone-studio/contracts'

type Edit = { from: number; to: number; text: string }

function parse(source: string): ts.SourceFile {
  const file = ts.createSourceFile('site-data.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const diagnostics = (file as ts.SourceFile & { parseDiagnostics: readonly ts.Diagnostic[] }).parseDiagnostics
  if (diagnostics.length) throw new Error('TypeScript 文件存在语法错误，请先修正再编辑。')
  return file
}

function unwrap(node: ts.Expression | undefined): ts.Expression | undefined {
  while (node && (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node))) {
    node = node.expression
  }
  return node
}

function initializer(file: ts.SourceFile, name: string): ts.Expression | undefined {
  for (const statement of file.statements) {
    if (!ts.isVariableStatement(statement) || !statement.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) continue
    for (const declaration of statement.declarationList.declarations) {
      if (ts.isIdentifier(declaration.name) && declaration.name.text === name) return unwrap(declaration.initializer)
    }
  }
}

function properties(object: ts.ObjectLiteralExpression): Map<string, ts.PropertyAssignment> {
  const list = new Map<string, ts.PropertyAssignment>()
  for (const property of object.properties) {
    if (!ts.isPropertyAssignment(property) ||
      !(ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))) {
      throw new Error('数据条目必须使用普通属性，展开、计算属性和简写属性暂不支持。')
    }
    if (list.has(property.name.text)) throw new Error('数据条目存在重复属性：' + property.name.text)
    list.set(property.name.text, property)
  }
  return list
}

function literal(node: ts.Expression): unknown {
  const value = unwrap(node)!
  if (ts.isStringLiteralLike(value)) return value.text
  if (ts.isNumericLiteral(value)) return Number(value.text)
  if (value.kind === ts.SyntaxKind.TrueKeyword) return true
  if (value.kind === ts.SyntaxKind.FalseKeyword) return false
  if (ts.isArrayLiteralExpression(value)) return value.elements.map(literal)
  throw new Error('可编辑字段必须使用字符串、数字、布尔值或字面量数组。')
}

function collection(source: string, exportName: string) {
  const file = parse(source)
  const array = initializer(file, exportName)
  if (!array || !ts.isArrayLiteralExpression(array)) throw new Error('找不到可编辑的 ' + exportName + ' 数组。')
  const entries = array.elements.map((node) => {
    if (!ts.isObjectLiteralExpression(node)) throw new Error(exportName + ' 的条目必须是对象字面量。')
    return node
  })
  return { file, array, entries }
}

export function readEntries(source: string, exportName: string, fields: FieldDefinition[]): Record<string, unknown>[] {
  return collection(source, exportName).entries.map((entry) => {
    const props = properties(entry)
    return Object.fromEntries(fields.flatMap(({ key, sourceObject }) => {
      const nested = sourceObject ? objectProperty(props, sourceObject) : undefined
      const property = sourceObject ? nested && properties(nested).get(key) : props.get(key)
      return property ? [[key, literal(property.initializer)]] : []
    }))
  })
}

function objectProperty(props: Map<string, ts.PropertyAssignment>, key: string) {
  const expression = unwrap(props.get(key)?.initializer)
  if (expression && !ts.isObjectLiteralExpression(expression)) throw new Error(key + ' 必须是对象字面量。')
  return expression
}

function configObject(file: ts.SourceFile, name: string) {
  const value = initializer(file, name)
  const config = value && ts.isCallExpression(value) && ts.isIdentifier(value.expression) &&
    value.expression.text === 'withUserConfig' ? unwrap(value.arguments[1]) : value
  if (!config || !ts.isObjectLiteralExpression(config)) throw new Error('无法读取 ' + name + ' 的字面量配置。')
  return config
}

function configProperties(source: string, name: string) {
  return properties(configObject(parse(source), name))
}

export function readConfig(source: string, name: string): { categories?: unknown[]; hasCustomItems: boolean } {
  const props = configProperties(source, name)
  const categories = unwrap(props.get('categories')?.initializer)
  const hasCustomItems = props.has('items')
  if (!categories) return { hasCustomItems }
  if (!ts.isArrayLiteralExpression(categories)) throw new Error('分类必须为字面量数组。')
  return {
    hasCustomItems,
    categories: categories.elements.map((element) => {
      if (!ts.isObjectLiteralExpression(element)) throw new Error('分类必须为对象字面量。')
      const propertiesByName = properties(element)
      return Object.fromEntries(['key', 'label'].map((key) => {
        const property = propertiesByName.get(key)
        return [key, property ? literal(property.initializer) : undefined]
      }))
    }),
  }
}

export function readAnimeSource(source: string): Record<string, unknown> {
  const configured = objectProperty(configProperties(source, 'animeConfig'), 'source')
  if (!configured) return {}
  return Object.fromEntries([...properties(configured)]
    .filter(([key]) => key === 'kind' || key === 'provider' || key === 'file')
    .map(([key, property]) => [key, literal(property.initializer)]))
}

const pageKeys = ['enable', 'title', 'description']
const categoryKeys = ['key', 'label', 'icon', 'description'] as const

function configArray(object: ts.ObjectLiteralExpression, key: string) {
  const value = unwrap(properties(object).get(key)?.initializer)
  if (value && !ts.isArrayLiteralExpression(value)) throw new Error(key + ' 必须是字面量数组。')
  return value
}

function categoryObjects(object: ts.ObjectLiteralExpression) {
  return configArray(object, 'categories')?.elements.map((node) => {
    if (!ts.isObjectLiteralExpression(node)) throw new Error('分类必须为对象字面量。')
    return node
  }) ?? []
}

export function readPageSettings(source: string, name: string, withCategories: boolean) {
  const config = configObject(parse(source), name)
  const props = properties(config)
  const keys = name === 'timelineConfig' ? [...pageKeys, 'order'] : pageKeys
  const values = Object.fromEntries(keys.flatMap((key) => {
    const property = props.get(key)
    if (!property) return []
    const value = literal(property.initializer)
    if (typeof value !== (key === 'enable' ? 'boolean' : 'string')) throw new Error(key + ' 的值类型无效。')
    return [[key, value]]
  }))
  const categories = withCategories ? categoryObjects(config).map((object) => {
    const props = properties(object)
    const data = Object.fromEntries(categoryKeys.flatMap((key) => {
      const property = props.get(key)
      if (!property) return []
      const value = literal(property.initializer)
      if (typeof value !== 'string') throw new Error('分类的 ' + key + ' 必须是文本。')
      return [[key, value]]
    }))
    if (!data.key || !data.label) throw new Error('每个分类都需要 key 和 label。')
    return data as unknown as PageCategory
  }) : undefined
  return { values, categories }
}

export function referencedConfigCategories(source: string, name: string): string[] {
  const items = configArray(configObject(parse(source), name), 'items')
  return items?.elements.flatMap((item) => {
    if (!ts.isObjectLiteralExpression(item)) throw new Error('无法检查自定义条目的分类引用。')
    const category = properties(item).get('category')
    const key = category && literal(category.initializer)
    return typeof key === 'string' ? [key] : []
  }) ?? []
}

export function editPageSettings(source: string, name: string, edit: PageSettingsEdit): string {
  const locate = (file: ts.SourceFile) => configObject(file, name)
  let changed = editObject(source, locate, edit.values)
  if (!edit.categories) return changed
  const retained = new Map(edit.categories.flatMap((category) =>
    category.originalKey ? [[category.originalKey, category] as const] : []))
  const nodes = categoryObjects(locate(parse(changed)))
  // Work backwards so earlier categories keep their original index.
  for (let index = nodes.length - 1; index >= 0; index--) {
    const locateCategory = (file: ts.SourceFile) => categoryObjects(locate(file))[index]!
    const key = literal(properties(nodes[index]!).get('key')!.initializer) as string
    const next = retained.get(key)
    if (next) {
      changed = editObject(changed, locateCategory, Object.fromEntries(categoryKeys.map((key) => [key, next[key]])))
    } else {
      const file = parse(changed)
      changed = apply(changed, remove(file, locateCategory(file)))
    }
  }
  const additions = edit.categories.filter((category) => !category.originalKey).map((category) =>
    '{ ' + categoryKeys.filter((key) => category[key] !== undefined)
      .map((key) => key + ': ' + encoded(category[key])).join(', ') + ' }')
  if (!additions.length) return changed
  const file = parse(changed)
  const array = configArray(locate(file), 'categories')
  if (array) return append(file, array, array.elements, additions)
  return editObject(changed, locate, { categories: edit.categories.map(({ originalKey: _, ...category }) => category) })
}

function commaAfter(file: ts.SourceFile, node: ts.Node): Edit | undefined {
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, ts.LanguageVariant.Standard, file.text)
  scanner.setTextPos(node.end)
  if (scanner.scan() === ts.SyntaxKind.CommaToken) {
    return { from: scanner.getTokenPos(), to: scanner.getTextPos(), text: '' }
  }
}

function remove(file: ts.SourceFile, node: ts.Node): Edit[] {
  const comma = commaAfter(file, node)
  const edit = { from: node.getStart(file), to: node.end, text: '' }
  return comma ? [edit, comma] : [edit]
}

function apply(source: string, edits: Edit[]): string {
  for (const edit of edits.sort((a, b) => b.from - a.from || b.to - a.to)) {
    source = source.slice(0, edit.from) + edit.text + source.slice(edit.to)
  }
  return source
}

function append(
  file: ts.SourceFile,
  container: ts.ArrayLiteralExpression | ts.ObjectLiteralExpression,
  items: ts.NodeArray<ts.Node>,
  additions: string[],
): string {
  if (!additions.length) return file.text
  const source = file.text
  const close = container.end - 1
  const lineStart = source.lastIndexOf('\n', close - 1) + 1
  const closingIndent = source.slice(lineStart, close)
  const eol = source.includes('\r\n') ? '\r\n' : '\n'
  const edits: Edit[] = []
  const last = items[items.length - 1]
  if (last && !items.hasTrailingComma) edits.push({ from: last.end, to: last.end, text: ',' })

  if (/^[ \t]*$/.test(closingIndent)) {
    const first = items[0]?.getStart(file)
    const firstIndent = first === undefined ? '' : source.slice(source.lastIndexOf('\n', first - 1) + 1, first)
    const indent = /^[ \t]+$/.test(firstIndent) ? firstIndent : closingIndent + '\t'
    const text = additions.map((addition) => indent + addition + ',' + eol).join('')
    edits.push({ from: lineStart, to: lineStart, text })
  } else {
    // Combine at the same position when the last item touches the closing bracket.
    const text = ' ' + additions.join(', ') + ' '
    if (last?.end === close && !items.hasTrailingComma) edits[0]!.text += text
    else edits.push({ from: close, to: close, text })
  }
  return apply(source, edits)
}

function encoded(value: unknown): string {
  return JSON.stringify(value)
}

export function editEntries(source: string, exportName: string, change: CollectionEdit, form: FieldDefinition[]): string {
  const { file, array, entries } = collection(source, exportName)
  if (change.kind === 'remove') {
    const entry = entries[change.index]
    if (!entry) throw new Error('该条目已不存在。')
    return apply(source, remove(file, entry))
  }
  const values = { ...change.values }
  const groups = new Map<string, Record<string, unknown>>()
  for (const { key, sourceObject } of form) {
    if (!sourceObject || !Object.hasOwn(values, key)) continue
    const group = groups.get(sourceObject) ?? {}
    group[key] = values[key]
    groups.set(sourceObject, group)
    delete values[key]
  }
  if (change.kind === 'add') {
    for (const [key, group] of groups) values[key] = group
    const fields = Object.entries(values).map(([key, value]) => key + ': ' + encoded(value))
    return append(file, array, array.elements, ['{ ' + fields.join(', ') + ' }'])
  }
  const locateEntry = (file: ts.SourceFile) => {
    const array = initializer(file, exportName) as ts.ArrayLiteralExpression
    const entry = array.elements[change.index]
    if (!entry || !ts.isObjectLiteralExpression(entry)) throw new Error('该条目已不存在。')
    return entry
  }
  for (const [key, group] of groups) {
    const nested = objectProperty(properties(locateEntry(parse(source))), key)
    if (Object.values(group).every((value) => value === undefined)) {
      values[key] = undefined
    } else if (nested) {
      source = editObject(source, (file) => objectProperty(properties(locateEntry(file)), key)!, group)
    } else {
      values[key] = group
    }
  }
  return editObject(source, locateEntry, values)
}

function editObject(
  source: string,
  locate: (file: ts.SourceFile) => ts.ObjectLiteralExpression,
  values: Record<string, unknown>,
): string {
  if (!Object.keys(values).length) return source
  const file = parse(source)
  const props = properties(locate(file))
  const edits: Edit[] = []
  const additions: string[] = []
  for (const [key, value] of Object.entries(values)) {
    const property = props.get(key)
    if (!property) {
      if (value !== undefined) additions.push(key + ': ' + encoded(value))
    } else if (value === undefined) {
      edits.push(...remove(file, property))
    } else if (JSON.stringify(literal(property.initializer)) !== encoded(value)) {
      edits.push({ from: property.initializer.getStart(file), to: property.initializer.end, text: encoded(value) })
    }
  }
  const edited = apply(source, edits)
  if (!additions.length) return edited
  const updated = parse(edited)
  const object = locate(updated)
  return append(updated, object, object.properties, additions)
}
