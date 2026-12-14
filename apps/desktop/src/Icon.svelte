<script module lang="ts">
  const paths = {
    sidebar: 'M4 3.75h16A1.75 1.75 0 0 1 21.75 5.5v13A1.75 1.75 0 0 1 20 20.25H4A1.75 1.75 0 0 1 2.25 18.5v-13A1.75 1.75 0 0 1 4 3.75ZM8.5 4v16',
    inspector: 'M4 3.75h16A1.75 1.75 0 0 1 21.75 5.5v13A1.75 1.75 0 0 1 20 20.25H4A1.75 1.75 0 0 1 2.25 18.5v-13A1.75 1.75 0 0 1 4 3.75ZM15.5 4v16',
    search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM16 16l5 5',
    chevronDown: 'm6 9 6 6 6-6',
    chevronRight: 'm9 6 6 6-6 6',
    plus: 'M5 12h14M12 5v14',
    close: 'M5.5 5.5 18.5 18.5M5.5 18.5l13-13',
    check: 'm4 12 5 5L20 6',
    more: 'M5.5 12a.8.8 0 1 1-1.6 0 .8.8 0 1 1 1.6 0Zm7.3 0a.8.8 0 1 1-1.6 0 .8.8 0 1 1 1.6 0Zm7.3 0a.8.8 0 1 1-1.6 0 .8.8 0 1 1 1.6 0Z',
    git: 'M6 3v12m0 0a3 3 0 1 1 0 6 3 3 0 1 1 0-6Zm12-6a3 3 0 1 1 0-6 3 3 0 1 1 0 6Zm0 0a9 9 0 0 1-9 9',
    settings: 'M10 2h4l.7 2.7 2 .98 2.6-.83 2 3.5-2 1.96v3.38l2 1.96-2 3.5-2.6-.83-2 .98L14 22h-4l-.7-2.7-2-.98-2.6.83-2-3.5 2-1.96v-3.38l-2-1.96 2-3.5 2.6.83 2-.98L10 2Zm5.4 10a3.4 3.4 0 1 1-6.8 0 3.4 3.4 0 1 1 6.8 0Z',
    source: 'm7 6-5 6 5 6m10-12 5 6-5 6M14 4l-4 16',
    edit: 'm4 16 13-13a1.4 1.4 0 0 1 2 0l2 2a1.4 1.4 0 0 1 0 2L8 20l-5 1Zm10-10 4 4',
    trash: 'M3 6h18M9 6V3h6v3m-9 0 1 15h10l1-15m-8 4v7m4-7v7',
    folder: 'M3 19V5a1 1 0 0 1 1-1h5l2 3h9a1 1 0 0 1 1 1v2M3 19l3-8h16l-3 9H4a1 1 0 0 1-1-1Z',
    file: 'M6 2h8l5 5v15H5V2Zm7 0v6h6m-10 5h6m-6 4h5',
    reload: 'M3 4v6h6m-6 0a9 9 0 1 1 1 7',
    publish: 'M9 4h-4v17h14V4h-4M9 2h6v4H9Zm0 11 2 2 4-4',
    alert: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM12 7v6m0 4v.1',
  }
</script>

<script lang="ts">
  let { name, size = 16 }: { name: keyof typeof paths; size?: number } = $props()
</script>

<svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none"
  stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
  <path d={paths[name]} />
</svg>

<style>
  svg { display: block; flex: none; }
</style>
