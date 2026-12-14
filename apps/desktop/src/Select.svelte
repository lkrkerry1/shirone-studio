<script lang="ts">
  import { tick } from 'svelte'
  import Icon from './Icon.svelte'

  export interface SelectOption {
    value: string
    label: string
  }

  let {
    value,
    options,
    onchange,
    id,
    ariaLabel,
    disabled = false,
  }: {
    value: string
    options: SelectOption[]
    onchange: (value: string) => void
    id?: string
    ariaLabel?: string
    disabled?: boolean
  } = $props()

  const listId = $props.id()
  let open = $state(false)
  let active = $state(0)
  let trigger: HTMLButtonElement
  /** Fixed coordinates: a menu inside a scrolling panel would be clipped. */
  let position = $state({ left: 0, edge: 0, above: false, width: 0, maxHeight: 0 })

  const selected = $derived(options.find((option) => option.value === value) ?? options[0])

  function highlight(index: number): void {
    active = index
    void tick().then(() => document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: 'nearest' }))
  }

  function toggle(): void {
    if (open) {
      open = false
      return
    }
    trigger.focus({ preventScroll: true })
    const rect = trigger.getBoundingClientRect()
    const below = window.innerHeight - rect.bottom - 12
    const above = rect.top - 12
    const openAbove = below < Math.min(options.length * 28 + 10, 260) && above > below
    position = {
      left: rect.left,
      edge: (openAbove ? window.innerHeight - rect.top : rect.bottom) + 4,
      above: openAbove,
      width: rect.width,
      maxHeight: Math.min(openAbove ? above : below, 260),
    }
    open = true
    highlight(Math.max(0, options.findIndex((option) => option.value === value)))
  }

  function choose(next: string): void {
    open = false
    if (next !== value) onchange(next)
  }

  function navigate(event: KeyboardEvent): void {
    if (event.isComposing) return
    if (open && event.key === 'Escape') {
      // Consume the first Escape so a surrounding native dialog stays open.
      event.preventDefault()
      event.stopPropagation()
      open = false
      return
    }
    if (open && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault()
      const option = options[active]
      if (option) choose(option.value)
      return
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const wasOpen = open
    if (!wasOpen) toggle()
    if (event.key === 'Home') highlight(0)
    else if (event.key === 'End') highlight(options.length - 1)
    else if (wasOpen) highlight((active + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length)
  }

  // Nested scrolling panels don't bubble scroll events. Keep the list's own
  // scrolling independent, and dismiss only when an ancestor moves.
  $effect(() => {
    if (!open) return
    const onScroll = (event: Event) => {
      if (event.target instanceof Node && event.target.contains(trigger)) open = false
    }
    window.addEventListener('scroll', onScroll, true)
    return () => window.removeEventListener('scroll', onScroll, true)
  })
</script>

<svelte:window onresize={() => (open = false)} />

<div class="select">
  <button
    bind:this={trigger}
    {id}
    type="button"
    class="studio-input trigger"
    disabled={disabled || !options.length}
    role="combobox"
    aria-label={ariaLabel}
    aria-haspopup="listbox"
    aria-expanded={open}
    aria-controls={open ? listId : undefined}
    aria-activedescendant={open ? `${listId}-${active}` : undefined}
    onkeydown={navigate}
    onblur={() => (open = false)}
    onclick={toggle}
  >
    <span class="label">{selected?.label ?? ''}</span>
    <span class="caret"><Icon name="chevronDown" /></span>
  </button>

  {#if open}
    <ul
      id={listId}
      class="menu"
      role="listbox"
      aria-label={ariaLabel}
      style:left={`${position.left}px`}
      style:top={position.above ? 'auto' : `${position.edge}px`}
      style:bottom={position.above ? `${position.edge}px` : 'auto'}
      style:width={`${position.width}px`}
      style:max-height={`${position.maxHeight}px`}
    >
      {#each options as option, index (option.value)}
        <li role="presentation">
          <button
            id={`${listId}-${index}`}
            type="button"
            class="option"
            class:active={active === index}
            tabindex="-1"
            role="option"
            title={option.label}
            aria-selected={option.value === value}
            onmousedown={(event) => event.preventDefault()}
            onclick={() => choose(option.value)}
          >
            <span class="label">{option.label}</span>
            {#if option.value === value}<Icon name="check" />{/if}
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .select {
    min-width: 0;
  }

  .trigger {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    text-align: left;
  }

  .trigger[aria-expanded='true'] {
    border-color: var(--accent);
  }

  .label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .caret {
    color: var(--muted);
  }

  .menu {
    position: fixed;
    z-index: 60;
    margin: 0;
    padding: 4px;
    overflow: auto;
    list-style: none;
    overscroll-behavior: contain;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--surface-2);
    box-shadow: var(--float-shadow);
    font-size: 12px;
  }

  .option {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    width: 100%;
    height: 28px;
    padding: 0 8px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--text);
    font: inherit;
    text-align: left;
  }

  .option:hover {
    background: var(--hover);
  }

  .option.active {
    background: var(--selected);
  }

  .option[aria-selected='true'] {
    color: var(--accent);
  }
</style>
