export type ContentKind = 'markdown-frontmatter' | 'markdown-plain' | 'data-ts'

export type FieldOption = string | { value: string; label: string }

export interface FieldDefinition {
  key: string
  label: string
  type:
    | 'string'
    | 'text'
    | 'date'
    | 'datetime'
    | 'boolean'
    | 'number'
    | 'select'
    | 'tags'
    | 'image'
    | 'icon'
    | 'list'
    | 'object-list'
  group?: string
  required?: boolean
  step?: number | 'any'
  /** Object that owns this field in a TypeScript collection entry. */
  sourceObject?: string
  placeholder?: string
  description?: string
  options?: FieldOption[]
  /** Fill the dropdown from another content type's list, e.g. 'series'. */
  optionsSource?: string
  itemFields?: FieldDefinition[]
  /**
   * Value the new-content form starts with. Called when the form opens, so a
   * field can default to "now" instead of a constant baked at module load.
   */
  default?: () => unknown
}

export interface ContentSummary {
  type: string
  id: string
  title: string
  subtitle?: string
  date?: string
  status?: string
  tags?: string[]
  path: string
}

export interface ContentDocument {
  type: string
  id: string
  path: string
  title: string
  body?: string
  frontmatter?: Record<string, unknown>
  rawFrontmatter?: string
  frontmatterDirty?: boolean
  data?: unknown
  hash?: string
  /**
   * Save even though `hash` no longer matches the file on disk. Used after the
   * editor told the user the file changed externally.
   */
  force?: boolean
  meta: ContentSummary
}

export interface ContentDraft {
  type: string
  title?: string
  slug?: string
  body?: string
  frontmatter?: Record<string, unknown>
  data?: unknown
}

export interface DataCollection {
  fields: FieldDefinition[]
  entries: Record<string, unknown>[]
  notice?: string
}

export interface PageCategory {
  key: string
  label: string
  icon?: string
  description?: string
}

export interface PageSettingsEdit {
  values: Record<string, unknown>
  categories?: (PageCategory & { originalKey?: string })[]
}

export interface PageSettings extends PageSettingsEdit {
  fields: FieldDefinition[]
  categoryDescription?: boolean
  notice?: string
}

export type CollectionEdit =
  | { kind: 'add'; values: Record<string, unknown> }
  | { kind: 'update'; index: number; values: Record<string, unknown> }
  | { kind: 'remove'; index: number }

export interface NewContentProvider {
  id: string
  label: string
  description?: string
  fields?: FieldDefinition[]
  /** Show the platform / problem-number row for this template. */
  platform?: boolean
  create(ctx: unknown, input: Record<string, unknown>): Promise<ContentDraft>
}

export interface ContentTypeDefinition {
  id: string
  label: string
  group: string
  order: number
  kind: ContentKind
  storage: {
    base(layout: ProjectLayout): string
    layout: 'flat' | 'bundle'
    pattern: string
    idFrom: 'filename' | 'directory' | 'field'
  }
  fields?: FieldDefinition[]
  collection?: { edit(doc: ContentDocument, edit: CollectionEdit): Promise<ContentDocument> }
  pageSettings?: { edit(ctx: unknown, doc: ContentDocument, edit: PageSettingsEdit): Promise<ContentDocument> }
  supports: {
    body: boolean
    frontmatter: boolean
    preview: boolean
    lint: boolean
  }
  list(ctx: unknown): Promise<ContentSummary[]>
  read(ctx: unknown, ref: string): Promise<ContentDocument>
  create(ctx: unknown, draft: ContentDraft): Promise<ContentDocument>
  save(ctx: unknown, doc: ContentDocument): Promise<{ path: string; hash?: string }>
  /** Delete an existing document, including its assets when the type owns any. */
  remove?(ctx: unknown, ref: string): Promise<void>
  newContent?: NewContentProvider[]
}

export interface ProjectLayout {
  root: string
  mode: 'npm' | 'source'
  contentRoot: string
  configRoot: string
  publicRoot: string
  repoRoot?: string
}
