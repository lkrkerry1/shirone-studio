import type { ContestProblem } from '@shirone-studio/contracts'
import { contestProblemSections } from '@shirone-studio/plugin-template-posts-algorithm'

function identifyLink(link: string): { contest?: string; problem?: string } {
  let url: URL
  try {
    url = new URL(link)
  } catch {
    return {}
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return {}
  const host = url.hostname.replace(/^www\./, '')
  const path = url.pathname.replace(/\/+$/, '')
  if (host === 'codeforces.com') {
    const contest = /^\/contest\/(\d+)(?:\/problem\/([a-z]\d*))?$/i.exec(path)
    const match = contest ?? /^\/problemset\/problem\/(\d+)\/([a-z]\d*)$/i.exec(path)
    if (!match) return {}
    return {
      contest: `https://codeforces.com/contest/${match[1]}`,
      problem: match[2] ? `cf:${match[1]}${match[2].toUpperCase()}` : undefined,
    }
  }
  if (host === 'atcoder.jp') {
    const match = /^\/contests\/([\w-]+)(?:\/tasks(?:\/([\w-]+))?)?$/i.exec(path)
    if (!match) return {}
    return {
      contest: `https://atcoder.jp/contests/${match[1]}`,
      problem: match[2] ? `at:${match[1]}/${match[2]}`.toLowerCase() : undefined,
    }
  }
  if (host === 'luogu.com.cn') {
    const contest = /^\/contest\/(\d+)$/i.exec(path)
    const problem = /^\/problem\/([\w-]+)$/i.exec(path)
    if (contest) return { contest: 'https://www.luogu.com.cn/contest/' + contest[1] }
    if (problem) return { problem: 'lg:' + problem[1]!.toUpperCase() }
  }
  return {}
}

export function contestProblemKey(url: string): string {
  return identifyLink(url).problem ?? url
}

function contestFromSlug(slug: string): string {
  const match = /^(cf|lg|at)-(.+)$/i.exec(slug)
  if (!match) return ''
  const prefix = match[1]!.toLowerCase()
  const id = match[2]!.toLowerCase()
  if (prefix === 'cf' && /^\d+$/.test(id!)) return 'https://codeforces.com/contest/' + id
  if (prefix === 'lg' && /^\d+$/.test(id!)) return 'https://www.luogu.com.cn/contest/' + id
  const at = prefix === 'at' && /^(abc|arc|agc|ahc)-?(\d+)$/.exec(id!)
  return at ? 'https://atcoder.jp/contests/' + at[1] + at[2] : ''
}

export function inspectContestArticle(body: string, slug = '') {
  let source = ''
  let headingContest = ''
  let fence: string | undefined
  const problemKeys = new Set<string>()
  for (const line of body.split(/\r?\n/)) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (fence) {
      if (marker && marker[1]![0] === fence[0] && marker[1]!.length >= fence.length && !marker[2]?.trim()) {
        fence = undefined
      }
      continue
    }
    if (marker?.[1]) {
      fence = marker[1]
      continue
    }
    const sourceLine = /^ {0,3}>\s*比赛[：:]/.test(line)
    if (!sourceLine && !/^ {0,3}#{1,6}\s/.test(line)) continue
    for (const [, link] of line.matchAll(/\]\(\s*<?(https?:\/\/[^)\s>]+)>?/gi)) {
      const { contest, problem } = identifyLink(link!)
      if (sourceLine) {
        if (contest && !problem) source ||= contest
      } else if (problem) {
        problemKeys.add(problem)
        headingContest ||= contest ?? ''
      }
    }
  }
  return { url: source || contestFromSlug(slug) || headingContest, problemKeys, unclosedFence: Boolean(fence) }
}

export function appendContestProblems(body: string, problems: ContestProblem[], platform: string, context?: unknown) {
  const { problemKeys, unclosedFence } = inspectContestArticle(body)
  if (unclosedFence) throw new Error('请先关闭文末尚未结束的代码块。')
  const missing = problems.filter((problem) => {
    const key = contestProblemKey(problem.url)
    if (problemKeys.has(key)) return false
    problemKeys.add(key)
    return true
  })
  if (!missing.length) return body
  const ending = /\r\n/.test(body) ? '\r\n' : '\n'
  const spacer = body === '' || body.endsWith(ending.repeat(2)) ? ''
    : body.endsWith(ending) ? ending : ending.repeat(2)
  return body + spacer + contestProblemSections(missing, platform, context).replace(/\n/g, ending)
}
