<script lang="ts">
  import type { PageSettings, PageSettingsEdit } from '@shirone-studio/contracts'
  import ContentInfoPanel from './ContentInfoPanel.svelte'
  import Icon from './Icon.svelte'

  let { settings, onapply }: {
    settings: PageSettings
    onapply: (edit: PageSettingsEdit) => Promise<void>
  } = $props()

  let values = $state<Record<string, unknown>>({})
  let categories = $state<PageSettingsEdit['categories']>()
  let busy = $state(false)
  let error = $state('')
  let changed = $state(false)
  let baseline: PageSettings | undefined

  function reset() {
    baseline = settings
    values = { ...settings.values }
    categories = settings.categories?.map((category) => ({ ...category }))
    changed = false
    error = ''
  }

  $effect(() => {
    // A save refreshes the document while a form can still contain new input.
    if (!changed && baseline !== settings) reset()
  })

  async function apply(event: SubmitEvent) {
    event.preventDefault()
    if (busy || !changed) return
    busy = true
    error = ''
    try {
      if (baseline !== settings &&
        JSON.stringify([baseline?.values, baseline?.categories, baseline?.fields]) !==
        JSON.stringify([settings.values, settings.categories, settings.fields])) {
        throw new Error('页面配置已刷新，请重置表单后再编辑。')
      }
      await onapply({ values, categories })
      changed = false
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause)
    } finally {
      busy = false
    }
  }
</script>

<form onsubmit={apply}>
  <div class="page-fields">
    <fieldset disabled={busy}>
      {#if settings.notice}<p class="studio-hint">{settings.notice}</p>{/if}
      <ContentInfoPanel fields={settings.fields} value={values} onChange={(next) => {
        values = next
        changed = true
      }} />
      {#if categories}
        <section aria-label="页面分类" class:descriptions={settings.categoryDescription}>
          <header>
            <h2>分类</h2>
            <button type="button" class="studio-button compact" onclick={() => {
              categories = [...(categories ?? []), { key: '', label: '' }]
              changed = true
            }}><Icon name="plus" />新增分类</button>
          </header>
          {#if categories.length}
            <div class="columns studio-hint" aria-hidden="true">
              <span>标识</span>
              <span>显示名称</span>
              <span>图标</span>
              {#if settings.categoryDescription}<span>描述</span>{/if}
            </div>
          {/if}
          {#each categories as category, index}
            <div class="category" oninput={() => (changed = true)}>
              <input class="studio-input" aria-label="标识" bind:value={category.key} required />
              <input class="studio-input" aria-label="显示名称" bind:value={category.label} required />
              <input class="studio-input" aria-label="图标" bind:value={category.icon} />
              {#if settings.categoryDescription}
                <input class="studio-input" aria-label="描述" bind:value={category.description} />
              {/if}
              <button type="button" class="icon-button remove" aria-label={'删除分类 ' + category.label} title="删除分类" onclick={() => {
                categories = categories?.filter((_, position) => position !== index)
                changed = true
              }}><Icon name="trash" /></button>
            </div>
          {/each}
        </section>
      {/if}
    </fieldset>
  </div>
  <footer>
    <div class="actions">
      {#if error}
        <span class="studio-error" role="alert">{error}</span>
      {:else if changed}
        <span class="studio-hint">先应用表单，再保存配置文件。</span>
      {/if}
      <button type="button" class="studio-button" disabled={!changed || busy} onclick={reset}>重置表单</button>
      <button type="submit" class="studio-button primary" disabled={!changed || busy}>应用设置</button>
    </div>
  </footer>
</form>

<style>
  form {
    display: flex;
    flex-direction: column;
    min-height: 0;
    flex: 1;
  }

  .page-fields {
    flex: 1;
    min-height: 0;
    padding: 10px 32px 24px;
    overflow: auto;
  }

  fieldset, .actions {
    max-width: 780px;
    margin: 0 auto;
  }

  fieldset {
    --field-inset: 0;
    --field-columns: 132px minmax(0, 1fr);
    min-width: 0;
    padding: 0;
    border: 0;
  }

  section, footer {
    border-top: 1px solid var(--line);
  }

  header, .actions {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  header {
    justify-content: space-between;
    margin: 12px 0;
  }

  h2 {
    font-size: 13px;
    font-weight: 500;
    margin: 0;
  }

  .columns, .category {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr)) 28px;
    gap: 8px;
    align-items: center;
    margin-top: 7px;
  }

  .descriptions .columns, .descriptions .category {
    grid-template-columns: repeat(3, minmax(0, 1fr)) minmax(0, 1.6fr) 28px;
  }

  .remove:hover {
    background: var(--danger-bg);
    color: var(--danger);
  }

  footer {
    padding: 12px 32px;
  }

  .actions {
    justify-content: flex-end;
  }

  .actions span {
    margin-right: auto;
    overflow-wrap: anywhere;
  }

  .actions button {
    flex-shrink: 0;
  }
</style>
