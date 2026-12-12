<script lang="ts">
  import type { OutlineHeading } from './document-outline'

  let { headings, active, onjump }: {
    headings: OutlineHeading[]
    active: number
    onjump: (offset: number) => void
  } = $props()

  const baseLevel = $derived(headings.reduce((level, heading) => Math.min(level, heading.level), 6))
</script>

<nav aria-label="文章目录">
  {#if headings.length === 0}
    <p>这篇文档还没有标题。</p>
  {:else}
    <ol>
      {#each headings as heading, index (heading.from)}
        <li>
          <button
            type="button"
            aria-current={index === active ? 'location' : undefined}
            style:--outline-depth={heading.level - baseLevel}
            onclick={() => onjump(heading.from)}
          >{heading.title || '无标题'}</button>
        </li>
      {/each}
    </ol>
  {/if}
</nav>

<style>
  nav {
    min-height: 0;
    overflow: auto;
    padding: 8px 10px;
  }

  ol {
    list-style: none;
    margin: 0;
    padding: 0;
  }

  li button {
    width: 100%;
    border: 0;
    border-radius: 6px;
    padding: 6px 8px;
    padding-inline-start: calc(8px + 12px * var(--outline-depth));
    background: transparent;
    color: var(--muted);
    cursor: pointer;
    font-size: 13px;
    text-align: start;
    overflow-wrap: anywhere;
  }

  li button:hover {
    background: var(--surface);
    color: var(--text);
  }

  li button[aria-current] {
    background: color-mix(in srgb, var(--accent) 12%, var(--surface));
    color: var(--text);
  }

  p {
    margin: 6px 8px;
    color: var(--muted);
    font-size: 13px;
  }
</style>
