import type { KV } from './roomApi.ts'

/**
 * The parts of a Netlify Blobs store the mailbox uses (see `getStore` in
 * netlify/functions/room.mts). Described here rather than imported, so the
 * tests can hand in a stand-in.
 */
export interface BlobStore {
  get(key: string, options: { type: 'text' }): Promise<string | null>
  getWithMetadata(key: string, options: { type: 'text' }): Promise<{ data: string; etag?: string } | null>
  set(key: string, value: string, options?: { onlyIfMatch?: string; onlyIfNew?: boolean }): Promise<{ modified: boolean }>
  delete(key: string): Promise<void>
  list(options: { prefix: string }): Promise<{ blobs: { key: string }[] }>
}

/** How many times `update` reads again after another write got in first. */
const UPDATE_TRIES = 8

/** The mailbox's storage (`KV`) on top of a Netlify Blobs store. */
export function blobsKV(store: BlobStore): KV {
  return {
    get: (key) => store.get(key, { type: 'text' }),
    set: async (key, value) => {
      await store.set(key, value)
    },
    delete: (key) => store.delete(key),
    list: async (prefix) => (await store.list({ prefix })).blobs.map((blob) => blob.key),
    // A write that only lands if the value is still the one just read (its "ETag", a
    // fingerprint of the stored version, still matches), or, for a new key, if nobody
    // created it first. Otherwise it reads again and retries.
    update: async (key, change) => {
      for (let attempt = 0; attempt < UPDATE_TRIES; attempt++) {
        const current = await store.getWithMetadata(key, { type: 'text' })
        const next = change(current?.data ?? null)
        if (next === null) return null
        // Without a fingerprint the write can't be made safely: count it as a no.
        if (current && !current.etag) return null
        const result = current ? await store.set(key, next, { onlyIfMatch: current.etag }) : await store.set(key, next, { onlyIfNew: true })
        if (result.modified) return next
      }
      return null
    },
  }
}
