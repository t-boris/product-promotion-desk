// Pictures on the screen (DEC-030): small copies come from the main process as data addresses (the page may show nothing else), and are
// remembered for the session; a picture of the library never changes, so a copy is never stale.

import { useEffect, useState } from 'react'
import type { MediaItem, MediaOrigin } from '../../../../shared/types'
import { call } from '../../hooks'
import { noPathRefusal } from '../../file-loader'

const copies = new Map<string, Promise<string | null>>()

export function loadThumb(id: string, side: number): Promise<string | null> {
  const key = `${id}:${side}`
  let copy = copies.get(key)
  if (!copy) {
    copy = call('media.thumb', { id, side })
      .then((result) => result?.dataUrl ?? null)
      .catch(() => null)
    copies.set(key, copy)
    // A picture that could not be shown is asked for again next time.
    void copy.then((url) => {
      if (url === null) copies.delete(key)
    })
  }
  return copy
}

/** The small copy of a picture: `undefined` while it loads, `null` when there is none (the file is gone, a deleted post's picture was cleared). */
export function useThumb(id: string | null | undefined, side = 160): string | null | undefined {
  const [url, setUrl] = useState<string | null | undefined>(undefined)
  useEffect(() => {
    let current = true
    setUrl(id ? undefined : null)
    if (id) void loadThumb(id, side).then((value) => current && setUrl(value))
    return () => {
      current = false
    }
  }, [id, side])
  return url
}

/** The copies with one more in; the same object when it is there already, so nothing is drawn again. */
const withCopy = (all: Record<string, string>, id: string, url: string): Record<string, string> => (all[id] === url ? all : { ...all, [id]: url })

/** The small copies of several pictures, by id. */
export function useThumbs(ids: string[], side = 160): Record<string, string> {
  const [urls, setUrls] = useState<Record<string, string>>({})
  const key = ids.join(',')
  useEffect(() => {
    let current = true
    for (const id of ids) {
      void loadThumb(id, side).then((value) => {
        if (current && value) setUrls((all) => withCopy(all, id, value))
      })
    }
    return () => {
      current = false
    }
  }, [key, side])
  return urls
}

/** The bytes of a file as base64, without the data address in front. */
export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error(`${file.name || 'The picture'} could not be read.`))
    reader.onload = () => {
      const value = String(reader.result ?? '')
      resolve(value.slice(value.indexOf(',') + 1))
    }
    reader.readAsDataURL(file)
  })
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

const MAX_BYTES = 10 * 1024 * 1024

/** Adds pasted or dropped pictures to the library; the ones that could not be added are named, with the reason, and the rest still go in. */
export async function addImageFiles(productId: string, files: File[], origin: Exclude<MediaOrigin, 'generated'>): Promise<{ items: MediaItem[]; refused: string[] }> {
  const items: MediaItem[] = []
  const refused: string[] = []
  for (const file of files) {
    const name = file.name || 'picture.png'
    if (file.size > MAX_BYTES) {
      refused.push(`${name}: larger than ${MAX_BYTES / 1024 / 1024} MB.`)
      continue
    }
    try {
      items.push(await call('media.add', { productId, name, base64: await fileToBase64(file), origin }))
    } catch (error) {
      refused.push(`${name}: ${messageOf(error)}`)
    }
  }
  return { items, refused }
}

const VIDEO_EXTENSION = /\.(mp4|m4v|mov|webm)$/i

/** The dropped files that are videos the application takes (by their type, or by their extension where the system gives none). */
export function videoFilesOf(files: ArrayLike<File> | null | undefined): File[] {
  return Array.from(files ?? []).filter((file) => /^video\/(mp4|quicktime|webm|x-m4v)$/.test(file.type) || VIDEO_EXTENSION.test(file.name))
}

/** Where a dropped file is on this computer; empty when it has no path there, or the window has no bridge to ask. */
function pathOf(file: File): string {
  try {
    return window.ppd?.pathOf?.(file) ?? ''
  } catch {
    return ''
  }
}

/**
 * Adds dropped videos to the library. A video is never read into the window: the application copies it from where it is on this computer, so the file's path is
 * needed (the application's bridge gives it); a file with no path (dragged out of a browser, or the window is open in a browser) is named and left out,
 * with the button of the screen that can add it (`choose`; null where the screen shows none).
 */
export async function addVideoFiles(productId: string, files: File[], choose: string | null = 'Choose files…'): Promise<{ items: MediaItem[]; refused: string[] }> {
  const items: MediaItem[] = []
  const refused: string[] = []
  for (const file of files) {
    const path = pathOf(file)
    if (!path) {
      refused.push(noPathRefusal(file.name || 'The video', choose))
      continue
    }
    try {
      items.push(await call('media.addPath', { productId, path, origin: 'dropped' }))
    } catch (error) {
      refused.push(`${file.name || 'The video'}: ${messageOf(error)}`)
    }
  }
  return { items, refused }
}
