// Curated step-by-step setup guides for "A place for files" (DEC-081):
// Vercel Blob (easiest, 1 token), Cloudflare R2, Amazon S3 (AWS), and Backblaze B2 / other S3-compatible stores.
// Pure data + helpers shared between renderer (UI guides) and core (strict URL allowlist for opening setup pages).

import type { FilePlaceKind, GuideStep } from './types'

export type FilePlaceGuideId = 'vercel_blob' | 'cloudflare_r2' | 'aws_s3' | 'backblaze_b2'

export interface FilePlaceGuide {
  id: FilePlaceGuideId
  label: string
  badge: string
  mode: FilePlaceKind
  summary: string
  steps: readonly GuideStep[]
  /** When true, show the copyable minimal AWS IAM JSON policy snippet. */
  showAwsPolicy?: boolean
}

export const NEON_STORAGE_NOTE =
  'Note about Neon: Neon is Serverless PostgreSQL (a relational database), not an HTTP image/video host. Instagram and Threads require a direct public HTTPS media URL — use Vercel Blob (1 token, easiest), Cloudflare R2 (10 GB/month free), or Amazon S3 instead.'

export const FILE_PLACE_GUIDES: readonly FilePlaceGuide[] = [
  {
    id: 'vercel_blob',
    label: 'Vercel Blob',
    badge: 'Easiest · 1 token · Free Hobby tier',
    mode: 'vercel_blob',
    summary:
      'Works directly with one BLOB_READ_WRITE_TOKEN from Vercel (no IAM policies, endpoints, or regions). Free Hobby tier includes 1 GB storage, 10 GB transfer, and 10,000 uploads/month — plenty because files are deleted right after each post.',
    steps: [
      {
        text: 'Open your Vercel Dashboard → Storage, click “Create Database”, and choose “Blob”.',
        url: 'https://vercel.com/dashboard/stores',
        link: 'Open Vercel Storage'
      },
      {
        text: 'Give the store a name (for example “ppd-media”) and choose “Public” access. Public access is required so Instagram and Threads can fetch the image/video; each file gets an unguessable random URL suffix and is deleted immediately after publishing.'
      },
      {
        text: 'Open the new Blob store, go to “.env.local” (or “Quickstart” / “Tokens”), and copy the BLOB_READ_WRITE_TOKEN value (it starts with vercel_blob_rw_...).'
      },
      {
        text: 'Switch the mode below to “Vercel Blob (1 token)”, paste the token, press “Save the place”, then press “Check the place” to verify upload, public read, and automatic delete.'
      }
    ]
  },
  {
    id: 'cloudflare_r2',
    label: 'Cloudflare R2',
    badge: 'S3 API · 10 GB/mo free · Zero egress',
    mode: 's3',
    summary:
      'S3-compatible object storage with a generous free tier (10 GB/month, no bandwidth fees). The bucket stays completely private — the app signs 1-hour temporary URLs and deletes each file afterwards.',
    steps: [
      {
        text: 'Open Cloudflare R2 Object Storage and click “Create bucket” (for example “ppd-media”). Leave public access disabled so the bucket stays private.',
        url: 'https://dash.cloudflare.com/?to=/:account/r2/overview',
        link: 'Open Cloudflare R2'
      },
      {
        text: 'On the R2 overview page, click “Manage R2 API Tokens” → “Create API Token”. Choose “Object Read & Write” permission and restrict it to that bucket only.'
      },
      {
        text: 'Copy three values from the confirmation screen: “Access Key ID”, “Secret Access Key”, and the “S3 API” jurisdiction endpoint (https://<account-id>.r2.cloudflarestorage.com — without the bucket name at the end).'
      },
      {
        text: 'Switch to “S3 bucket”, paste the endpoint, set Region to “auto”, enter the bucket name and keys, press “Save the place”, then “Check the place”.'
      }
    ]
  },
  {
    id: 'aws_s3',
    label: 'Amazon S3 (AWS)',
    badge: 'S3 API · Private bucket',
    mode: 's3',
    summary:
      'Standard AWS S3 private bucket with a dedicated least-privilege IAM user. The bucket stays private (“Block all public access” stays ON); Instagram and Threads read each file via a 1-hour presigned URL.',
    showAwsPolicy: true,
    steps: [
      {
        text: 'Open the AWS S3 Console, click “Create bucket”, pick a name (for example “my-ppd-media”) and AWS Region (for example “us-east-1” or “eu-central-1”), and keep “Block all public access” turned ON.',
        url: 'https://s3.console.aws.amazon.com/s3/buckets',
        link: 'Open AWS S3'
      },
      {
        text: 'Open AWS IAM → Users, click “Create user” (for example “ppd-media-uploader”, no AWS Management Console access needed), and create the user.',
        url: 'https://us-east-1.console.aws.amazon.com/iam/home#/users',
        link: 'Open AWS IAM Users'
      },
      {
        text: 'Open the new user → Permissions → “Add permissions” → “Create inline policy” → switch to JSON, paste the minimal policy below (put/get/delete on that bucket only), and save.'
      },
      {
        text: 'On the same user, open “Security credentials” → “Create access key” → choose “Application running outside AWS” (or “Third-party service”), and copy both the Access key ID and Secret access key.'
      },
      {
        text: 'Switch to “S3 bucket” below. Set Address of the store to https://s3.<your-region>.amazonaws.com (for example https://s3.us-east-1.amazonaws.com), enter your Region, Bucket name, and keys, press “Save the place”, then “Check the place”.'
      }
    ]
  },
  {
    id: 'backblaze_b2',
    label: 'Backblaze B2 / Other S3',
    badge: 'S3 API · 10 GB free',
    mode: 's3',
    summary:
      'Any S3-compatible store works (Backblaze B2, DigitalOcean Spaces, Scaleway, Supabase Storage S3, MinIO).',
    steps: [
      {
        text: 'In Backblaze B2, create a Private bucket and note its S3 Endpoint (for example https://s3.us-west-004.backblazeb2.com) and Region (the middle segment, e.g. us-west-004).',
        url: 'https://secure.backblaze.com/b2_buckets.htm',
        link: 'Open Backblaze B2'
      },
      {
        text: 'Go to App Keys → “Add a New Application Key”, restrict it to that bucket with Read and Write access, and copy keyID (Access key id) and applicationKey (Secret access key).'
      },
      {
        text: 'Switch to “S3 bucket” below, fill in Endpoint, Region, Bucket, and keys, press “Save the place”, then “Check the place”.'
      }
    ]
  }
]

/** Exact allowlist of provider setup URLs that `filePlace.openGuide` may open. */
export const ALLOWED_FILE_PLACE_GUIDE_URLS: ReadonlySet<string> = new Set(
  FILE_PLACE_GUIDES.flatMap((g) => g.steps.flatMap((s) => (s.url ? [s.url] : [])))
)

/** Minimal least-privilege AWS IAM inline policy for uploading, presigning GET, and deleting temporary post media. */
export function awsS3PolicyJson(bucketName?: string): string {
  const clean = bucketName?.trim()
  const bucket = clean && /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(clean) ? clean : 'YOUR-BUCKET-NAME'
  return JSON.stringify(
    {
      Version: '2012-10-17',
      Statement: [
        {
          Sid: 'ProductPromotionDeskTemporaryMedia',
          Effect: 'Allow',
          Action: ['s3:PutObject', 's3:GetObject', 's3:DeleteObject'],
          Resource: `arn:aws:s3:::${bucket}/ppd/*`
        }
      ]
    },
    null,
    2
  )
}
