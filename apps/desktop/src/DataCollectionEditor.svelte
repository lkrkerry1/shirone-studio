<script lang="ts">
  import { tick } from 'svelte'
  import type { CollectionEdit, DataCollection } from '@shirone-studio/contracts'
  import ContentInfoPanel from './ContentInfoPanel.svelte'
  import Icon from './Icon.svelte'

  let { collection, onedit }: {
    collection: DataCollection
    onedit: (edit: CollectionEdit) => Promise<void>
  } = $props()

  let dialog = $state<HTMLDialogElement>()
  let mode = $state<'add' | 'update' | 'remove'>('add')
  let index = $state(-1)
  let values = $state<Record<string, unknown>>({})
  let busy = $state(false)
  let error = $state('')
  let originalCollection: DataCollection
  const fields = $derived(collection.fields.map((field) => {
    const value = values[field.key]
    if (field.type !== 'select' || typeof value !== 'string' || !value ||
      field.options?.some((option) => (typeof option === 'string' ? option : option.value) === value)) return field
    return { ...field, options: [...(field.options ?? []), value] }
  }))

  async function begin(next: typeof mode, position = -1) {
    mode = next
    index = position
    values = { ...collection.entries[position] }
    originalCollection = collection
    error = ''
    await tick()
    dialog?.showModal()
    dialog?.querySelector<HTMLInputElement>('.dialog-content input')?.focus()
  }

  async function apply() {
    if (busy) return
    busy = true
    error = ''
    try {
      if (originalCollection !== collection) throw new Error('条目列表已更新，请关闭窗口后重新编辑。')
      if (mode === 'add') await onedit({ kind: 'add', values })
      else if (mode === 'update') await onedit({ kind: 'update', index, values })
      else await onedit({ kind: 'remove', index })
      dialog?.close()
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause)
    } finally {
      busy = false
    }
  }
</script>

<section class="collection" aria-label="条目">
  <header>
    <span>{collection.entries.length} 个条目</span>
    <button type="button" class="studio-button primary" onclick={() => begin('add')}>
      <Icon name="plus" />新增条目
    </button>
  </header>
  {#if collection.notice}
    <p class="studio-hint">{collection.notice}</p>
  {/if}
  {#if !collection.entries.length}
    <p class="studio-hint empty">还没有条目。</p>
  {/if}
  <ul>
    {#each collection.entries as entry, position}
      {@const name = String(entry.title ?? entry.name ?? '未命名')}
      <li>
        <button class="entry" type="button" title={'修改 ' + name} onclick={() => begin('update', position)}>
          <span>{name}</span>
          {#if entry.date || entry.year}<span class="date">{String(entry.date ?? entry.year)}</span>{/if}
          <span class="edit"><Icon name="edit" /></span>
        </button>
        <button class="icon-button remove" type="button" onclick={() => begin('remove', position)}
          title={'删除 ' + name} aria-label={'删除 ' + name}>
          <Icon name="trash" />
        </button>
      </li>
    {/each}
  </ul>
</section>

<dialog class="studio-dialog" class:confirm={mode === 'remove'} bind:this={dialog} aria-labelledby="collection-dialog-heading"
  oncancel={(event) => { if (busy) event.preventDefault() }}>
  <form onsubmit={(event) => { event.preventDefault(); void apply() }}>
    <header class="dialog-header">
      <h2 id="collection-dialog-heading">{mode === 'add' ? '新增条目' : mode === 'update' ? '修改条目' : '删除条目'}</h2>
      <button type="button" class="icon-button" disabled={busy} aria-label="关闭" title="关闭" onclick={() => dialog?.close()}>
        <Icon name="close" />
      </button>
    </header>
    <div class="dialog-content" class:fields={mode !== 'remove'}>
      {#if mode === 'remove'}
        删除「{String(values.title ?? values.name ?? '未命名')}」？
      {:else}
        <ContentInfoPanel {fields} value={values} onChange={(next) => (values = next)} />
      {/if}
    </div>
    {#if error}<p class="studio-error" role="alert">{error}</p>{/if}
    <footer class="dialog-footer">
      <button type="button" class="studio-button" disabled={busy} onclick={() => dialog?.close()}>取消</button>
      <button type="submit" class="studio-button" class:primary={mode !== 'remove'} class:danger={mode === 'remove'} disabled={busy}>
        {mode === 'remove' ? '删除' : '应用'}
      </button>
    </footer>
  </form>
</dialog>

<style>
  .collection {
    min-height: 0;
    flex: 1;
    overflow: auto;
    padding: 24px 32px;
  }

  .collection > * {
    max-width: 840px;
    margin-inline: auto;
  }

  .collection header, li, .entry {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .collection header {
    justify-content: space-between;
    color: var(--muted);
    font-size: 13px;
  }

  .empty {
    padding-block: 56px;
    text-align: center;
  }

  ul {
    list-style: none;
    padding: 0;
  }

  li {
    padding-inline: 10px 6px;
    border-top: 1px solid var(--line);
  }

  li:hover, li:focus-within {
    background: var(--hover);
  }

  .entry {
    flex: 1;
    min-width: 0;
    min-height: 44px;
    padding: 9px 0;
    border: 0;
    background: transparent;
    color: var(--text);
    font-size: 14px;
    text-align: start;
    overflow-wrap: anywhere;
  }

  .entry span:first-child {
    margin-right: auto;
  }

  .date {
    color: var(--muted);
    font-size: 12px;
    flex-shrink: 0;
    max-width: 40%;
    font-variant-numeric: tabular-nums;
  }

  .edit {
    display: flex;
    margin-left: 8px;
    color: var(--accent);
    opacity: 0;
  }

  .entry:hover .edit, .entry:focus-visible .edit {
    opacity: 1;
  }

  .remove:hover {
    background: var(--danger-bg);
    color: var(--danger);
  }

  .confirm {
    --dialog-width: 400px;
  }

  form {
    display: flex;
    flex-direction: column;
    min-height: 0;
    overflow-wrap: anywhere;
  }

  .fields {
    --field-inset: 0;
    --field-columns: 112px minmax(0, 1fr);
    padding-block: 0;
  }

  .studio-error {
    margin: 8px 22px;
  }
</style>
