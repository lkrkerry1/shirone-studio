import { expect, it } from 'vitest'
import type { ContentContext, PageSettings } from '@shirone-studio/contracts'
import { splitFrontmatter } from '../../../../packages/plugins/frontmatter/src/codec'
import { pageSettingsType as type } from './page-settings'

it('saves Timeline order with no other source changes and respects YAML overrides', async () => {
  const { context, files } = fixture()
  const path = 'shirones/config/timelineConfig.ts'
  const source = 'export const timelineConfig = { enable: true, order: "desc", categories: [] };'
  files.set(path, source)
  const doc = await type.read(context, 'timeline')
  expect((doc.data as PageSettings).values.order).toBe('desc')
  const next = await type.pageSettings!.edit(context, doc, { values: { order: 'asc' } })
  await type.save(context, next)
  expect(files.get(path)).toBe(source.replace('"desc"', '"asc"'))
  files.set('shirones/config/timeline.yaml', 'order: desc\n')
  const overlaid = await type.read(context, 'timeline')
  expect((overlaid.data as PageSettings).fields.map(({ key }) => key)).not.toContain('order')
})

const games = 'shirones/config/gamesConfig.ts'
const gamesData = 'shirones/config/data/games.ts'
const gamesOverride = 'shirones/config/games.yaml'
const anime = 'shirones/config/animeConfig.ts'
const config = [
  'export const gamesConfig = withUserConfig("games", {',
  '  enable: true,',
  '  title: "$t:games",',
  '  description: "$t:gamesBanner",',
  '  // Category options',
  '  categories: [',
  '    { key: "rhythm", label: "Rhythm", custom: iconOptions },',
  '    { key: "casual", label: "Casual", icon: "custom:casual" },',
  '  ],',
  '  disabledIds: [],',
  '});',
  '',
].join('\r\n')

function fixture(mode = 'npm') {
  const files = new Map<string, string>()
  const context = {
    layout: { mode, root: '/site' },
    frontmatter: { split: splitFrontmatter },
    host: {
      async stat(_root: string, file: string) {
        return { exists: files.has(file), isDirectory: false }
      },
      async readText(_root: string, file: string) {
        return { content: files.get(file), hash: files.get(file) }
      },
      async writeText(_root: string, file: string, content: string, expected: string) {
        if (files.get(file) !== expected) throw new Error('CONFLICT')
        files.set(file, content)
        return { hash: content }
      },
    },
  } as unknown as ContentContext
  return { context, files }
}

it('opens only project-owned configs and preserves anime source options', async () => {
  const { context, files } = fixture()
  const source = 'export const animeConfig = { title: "Collection", source: { kind: "snapshot" } };'
  files.set(anime, source)
  files.set('node_modules/shirones/src/config/gamesConfig.ts', config)
  expect((await type.list(context)).map(({ path }) => path)).toEqual([anime])
  const doc = await type.read(context, 'anime')
  expect((doc.data as PageSettings).categories).toBeUndefined()
  const next = await type.pageSettings!.edit(context, doc, { values: { title: '  ', enable: false } })
  await type.save(context, next)
  expect(files.get(anime)).toMatch(/^export const animeConfig = \{ title: "\$t:anime", source: \{ kind: "snapshot" \}, +enable: false \};$/)

  const local = fixture('source')
  local.files.set('src/config/gamesConfig.ts', config)
  expect((await type.list(local.context)).map(({ path }) => path)).toEqual(['src/config/gamesConfig.ts'])
})

it('edits categories without overwriting comments and unknown properties', async () => {
  const { context, files } = fixture()
  files.set(games, config)
  const doc = await type.read(context, 'games')
  const data = doc.data as PageSettings
  const next = await type.pageSettings!.edit(context, doc, {
    values: { enable: false, title: ' Games ' },
    categories: [{ ...data.categories![0]!, key: 'music' }, { key: 'rpg', label: 'RPG' }],
  })
  expect(next.body).toContain('enable: false,\r\n  title: "Games",')
  expect(next.body).toContain('// Category options\r\n  categories: [\r\n    { key: "music", label: "Rhythm", custom: iconOptions },')
  expect(next.body).toContain('{ key: "rpg", label: "RPG" },\r\n  ],\r\n  disabledIds: [],')
  await type.save(context, next)
  expect((await type.read(context, 'games')).data).toMatchObject({ categories: [{ key: 'music' }, { key: 'rpg' }] })
  await expect(type.save(context, next)).rejects.toThrow('CONFLICT')
})

it('blocks key removal for local, inline, and YAML item references, including new references before save', async () => {
  const { context, files } = fixture()
  files.set(games, config.replace('  disabledIds: [],', '  items: [{ category: "rhythm" }],'))
  const doc = await type.read(context, 'games')
  const data = doc.data as PageSettings
  const edit = (removed: string) => type.pageSettings!.edit(context, doc, {
    values: {}, categories: data.categories!.filter(({ key }) => key !== removed),
  })
  await expect(edit('rhythm')).rejects.toThrow(/分类仍被条目引用.*：rhythm/)
  files.set(gamesOverride, 'items:\n  - category: casual\n')
  await expect(edit('casual')).rejects.toThrow(/分类仍被条目引用.*：casual/)
  files.delete(gamesOverride)
  const next = await edit('casual')
  files.set(gamesData, 'export const gamesData = [{ category: "casual" }];')
  await expect(edit('casual')).rejects.toThrow(/分类仍被条目引用.*：casual/)
  await expect(type.save(context, next)).rejects.toThrow(/分类仍被条目引用.*：casual/)
  expect(files.get(games)).toBe(doc.body)
})

it('protects settings overridden by YAML and detects new overrides before save', async () => {
  const { context, files } = fixture()
  files.set(games, config)
  const doc = await type.read(context, 'games')
  const old = await type.pageSettings!.edit(context, doc, { values: { title: 'Draft' } })
  files.set(gamesOverride, 'title: Override\ncategories: []\n')
  await expect(type.save(context, old)).rejects.toThrow('games.yaml')
  const current = await type.read(context, 'games')
  const data = current.data as PageSettings
  expect(data.fields.map(({ key }) => key)).toEqual(['enable', 'description'])
  expect(data.categories).toBeUndefined()
  const next = await type.pageSettings!.edit(context, current, { values: { enable: false, title: 'Ignored' } })
  await type.save(context, next)
  expect(files.get(games)).toBe(config.replace('enable: true', 'enable: false'))
})
