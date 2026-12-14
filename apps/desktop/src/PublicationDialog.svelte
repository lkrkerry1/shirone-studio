<script lang="ts">
  import { onMount } from 'svelte'
  import type { HostBridge, ProjectLayout } from '@shirone-studio/contracts'
  import { checkPublication, publicationTiming } from './publication-check'

  let {
    host, layout, path, title, body, frontmatter, dirty, saving, conflict, lintCount,
    onpublish, ongit, onclose,
  }: {
    host: HostBridge
    layout: ProjectLayout
    path: string
    title: string
    body: string
    frontmatter?: Record<string, unknown>
    dirty: boolean
    saving: boolean
    conflict: boolean
    lintCount: number
    onpublish: () => Promise<boolean>
    ongit: (path?: string) => void
    onclose: () => void
  } = $props()

  let dialog: HTMLDialogElement
  let refresh = $state(0)
  let saveFailed = $state(false)
  const timing = $derived(publicationTiming(frontmatter?.published))
  const draft = $derived(frontmatter?.draft === true)
  const report = $derived.by(() => {
    void refresh
    return checkPublication(host, layout, path, body)
  })

  onMount(() => dialog.showModal())

  async function publish() {
    saveFailed = !(await onpublish())
    refresh++
  }
</script>

<dialog bind:this={dialog} onclose={onclose} aria-labelledby="publication-heading">
  <h2 id="publication-heading">发布检查</h2>
  <p>{title}</p>
  <p>草稿状态：{draft ? '草稿' : '已取消草稿'}</p>
  <p>发布时间：{timing.label}{timing.scheduled ? '（计划发布）' : timing.invalid ? '（无法识别）' : ''}</p>
  {#if dirty}<p>当前有未保存的修改。Git 列表显示磁盘上的变更。</p>{/if}
  {#if conflict}<p role="alert">文件已在外部修改。请关闭此窗口处理冲突。</p>{/if}
  {#if saveFailed && !conflict}<p role="alert">保存失败。请关闭此窗口查看编辑器中的错误。</p>{/if}
  <p>排版提示：{lintCount}</p>
  {#await report}
    <p>正在检查图片和 Git 状态…</p>
  {:then { issues, git }}
    <h3>本地图片</h3>
    {#if issues.length}
      <ul>
        {#each issues as issue (issue.url)}
          <li>{issue.url}（{issue.issue}）</li>
        {/each}
      </ul>
    {:else}
      <p>未发现缺失的本地图片。</p>
    {/if}
    <h3>文章与附件的 Git 变更</h3>
    {#if git.error}
      <p role="alert">{git.error}</p>
    {:else if !git.status?.isRepo}
      <p>站点目录不在 Git 工作区内。</p>
    {:else}
      {#if git.status.truncated}<p>Git 状态已截断，列表可能不完整。</p>{/if}
      {#if git.entries.length}
        <ul>
          {#each git.entries as entry (entry.path)}
            <li>
              <code>{entry.index}{entry.worktree}</code> {entry.path}
              <button class="studio-button" disabled={saving} onclick={() => ongit(entry.path)}>查看差异</button>
            </li>
          {/each}
        </ul>
      {:else}
        <p>暂未列出相关变更。</p>
      {/if}
    {/if}
    {#if draft && !conflict && !timing.invalid && issues.length === 0}
      <button class="studio-button primary" disabled={saving} onclick={publish}>取消草稿并保存</button>
    {/if}
    {#if git.status?.isRepo}
      <button class="studio-button" disabled={saving} onclick={() => ongit()}>打开 Git 面板</button>
    {/if}
  {:catch cause}
    <p role="alert">检查失败：{String(cause)}</p>
  {/await}
  <button class="studio-button" disabled={saving} onclick={() => refresh++}>重新检查</button>
  <button class="studio-button" onclick={onclose}>关闭</button>
</dialog>

<style>
  dialog {
    width: min(40rem, 90vw);
    max-height: 80vh;
    padding: 1.25rem;
    border: 1px solid currentColor;
    border-radius: 0.75rem;
    color: inherit;
    background: var(--surface, Canvas);
    overflow-wrap: anywhere;
  }
  dialog::backdrop { background: #0008; }
  h2, h3 { margin: 0.8rem 0 0.4rem; }
  p { margin: 0.4rem 0; }
  button { margin: 0.5rem 0.35rem 0 0; }
</style>
