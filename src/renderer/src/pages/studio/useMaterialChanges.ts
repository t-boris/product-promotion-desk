import { useState, type ClipboardEvent } from 'react'
import type { MaterialRefusal } from '../../../../shared/studio'
import { call, useAction } from '../../hooks'
import { fileToBase64 } from '../review/useMedia'
import type { MaterialItemActions } from './MaterialItem'

/** What the owner does with the material of a session: files chosen or pasted, a note, and the changes of one item. One change at a time. */
export function useMaterialChanges(sessionId: string, reload: () => void) {
  const [note, setNote] = useState('')
  const [refused, setRefused] = useState<MaterialRefusal[]>([])
  const [run, running] = useAction(async (work: () => Promise<unknown>) => {
    await work()
    reload()
  })
  const addFiles = (paths: string[]): void =>
    void run(async () => {
      setRefused([])
      setRefused((await call('studio.materials.addFiles', { sessionId, paths })).refused)
    })
  const paste = (event: ClipboardEvent<HTMLElement>): void => {
    const pictures = Array.from(event.clipboardData.files).filter((file) => file.type.startsWith('image/'))
    if (pictures.length === 0) return
    event.preventDefault()
    void run(async () => {
      for (const file of pictures) await call('studio.materials.addPicture', { sessionId, name: file.name || 'pasted picture.png', base64: await fileToBase64(file), origin: 'pasted' })
    })
  }
  const addNote = (): void =>
    void run(async () => {
      await call('studio.materials.addNote', { sessionId, text: note })
      setNote('')
    })
  const actions: MaterialItemActions = {
    onRemove: (id) => void run(() => call('studio.materials.remove', { id })),
    onEditNote: (id, text) => void run(() => call('studio.materials.editNote', { id, text })),
    onTranscribe: (mediaId, language) => void run(() => call('transcripts.start', { mediaId, again: true, ...(language ? { language } : {}) })),
    onCancelTranscript: (mediaId) => void run(() => call('transcripts.cancel', { mediaId })),
    onEditTranscript: (mediaId, text) => void run(() => call('transcripts.edit', { mediaId, text })),
    onCopy: (text) => void navigator.clipboard.writeText(text).catch(() => undefined)
  }
  return { note, setNote, refused, addFiles, paste, addNote, actions, busy: running.busy, error: running.error }
}
