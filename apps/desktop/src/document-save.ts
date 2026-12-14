interface EditorBuffer {
  body: string
  raw: string
  frontmatter?: Record<string, unknown>
  frontmatterDirty: boolean
}

export function confirmSavedHash(writtenHash?: string, readBackHash?: string): void {
  if (writtenHash && readBackHash && writtenHash !== readBackHash) throw new Error('CONFLICT')
}

export function canApplyDocumentRead(
  readVersion: number,
  currentVersion: number,
  writeInProgress: boolean,
): boolean {
  return readVersion === currentVersion && !writeInProgress
}

/** Rebase only the edits made while a snapshot was being saved. */
export function reconcileSavedBuffer(
  snapshot: EditorBuffer,
  latest: EditorBuffer,
  saved: Omit<EditorBuffer, 'frontmatterDirty'>,
) {
  const rawChanged = latest.raw !== snapshot.raw
  const frontmatterDirty = latest.frontmatterDirty && latest.frontmatter !== snapshot.frontmatter
  const body = latest.body === snapshot.body ? saved.body : latest.body
  const raw = rawChanged ? latest.raw : saved.raw
  return {
    body,
    raw,
    frontmatter: rawChanged || frontmatterDirty ? latest.frontmatter : saved.frontmatter,
    frontmatterDirty,
    dirty: frontmatterDirty || body !== saved.body || raw !== saved.raw,
  }
}
