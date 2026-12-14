<script lang="ts">
  import { onMount } from 'svelte'
  import type { GitFileEntry, GitStatus } from '@shirone-studio/contracts'
  import type { StudioApp } from './boot'
  import Icon from './Icon.svelte'

  let { context, root, initialDiffPath, onclose }: {
    context: StudioApp['context']
    root: string
    initialDiffPath?: string
    onclose: () => void
  } = $props()

  let dialog: HTMLDialogElement
  let status = $state<GitStatus | null>(null)
  let loading = $state(false)
  let busy = $state(false)
  let error = $state('')
  let notice = $state('')
  let pushOutput = $state('')
  let message = $state('')
  let selected = $state<string[]>([])
  let diffPath = $state('')
  let diffText = $state('')

  const allSelected = $derived(
    status !== null && status.entries.length > 0 && selected.length === status.entries.length,
  )

  async function refresh(): Promise<void> {
    loading = true
    error = ''
    try {
      const next = await context.git.status(root)
      status = next
      const existing = new Set(next.entries.map((entry) => entry.path))
      selected = selected.filter((path) => existing.has(path))
      if (diffPath && !existing.has(diffPath)) {
        diffPath = ''
        diffText = ''
      }
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause)
    } finally {
      loading = false
    }
  }

  async function showDiff(entry: GitFileEntry): Promise<void> {
    diffPath = entry.path
    diffText = '读取中…'
    try {
      // Untracked and worktree changes live in the worktree diff; fall back to
      // the index for staged-only entries.
      let text = await context.git.diff(root, entry.path, false)
      if (text.trim() === '') text = await context.git.diff(root, entry.path, true)
      if (text.trim() !== '') {
        diffText = text
      } else if (entry.index === '?' && entry.worktree === '?') {
        diffText = '（未跟踪文件：提交时会整体加入）'
      } else {
        diffText = '（没有可显示的差异）'
      }
    } catch (cause) {
      diffText = cause instanceof Error ? cause.message : String(cause)
    }
  }

  function toggle(path: string): void {
    selected = selected.includes(path)
      ? selected.filter((item) => item !== path)
      : [...selected, path]
  }

  function toggleAll(): void {
    if (!status) return
    selected = allSelected ? [] : status.entries.map((entry) => entry.path)
  }

  function badge(entry: GitFileEntry): string {
    const combined = `${entry.index}${entry.worktree}`.trim()
    return combined === '' ? '·' : combined
  }

  async function stageSelected(): Promise<void> {
    await run(async () => {
      status = await context.git.stage(root, selected)
      notice = `已暂存 ${selected.length} 个文件`
    })
  }

  async function unstageSelected(): Promise<void> {
    await run(async () => {
      status = await context.git.unstage(root, selected)
      notice = `已取消暂存 ${selected.length} 个文件`
    })
  }

  async function commit(): Promise<void> {
    if (selected.length === 0) return
    await run(async () => {
      const result = await context.git.commit(root, message, selected)
      notice = result.committed ? `已提交 ${result.hash}` : result.summary
      if (result.committed) {
        message = ''
        selected = []
      }
      await refresh()
    })
  }

  async function push(): Promise<void> {
    await run(async () => {
      const result = await context.git.push(root)
      pushOutput = result.output
      notice = result.ok ? '已推送' : '推送失败'
      await refresh()
    })
  }

  async function run(work: () => Promise<void>): Promise<void> {
    if (busy) return
    busy = true
    error = ''
    notice = ''
    try {
      await work()
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause)
    } finally {
      busy = false
    }
  }

  onMount(() => {
    dialog.showModal()
    void refresh().then(() => {
      const entry = status?.entries.find(({ path }) => path === initialDiffPath)
      if (entry && !diffPath) void showDiff(entry)
    })
  })
</script>

<dialog
  class="studio-dialog"
  bind:this={dialog}
  closedby="any"
  {onclose}
  oncancel={(event) => { if (busy) event.preventDefault() }}
  aria-labelledby="git-heading"
>
  <header class="dialog-header">
    <h2 id="git-heading">Git</h2>
    {#if status?.isRepo && status.branch}
      <span class="branch" title={status.branch}>
        <span class="branch-name">{status.branch}</span>
        {#if status.ahead > 0}<span class="ahead">↑{status.ahead}</span>{/if}
        {#if status.behind > 0}<span class="behind">↓{status.behind}</span>{/if}
      </span>
    {/if}
    <button class="icon-button" disabled={busy} onclick={() => dialog.close()} aria-label="关闭" title="关闭">
      <Icon name="close" />
    </button>
  </header>

  <div class="dialog-content">
    {#if notice}<p class="notice" role="status">{notice}</p>{/if}
    {#if error}<p class="studio-error" role="alert">{error}</p>{/if}

    {#if status === null}
      {#if loading}<p class="studio-hint">读取中…</p>{/if}
    {:else if !status.isRepo}
      <p class="studio-hint">当前项目不是 Git 仓库</p>
    {:else if status.entries.length === 0}
      <p class="studio-hint">没有未提交的改动</p>
    {:else}
      <div class="toolbar">
        <button class="studio-button compact" onclick={toggleAll}>
          {allSelected ? '取消全选' : '全选'}
        </button>
        <button class="studio-button compact" disabled={busy || selected.length === 0} onclick={stageSelected}>
          暂存选中
        </button>
        <button class="studio-button compact" disabled={busy || selected.length === 0} onclick={unstageSelected}>
          取消暂存
        </button>
        <button class="studio-button compact" disabled={busy || loading} onclick={refresh}>刷新</button>
      </div>

      <div class="changes" class:with-diff={!!diffPath}>
        <div class="files">
          {#each status.entries as entry (entry.path)}
            {@const fileStart = entry.path.lastIndexOf('/') + 1}
            <div class="row" class:active={diffPath === entry.path}>
              <input
                type="checkbox"
                checked={selected.includes(entry.path)}
                aria-label={entry.path}
                onchange={() => toggle(entry.path)}
              />
              <span class="file-status" class:conflict={entry.index === 'U' || entry.worktree === 'U'}>
                {badge(entry)}
              </span>
              <button class="path" title={entry.path} aria-label={entry.path} aria-pressed={diffPath === entry.path}
                onclick={() => void showDiff(entry)}>
                <span>{entry.path.slice(fileStart)}</span>
                {#if fileStart}<span class="directory"><bdi>{entry.path.slice(0, fileStart - 1)}</bdi></span>{/if}
              </button>
            </div>
          {/each}
          {#if status.truncated}
            <p class="studio-hint">列表已截断，只显示前 500 项</p>
          {/if}
        </div>
        {#if diffPath}
          <pre class="diff" aria-label={diffPath}>{diffText || '（没有可显示的差异）'}</pre>
        {/if}
      </div>
    {/if}

    {#if pushOutput}
      <pre class="output">{pushOutput}</pre>
    {/if}
  </div>

  {#if status?.isRepo}
    <footer class="dialog-footer">
      <textarea class="studio-input" bind:value={message} rows="2"
        placeholder="提交信息" aria-label="提交信息"></textarea>
      <div class="buttons">
        <button class="studio-button" disabled={busy} onclick={() => dialog.close()}>关闭</button>
        <button class="studio-button outlined" disabled={busy} onclick={push}>{busy ? '处理中…' : '推送'}</button>
        <button class="studio-button primary"
          disabled={busy || selected.length === 0 || message.trim() === ''}
          onclick={commit}>提交选中 ({selected.length})</button>
      </div>
    </footer>
  {/if}
</dialog>

<style>
  dialog {
    --dialog-width: 900px;
  }

  .branch, .changes, .output {
    font-size: 12px;
  }

  .branch {
    display: flex;
    align-items: center;
    flex: 1;
    min-width: 0;
    gap: 6px;
    color: var(--muted);
    font-family: var(--editor-font);
  }

  .branch-name, .path span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .ahead, .notice, .path:hover {
    color: var(--accent);
  }

  .behind, .conflict {
    color: var(--danger);
  }

  p {
    margin: 0;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  p:not(:last-child) {
    margin-bottom: 8px;
  }

  .buttons, .toolbar {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .toolbar {
    margin: -5px 0 7px;
  }

  .toolbar button:last-child {
    margin-left: auto;
  }

  .changes {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, auto);
    max-height: 44vh;
    border-top: 1px solid var(--line);
  }

  .changes.with-diff {
    grid-template-columns: minmax(240px, 34%) minmax(0, 1fr);
    height: 44vh;
  }

  .files {
    overflow: auto;
    padding: 4px 0;
  }

  .row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 7px;
    color: var(--muted);
    font-family: var(--editor-font);
  }

  .row:hover {
    background: var(--hover);
  }

  .row.active {
    background: var(--selected);
  }

  input {
    margin: 0;
  }

  .file-status {
    flex: none;
    min-width: 2ch;
    text-align: center;
  }

  .path {
    display: flex;
    align-items: baseline;
    gap: 9px;
    flex: 1;
    min-width: 0;
    padding: 5px 2px;
    border: 0;
    background: transparent;
    color: var(--text);
    font: inherit;
    text-align: start;
    cursor: pointer;
  }

  .directory {
    flex: 1;
    direction: rtl;
    text-align: left;
    color: var(--muted);
    font-size: 11px;
  }

  .diff, .output {
    overflow: auto;
    margin: 0;
    padding: 10px 12px;
    background: var(--surface);
    font-family: var(--editor-font);
    line-height: 1.55;
    white-space: pre;
  }

  .diff {
    border-left: 1px solid var(--line);
  }

  .output {
    margin-top: 10px;
    max-height: 14vh;
    color: var(--muted);
  }

  .dialog-footer {
    flex-direction: column;
    align-items: stretch;
  }

  textarea {
    max-height: 20vh;
    resize: vertical;
  }

  .buttons {
    justify-content: flex-end;
  }
</style>
