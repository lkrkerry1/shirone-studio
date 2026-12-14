import type { GitStatus, HostBridge, ProjectLayout } from '@shirone-studio/contracts'
import { markdownImageUrls } from '@shirone-studio/plugin-preview'
import { dirname, normalizePath, resolveAssetPath } from './assets'

/** Root-relative form of an absolute path, or empty for paths outside the root. */
export function relativeToRoot(root: string, target: string): string {
  const base = root.replace(/\\/g, '/').replace(/\/+$/, '')
  const path = target.replace(/\\/g, '/')
  return path.startsWith(`${base}/`) ? path.slice(base.length + 1) : ''
}

export function publicationTiming(value: unknown, now = new Date()) {
  if (value === undefined || value === null || value === '') return { label: '未设置', scheduled: false }
  const label = value instanceof Date && Number.isFinite(+value)
    ? value.toISOString()
    : String(value)
  const date = /^\d{4}-\d{2}-\d{2}$/.test(label) ? new Date(`${label}T00:00:00`) : new Date(label)
  return { label, scheduled: +date > +now, invalid: !Number.isFinite(+date) }
}

export function articleGitEntries(status: GitStatus, path: string, images: string[]) {
  const prefix = status.rootPrefix ?? ''
  const article = prefix + path
  const bundle = dirname(article)
  const referenced = new Set(images.map((image) => prefix + image))
  return status.entries.filter((entry) =>
    entry.path === article || (bundle && entry.path.startsWith(`${bundle}/`)) ||
    referenced.has(entry.path),
  )
}

export async function checkPublication(
  host: Pick<HostBridge, 'stat' | 'gitStatus'>,
  layout: Pick<ProjectLayout, 'root' | 'publicRoot'>,
  contentPath: string,
  body: string,
) {
  const images = markdownImageUrls(body).filter((url) => !/^[a-z][\w+.-]*:/i.test(url))
  const checked = await Promise.all(images.map(async (url) => {
    let path = ''
    try {
      const absolute = resolveAssetPath({ src: url, contentPath, layoutRoot: layout.root, publicRoot: layout.publicRoot })
      if (!absolute) return { url, path, issue: '' }
      // Decode the URL pathname before sandboxed filesystem lookup.
      const relative = relativeToRoot(layout.root, absolute)
      if (relative) {
        path = relativeToRoot(layout.root, normalizePath(`${layout.root}/${decodeURIComponent(relative)}`))
      }
      if (!path) return { url, path, issue: '超出站点目录' }
      const stat = await host.stat(layout.root, path)
      return { url, path, issue: stat.exists && !stat.isDirectory ? '' : '文件不存在' }
    } catch {
      return { url, path, issue: '无法检查' }
    }
  }))
  const git = await host.gitStatus(layout.root).then(
    (status) => ({
      status,
      entries: articleGitEntries(status, contentPath, checked.flatMap(({ path }) => path ? [path] : [])),
      error: '',
    }),
    (cause: unknown) => ({ status: null, entries: [], error: String(cause) }),
  )
  return { issues: checked.filter(({ issue }) => issue), git }
}
