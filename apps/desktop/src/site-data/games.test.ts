import { expect, it } from 'vitest'
import type { ContentContext, DataCollection } from '@shirone-studio/contracts'
import { gamesType } from './games'

const path = 'shirones/config/data/games.ts'
const source = [
  'import type { GameItem } from "@/types/gamesConfig";',
  'export const gamesData: GameItem[] = [',
  '  // Existing game',
  '  { id: "one", name: "One", developer: "Studio", category: "rhythm", status: "playing", description: "Notes", rating: 4, enable: false },',
  '];',
  '',
].join('\r\n')

const newGame = {
  id: 'two', name: 'Two', developer: 'Studio', category: 'rhythm', status: 'backlog',
  description: 'Notes', rating: 4.5, hours: 2.25, tags: ['Arcade'],
}

function fixture() {
  const files = new Map([
    [path, source],
    ['shirones/config/gamesConfig.ts', 'export const gamesConfig = withUserConfig("games", { categories: [{ key: "rhythm", label: "音游" }] });'],
  ])
  const context = {
    layout: { mode: 'npm', root: '/site' },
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

it('reads the site taxonomy and writes a half-point rating without touching unknown fields', async () => {
  const { context, files } = fixture()
  expect((await gamesType.list(context))[0]?.path).toBe(path)
  const doc = await gamesType.read(context, 'games')
  const data = doc.data as DataCollection
  expect(data.fields.find(({ key }) => key === 'category')?.options).toEqual([{ value: 'rhythm', label: '音游' }])
  expect(data.fields.find(({ key }) => key === 'rating')?.step).toBe(0.5)
  const edited = await gamesType.collection!.edit(doc, {
    kind: 'update', index: 0, values: { ...data.entries[0], rating: 4.5 },
  })
  expect(edited.body).toBe(source.replace('rating: 4,', 'rating: 4.5,'))
  await gamesType.save(context, edited)
  expect(files.get(path)).toBe(edited.body)
  await expect(gamesType.save(context, edited)).rejects.toThrow('CONFLICT')
})

it('adds and removes entries and rejects duplicate IDs or invalid fields', async () => {
  const { context } = fixture()
  const doc = await gamesType.read(context, 'games')
  const add = (values: Record<string, unknown>) => gamesType.collection!.edit(doc, { kind: 'add', values })
  const added = await add(newGame)
  expect((added.data as DataCollection).entries[1]).toEqual(newGame)
  const removed = await gamesType.collection!.edit(added, { kind: 'remove', index: 1 })
  expect((removed.data as DataCollection).entries.map(({ id }) => id)).toEqual(['one'])
  await expect(add({ ...newGame, id: 'one' })).rejects.toThrow('ID 已存在')
  for (const rating of [-0.5, 4.2, 5.5]) {
    await expect(add({ ...newGame, rating })).rejects.toThrow('游戏评分')
  }
  await expect(add({ ...newGame, hours: -1 })).rejects.toThrow('游玩时长')
  await expect(add({ ...newGame, status: 'unknown' })).rejects.toThrow('游玩状态')
  await expect(add({ ...newGame, category: 'unknown' })).rejects.toThrow('分类')
})
