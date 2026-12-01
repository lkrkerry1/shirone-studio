import { describe, expect, it } from 'vitest'
import type { HostBridge } from '@shirone-studio/contracts'
import { adapters } from './adapters'

function hostWith(body: string): HostBridge {
  return {
    httpFetch: async () => body,
  } as unknown as HostBridge
}

const luogu = adapters.find((adapter) => adapter.id === 'luogu')!
const codeforces = adapters.find((adapter) => adapter.id === 'codeforces')!
const atcoder = adapters.find((adapter) => adapter.id === 'atcoder')!

const detect = (input: string) => adapters.find((adapter) => adapter.matches?.(input))?.id ?? null

describe('platform adapters', () => {
  it('parses URLs and bare IDs', () => {
    expect(luogu.parseInput('P2024')?.url).toBe('https://www.luogu.com.cn/problem/P2024')
    expect(luogu.parseInput('https://www.luogu.com.cn/problem/P2024')?.id).toBe('P2024')
    expect(codeforces.parseInput('2261E')?.contestId).toBe('2261')
    expect(codeforces.parseInput('https://codeforces.com/contest/2261/problem/E')?.index).toBe('E')
    expect(atcoder.parseInput('abc479_c')?.contestId).toBe('abc479')
    expect(
      atcoder.parseInput('https://atcoder.jp/contests/abc479/tasks/abc479_c')?.index,
    ).toBe('C')
  })

  it('detects the platform from an id or URL', () => {
    expect(detect('P2024')).toBe('luogu')
    expect(detect('https://www.luogu.com.cn/problem/P2024')).toBe('luogu')
    expect(detect('2261E')).toBe('codeforces')
    expect(detect('2272')).toBe('codeforces')
    expect(detect('https://codeforces.com/contest/2272')).toBe('codeforces')
    expect(detect('abc479_c')).toBe('atcoder')
    expect(detect('https://atcoder.jp/contests/abc479')).toBe('atcoder')
    expect(detect('随便什么')).toBe(null)
  })

  it('fetches and formats Luogu titles', async () => {
    const meta = await luogu.fetchProblem(
      hostWith('<title>P2024 [NOI2001] 食物链 - 洛谷</title>'),
      luogu.parseInput('P2024')!,
    )
    expect(luogu.suggestTitle(meta)).toBe('P2024 [NOI2001] 食物链')
    expect(luogu.suggestSlug(meta)).toBe('lg-p2024')
    expect(luogu.suggestedTags(meta)).toEqual(['洛谷'])
  })

  it('reads Luogu tag names with a login cookie', async () => {
    const problem = '<script id="lentille-context" type="application/json">{"data":{"problem":{"tags":[18,47]}}}</script>'
    const calls: Array<{ url: string; cookie?: string }> = []
    const host = {
      httpFetch: async (url: string, options?: { cookie?: string }) => {
        calls.push({ url, cookie: options?.cookie })
        if (url.includes('tag=18')) return '<a href="/problem/list?tag=18">2001</a>'
        if (url.includes('tag=47')) return '<a href="/problem/list?tag=47">并查集</a>'
        return problem
      },
    } as unknown as HostBridge
    const meta = await luogu.fetchProblem(host, luogu.parseInput('P2024')!, {
      cookie: '_uid=1129046',
    })
    expect(meta.tags).toEqual(['洛谷', '2001', '并查集'])
    expect(calls.every((call) => call.cookie === '_uid=1129046')).toBe(true)
  })

  it('keeps only the platform tag without a Luogu cookie', async () => {
    const problem = '<script id="lentille-context" type="application/json">{"data":{"problem":{"tags":[18,47]}}}</script>'
    const meta = await luogu.fetchProblem(hostWith(problem), luogu.parseInput('P2024')!)
    expect(meta.tags).toEqual(['洛谷'])
  })

  it('fetches and formats AtCoder titles', async () => {
    const meta = await atcoder.fetchProblem(
      hostWith('<title>C - Bento Packing</title>'),
      atcoder.parseInput('abc479_c')!,
    )
    expect(atcoder.suggestTitle(meta)).toBe('ABC479 C Bento Packing 题解')
    expect(atcoder.suggestSlug(meta)).toBe('at-abc-479-c')
  })

  it('fetches and formats Codeforces problems', async () => {
    const meta = await codeforces.fetchProblem(
      hostWith(
        JSON.stringify({
          result: { problems: [{ contestId: 2261, index: 'E', name: 'Example', tags: ['dp'] }] },
        }),
      ),
      codeforces.parseInput('2261E')!,
    )
    expect(meta.displayTitle).toBe('Codeforces 2261E Example')
    expect(codeforces.suggestSlug(meta)).toBe('cf-2261e')
  })

  it('translates the tags a problem page reports', async () => {
    const meta = await codeforces.fetchProblem(
      hostWith(
        JSON.stringify({
          result: {
            problems: [
              { contestId: 2261, index: 'E', name: 'Example', tags: ['dp', 'greedy', 'trees'] },
            ],
          },
        }),
      ),
      codeforces.parseInput('2261E')!,
    )
    expect(meta.tags).toEqual(['Codeforces', '动态规划', '贪心', '树'])
  })

  it('recognises Codeforces contest URLs and fills name and tags', async () => {
    const ref = codeforces.parseInput('https://codeforces.com/contest/2272')!
    expect(ref.contestId).toBe('2272')
    expect(ref.index).toBeUndefined()
    expect(codeforces.parseInput('2272')?.contestId).toBe('2272')
    expect(codeforces.parseInput('https://codeforces.com/contest/2272/standings')).toEqual(ref)
    expect(codeforces.supportsContest).toBe(true)

    const meta = await codeforces.fetchProblem(
      hostWith(
        JSON.stringify({
          status: 'OK',
          result: {
            contest: { id: 2272, name: 'Codeforces Round 2272 (Div. 2)' },
            problems: [{ index: 'A', name: 'Maximize One MEX' }, { index: 'D2', name: 'Example' }],
          },
        }),
      ),
      ref,
    )
    expect(meta.displayTitle).toBe('Codeforces Round 2272 (Div. 2)')
    expect(meta.contestTitle).toBe('Codeforces Round 2272 (Div. 2)')
    expect(meta.tags).toEqual(['Codeforces', '模拟赛', 'Div. 2'])
    expect(codeforces.suggestSlug(meta)).toBe('cf-2272')
    expect(codeforces.suggestTitle(meta)).toBe('CF2272 (Div. 2) 做题记录')
    expect(meta.contestProblems?.map(({ index, url }) => [index, url])).toEqual([
      ['A', 'https://codeforces.com/contest/2272/problem/A'],
      ['D2', 'https://codeforces.com/contest/2272/problem/D2'],
    ])
    expect(codeforces.suggestTitle({ ...meta, contestTitle: 'Round (Div. 1 + 2)' }))
      .toBe('CF2272 (Div. 1+2) 做题记录')
  })

  it('recognises AtCoder contest URLs', async () => {
    const ref = atcoder.parseInput('https://atcoder.jp/contests/abc479')!
    expect(ref.contestId).toBe('abc479')
    expect(ref.index).toBeUndefined()
    const meta = await atcoder.fetchProblem(
      hostWith(
        '<title>Tasks - AtCoder Beginner Contest 479</title>' +
        '<table><tr><td><a href="/contests/abc479/tasks/abc479_c">C</a></td>' +
        '<td><a href="/contests/abc479/tasks/abc479_c">Bento &amp; Packing</a></td></tr></table>',
      ),
      ref,
    )
    expect(meta.displayTitle).toBe('AtCoder Beginner Contest 479')
    expect(meta.tags).toEqual(['AtCoder', '模拟赛', 'ABC'])
    expect(atcoder.suggestSlug(meta)).toBe('at-abc-479')
    expect(atcoder.suggestTitle(meta)).toBe('ABC 479 做题记录')
    expect(meta.contestProblems).toEqual([
      { index: 'C', title: 'Bento & Packing', url: 'https://atcoder.jp/contests/abc479/tasks/abc479_c' },
    ])
  })

  it('imports Luogu contest problems in order and formats LGR and ordinary titles', async () => {
    const ref = luogu.parseInput('https://www.luogu.com.cn/contest/296670?from=home')!
    expect(ref).toEqual(luogu.parseInput('296670'))
    const data = {
      contest: { name: 'CXOI Round 7' },
      contestProblems: [
        { no: 'A', problem: { pid: 'P17796', name: '[CXOI R7-A] 追忆岁月' } },
        { no: 'B', problem: { pid: 'P17797', name: '[CXOI R7-B1] 晴涵梦（Easy Version）' } },
      ],
    }
    const host = hostWith('<script type="application/json" id="lentille-context">' +
      JSON.stringify({ data }) + '</script>')
    const meta = await luogu.fetchProblem(host, ref)
    expect(luogu.suggestSlug(meta)).toBe('lg-296670')
    expect(luogu.suggestTitle(meta)).toBe('洛谷 CXOI Round 7 做题记录')
    expect(luogu.suggestTitle({ ...meta, contestTitle: '〖LGR-318-Div.2〗洛谷 12 月月赛 I' }))
      .toBe('洛谷 LGR-318 (Div. 2) 12 月月赛 I 做题记录')
    expect(luogu.suggestTitle({ ...meta, contestTitle: '洛谷 12 月月赛 I' }))
      .toBe('洛谷 12 月月赛 I 做题记录')
    expect(meta.contestProblems).toEqual([
      { index: 'A', title: '追忆岁月', url: 'https://www.luogu.com.cn/problem/P17796' },
      { index: 'B', title: '晴涵梦（Easy Version）', url: 'https://www.luogu.com.cn/problem/P17797' },
    ])
  })

  it('reports when the Luogu contest does not expose any problems', async () => {
    await expect(luogu.fetchProblem(hostWith('<title>洛谷</title>'), luogu.parseInput('296670')!))
      .rejects.toThrow('洛谷未返回比赛题目')
  })
})
