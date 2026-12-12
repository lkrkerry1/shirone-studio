<script lang="ts">
  import { onMount } from 'svelte'
  import type {
    ContestProblem,
    ContentTypeDefinition,
    FieldDefinition,
    PlatformAdapter,
  } from '@shirone-studio/contracts'
  import type { ContentTemplate } from '@shirone-studio/runtime'
  import type { StudioApp } from './boot'
  import { normalizeOptions, resolveFieldOptions, type ResolvedOption } from './field-options'
  import { contestProblemKey, inspectContestArticle } from './contest-article'
  import Select from './Select.svelte'

  let { context, types, templates, platforms, detectPlatform, onclose, oncreated, appendTo, onappend }: {
    context: StudioApp['context']
    types: ContentTypeDefinition[]
    templates: ContentTemplate[]
    platforms: PlatformAdapter[]
    /** Platform id that recognises this id or URL, if any. */
    detectPlatform: (input: string) => string | null
    onclose: () => void
    oncreated: (type: ContentTypeDefinition, id: string) => void
    appendTo?: { body: string; contestUrl: string }
    onappend?: (problems: ContestProblem[], platform: string) => void
  } = $props()

  interface Entry {
    id: string
    label: string
    description?: string
    kind: 'template' | 'provider'
    typeId: string
    fields: FieldDefinition[]
    /** Whether this template wants the platform / problem row. */
    platform: boolean
    contest?: boolean
  }

  const entries: Entry[] = $derived([
    ...templates.map((template) => ({
      id: `template:${template.id}`,
      label: template.label,
      description: template.description,
      kind: 'template' as const,
      typeId: template.contentType,
      fields: template.fields,
      platform: template.platform ?? false,
      contest: template.contest,
    })),
    ...types.flatMap((type) =>
      (type.newContent ?? []).map((provider) => ({
        id: `provider:${type.id}:${provider.id}`,
        label: provider.label,
        description: provider.description,
        kind: 'provider' as const,
        typeId: type.id,
        fields: provider.fields ?? [],
        platform: provider.platform ?? false,
      })),
    ),
  ])

  let entryId = $state('')
  let values = $state<Record<string, unknown>>({})
  let error = $state('')
  let busy = $state(false)
  let platformId = $state('')
  let platformInput = $state('')
  let platformBusy = $state(false)
  let platformMessage = $state('')
  let contestProblems = $state<ContestProblem[] | undefined>(undefined)
  let selectedProblems = $state<string[]>([])
  let fetchVersion = 0

  const selected = $derived(entries.find((entry) => entry.id === entryId))
  const contestMode = $derived(Boolean(appendTo || selected?.contest))
  const availablePlatforms = $derived(
    contestMode ? platforms.filter((adapter) => adapter.supportsContest) : platforms,
  )
  const existingProblems = $derived(appendTo ? inspectContestArticle(appendTo.body).problemKeys : new Set<string>())
  const selectableProblems = $derived(
    (contestProblems ?? []).filter((problem) => !existingProblems.has(contestProblemKey(problem.url))),
  )
  const chosenProblems = $derived(
    selectableProblems.filter((problem) => selectedProblems.includes(problem.index)),
  )
  /** Options loaded from a content type, keyed by field. */
  let resolved = $state<Record<string, ResolvedOption[]>>({})

  onMount(() => {
    if (!appendTo?.contestUrl) return
    platformInput = appendTo.contestUrl
    const detected = detectedPlatform(platformInput)
    if (detected) platformId = detected
  })

  /** Values a form starts with, from the fields' `default` factories. */
  function initialValues(entry: Entry | undefined): Record<string, unknown> {
    const next: Record<string, unknown> = {}
    for (const field of entry?.fields ?? []) {
      if (typeof field.default !== 'function') continue
      try {
        next[field.key] = field.default()
      } catch {
        // A broken default must not stop the dialog from opening.
      }
    }
    return next
  }

  $effect(() => {
    if (!entryId && entries.length > 0) entryId = entries[0]!.id
  })

  // Switching the template resets the form to that template's defaults, so the
  // moment slug can start at the current HHMM instead of an empty field.
  $effect(() => {
    const entry = entries.find((candidate) => candidate.id === entryId)
    if (!entry) return
    values = initialValues(entry)
  })

  // Fields such as 系列 load their choices from existing content.
  $effect(() => {
    const entry = entries.find((candidate) => candidate.id === entryId)
    if (!entry) return
    const fields = entry.fields.filter((field) => field.optionsSource)
    if (fields.length === 0) {
      resolved = {}
      return
    }
    let cancelled = false
    void Promise.all(
      fields.map(async (field) => [field.key, await resolveFieldOptions(field, context)] as const),
    ).then((pairs) => {
      if (!cancelled) resolved = Object.fromEntries(pairs)
    })
    return () => {
      cancelled = true
    }
  })

  $effect(() => {
    if (!availablePlatforms.some((adapter) => adapter.id === platformId)) {
      platformId = availablePlatforms[0]?.id ?? ''
    }
  })

  function resetPlatformFetch() {
    fetchVersion++
    platformBusy = false
    platformMessage = ''
    contestProblems = undefined
    selectedProblems = []
  }

  function detectedPlatform(input: string) {
    // Both Luogu and Codeforces use numeric contest IDs. Respect the dropdown.
    if (
      contestMode &&
      (platformId === 'luogu' || platformId === 'codeforces') &&
      /^\d+$/.test(input.trim())
    ) return null
    const detected = detectPlatform(input)
    return availablePlatforms.some((adapter) => adapter.id === detected) ? detected : null
  }

  async function fetchPlatform() {
    const detected = detectedPlatform(platformInput)
    const adapter = availablePlatforms.find((candidate) => candidate.id === (detected ?? platformId))
    if (!adapter) return
    if (adapter.id !== platformId) platformId = adapter.id
    const ref = adapter.parseInput(platformInput)
    const isContest = ref?.contestId !== undefined && ref.id === ref.contestId && !ref.index
    if (!ref || isContest !== contestMode) {
      platformMessage = contestMode ? '请输入比赛 ID 或整赛链接' : '请输入单题题号或题面链接'
      return
    }
    const version = ++fetchVersion
    try {
      platformBusy = true
      platformMessage = '获取中…'
      const cookie =
        adapter.id === 'luogu'
          ? String(context.settings.read('platforms', 'luoguCookie') ?? '')
          : ''
      const meta = await adapter.fetchProblem(
        context.host,
        ref,
        adapter.id === 'luogu' && cookie ? { cookie } : undefined,
      )
      if (version !== fetchVersion) return
      if (contestMode && !meta.contestProblems?.length) {
        platformMessage = '平台未返回比赛题目'
        return
      }
      contestProblems = meta.contestProblems
      selectedProblems = selectableProblems.map((problem) => problem.index)
      values = {
        ...values,
        title: adapter.suggestTitle(meta),
        slug: adapter.suggestSlug(meta),
        tags: adapter.suggestedTags(meta).join(', '),
        problemUrl: meta.url,
        platformName: adapter.name,
        problemId: meta.problemId,
      }
      platformMessage = contestProblems
        ? `已获取 ${contestProblems.length} 道题`
        : `已填入：${meta.displayTitle}`
    } catch (cause) {
      if (version === fetchVersion) {
        platformMessage = cause instanceof Error ? cause.message : String(cause)
      }
    } finally {
      if (version === fetchVersion) platformBusy = false
    }
  }

  function choose(id: string) {
    resetPlatformFetch()
    entryId = id
    values = initialValues(entries.find((entry) => entry.id === id))
    error = ''
  }

  function update(key: string, value: unknown) {
    values = { ...values, [key]: value }
  }

  async function create() {
    if (platformBusy) return
    if (appendTo) {
      if (!chosenProblems.length) return
      try {
        onappend?.(chosenProblems, platformId)
      } catch (cause) {
        error = cause instanceof Error ? cause.message : String(cause)
      }
      return
    }
    const entry = selected
    if (!entry) return
    const type = types.find((candidate) => candidate.id === entry.typeId)
    if (!type) {
      error = '找不到内容类型'
      return
    }
    if (entry.kind === 'template') {
      const template = templates.find((candidate) => `template:${candidate.id}` === entry.id)
      if (!template) return
      try {
        busy = true
        const input = contestProblems
          ? {
              ...values,
              contestPlatform: platformId,
              contestProblems: chosenProblems,
            }
          : values
        const draft = template.build(context, input)
        const doc = await type.create(context, draft)
        oncreated(type, doc.id)
      } catch (cause) {
        error = cause instanceof Error ? cause.message : String(cause)
      } finally {
        busy = false
      }
      return
    }
    const provider = (type.newContent ?? []).find(
      (candidate) => `provider:${type.id}:${candidate.id}` === entry.id,
    )
    if (!provider) return
    try {
      busy = true
      const draft = await provider.create(context, values)
      const doc = await type.create(context, draft)
      oncreated(type, doc.id)
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause)
    } finally {
      busy = false
    }
  }
</script>

<div class="overlay" role="presentation" onclick={(event) => event.target === event.currentTarget && onclose()}>
  <div class="dialog" role="dialog" aria-modal="true" aria-label={appendTo ? '追加比赛题目' : '新建内容'}>
    <header>
      <h2>{appendTo ? '追加比赛题目' : '新建内容'}</h2>
      <button class="close" onclick={onclose} aria-label="关闭">×</button>
    </header>

    {#if !appendTo}
    <label class="field">
      <span>模板 / 内容类型</span>
      <Select
        value={entryId}
        ariaLabel="模板 / 内容类型"
        options={entries.map((entry) => ({ value: entry.id, label: entry.label }))}
        onchange={choose}
      />
    </label>

    {#if selected?.description}
      <p class="hint">{selected.description}</p>
    {/if}
    {/if}

    {#if (appendTo || selected?.platform) && availablePlatforms.length > 0}
      <div class="platform-row">
        <Select
          value={platformId}
          ariaLabel="平台"
          options={availablePlatforms.map((platform) => ({ value: platform.id, label: platform.name }))}
          onchange={(next) => {
            if (next === platformId) return
            platformId = next
            resetPlatformFetch()
          }}
        />
        <input
          value={platformInput}
          oninput={(event) => {
            platformInput = event.currentTarget.value
            resetPlatformFetch()
            // Switch the platform as soon as a URL gives it away.
            const detected = detectedPlatform(platformInput)
            if (detected && detected !== platformId) platformId = detected
          }}
          onkeydown={(event) => {
            if (!event.isComposing && event.key === 'Enter' && !platformBusy) void fetchPlatform()
          }}
          placeholder={contestMode ? '比赛 ID 或整赛链接' : 'P2024 / 2261E / abc479_c / 题面 URL'}
          aria-label={contestMode ? '比赛 ID 或整赛链接' : '题号或链接'}
          spellcheck="false"
        />
        <button class="secondary" disabled={platformBusy} onclick={fetchPlatform}>
          {platformBusy ? '获取中…' : '获取'}
        </button>
      </div>
      {#if platformId === 'luogu'}
        <p class="hint">洛谷 Cookie 可在「设置 → 平台抓取」里配置，用于访问需要登录的内容。</p>
      {/if}
      {#if platformMessage}<p class="hint">{platformMessage}</p>{/if}
    {/if}

    {#if contestMode && contestProblems}
      <fieldset class="contest-problems">
        <legend>加入文章的题目（{chosenProblems.length}/{selectableProblems.length}）</legend>
        <div class="contest-actions">
          <button disabled={selectableProblems.length === 0}
            onclick={() => (selectedProblems = selectableProblems.map((problem) => problem.index))}>
            全选
          </button>
          <button onclick={() => (selectedProblems = [])}>清空</button>
        </div>
        <div class="problem-list">
          {#each contestProblems as problem (problem.index)}
            {@const included = existingProblems.has(contestProblemKey(problem.url))}
            <label>
              <input type="checkbox" bind:group={selectedProblems} value={problem.index} disabled={included} />
              <span>{problem.index} {problem.title}{included ? '（已在文章中）' : ''}</span>
            </label>
          {/each}
        </div>
      </fieldset>
    {/if}

    {#each (appendTo ? [] : selected?.fields ?? []) as field}
      <label class="field">
        <span>
          {field.label}
          {#if field.required}<span class="required">*</span>{/if}
        </span>
        {#if field.type === 'text'}
          <textarea
            rows="3"
            placeholder={field.placeholder}
            value={String(values[field.key] ?? '')}
            oninput={(event) => update(field.key, event.currentTarget.value)}
          ></textarea>
        {:else if field.type === 'select'}
          <Select
            value={String(values[field.key] ?? '')}
            ariaLabel={field.label}
            options={[
              { value: '', label: '—' },
              ...(resolved[field.key] ?? normalizeOptions(field.options)),
            ]}
            onchange={(next) => update(field.key, next)}
          />
        {:else if field.type === 'number'}
          <input
            type="number"
            value={String(values[field.key] ?? '')}
            oninput={(event) =>
              update(field.key, event.currentTarget.value === '' ? undefined : Number(event.currentTarget.value))}
          />
        {:else}
          <input
            type="text"
            placeholder={field.placeholder}
            value={String(values[field.key] ?? '')}
            oninput={(event) => update(field.key, event.currentTarget.value)}
          />
        {/if}
      </label>
    {/each}

    {#if error}<p class="error">{error}</p>{/if}

    <footer>
      <button class="secondary" onclick={onclose}>取消</button>
      <button class="primary" disabled={busy || platformBusy || (!!appendTo && !chosenProblems.length)}
        onclick={create}>{appendTo ? '追加题目' : busy ? '创建中…' : '创建'}</button>
    </footer>
  </div>
</div>

<style>
  .overlay {
    position: fixed;
    inset: 0;
    display: grid;
    place-items: center;
    padding: 24px;
    background: var(--overlay);
    z-index: 20;
  }

  .dialog {
    width: min(520px, 100%);
    max-height: 90vh;
    overflow: auto;
    padding: 16px;
    border: 1px solid var(--border);
    border-radius: 14px;
    background: var(--surface-2);
    box-shadow: 0 24px 60px rgb(0 0 0 / 0.25);
    /* Match the 13px control size used by this dialog's inputs. */
    --select-font-size: 13px;
  }

  header,
  footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  header {
    margin-bottom: 12px;
  }

  h2 {
    margin: 0;
    font-size: 16px;
  }

  .close {
    border: 0;
    background: transparent;
    font-size: 20px;
    cursor: pointer;
    color: var(--muted);
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin-bottom: 10px;
    font-size: 12px;
  }

  input,
  textarea {
    padding: 7px 9px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--surface);
    color: var(--text);
    font: inherit;
    font-size: 13px;
  }

  .hint {
    margin: 0 0 10px;
    color: var(--muted);
    font-size: 12px;
  }

  .platform-row {
    display: grid;
    grid-template-columns: 140px minmax(0, 1fr) auto;
    gap: 6px;
    margin-bottom: 8px;
  }

  .contest-problems {
    min-width: 0;
    margin: 0 0 10px;
    padding: 6px 9px 9px;
    border: 1px solid var(--border);
    border-radius: 8px;
    font-size: 12px;
  }

  .contest-actions {
    display: flex;
    gap: 6px;
    margin-bottom: 6px;
  }

  .problem-list {
    display: grid;
    gap: 4px;
    max-height: 170px;
    overflow: auto;
  }

  .problem-list label {
    display: flex;
    align-items: baseline;
    gap: 6px;
    overflow-wrap: anywhere;
    cursor: pointer;
  }

  .problem-list input {
    accent-color: var(--accent);
  }

  .required {
    color: var(--accent);
  }

  .error {
    color: var(--danger);
    font-size: 12px;
    white-space: pre-wrap;
  }

  footer {
    justify-content: flex-end;
    margin-top: 14px;
  }

  button {
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 7px 12px;
    background: var(--surface);
    color: var(--text);
    font: inherit;
    font-size: 12px;
    cursor: pointer;
  }

  button.primary {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--on-accent, white);
  }

  button:disabled {
    opacity: 0.5;
  }
</style>
