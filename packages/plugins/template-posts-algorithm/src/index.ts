import { definePlugin } from '@shirone-studio/kernel'
import type { Context } from '@shirone-studio/kernel'
import '@shirone-studio/runtime'
import type { ContestProblem, ContentDraft, FieldDefinition } from '@shirone-studio/contracts'
import type { ContentTemplate } from '@shirone-studio/runtime'

export const NAME = 'template-posts-algorithm'
const DEFAULT_CODE_LANGUAGE = 'cpp'
const DEFAULT_ARTICLE_LANGUAGE = 'zh_CN'

const commonFields: FieldDefinition[] = [
  { key: 'title', label: '标题', type: 'string', required: true },
  { key: 'slug', label: 'slug', type: 'string', required: true },
  { key: 'description', label: '摘要', type: 'text' },
  { key: 'tags', label: '标签', type: 'tags' },
]

const seriesFields: FieldDefinition[] = [
  { key: 'series', label: '系列', type: 'select', optionsSource: 'series' },
  { key: 'seriesOrder', label: '系列序号', type: 'number' },
]

function asString(input: Record<string, unknown>, key: string): string {
  const value = input[key]
  return typeof value === 'string' ? value : ''
}

function asTags(input: Record<string, unknown>): string[] {
  const value = input.tags
  if (Array.isArray(value)) return value.filter((tag): tag is string => typeof tag === 'string')
  if (typeof value === 'string') {
    return value.split(/[,，]/).map((tag) => tag.trim()).filter(Boolean)
  }
  return []
}

function baseDraft(
  ctx: unknown,
  input: Record<string, unknown>,
  category: '题解' | '笔记' | '随笔',
  body: string,
  extras: Record<string, unknown> = {},
): ContentDraft {
  const series = asString(input, 'series')
  const seriesOrder = input.seriesOrder
  return {
    type: 'posts',
    title: asString(input, 'title'),
    slug: asString(input, 'slug'),
    body,
    frontmatter: {
      title: asString(input, 'title'),
      description: asString(input, 'description'),
      tags: asTags(input),
      category,
      lang: settingText(ctx, 'language', DEFAULT_ARTICLE_LANGUAGE),
      draft: (ctx as Context | undefined)?.settings?.read(NAME, 'draft') !== false,
      ...(series ? { series } : {}),
      ...(typeof seriesOrder === 'number' ? { seriesOrder } : {}),
      ...extras,
    },
  }
}

function settingText(ctx: unknown, key: string, fallback: string): string {
  const value = (ctx as Context | undefined)?.settings?.read(NAME, key)
  return typeof value === 'string' ? value.trim() || fallback : fallback
}

function algorithmCodeLanguage(ctx: unknown): string {
  const language = settingText(ctx, 'codeLanguage', DEFAULT_CODE_LANGUAGE)
  return /^[\w+#.-]+$/.test(language) ? language : DEFAULT_CODE_LANGUAGE
}

const singleProblem: ContentTemplate = {
  id: 'algorithm/single-problem',
  label: '单题题解',
  contentType: 'posts',
  description: '来源引用 + 题意 + 思路 + C++ 代码',
  fields: [...commonFields, ...seriesFields],
  platform: true,
  build(ctx, input) {
    const source = input.problemUrl
      ? `> 来源：[${asString(input, 'platformName')} ${asString(input, 'problemId')}](${asString(input, 'problemUrl')})`
      : '> 来源：'
    return baseDraft(
      ctx,
      input,
      '题解',
      [
        source,
        '',
        '**题意：** ',
        '',
        '## 思路',
        '',
        '',
        '## 代码',
        '',
        '```' + algorithmCodeLanguage(ctx),
        '',
        '```',
        '',
      ].join('\n'),
    )
  },
}

function contestSection(heading: string, language: string): string {
  return [heading, '', '**题意：** ', '', '思路：', '', '```' + language, '', '```', ''].join('\n')
}

function problemHeading(problem: ContestProblem, platform: string): string {
  const separator = platform === 'codeforces' ? '. ' : platform === 'atcoder' ? ' - ' : ' '
  const label = (problem.index + separator + problem.title)
    .replace(/\s+/g, ' ')
    .replace(/[\\[\]`*_<>~&]/g, '\\$&')
  return `## [${label}](${problem.url})`
}

export function contestProblemSections(problems: ContestProblem[], platform: string, ctx?: unknown): string {
  const language = algorithmCodeLanguage(ctx)
  return problems.map((problem) => contestSection(problemHeading(problem, platform), language)).join('\n')
}

const contest: ContentTemplate = {
  id: 'algorithm/contest',
  label: '整赛题解',
  contentType: 'posts',
  description: '开场段 + 多题小节骨架',
  fields: [...commonFields, ...seriesFields],
  platform: true,
  contest: true,
  build(ctx, input) {
    const problems = input.contestProblems as ContestProblem[] | undefined
    const platform = asString(input, 'contestPlatform')
    const language = algorithmCodeLanguage(ctx)
    const sections = problems
      ? contestProblemSections(problems, platform, ctx)
      : [contestSection('## 题目 A', language), contestSection('## 题目 B', language)].join('\n')
    const source = asString(input, 'problemUrl')
    return baseDraft(
      ctx,
      input,
      '题解',
      [
        '（开场段：比赛性质、题量、赛时成绩、整体难度、本文覆盖范围。）',
        '',
        ...(source ? [`> 比赛：[${asString(input, 'platformName')}](${source})`, ''] : []),
        sections,
      ].join('\n'),
    )
  },
}

const board: ContentTemplate = {
  id: 'algorithm/board',
  label: '模板 / 板子笔记',
  contentType: 'posts',
  description: '使用说明 + 模板代码',
  fields: [...commonFields, ...seriesFields],
  build(ctx, input) {
    return baseDraft(
      ctx,
      input,
      '笔记',
      [
        '（使用说明：前置定义、下标约定、复杂度。）',
        '',
        '## 模板代码',
        '',
        '```' + algorithmCodeLanguage(ctx),
        '',
        '```',
        '',
        '## 使用示例',
        '',
      ].join('\n'),
    )
  },
}

const essay: ContentTemplate = {
  id: 'essay',
  label: '随笔',
  contentType: 'posts',
  description: '轻量随笔 / 工具折腾',
  fields: [...commonFields, ...seriesFields],
  build(ctx, input) {
    return baseDraft(ctx, input, '随笔', ['（正文）', ''].join('\n'))
  },
}

export const inject = ['templates', 'settings']

export function apply(ctx: Context): void {
  ctx.effect(() => ctx.settings.register({
    plugin: NAME,
    title: '算法文章模板',
    fields: [
      { key: 'codeLanguage', label: '代码块语言', type: 'string', default: DEFAULT_CODE_LANGUAGE, description: '例如 cpp、python 或 rust，适用于新建模板和追加比赛题目。' },
      { key: 'language', label: '文章语言', type: 'string', default: DEFAULT_ARTICLE_LANGUAGE },
      { key: 'draft', label: '新建时设为草稿', type: 'boolean', default: true },
    ],
  }))
  for (const template of [singleProblem, contest, board, essay]) {
    ctx.effect(() => ctx.templates.register(template))
  }
}

export default definePlugin({ name: NAME, inject, apply })
export { singleProblem, contest, board, essay }
