import {
  Context,
  PluginManager,
  parseComposition,
  type PluginDefinition,
} from '@shirone-studio/kernel'
import {
  AppearanceRegistry,
  ContentTypeRegistry,
  PlatformRegistry,
  SettingsRegistry,
  SyntaxRegistry,
  TemplateRegistry,
} from '@shirone-studio/runtime'
import type { HostBridge, ProjectLayout } from '@shirone-studio/contracts'
import host from '@shirone-studio/plugin-host'
import frontmatter from '@shirone-studio/plugin-frontmatter'
import posts from '@shirone-studio/plugin-content-posts'
import series from '@shirone-studio/plugin-content-series'
import moments from '@shirone-studio/plugin-content-moments'
import about from '@shirone-studio/plugin-content-about'
import timeline from './site-data/timeline'
import games from './site-data/games'
import anime from './site-data/anime'
import pageSettings from './site-data/page-settings'
import templates from '@shirone-studio/plugin-template-posts-algorithm'
import platforms from '@shirone-studio/plugin-platforms'
import lint from '@shirone-studio/plugin-lint'
import preview from '@shirone-studio/plugin-preview'
import git from '@shirone-studio/plugin-git'
import appearance from '@shirone-studio/plugin-appearance'
import composeSource from '../../../compose.yml?raw'

const registry: Record<string, PluginDefinition<unknown>> = {
  '@shirone-studio/plugin-host': host as unknown as PluginDefinition<unknown>,
  '@shirone-studio/plugin-frontmatter': frontmatter as unknown as PluginDefinition<unknown>,
  '@shirone-studio/plugin-content-posts': posts as unknown as PluginDefinition<unknown>,
  '@shirone-studio/plugin-content-series': series as unknown as PluginDefinition<unknown>,
  '@shirone-studio/plugin-content-moments': moments as unknown as PluginDefinition<unknown>,
  '@shirone-studio/plugin-content-about': about as unknown as PluginDefinition<unknown>,
  '@shirone-studio/plugin-content-timeline': timeline as unknown as PluginDefinition<unknown>,
  '@shirone-studio/plugin-content-games': games as unknown as PluginDefinition<unknown>,
  '@shirone-studio/plugin-content-anime': anime as unknown as PluginDefinition<unknown>,
  '@shirone-studio/plugin-content-page-settings': pageSettings as unknown as PluginDefinition<unknown>,
  '@shirone-studio/plugin-template-posts-algorithm': templates as unknown as PluginDefinition<unknown>,
  '@shirone-studio/plugin-platforms': platforms as unknown as PluginDefinition<unknown>,
  '@shirone-studio/plugin-lint': lint as unknown as PluginDefinition<unknown>,
  '@shirone-studio/plugin-preview': preview as unknown as PluginDefinition<unknown>,
  '@shirone-studio/plugin-git': git as unknown as PluginDefinition<unknown>,
  '@shirone-studio/plugin-appearance': appearance as unknown as PluginDefinition<unknown>,
}

export interface StudioApp {
  context: Context
  plugins: PluginManager
}

export const previewFontSize = { min: 10, max: 32, default: 14 } as const

export async function createApp(): Promise<StudioApp> {
  const context = new Context() as Context & {
    contentTypes: ContentTypeRegistry
    syntax: SyntaxRegistry
    templates: TemplateRegistry
    platforms: PlatformRegistry
    appearance: AppearanceRegistry
    settings: SettingsRegistry
    host: HostBridge
  }
  await context.plugin(ContentTypeRegistry)
  await context.plugin(SyntaxRegistry)
  await context.plugin(TemplateRegistry)
  await context.plugin(PlatformRegistry)
  await context.plugin(AppearanceRegistry)
  await context.plugin(SettingsRegistry)

  const plugins = new PluginManager(context, registry, parseComposition(composeSource))
  await plugins.loadAll()
  const failed = plugins.list().filter((plugin) => plugin.state === 'error')
  if (failed.length > 0) {
    throw new Error(
      `插件加载失败：${failed.map((plugin) => `${plugin.name} (${plugin.error})`).join('; ')}`,
    )
  }
  if (plugins.list().some((plugin) => plugin.name === '@shirone-studio/plugin-preview' && plugin.state === 'active')) {
    context.effect(() => context.settings.register({
      plugin: 'preview',
      title: 'Markdown 预览',
      fields: [
        { key: 'fontSize', label: '预览字号（像素）', type: 'number', ...previewFontSize },
        { key: 'highlightCode', label: '预览代码语法高亮', type: 'boolean', default: true },
      ],
    }))
  }
  return { context, plugins }
}

export async function detectLayout(context: Context, root: string): Promise<ProjectLayout> {
  const info = await (context as unknown as { host: HostBridge }).host.detectLayout(root)
  const layout: ProjectLayout = {
    root: info.root,
    mode: info.mode,
    contentRoot: info.contentRoot,
    configRoot: info.configRoot,
    publicRoot: info.publicRoot,
  }
  // Content plugins resolve every path through `context.layout`. Nothing else
  // sets it, so without this assignment each list()/read() throws and the
  // sidebar silently shows "暂无内容" for a project full of posts.
  ;(context as unknown as { layout: ProjectLayout }).layout = layout
  return layout
}
