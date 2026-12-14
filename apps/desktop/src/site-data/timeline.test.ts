import { expect, it } from 'vitest'
import type { CollectionEdit, ContentContext, DataCollection } from '@shirone-studio/contracts'
import { timelineType } from './timeline'
import { pageSettingsType } from './page-settings'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

const file = [
  'import type { TimelineItem } from "@/types/timelineConfig";',
  '',
  'export const timelineData: TimelineItem[] = [',
  '	// First event',
  '	{ title: "Existing", date: "2026.06", category: "contest", icon: DEFAULT_ICON },',
  '	{ title: "Second", date: "2026.07", description: "Old notes" },',
  '];',
  '',
  'export function getTimelineList() { return timelineData; }',
  '',
].join('\r\n')

function fixture(mode: 'npm' | 'source' = 'npm') {
  const root = '/site'
  const configRoot = mode === 'npm' ? '/site/shirones/config' : '/site/src/config'
  const dataPath = mode === 'npm' ? 'shirones/config/data/timeline.ts' : 'src/data/timeline.ts'
  const configPath = configRoot.slice(root.length + 1) + '/timelineConfig.ts'
  const config = 'export const timelineConfig = withUserConfig("timeline", { categories: [{ key: "contest", label: "比赛" }] });'
  const files = new Map([[dataPath, file], [configPath, config]])
  const context = {
    layout: { root, configRoot, mode },
    host: {
      async stat(_root: string, path: string) {
        return { exists: files.has(path), isDirectory: false }
      },
      async readText(_root: string, path: string) {
        const content = files.get(path)
        if (content === undefined) throw new Error('missing file')
        return { content, hash: content }
      },
      async writeText(_root: string, path: string, content: string, expected: string) {
        if (files.get(path) !== expected) throw new Error('CONFLICT')
        files.set(path, content)
        return { hash: content }
      },
    },
  } as unknown as ContentContext
  return { context, files, dataPath, configPath }
}

it('edits a field in place, preserving CRLF, comments, imports, helpers and unedited sibling fields', async () => {
  const { context, files, dataPath } = fixture()
  const [summary] = await timelineType.list(context)
  expect(summary?.path).toBe(dataPath)
  const doc = await timelineType.read(context, 'timeline')
  const data = doc.data as DataCollection
  expect(data.fields.find(({ key }) => key === 'category')?.options).toEqual([{ value: 'contest', label: '比赛' }])
  const changed = await timelineType.collection!.edit(doc, {
    kind: 'update', index: 0, values: { ...data.entries[0], title: 'Updated' },
  })
  expect(changed.body).toBe(file.replace('"Existing"', '"Updated"'))
  expect(files.get(dataPath)).toBe(file)
  await timelineType.save(context, changed)
  expect(files.get(dataPath)).toBe(changed.body)
  await expect(timelineType.save(context, changed)).rejects.toThrow('CONFLICT')
})

it('adds, clears, and removes entries in a theme source project without rebuilding the file', async () => {
  const { context, dataPath } = fixture('source')
  const doc = await timelineType.read(context, 'timeline')
  expect(doc.path).toBe(dataPath)
  const edit = (change: CollectionEdit) => timelineType.collection!.edit(doc, change)
  const added = await edit({ kind: 'add', values: { title: 'New', date: '2024-09 – 至今', featured: true, category: 'contest' } })
  expect((added.data as DataCollection).entries[2]).toMatchObject({ title: 'New', date: '2024.09 – 至今', featured: true })
  const cleared = await edit({ kind: 'update', index: 1, values: { title: 'Second', date: '2026.07', description: '', featured: true } })
  expect((cleared.data as DataCollection).entries[1]).toEqual({ title: 'Second', date: '2026.07', featured: true })
  const removed = await edit({ kind: 'remove', index: 0 })
  expect((removed.data as DataCollection).entries[0]?.title).toBe('Second')
  expect(removed.body).toContain('export function getTimelineList() { return timelineData; }')
  expect(removed.body).toContain('// First event')
})

it.each(['npm', 'source'] as const)('writes only the edited entry and page setting in a disposable %s Git worktree', async (mode) => {
  const root = await mkdtemp(join(tmpdir(), 'shirone-publication-'))
  const { context, files, dataPath, configPath } = fixture(mode)
  const config = files.get(configPath)!.replace('categories:', '/* keep */ order: "desc", categories:')
  files.set(configPath, config)
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' })
  try {
    for (const [path, content] of files) {
      await mkdir(dirname(join(root, path)), { recursive: true })
      await writeFile(join(root, path), content)
    }
    git('init', '-q')
    git('config', 'core.autocrlf', 'false')
    git('add', '--', dataPath, configPath)
    git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'Fixture')
    const read = async (_root: string, path: string) => {
      const content = await readFile(join(root, path), 'utf8')
      return { content, hash: content, mtimeMs: 0, eol: content.includes('\r\n') ? 'crlf' as const : 'lf' as const }
    }
    context.host.readText = read
    context.host.writeText = async (hostRoot, path, content, expected) => {
      if ((await read(hostRoot, path)).hash !== expected) throw new Error('CONFLICT')
      await writeFile(join(root, path), content)
      return { hash: content, mtimeMs: 0 }
    }
    const timeline = await timelineType.read(context, 'timeline')
    const entries = (timeline.data as DataCollection).entries
    await timelineType.save(context, await timelineType.collection!.edit(timeline, {
      kind: 'update', index: 0, values: { ...entries[0], title: 'Updated' },
    }))
    const settings = await pageSettingsType.read(context, 'timeline')
    await pageSettingsType.save(context, await pageSettingsType.pageSettings!.edit(
      context, settings, { values: { order: 'asc' } },
    ))
    expect((await read('', dataPath)).content).toBe(file.replace('"Existing"', '"Updated"'))
    expect((await read('', configPath)).content).toBe(config.replace('"desc"', '"asc"'))
    expect(git('diff', '--name-only').trim().split(/\r?\n/).sort()).toEqual([dataPath, configPath].sort())
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

it('rejects bad dates, unknown categories and unsupported computed data', async () => {
  const { context, files, dataPath, configPath } = fixture()
  const doc = await timelineType.read(context, 'timeline')
  for (const date of ['2026.02.30', '2026.12 – 2026.01', '2026.08 – ']) {
    await expect(timelineType.collection!.edit(doc, { kind: 'add', values: { title: 'New', date } }))
      .rejects.toThrow('有效时间')
  }
  await expect(timelineType.collection!.edit(doc, {
    kind: 'add', values: { title: 'New', date: '2026.06', category: 'unknown' },
  })).rejects.toThrow('站点配置')
  files.set(configPath, 'export const timelineConfig = { items: customItems };')
  await expect(timelineType.read(context, 'timeline')).rejects.toThrow('自定义')
  files.delete(configPath)
  files.set(dataPath, 'export const timelineData = getRuntimeData();')
  await expect(timelineType.read(context, 'timeline')).rejects.toThrow('timelineData')
})
