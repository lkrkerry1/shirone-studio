<script lang="ts">
  import { tick } from 'svelte'
  import type { ContentDocument, ContentSummary, ContentTypeDefinition } from '@shirone-studio/contracts'
  import { matchesContent } from './content-search'
  import Icon from './Icon.svelte'

  let { types, summaries, current, ready, loading, onopen, onnew, onsettings, ongit, onremove }: {
    types: ContentTypeDefinition[]
    summaries: Record<string, ContentSummary[]>
    current: ContentDocument | null
    ready: boolean
    loading: boolean
    onopen: (type: ContentTypeDefinition, item: ContentSummary) => Promise<boolean>
    onnew: (type?: string) => void
    onsettings: () => void
    ongit: () => void
    onremove: (type: ContentTypeDefinition, item: ContentSummary) => void
  } = $props()

  let searchOpen = $state(false)
  let query = $state('')
  let draftsOnly = $state(false)
  let index = $state(0)
  let input = $state<HTMLInputElement>()
  let list: HTMLElement
  let collapsed = $state<Record<string, boolean>>({})
  let menu: HTMLDivElement
  let target = $state<{ type: ContentTypeDefinition; item: ContentSummary }>()

  const groups = $derived([...new Set(types.map((type) => type.group))].map((group) => ({
    group,
    sections: types.filter((type) => type.group === group).map((type) => {
      const all = summaries[type.id] ?? []
      return { type, items: searchOpen ? all.filter((item) => matchesContent(item, query, draftsOnly)) : all }
    }).filter(({ type, items }) => items.length || (ready && !searchOpen && type.newContent?.length)),
  })).filter(({ sections }) => sections.length > 0))
  const results = $derived(groups.flatMap(({ sections }) =>
    sections.flatMap(({ type, items }) => items.map((item) => ({ type, item })))))
  const selection = $derived(searchOpen ? results[Math.min(index, results.length - 1)] : undefined)

  export async function showSearch() {
    menu.hidePopover()
    searchOpen = true
    await tick()
    input?.focus()
    input?.select()
    revealSelection()
  }

  export function closeSearch() {
    searchOpen = false
    query = ''
    draftsOnly = false
    index = 0
  }

  function revealSelection() {
    void tick().then(() => list.querySelector('.search-selection')?.scrollIntoView({ block: 'nearest' }))
  }

  export async function revealCurrent(typeId: string) {
    closeSearch()
    collapsed[typeId] = false
    await tick()
    list.querySelector('.active')?.scrollIntoView({ block: 'nearest' })
    document.querySelector<HTMLElement>('.cm-content')?.focus()
  }

  async function openItem(type: ContentTypeDefinition, item: ContentSummary) {
    if (await onopen(type, item)) await revealCurrent(type.id)
  }

  function handleSearchKey(event: KeyboardEvent) {
    if (event.isComposing) return
    if (event.key === 'Escape') {
      event.preventDefault()
      closeSearch()
    } else if (event.key === 'Enter' && selection) {
      event.preventDefault()
      void openItem(selection.type, selection.item)
    } else if (results.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault()
      const offset = event.key === 'ArrowDown' ? 1 : -1
      index = (index + offset + results.length) % results.length
      revealSelection()
    }
  }

  function contextMenu(event: MouseEvent, type: ContentTypeDefinition, item: ContentSummary) {
    if (!type.remove) return
    event.preventDefault()
    target = { type, item }
    menu.showPopover()
    menu.style.left = Math.min(event.clientX, innerWidth - menu.offsetWidth - 5) + 'px'
    menu.style.top = Math.min(event.clientY, innerHeight - menu.offsetHeight - 5) + 'px'
    menu.querySelector('button')?.focus()
  }
</script>

<div class="tools">
  {#if searchOpen}
    <div class="search-field">
      <Icon name="search" />
      <input bind:this={input} bind:value={query} oninput={() => { index = 0; revealSelection() }}
        onkeydown={handleSearchKey} aria-label="查找标题、题号或标签" placeholder="标题、题号或标签" spellcheck="false" />
      <button class="icon-button" title="关闭查找 (Esc)" aria-label="关闭查找" onclick={closeSearch}>
        <Icon name="close" size={14} />
      </button>
    </div>
    <div class="filter">
      <label><input type="checkbox" checked={draftsOnly} onchange={() => {
        draftsOnly = !draftsOnly
        index = 0
        input?.focus()
        revealSelection()
      }} />只看草稿</label>
      <span>{results.length} 项</span>
    </div>
  {:else}
    <button class="studio-button sidebar-find" disabled={!ready} onclick={showSearch}
      title="查找内容 (Ctrl+P)" aria-label="查找内容" aria-keyshortcuts="Control+P">
      <Icon name="search" />查找内容 <kbd>Ctrl+P</kbd>
    </button>
    <button class="icon-button" disabled={!ready} onclick={() => onnew()} aria-label="新建" title="新建内容">
      <Icon name="edit" />
    </button>
  {/if}
</div>

<nav bind:this={list} aria-label="项目内容">
  {#if loading}
    <p>加载中…</p>
  {:else if searchOpen && !results.length}
    <p>没有匹配的内容</p>
  {:else if ready && !groups.length}
    <p>暂无内容</p>
  {:else}
    {#each groups as { group, sections } (group)}
      <section aria-label={group}>
        {#if sections.length > 1}<h2>{group}</h2>{/if}
        {#each sections as { type, items } (type.id)}
          {@const single = items.length === 1 && items[0]?.title === type.label && !type.newContent?.length}
          {@const expanded = searchOpen || !collapsed[type.id]}
          {#if !single}
            <div class="type-head">
              {#if searchOpen}
                <span>{type.label}</span>
              {:else}
                {#if items.length}
                  <button class="studio-button type-name" aria-expanded={expanded} onclick={() => collapsed[type.id] = expanded}>
                    <Icon name={expanded ? 'chevronDown' : 'chevronRight'} size={14} />
                    {type.label}
                  </button>
                {:else}
                  <span>{type.label}</span>
                {/if}
                {#if type.newContent?.length}
                  <button class="icon-button" title={'新建' + type.label} aria-label={'新建' + type.label}
                    onclick={() => onnew(type.id)}><Icon name="plus" /></button>
                {/if}
              {/if}
            </div>
          {/if}
          {#if single || expanded}
            {#each items as item (item.path)}
              {@const active = current?.type === type.id && current?.path === item.path}
              <button class="item" class:single class:active class:search-selection={selection?.item === item}
                aria-current={active ? 'page' : undefined} title={item.title}
                onclick={() => void openItem(type, item)} oncontextmenu={(event) => contextMenu(event, type, item)}>
                {#if single}<Icon name="file" size={15} />{/if}
                <span class="item-title">{item.title}</span>
                {#if item.date || item.status === 'draft'}
                  <span class="detail">
                    {#if item.date}<time datetime={item.date.slice(0, 10)}>{item.date.slice(0, 10)}</time>{/if}
                    {#if item.status === 'draft'}<span>草稿</span>{/if}
                  </span>
                {/if}
              </button>
            {/each}
          {/if}
        {/each}
      </section>
    {/each}
  {/if}
</nav>

<footer>
  <button class="studio-button" onclick={onsettings} disabled={loading}><Icon name="settings" />设置</button>
  <button class="studio-button" onclick={ongit} disabled={!ready}><Icon name="git" />Git</button>
</footer>

<div class="studio-menu" bind:this={menu} popover="auto">
  <button class="studio-button destructive" onclick={() => {
    menu.hidePopover()
    if (target) onremove(target.type, target.item)
  }}><Icon name="trash" />删除</button>
</div>

<style>
  .tools {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    padding: 12px 12px 8px;
    color: var(--muted);
  }

  .sidebar-find, .search-field {
    display: flex;
    align-items: center;
    flex: 1;
    gap: 8px;
    height: 32px;
    min-width: 0;
    padding: 0 9px;
    font-size: 13px;
    border: 1px solid transparent;
    background: var(--hover);
    border-radius: 5px;
  }

  .sidebar-find:hover { border-color: var(--line); }
  kbd { margin-left: auto; font: inherit; font-size: 11px; }
  .search-field {
    flex-basis: 100%;
    padding-right: 1px;
    background: var(--surface-2);
  }
  .search-field:focus-within { border-color: var(--accent); }
  .search-field input {
    min-width: 0;
    flex: 1;
    outline: 0;
    color: var(--text);
    border: 0;
    padding: 0;
    font-size: inherit;
    background: transparent;
  }
  .filter, .filter label, footer, .type-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .filter { width: 100%; padding: 2px; font-size: 12px; }
  .filter label { gap: 6px; cursor: pointer; }
  .filter input { margin: 0; }

  nav {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 0 4px 12px 9px;
    scrollbar-gutter: stable;
  }
  nav p { margin: 16px 8px; font-size: 13px; color: var(--muted); }
  section + section { margin-top: 14px; border-top: 1px solid var(--line); padding-top: 12px; }
  h2, .type-head {
    margin: 0;
    font-size: 12px;
    font-weight: 500;
    color: var(--muted);
  }
  h2, .type-head > span { padding: 4px 9px; }
  .type-head { margin: 1px 0 4px; }
  .type-name {
    flex: 1;
    padding: 5px;
    gap: 5px;
    justify-content: flex-start;
    font-size: 13px;
    font-weight: 500;
  }
  .item {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 3px;
    margin: 1px 0;
    padding: 8px 12px;
    border: 0;
    border-radius: 5px;
    width: 100%;
    text-align: left;
    background: transparent;
    font-size: 13px;
    line-height: 1.45;
  }
  .item.single {
    flex-direction: row;
    align-items: center;
    padding: 7px 9px;
    gap: 8px;
  }
  .item-title {
    display: -webkit-box;
    overflow: hidden;
    overflow-wrap: anywhere;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }
  .detail {
    display: flex;
    gap: 9px;
    font-size: 11px;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  .item:hover { background: var(--hover); }
  .item.active { background: var(--selected); color: var(--accent); }
  .item.search-selection { outline: 1px solid var(--accent); outline-offset: -1px; }
  footer {
    border-top: 1px solid var(--line);
    padding: 5px 8px;
    color: var(--muted);
  }
</style>
