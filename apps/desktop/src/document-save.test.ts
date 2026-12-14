import { describe, expect, it } from 'vitest'
import { canApplyDocumentRead, confirmSavedHash, reconcileSavedBuffer } from './document-save'

describe('save reconciliation', () => {
  const snapshot = { body: 'first', raw: 'old', frontmatter: { updated: 'old' }, frontmatterDirty: false }
  const saved = { body: 'first', raw: 'new', frontmatter: { updated: 'new' } }

  it('keeps typing during a slow save and clears dirty after the newer snapshot is written', async () => {
    let finish!: () => void
    const write = new Promise<void>((resolve) => { finish = resolve })
    let latest = snapshot
    const completed = write.then(() => reconcileSavedBuffer(snapshot, latest, saved))
    latest = { ...latest, body: 'first, then typed more' }
    finish()
    const next = await completed
    expect(next).toMatchObject({ body: latest.body, raw: 'new', frontmatter: saved.frontmatter, dirty: true })
    expect(reconcileSavedBuffer(next, next, { ...saved, body: next.body }).dirty).toBe(false)
  })

  it('keeps new structured and raw frontmatter edits pending', () => {
    const frontmatter = { title: 'new title' }
    expect(reconcileSavedBuffer(snapshot, { ...snapshot, frontmatter, frontmatterDirty: true }, saved))
      .toMatchObject({ frontmatter, frontmatterDirty: true, dirty: true })
    expect(reconcileSavedBuffer(snapshot, { ...snapshot, frontmatter, raw: 'manually edited' }, saved))
      .toMatchObject({ raw: 'manually edited', frontmatter, dirty: true })
  })

  it('rejects a pending article switch during and after an intervening save', async () => {
    const readVersion = 1
    let version = readVersion
    let saving = false
    let finish!: () => void
    const pending = new Promise<void>((resolve) => { finish = resolve })
      .then(() => canApplyDocumentRead(readVersion, version, saving))
    saving = true
    version++
    expect(canApplyDocumentRead(version, version, saving)).toBe(false)
    saving = false
    finish()
    await expect(pending).resolves.toBe(false)
    expect(canApplyDocumentRead(version, version, saving)).toBe(true)
  })

  it('rejects a disk write that lands between autosave and its readback', () => {
    expect(() => confirmSavedHash('autosaved', 'external edit')).toThrow('CONFLICT')
    expect(() => confirmSavedHash('autosaved', 'autosaved')).not.toThrow()
  })
})
