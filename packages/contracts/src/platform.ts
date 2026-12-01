import type { HostBridge } from './host'

export interface ProblemRef {
  platform: string
  id: string
  contestId?: string
  index?: string
  url: string
}

export interface ProblemMeta {
  platform: string
  problemId: string
  contestId?: string
  index?: string
  title: string
  displayTitle: string
  contestTitle?: string
  contestProblems?: ContestProblem[]
  url: string
  tags?: string[]
}

export interface ContestProblem {
  index: string
  title: string
  url: string
}

/** Optional context for a fetch, e.g. a site login cookie for tag scraping. */
export interface FetchOptions {
  cookie?: string
}

export interface PlatformAdapter {
  id: string
  name: string
  slugPrefix: string
  supportsContest: boolean
  /** True when the pasted id or URL belongs to this platform. */
  matches?(input: string): boolean
  parseInput(input: string): ProblemRef | null
  fetchProblem(host: HostBridge, ref: ProblemRef, options?: FetchOptions): Promise<ProblemMeta>
  suggestSlug(meta: ProblemMeta): string
  suggestTitle(meta: ProblemMeta): string
  suggestedTags(meta: ProblemMeta): string[]
}
