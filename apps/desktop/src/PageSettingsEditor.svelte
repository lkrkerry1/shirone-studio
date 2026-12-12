<script lang="ts">
  import type { PageSettings, PageSettingsEdit } from '@shirone-studio/contracts'
  import ContentInfoPanel from './ContentInfoPanel.svelte'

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
  {#if settings.notice}<p class="notice">{settings.notice}</p>{/if}
  <fieldset disabled={busy}>
    <ContentInfoPanel fields={settings.fields} value={values} onChange={(next) => {
      values = next
      changed = true
    }} />
    {#if categories}
      <section aria-label="页面分类">
        <header>
          <h2>分类</h2>
          <button type="button" class="studio-button" onclick={() => {
            categories = [...(categories ?? []), { key: '', label: '' }]
            changed = true
          }}>新增分类</button>
        </header>
        {#each categories as category, index}
          <div class="category" oninput={() => (changed = true)}>
            <label>标识<input bind:value={category.key} required /></label>
            <label>显示名称<input bind:value={category.label} required /></label>
            <label>图标<input bind:value={category.icon} /></label>
            {#if settings.categoryDescription}
              <label>描述<input bind:value={category.description} /></label>
            {/if}
            <button type="button" class="studio-button" aria-label={'删除分类 ' + category.label} onclick={() => {
              categories = categories?.filter((_, position) => position !== index)
              changed = true
            }}>删除</button>
          </div>
        {/each}
      </section>
    {/if}
  </fieldset>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  {#if changed}<p class="notice">先应用表单，再保存配置文件。</p>{/if}
  <footer>
    <button type="button" class="studio-button" disabled={!changed || busy} onclick={reset}>重置表单</button>
    <button type="submit" class="studio-button primary" disabled={!changed || busy}>应用设置</button>
  </footer>
</form>

<style>
  form { flex: 1; min-height: 0; overflow: auto; padding-bottom: 16px; }
  fieldset { min-width: 0; margin: 0; padding: 0; border: 0; }
  section { margin: 0 14px 14px; }
  header, footer { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  h2 { font-size: 14px; }
  footer { justify-content: flex-end; padding: 0 14px; }
  .category {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(100px, 1fr));
    gap: 8px;
    align-items: end;
    margin-top: 8px;
    padding: 10px;
    border: 1px solid var(--border);
    border-radius: 8px;
  }
  label { display: grid; gap: 4px; font-size: 12px; }
  input {
    width: 100%;
    min-width: 0;
    padding: 6px 8px;
    border: 1px solid var(--border);
    border-radius: 7px;
    background: var(--surface);
    color: var(--text);
    font: inherit;
  }
  .notice, .error { margin: 12px 14px; color: var(--muted); }
  .error { color: var(--danger); }
</style>
