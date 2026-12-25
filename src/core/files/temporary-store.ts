// The two kinds of a place for files, seen the same way: a file is put under a key, and what comes back is its address with the way to delete it.

import type { S3Store } from '../net/s3'
import type { VercelBlobStore } from '../net/vercel-blob'
import type { HttpFile, PublicFile } from '../ports'

export interface TemporaryStore {
  put(key: string, file: HttpFile, expiresSeconds: number): Promise<PublicFile>
}

/** A Vercel Blob store gives a file its address itself, and deletes it by that address. */
export const temporaryBlobs = (store: VercelBlobStore): TemporaryStore => ({
  put: async (key, file) => {
    const { url } = await store.put(key, file)
    return { url, remove: () => store.remove(url) }
  }
})

/** A file of a bucket is reached by an address signed for a time, and is deleted by its key. */
export const temporaryObjects = (store: S3Store): TemporaryStore => ({
  put: async (key, file, expiresSeconds) => {
    await store.put(key, file)
    return { url: store.addressOf(key, expiresSeconds), remove: () => store.remove(key) }
  }
})
