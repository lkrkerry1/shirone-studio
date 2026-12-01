import type {
  ContestProblem,
  FetchOptions,
  HostBridge,
  PlatformAdapter,
  ProblemMeta,
  ProblemRef,
} from '@shirone-studio/contracts'
import { luoguTagIds, luoguTagName, translateCodeforcesTags } from './tags'

function decodeEntities(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(x[\da-f]+|\d+);/gi, (entity, code: string) => {
      const hexadecimal = code[0]?.toLowerCase() === 'x'
      const point = Number.parseInt(hexadecimal ? code.slice(1) : code, hexadecimal ? 16 : 10)
      return point <= 0x10ffff ? String.fromCodePoint(point) : entity
    })
    .replace(/\s+/g, ' ')
    .trim()
}

function htmlTitle(html: string): string {
  const match = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)
  return match ? decodeEntities(match[1] ?? '') : ''
}

interface LuoguContestData {
  contest?: { name?: string }
  contestProblems?: Array<{ no?: string; problem?: { pid?: string; name?: string } }>
}

function luoguContestData(html: string): LuoguContestData | undefined {
  const context = /<script\b[^>]*\bid=["']lentille-context["'][^>]*>([\s\S]*?)<\/script>/i.exec(html)
  const response = JSON.parse(context?.[1] ?? '{}') as { data?: LuoguContestData }
  return response.data
}

function luoguContestTitle(name: string): string {
  const title = name.replace(/^洛谷\s*/, '')
  const prefix = /^(?:[〖【[(]\s*)?(LGR-\d+)(?:\s*-\s*Div\.?\s*(\d+(?:\s*\+\s*\d+)*))?(?=\s|$|[\])]|[^\x00-\x7f])(?:\s*[〗】\])])?/i.exec(title)
  if (!prefix) return '洛谷 ' + title + ' 做题记录'
  const event = title.slice(prefix[0].length).trim().replace(/^洛谷\s*/, '')
  const division = prefix[2] ? '(Div. ' + prefix[2].replace(/\s/g, '') + ')' : ''
  return ['洛谷', prefix[1]!.toUpperCase(), division, event, '做题记录'].filter(Boolean).join(' ')
}

function contestSlug(contestId: string): string {
  if (contestId.includes('-')) return contestId.toLowerCase()
  const match = /^([a-z]+)(\d+)$/i.exec(contestId)
  return match ? `${match[1]!.toLowerCase()}-${match[2]}` : contestId.toLowerCase()
}

const luogu: PlatformAdapter = {
  id: 'luogu',
  name: '洛谷',
  slugPrefix: 'lg-',
  supportsContest: true,
  matches(input) {
    const text = input.trim()
    return /luogu\.com\.cn/i.test(text) || /^[A-Z]\d+[A-Za-z0-9]*$/.test(text)
  },
  parseInput(input) {
    const text = input.trim()
    const contestUrl = /^(?:https?:\/\/)?(?:www\.)?luogu\.com\.cn\/contest\/(\d+)(?:\/)?(?:[?#].*)?$/i.exec(text)
    const contestId = contestUrl?.[1] ?? (/^\d+$/.test(text) ? text : undefined)
    if (contestId) {
      return {
        platform: 'luogu',
        id: contestId,
        contestId,
        url: 'https://www.luogu.com.cn/contest/' + contestId,
      }
    }
    const url = /luogu\.com\.cn\/problem\/([A-Za-z]+\d+[A-Za-z0-9]*)/i.exec(text)
    const id = url?.[1] ?? (/^[A-Za-z]+\d+[A-Za-z0-9]*$/.test(text) ? text : '')
    if (!id) return null
    const upper = id.toUpperCase()
    return { platform: 'luogu', id: upper, url: `https://www.luogu.com.cn/problem/${upper}` }
  },
  async fetchProblem(
    host: HostBridge,
    ref: ProblemRef,
    options?: FetchOptions,
  ): Promise<ProblemMeta> {
    const html = await host.httpFetch(ref.url, { cookie: options?.cookie })
    const raw = htmlTitle(html).replace(/\s*-\s*洛谷\s*$/i, '')
    if (ref.contestId) {
      const data = luoguContestData(html)
      const name = data?.contest?.name?.trim() || raw
      const problems = data?.contestProblems
      if (!name || !Array.isArray(problems) || !problems.length) {
        throw new Error('洛谷未返回比赛题目，请检查比赛是否开放或设置中的 Cookie 是否有效。')
      }
      const contestProblems = problems.map(({ no, problem }) => {
        if (!no || !problem?.pid || !problem.name) {
          throw new Error('洛谷返回的比赛题目信息不完整。')
        }
        const title = problem.name.replace(/^\[(?:LGR-\d+[^\]]*|[^\]]+-[A-Z]\d*)\]\s+/i, '')
        return {
          index: no,
          title,
          url: 'https://www.luogu.com.cn/problem/' + encodeURIComponent(problem.pid),
        }
      })
      return {
        platform: 'luogu',
        problemId: ref.id,
        contestId: ref.contestId,
        title: name,
        displayTitle: name,
        contestTitle: name,
        contestProblems,
        url: ref.url,
        tags: ['洛谷', '模拟赛'],
      }
    }
    const title = raw.replace(new RegExp('^' + ref.id + '(?:\\s+|$)', 'i'), '') || ref.id
    // Tag names need a login: the page only carries numeric ids, and the list
    // pages that render the names are behind Luogu's anti-bot cookies.
    const names: string[] = []
    if (options?.cookie) {
      for (const id of luoguTagIds(html).slice(0, 4)) {
        try {
          const list = await host.httpFetch(`https://www.luogu.com.cn/problem/list?tag=${id}`, {
            cookie: options.cookie,
          })
          const name = luoguTagName(list, id)
          if (name) names.push(name)
        } catch {
          // Tags are best effort; a failed tag page must not fail the fetch.
        }
      }
    }
    return {
      platform: 'luogu',
      problemId: ref.id,
      title,
      displayTitle: title === ref.id ? ref.id : ref.id + ' ' + title,
      url: ref.url,
      tags: ['洛谷', ...names],
    }
  },
  suggestSlug(meta) {
    return `lg-${meta.problemId.toLowerCase()}`
  },
  suggestTitle(meta) {
    return meta.contestTitle ? luoguContestTitle(meta.contestTitle) : meta.displayTitle
  },
  suggestedTags(meta) {
    return meta.tags ?? ['洛谷']
  },
}

interface CodeforcesProblem {
  contestId?: number
  index?: string
  name?: string
  tags?: string[]
}

interface CodeforcesContestResponse {
  status?: string
  comment?: string
  result?: {
    contest?: { id?: number; name?: string }
    problems?: CodeforcesProblem[]
  }
}

function codeforcesDivision(name: string): string | undefined {
  return /Div\.?\s*(\d+(?:\s*\+\s*\d+)*)/i.exec(name)?.[1]?.replace(/\s/g, '')
}

/** Tags a contest name implies, e.g. "Codeforces Round 2272 (Div. 2)". */
function codeforcesContestTags(name: string): string[] {
  const tags = ['Codeforces', '模拟赛']
  const division = codeforcesDivision(name)
  if (division) tags.push('Div. ' + division)
  if (/educational/i.test(name)) tags.push('Educational Round')
  if (/global round/i.test(name)) tags.push('Global Round')
  return tags
}

const codeforces: PlatformAdapter = {
  id: 'codeforces',
  name: 'Codeforces',
  slugPrefix: 'cf-',
  supportsContest: true,
  matches(input) {
    const text = input.trim()
    return (
      /codeforces\.com/i.test(text) || /^\d+\s*[A-Z]\d*$/i.test(text) || /^\d+$/.test(text)
    )
  },
  parseInput(input) {
    const text = input.trim()
    const contestProblem = /codeforces\.com\/contest\/(\d+)\/problem\/([A-Z]\d*)(?:[/?#]|$)/i.exec(text)
    const problemsetProblem = /codeforces\.com\/problemset\/problem\/(\d+)\/([A-Z]\d*)(?:[/?#]|$)/i.exec(text)
    const url = contestProblem ?? problemsetProblem
    const bare = /^(\d+)\s*([A-Z]\d*)$/i.exec(text)
    const contestId = url?.[1] ?? bare?.[1]
    const index = (url?.[2] ?? bare?.[2])?.toUpperCase()
    if (contestId && index) {
      return {
        platform: 'codeforces',
        id: `${contestId}${index}`,
        contestId,
        index,
        url: `https://codeforces.com/problemset/problem/${contestId}/${index}`,
      }
    }
    // A contest URL, or a bare contest number: no problem index.
    const contestUrl =
      /codeforces\.com\/contest\/(\d+)(?:[/?#]|$)/i.exec(text) ??
      /codeforces\.com\/problemset\/problem\/(\d+)(?:[/?#]|$)/i.exec(text)
    const bareContest = /^(\d+)$/.exec(text)
    const contestOnly = contestUrl?.[1] ?? bareContest?.[1]
    if (!contestOnly) return null
    return {
      platform: 'codeforces',
      id: contestOnly,
      contestId: contestOnly,
      url: `https://codeforces.com/contest/${contestOnly}`,
    }
  },
  async fetchProblem(host: HostBridge, ref: ProblemRef): Promise<ProblemMeta> {
    if (!ref.index) {
      const body = await host.httpFetch(
        `https://codeforces.com/api/contest.standings?contestId=${ref.contestId}`,
      )
      const parsed = JSON.parse(body) as CodeforcesContestResponse
      if (parsed.status === 'FAILED') throw new Error(parsed.comment || 'Codeforces 获取比赛失败。')
      const name = parsed.result?.contest?.name
      const problems = parsed.result?.problems
      if (!name || !Array.isArray(problems) || !problems.length) {
        throw new Error('Codeforces 未返回完整的比赛和题目列表。')
      }
      const contestProblems = problems.map(({ index, name: title }) => {
        if (!index || !title) throw new Error('Codeforces 返回的比赛题目信息不完整。')
        return { index, title, url: ref.url + '/problem/' + encodeURIComponent(index) }
      })
      return {
        platform: 'codeforces',
        problemId: String(ref.contestId),
        contestId: ref.contestId,
        title: name,
        displayTitle: name,
        contestTitle: name,
        contestProblems,
        url: ref.url,
        tags: codeforcesContestTags(name),
      }
    }
    const body = await host.httpFetch('https://codeforces.com/api/problemset.problems')
    const parsed = JSON.parse(body) as { result?: { problems?: CodeforcesProblem[] } }
    const problem = parsed.result?.problems?.find(
      (item) => String(item.contestId) === ref.contestId && item.index === ref.index,
    )
    const name = problem?.name ?? ref.id
    const displayTitle = `Codeforces ${ref.contestId}${ref.index} ${name}`
    return {
      platform: 'codeforces',
      problemId: ref.id,
      contestId: ref.contestId,
      index: ref.index,
      title: name,
      displayTitle,
      url: ref.url,
      tags: ['Codeforces', ...translateCodeforcesTags(problem?.tags)],
    }
  },
  suggestSlug(meta) {
    const index = (meta.index ?? '').toLowerCase()
    return index ? `cf-${meta.contestId ?? ''}${index}` : `cf-${meta.contestId ?? ''}`
  },
  suggestTitle(meta) {
    if (!meta.contestTitle) return meta.displayTitle
    const division = codeforcesDivision(meta.contestTitle)
    return 'CF' + meta.contestId + (division ? ' (Div. ' + division + ')' : '') + ' 做题记录'
  },
  suggestedTags(meta) {
    return meta.tags ?? ['Codeforces']
  },
}

function atcoderTasks(html: string, contestId: string): ContestProblem[] {
  const problems: ContestProblem[] = []
  const prefix = '/contests/' + contestId + '/tasks/'
  for (const [, row] of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const links = [...row!.matchAll(/<a\b[^>]*\bhref=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)]
    const [indexLink, titleLink] = links.filter((link) => link[1]!.startsWith(prefix))
    if (!indexLink || !titleLink || indexLink[1] !== titleLink[1]) continue
    const index = decodeEntities(indexLink[2]!.replace(/<[^>]+>/g, ''))
    const title = decodeEntities(titleLink[2]!.replace(/<[^>]+>/g, ''))
    if (index && title) problems.push({ index, title, url: 'https://atcoder.jp' + indexLink[1] })
  }
  return problems
}

const atcoder: PlatformAdapter = {
  id: 'atcoder',
  name: 'AtCoder',
  slugPrefix: 'at-',
  supportsContest: true,
  matches(input) {
    const text = input.trim()
    return (
      /atcoder\.jp/i.test(text) ||
      /^[a-z0-9]+_[a-z]\d?$/i.test(text) ||
      /^[a-z]{2,}\d{2,}$/i.test(text)
    )
  },
  parseInput(input) {
    const text = input.trim()
    const url = /atcoder\.jp\/contests\/([a-z\d_-]+)\/tasks\/([a-z\d_-]+)/i.exec(text)
    const bare = /^([a-z0-9]+)_([a-z]\d?)$/i.exec(text)
    const contestId = url?.[1] ?? bare?.[1]
    const task = url?.[2] ?? bare?.[0]
    if (contestId && task) {
      const index = (/[_-]([a-z]\d?)$/i.exec(task)?.[1] ?? '').toUpperCase()
      return {
        platform: 'atcoder',
        id: task,
        contestId,
        index,
        url: `https://atcoder.jp/contests/${contestId}/tasks/${task}`,
      }
    }
    // Contest URL: /contests/<id> without a task.
    const contestUrl = /atcoder\.jp\/contests\/([a-z\d_-]+)(?:[/?#]|$)/i.exec(text)
    const contestOnly = contestUrl?.[1] ?? (/^[a-z]{2,}\d{2,}$/i.test(text) ? text : undefined)
    if (!contestOnly) return null
    return {
      platform: 'atcoder',
      id: contestOnly,
      contestId: contestOnly,
      url: `https://atcoder.jp/contests/${contestOnly}`,
    }
  },
  async fetchProblem(host: HostBridge, ref: ProblemRef): Promise<ProblemMeta> {
    if (ref.id === ref.contestId) {
      const html = await host.httpFetch(ref.url + '/tasks?lang=en')
      const name = htmlTitle(html).replace(/^Tasks\s*-\s*/i, '').replace(/\s*-\s*AtCoder\s*$/i, '') || ref.id
      const contestProblems = atcoderTasks(html, ref.id)
      if (!contestProblems.length) throw new Error('AtCoder 未返回比赛题目，请检查比赛是否开放。')
      const tags = ['AtCoder', '模拟赛']
      if (/beginner/i.test(name)) tags.push('ABC')
      if (/regular/i.test(name)) tags.push('ARC')
      if (/grand/i.test(name)) tags.push('AGC')
      return {
        platform: 'atcoder',
        problemId: String(ref.contestId),
        contestId: ref.contestId,
        title: name,
        displayTitle: name,
        contestTitle: name,
        contestProblems,
        url: ref.url,
        tags,
      }
    }
    const html = await host.httpFetch(ref.url)
    const raw = htmlTitle(html).replace(/\s*-\s*AtCoder\s*$/i, '')
    const taskTitle = /^([A-Z]\d*|\d+)\s*-\s*(.*)$/.exec(raw)
    const name = taskTitle?.[2] || raw || ref.id
    const index = taskTitle?.[1] || ref.index
    const contest = (ref.contestId ?? '').toUpperCase()
    return {
      platform: 'atcoder',
      problemId: ref.id,
      contestId: ref.contestId,
      index,
      title: name,
      displayTitle: [contest, index, name, '题解'].filter(Boolean).join(' '),
      url: ref.url,
      tags: ['AtCoder'],
    }
  },
  suggestSlug(meta) {
    const index = (meta.index ?? '').toLowerCase()
    return index
      ? `at-${contestSlug(meta.contestId ?? '')}-${index}`
      : `at-${contestSlug(meta.contestId ?? '')}`
  },
  suggestTitle(meta) {
    if (!meta.contestTitle) return meta.displayTitle
    const shortName = /^(ABC|ARC|AGC)(\d+)$/i.exec(meta.contestId ?? '')
    const name = shortName ? shortName[1]!.toUpperCase() + ' ' + shortName[2] : meta.contestTitle
    return name + ' 做题记录'
  },
  suggestedTags(meta) {
    return meta.tags ?? ['AtCoder']
  },
}

const manual: PlatformAdapter = {
  id: 'manual',
  name: '手动 / 其他',
  slugPrefix: '',
  supportsContest: false,
  matches() {
    return false
  },
  parseInput(input) {
    const text = input.trim()
    if (!text) return null
    return { platform: 'manual', id: text, url: '' }
  },
  async fetchProblem(_host, ref) {
    return {
      platform: 'manual',
      problemId: ref.id,
      title: ref.id,
      displayTitle: ref.id,
      url: '',
      tags: [],
    }
  },
  suggestSlug(meta) {
    return meta.problemId.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  },
  suggestTitle(meta) {
    return meta.title
  },
  suggestedTags() {
    return []
  },
}

export const adapters = [luogu, codeforces, atcoder, manual]
