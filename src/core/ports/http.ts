// The network: a request and its answer, the files a request carries, and files that stand on a public address for a send.

/** A file of a multipart form, read from the disk by its path as it is sent. */
export interface HttpFile {
  path: string
  name: string
  mime: string
  /** Only these bytes of the file, from `start` up to and not including `end`: one segment of an upload a platform takes in parts. */
  part?: { start: number; end: number }
}

export interface HttpRequest {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE'
  url: string
  headers?: Record<string, string>
  /** A JSON body; or `form`, a multipart form whose values are words or files; or `urlencoded`, a form of words the way a token address takes it; or `file`, one file as the whole body (a PUT to a store). At most one of the four. */
  json?: unknown
  urlencoded?: Record<string, string>
  form?: Record<string, string | HttpFile>
  file?: HttpFile
  timeoutMs?: number
}

export interface HttpResponse {
  status: number
  /** Header names in lower case. */
  headers: Record<string, string>
  text: string
}

/** One request, one answer. It throws only when there was no answer at all (`HttpNoAnswerError`); an error status is an answer. */
export interface HttpPort {
  request(request: HttpRequest): Promise<HttpResponse>
}

/** A file standing on a public address for the minutes of a send. `remove` deletes it; it is called when the send ends, whatever its end. */
export interface PublicFile {
  url: string
  remove(): Promise<void>
}

export interface PublicFiles {
  /**
   * Puts a file, read from its path, and gives the address a platform can read it from for an hour. It throws with the store's words when the
   * store refuses. `jpegUnder`: for a platform that takes a picture only as JPEG, a picture of another kind is put as a JPEG copy no larger
   * than this many bytes (the original is never changed); it throws in words when no such copy can be made.
   */
  put(file: HttpFile, options?: { jpegUnder?: number }): Promise<PublicFile>
}
