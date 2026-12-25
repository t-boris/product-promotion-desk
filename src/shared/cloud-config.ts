// The three public addresses of the cloud copy (cloud/README.md): Neon Auth, the Data API with the desk functions, and the `sync` function
// that signs addresses in the owner's folder. The application carries no key, only these addresses.
//
// These are the production project's (`promotion-desk-cloud`). A live check points the application at another project (the test project
// `ppd-cloud-test`, addresses in cloud/README.md) with the environment variable PPD_CLOUD_CONFIG: the path of a JSON file {auth, rest, sync}.

export interface CloudConfig {
  /** Neon Auth (Managed Better Auth): sign-up, sign-in, get-session, sign-out. */
  auth: string
  /** The Data API: POST {rest}/rpc/desk_* with the session's token. */
  rest: string
  /** The function that signs addresses of the owner's folder and lists it. */
  sync: string
}

export const CLOUD_CONFIG: CloudConfig = {
  auth: 'https://ep-ancient-shape-belcsaem.neonauth.c-9.us-east-2.aws.neon.tech/neondb/auth',
  rest: 'https://ep-ancient-shape-belcsaem.apirest.c-9.us-east-2.aws.neon.tech/neondb/rest/v1',
  sync: 'https://br-old-dust-beb3pwio-sync.compute.c-9.us-east-2.aws.neon.tech/'
}

/** The environment variable naming a JSON file of other addresses (a live check against a test project). */
export const CLOUD_CONFIG_ENV = 'PPD_CLOUD_CONFIG'

/** The object a JSON text holds, or null when it is not JSON or holds something else. */
function jsonObject(text: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(text)
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/** An address the application may talk to, without the slashes at its end; null when it is not one. */
function allowedAddress(value: unknown): string | null {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1'
    return url.protocol === 'https:' || (url.protocol === 'http:' && local) ? value.replace(/\/+$/, '') : null
  } catch {
    return null
  }
}

/** A config read from a file: the three addresses, each an https address (http only for this computer's own test servers). */
export function parseCloudConfig(text: string): CloudConfig | null {
  const read = jsonObject(text)
  if (!read) return null
  const auth = allowedAddress(read.auth)
  const rest = allowedAddress(read.rest)
  const sync = allowedAddress(read.sync)
  return auth && rest && sync ? { auth, rest, sync } : null
}
