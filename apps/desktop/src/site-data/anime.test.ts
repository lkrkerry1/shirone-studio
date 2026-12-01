import { expect, it } from 'vitest'
import type { ContentContext, DataCollection } from '@shirone-studio/contracts'
import { animeType } from './anime'

const path = 'shirones/config/data/anime.ts'
const configPath = 'shirones/config/animeConfig.ts'
const source = [
  'export const animeData = [',
  '  { title: "Example", year: "2024", rating: 8, status: "watching", genres: [],',
  '    progress: { watched: 2, /* planned episodes */ total: 12 },',
  '    identity: { sourceId: "xyz" },',
  '  },',
  '];',
  '',
].join('\r\n')
const newEntry = { title: 'Another', year: '2025', rating: 0, status: 'planned' }

function fixture() {
  const files = new Map([
    [path, source],
    [configPath, 'export const animeConfig = withUserConfig("anime", { source: { kind: "local" } });'],
  ])
  const context = {
    layout: { mode: 'npm', root: '/site' },
    frontmatter: { split: () => ({ data: { source: { kind: 'snapshot', provider: 'bilibili' } } }) },
    host: {
      async stat(_root: string, path: string) { return { exists: files.has(path), isDirectory: false } },
      async readText(_root: string, path: string) {
        const content = files.get(path)
        return { content, hash: content }
      },
      async writeText(_root: string, path: string, content: string, expected: string) {
        if (files.get(path) !== expected) throw new Error('CONFLICT')
        files.set(path, content)
        return { hash: content }
      },
    },
  } as unknown as ContentContext
  return { context, files }
}

it('changes only the edited progress value and retains the source comment and identity', async () => {
  const { context, files } = fixture()
  const doc = await animeType.read(context, 'anime')
  const data = doc.data as DataCollection
  expect(data.notice).toContain('本地收藏')
  expect(data.entries[0]).toMatchObject({ watched: 2, total: 12 })
  const edited = await animeType.collection!.edit(doc, {
    kind: 'update', index: 0, values: { ...data.entries[0], watched: 3 },
  })
  expect(edited.body).toBe(source.replace('watched: 2', 'watched: 3'))
  await animeType.save(context, edited)
  expect(files.get(path)).toBe(edited.body)
  await expect(animeType.save(context, edited)).rejects.toThrow('CONFLICT')
})

it('adds and clears progress, and rejects invalid episode totals and ratings', async () => {
  const { context } = fixture()
  const doc = await animeType.read(context, 'anime')
  const add = (values: Record<string, unknown>) => animeType.collection!.edit(doc, {
    kind: 'add', values: { ...newEntry, ...values },
  })
  const added = await add({ watched: 0, total: 12 })
  const entries = (added.data as DataCollection).entries
  expect(entries[1]).toMatchObject({ ...newEntry, genres: [], watched: 0, total: 12 })
  const cleared = await animeType.collection!.edit(added, {
    kind: 'update', index: 0, values: { ...entries[0], watched: undefined, total: undefined },
  })
  expect((cleared.data as DataCollection).entries[0]).not.toHaveProperty('watched')
  expect(cleared.body).toContain('identity: { sourceId: "xyz" }')
  await expect(add({ watched: 13, total: 12 })).rejects.toThrow('整数集数')
  await expect(add({ total: 12 })).rejects.toThrow('整数集数')
  await expect(add({ rating: 11 })).rejects.toThrow('番剧评分')
})

it('reports the configured snapshot provider, including a YAML override', async () => {
  const { context, files } = fixture()
  files.set(configPath, 'export const animeConfig = { source: { kind: "snapshot", provider: "bangumi" } };')
  expect(((await animeType.read(context, 'anime')).data as DataCollection).notice).toContain('Bangumi')
  files.set('shirones/config/anime.yaml', 'source:\n  provider: bilibili\n')
  expect(((await animeType.read(context, 'anime')).data as DataCollection).notice).toContain('Bilibili')
})
