// Entry of the "sync" Neon Function. Neon injects the Auth and storage settings of the branch; the bucket is named in the deployment's config.
import { handle } from './handler'

const env = () => ({
  jwksUrl: process.env.NEON_AUTH_JWKS_URL ?? '',
  issuer: new URL(process.env.NEON_AUTH_BASE_URL ?? 'https://invalid').origin,
  bucket: process.env.DESK_BUCKET ?? 'desk',
  endpoint: process.env.AWS_ENDPOINT_URL_S3 ?? '',
  region: process.env.AWS_REGION ?? 'us-east-2',
  accessKeyId: process.env.AWS_ACCESS_KEY_ID ?? '',
  secret: process.env.AWS_SECRET_ACCESS_KEY ?? ''
})

export default {
  async fetch(request: Request): Promise<Response> {
    try {
      return await handle({ env: env(), fetch, now: () => new Date() }, request)
    } catch {
      return new Response(JSON.stringify({ error: 'failed' }), { status: 500, headers: { 'content-type': 'application/json' } })
    }
  }
}
