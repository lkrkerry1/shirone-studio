<script lang="ts">
  import type { CollectionEdit, DataCollection } from '@shirone-studio/contracts'
  import ContentInfoPanel from './ContentInfoPanel.svelte'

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

  function begin(next: typeof mode, position = -1) {
    mode = next
    index = position
    values = { ...collection.entries[position] }
    originalCollection = collection
    error = ''
    dialog?.showModal()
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
    <button type="button" class="studio-button" onclick={() => begin('add')}>新增条目</button>
  </header>
  {#if collection.notice}
    <p class="notice">{collection.notice}</p>
  {/if}
  {#if !collection.entries.length}
    <p>还没有条目。</p>
  {/if}
  <ul>
    {#each collection.entries as entry, position}
      <li>
        <button class="studio-button entry" type="button" onclick={() => begin('update', position)}>
          <strong>{String(entry.title ?? entry.name ?? '未命名')}</strong>
          {#if entry.date}<span>{String(entry.date)}</span>{/if}
        </button>
        <button class="studio-button" type="button" onclick={() => begin('remove', position)}
          aria-label={'删除 ' + String(entry.title ?? entry.name ?? '未命名')}>删除</button>
      </li>
    {/each}
  </ul>
</section>

<dialog bind:this={dialog} aria-labelledby="collection-dialog-heading"
  oncancel={(event) => { if (busy) event.preventDefault() }}>
  <form onsubmit={(event) => { event.preventDefault(); void apply() }}>
    <h2 id="collection-dialog-heading">{mode === 'add' ? '新增条目' : mode === 'update' ? '修改条目' : '删除条目'}</h2>
    {#if mode === 'remove'}
      <p>删除「{String(values.title ?? values.name ?? '未命名')}」？</p>
    {:else}
      <ContentInfoPanel {fields} value={values} onChange={(next) => (values = next)} />
    {/if}
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <footer>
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
    padding: 16px;
  }

  header, footer, li {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  header {
    justify-content: space-between;
    color: var(--muted);
  }

  .notice {
    color: var(--muted);
  }

  ul {
    display: grid;
    gap: 6px;
    list-style: none;
    padding: 0;
  }

  .entry {
    display: grid;
    flex: 1;
    gap: 4px;
    min-width: 0;
    text-align: start;
    overflow-wrap: anywhere;
  }

  .entry span {
    color: var(--muted);
    font-size: 12px;
  }

  dialog {
    width: min(480px, calc(100vw - 24px));
    max-height: 85vh;
    padding: 16px;
    border: 1px solid var(--border);
    border-radius: 12px;
    background: var(--surface-2);
    color: var(--text);
  }

  dialog::backdrop {
    background: var(--overlay, rgba(0, 0, 0, 0.5));
  }

  h2 {
    margin: 0;
    font-size: 16px;
  }

  footer {
    justify-content: flex-end;
  }

  .error {
    color: var(--danger);
  }
</style>
