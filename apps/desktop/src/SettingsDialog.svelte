<script lang="ts">
  import { onMount } from 'svelte'
  import Icon from './Icon.svelte'
  import type { PluginRecord } from '@shirone-studio/kernel'
  import type { PluginSettingField } from '@shirone-studio/contracts'
  import type { StudioApp } from './boot'
  import Select from './Select.svelte'
  import { isAutosaveDelay, MIN_AUTOSAVE_DELAY, MAX_AUTOSAVE_DELAY } from './settings'

  let {
    context,
    plugins,
    projectRoot,
    autosave,
    autosaveDelay,
    onprojectroot,
    onautosave,
    onautosavedelay,
    onreload,
    onsaved,
    onclose,
  }: {
    context: StudioApp['context']
    plugins: {
      list(): PluginRecord[]
      setEnabled(id: string, enabled: boolean): Promise<void>
    }
    projectRoot: string
    autosave: boolean
    autosaveDelay: number
    onprojectroot: (value: string) => void
    onautosave: (value: boolean) => void
    onautosavedelay: (value: number) => void
    onreload: () => void
    onsaved: () => void
    onclose: () => void
  } = $props()

  let dialog: HTMLDialogElement
  onMount(() => dialog.showModal())

  // The shell calls these services directly; disabling them would break the UI,
  // so the settings dialog keeps them on. Only data-only plugins can be toggled.
  const locked = new Set([
    '@shirone-studio/plugin-host',
    '@shirone-studio/plugin-frontmatter',
    '@shirone-studio/plugin-content-posts',
    '@shirone-studio/plugin-content-series',
    '@shirone-studio/plugin-content-moments',
    '@shirone-studio/plugin-content-about',
    '@shirone-studio/plugin-platforms',
    '@shirone-studio/plugin-lint',
    '@shirone-studio/plugin-preview',
    '@shirone-studio/plugin-git',
    '@shirone-studio/plugin-appearance',
  ])

  function initials(): Record<string, Record<string, unknown>> {
    return Object.fromEntries(
      context.settings.list().map((contribution) => [
        contribution.plugin,
        Object.fromEntries(
          contribution.fields.map((field) => [
            field.key,
            context.settings.read(contribution.plugin, field.key) ?? field.default ?? '',
          ]),
        ),
      ]),
    )
  }

  let contributions = $state.raw<ReturnType<StudioApp['context']['settings']['list']>>([])
  let records = $state<PluginRecord[]>([])
  let values = $state<Record<string, Record<string, unknown>>>({})
  let pluginError = $state('')
  let configurableOnly = $state(false)
  const visibleRecords = $derived(configurableOnly ? records.filter((record) => settingsFor(record)) : records)

  $effect(() => {
    records = plugins.list()
    const refresh = () => {
      contributions = context.settings.list()
      values = initials()
    }
    refresh()
    return context.settings.subscribe(refresh)
  })

  /** The settings contribution a plugin entry owns, matched by the short name. */
  function settingsFor(record: PluginRecord) {
    return contributions.find(
      (contribution) =>
        record.name === contribution.plugin ||
        record.name.endsWith(`-${contribution.plugin}`) ||
        record.name.endsWith(`/${contribution.plugin}`),
    )
  }

  function shortName(name: string): string {
    return name.replace('@shirone-studio/plugin-', '')
  }

  function write(plugin: string, field: PluginSettingField, value: unknown): void {
    context.settings.write(plugin, field.key, value)
    onsaved()
  }

  function numberValue(plugin: string, key: string): string {
    const value = values[plugin]?.[key]
    return value === undefined || value === null ? '' : String(value)
  }

  async function toggle(record: PluginRecord): Promise<void> {
    if (locked.has(record.name)) return
    try {
      pluginError = ''
      // `disabled` is the current state; enable() takes the *next* enabled flag.
      await plugins.setEnabled(record.id, record.disabled)
      records = plugins.list()
    } catch (cause) {
      pluginError = cause instanceof Error ? cause.message : String(cause)
    }
  }
</script>

{#snippet settingField(plugin: string, field: PluginSettingField)}
  {#if field.type === 'boolean'}
    <label class="field checkbox">
      <input
        type="checkbox"
        checked={values[plugin]?.[field.key] === true}
        onchange={(event) => write(plugin, field, event.currentTarget.checked)}
      />
      <span>{field.label}</span>
      {#if field.description}<span class="studio-hint">{field.description}</span>{/if}
    </label>
  {:else if field.type === 'select'}
    <label class="field">
      <span>{field.label}</span>
      <Select
        value={String(values[plugin]?.[field.key] ?? '')}
        ariaLabel={field.label}
        options={(field.options ?? []).map((option) => ({ value: option, label: option }))}
        onchange={(next) => write(plugin, field, next)}
      />
      {#if field.description}<span class="studio-hint">{field.description}</span>{/if}
    </label>
  {:else if field.type === 'number'}
    <label class="field">
      <span>{field.label}</span>
      <input
        class="studio-input"
        type="number"
        value={numberValue(plugin, field.key)}
        min={field.min}
        max={field.max}
        onchange={(event) => {
          const input = event.currentTarget
          if (!input.validity.valid) {
            input.value = numberValue(plugin, field.key)
            return
          }
          write(plugin, field, input.value === '' ? field.default : input.valueAsNumber)
        }}
      />
      {#if field.description}<span class="studio-hint">{field.description}</span>{/if}
    </label>
  {:else}
    <label class="field">
      <span>{field.label}</span>
      <input
        class="studio-input"
        value={String(values[plugin]?.[field.key] ?? '')}
        placeholder={field.placeholder}
        spellcheck="false"
        oninput={(event) => write(plugin, field, event.currentTarget.value)}
      />
      {#if field.description}<span class="studio-hint">{field.description}</span>{/if}
    </label>
  {/if}
{/snippet}

<dialog
  class="studio-dialog"
  bind:this={dialog}
  closedby="any"
  {onclose}
  aria-labelledby="settings-heading"
>
  <header class="dialog-header">
    <h2 id="settings-heading">设置</h2>
    <button class="icon-button" onclick={() => dialog.close()} aria-label="关闭" title="关闭"><Icon name="close" /></button>
  </header>

  <div class="dialog-content">
    <section class="general">
      <h3>通用</h3>
      <div class="field">
        <label for="settings-root">项目根目录</label>
        <div class="row">
          <input
            id="settings-root"
            class="studio-input"
            value={projectRoot}
            spellcheck="false"
            oninput={(event) => onprojectroot(event.currentTarget.value)}
          />
          <button class="studio-button outlined" onclick={onreload}>重新加载</button>
        </div>
        <span class="studio-hint">包含 shirones/content 或 src/content 的目录。</span>
      </div>

      <div class="autosave-row">
        <label class="field checkbox">
          <input
            type="checkbox"
            checked={autosave}
            onchange={(event) => onautosave(event.currentTarget.checked)}
          />
          <span>自动保存</span>
          <span class="studio-hint">关闭后仍可用 Ctrl+S 保存。</span>
        </label>
        <label class="delay">
          <span>自动保存延迟（毫秒）</span>
          <input class="studio-input" type="number" value={autosaveDelay}
            min={MIN_AUTOSAVE_DELAY} max={MAX_AUTOSAVE_DELAY}
            disabled={!autosave} onchange={(event) => {
              const input = event.currentTarget
              if (isAutosaveDelay(input.valueAsNumber)) onautosavedelay(input.valueAsNumber)
              else input.value = String(autosaveDelay)
            }} />
        </label>
      </div>
    </section>

    <section>
      <div class="plugin-heading">
        <h3>插件</h3>
        <label class="toggle">
          <input type="checkbox" bind:checked={configurableOnly} />
          <span>只显示可配置的插件</span>
        </label>
      </div>
      {#if pluginError}<p class="studio-error" role="alert">{pluginError}</p>{/if}
      {#each visibleRecords as record (record.id)}
        {@const contribution = settingsFor(record)}
        <details class="plugin">
          <summary>
            <span class="chevron"><Icon name="chevronRight" size={14} /></span>
            <span class="plugin-meta">
              <span>{contribution?.title ?? shortName(record.name)}</span>
              <span class="studio-hint">
                {record.group} · {record.state}{record.error ? ` · ${record.error}` : ''}
              </span>
            </span>
            <span class="toggle">
              <input
                type="checkbox"
                aria-label={`启用 ${shortName(record.name)}`}
                checked={!record.disabled}
                disabled={locked.has(record.name)}
                onclick={(event) => event.stopPropagation()}
                onchange={() => void toggle(record)}
              />
              <span>{record.disabled ? '已停用' : '启用'}</span>
            </span>
          </summary>
          <div class="plugin-settings">
            {#if contribution}
              {#each contribution.fields as field (field.key)}
                {@render settingField(contribution.plugin, field)}
              {/each}
            {:else}
              <span class="studio-hint">该插件没有可配置项。</span>
            {/if}
          </div>
        </details>
      {/each}
    </section>
  </div>

  <footer class="dialog-footer">
    <span class="studio-hint">设置保存在本机，随项目一起生效。</span>
  </footer>
</dialog>

<style>
  dialog {
    --dialog-width: 610px;
    --select-font-size: 12px;
  }

  h3 {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
  }

  .general, .plugin-settings, .field {
    display: grid;
    gap: 12px;
    min-width: 0;
  }

  .general {
    padding-bottom: 18px;
    border-bottom: 1px solid var(--line);
  }

  .field {
    gap: 5px;
  }

  .checkbox {
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    gap: 3px 7px;
  }

  .checkbox .studio-hint {
    grid-column: 2;
  }

  input[type='checkbox'] {
    margin: 0;
  }

  .row, .autosave-row, .delay, .toggle, .plugin-heading, summary, .plugin-meta {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .autosave-row, .plugin-heading {
    justify-content: space-between;
    flex-wrap: wrap;
  }

  .row input {
    flex: 1;
    min-width: 0;
  }

  .delay input {
    width: 92px;
  }

  .plugin-heading {
    margin: 16px 0 6px;
  }

  .toggle {
    gap: 6px;
    color: var(--muted);
    font-size: 12px;
    white-space: nowrap;
  }

  .plugin + .plugin {
    border-top: 1px solid var(--line);
  }

  summary {
    padding: 9px 0;
    cursor: pointer;
    list-style: none;
  }

  .chevron {
    display: flex;
    color: var(--muted);
  }

  details[open] .chevron {
    transform: rotate(90deg);
  }

  .plugin-meta {
    flex: 1;
    min-width: 0;
    flex-wrap: wrap;
    gap: 2px 12px;
    overflow-wrap: anywhere;
  }

  .plugin-meta > :first-child {
    font-weight: 500;
  }

  .plugin-settings {
    padding: 2px 0 14px 22px;
  }

  .dialog-footer {
    justify-content: flex-start;
  }
</style>
