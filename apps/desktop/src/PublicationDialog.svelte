<script lang="ts">
  import { onMount } from 'svelte'
  import type { HostBridge, ProjectLayout } from '@shirone-studio/contracts'
  import { checkPublication, publicationTiming } from './publication-check'
  import Icon from './Icon.svelte'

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

<dialog
  class="studio-dialog"
  bind:this={dialog}
  closedby="any"
  {onclose}
  aria-labelledby="publication-heading"
>
  <header class="dialog-header">
    <h2 id="publication-heading">发布检查</h2>
    <button class="icon-button" onclick={() => dialog.close()} aria-label="关闭" title="关闭"><Icon name="close" /></button>
  </header>

  <div class="dialog-content">
    <h3>{title}</h3>
    <dl>
      <dt>草稿状态</dt>
      <dd>{draft ? '草稿' : '已取消草稿'}</dd>
      <dt>发布时间</dt>
      <dd class:invalid={timing.invalid}>
        {timing.label}{timing.scheduled ? '（计划发布）' : timing.invalid ? '（无法识别）' : ''}
      </dd>
      <dt>排版提示</dt>
      <dd>{lintCount}</dd>
    </dl>
    {#if dirty}<p class="studio-hint">当前有未保存的修改。Git 列表显示磁盘上的变更。</p>{/if}
    {#if conflict}<p class="studio-error" role="alert">文件已在外部修改。请关闭此窗口处理冲突。</p>{/if}
    {#if saveFailed && !conflict}<p class="studio-error" role="alert">保存失败。请关闭此窗口查看编辑器中的错误。</p>{/if}

    {#await report}
      <p class="studio-hint" role="status">正在检查图片和 Git 状态…</p>
    {:then { issues, git }}
      <section>
        <h3>本地图片</h3>
        {#if issues.length}
          <ul>
            {#each issues as issue (issue.url)}
              <li>
                <span class="path">{issue.url}</span>
                <span class="issue">{issue.issue}</span>
              </li>
            {/each}
          </ul>
        {:else}
          <p class="studio-hint">未发现缺失的本地图片。</p>
        {/if}
      </section>

      <section>
        <h3>文章与附件的 Git 变更</h3>
        {#if git.error}
          <p class="studio-error" role="alert">{git.error}</p>
        {:else if !git.status?.isRepo}
          <p class="studio-hint">站点目录不在 Git 工作区内。</p>
        {:else}
          {#if git.status.truncated}<p class="studio-hint">Git 状态已截断，列表可能不完整。</p>{/if}
          {#if git.entries.length}
            <ul>
              {#each git.entries as entry (entry.path)}
                <li>
                  <code>{entry.index}{entry.worktree}</code>
                  <span class="path">{entry.path}</span>
                  <button class="studio-button compact" disabled={saving} onclick={() => ongit(entry.path)}>
                    查看差异
                  </button>
                </li>
              {/each}
            </ul>
          {:else}
            <p class="studio-hint">暂未列出相关变更。</p>
          {/if}
        {/if}
      </section>
    {:catch cause}
      <p class="studio-error" role="alert">检查失败：{String(cause)}</p>
    {/await}
  </div>

  <footer class="dialog-footer">
    <button class="studio-button refresh" disabled={saving} onclick={() => refresh++}>重新检查</button>
    <button class="studio-button" onclick={() => dialog.close()}>关闭</button>
    {#await report then { issues, git }}
      {#if git.status?.isRepo}
        <button class="studio-button outlined" disabled={saving} onclick={() => ongit()}>打开 Git 面板</button>
      {/if}
      {#if draft && !conflict && !timing.invalid && issues.length === 0}
        <button class="studio-button primary" disabled={saving} onclick={publish}>取消草稿并保存</button>
      {/if}
    {:catch}
      <!-- The report body displays the error. -->
    {/await}
  </footer>
</dialog>

<style>
  dialog {
    --dialog-width: 620px;
  }

  .dialog-content {
    overflow-wrap: anywhere;
  }

  h3 {
    margin: 0 0 8px;
    font-size: 13px;
    font-weight: 600;
  }

  .dialog-content > h3 {
    font-size: 15px;
  }

  section {
    margin-top: 15px;
    border-top: 1px solid var(--line);
    padding-top: 14px;
  }

  dl {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 6px 20px;
    margin: 12px 0 0;
  }

  dt, code {
    color: var(--muted);
  }

  dd {
    margin: 0;
  }

  p {
    margin: 6px 0 0;
  }

  .invalid, .issue {
    color: var(--danger);
  }

  ul {
    list-style: none;
    padding: 0;
    margin: 0;
  }

  li {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 26px;
  }

  .path, code {
    font-family: var(--editor-font);
    font-size: 12px;
  }

  .path {
    flex: 1;
    min-width: 0;
  }

  code {
    white-space: pre;
  }

  .refresh {
    margin-right: auto;
  }
</style>
