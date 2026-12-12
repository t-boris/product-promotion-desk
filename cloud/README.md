# Cloud copy (Neon)

The application keeps one copy of the owner's work in a Neon project so that another computer can continue it. The local SQLite file
stays the working store; the cloud holds snapshots, files and the record of which computer is active. Only one computer acts at a time.

## Pieces

| Piece | What it is | Address (test project `ppd-cloud-test`, `broad-lab-85687488`) |
|---|---|---|
| Neon Auth (Managed Better Auth) | email + password sign-in; a 7-day session cookie, a 15-minute EdDSA token from `get-session` | `https://ep-delicate-haze-bdsqrcij.neonauth.c-8.us-east-2.aws.neon.tech/neondb/auth` |
| Data API | `POST /rpc/desk_*` with the token; the functions in `schema.sql` | `https://ep-delicate-haze-bdsqrcij.apirest.c-8.us-east-2.aws.neon.tech/neondb/rest/v1` |
| Function `sync` | signs addresses for the owner's folder `u/<user id>/` of the private bucket `desk`, lists it | `https://br-cool-resonance-bd8qir9a-sync.compute.c-8.us-east-2.aws.neon.tech/` |

The application carries these three public addresses and no key. Everything in the bucket lives under `u/<user id>/`:
`snapshots/…`, `files/<sha256>`, `vault/…`.

Production project `promotion-desk-cloud` (`fancy-morning-01499805`, branch `br-old-dust-beb3pwio`, AWS Ohio, Postgres 18):
- Auth `https://ep-ancient-shape-belcsaem.neonauth.c-9.us-east-2.aws.neon.tech/neondb/auth`
- Data API `https://ep-ancient-shape-belcsaem.apirest.c-9.us-east-2.aws.neon.tech/neondb/rest/v1`
- Function `https://br-old-dust-beb3pwio-sync.compute.c-9.us-east-2.aws.neon.tech/`

## Auth over plain HTTP (no SDK)

- `POST {auth}/sign-up/email` or `/sign-in/email` with `{"email","password"[,"name"]}` and header `Origin: http://localhost`
  → `set-cookie: __Secure-neon-auth.session_token=…` (keep the whole `name=value`).
- `GET {auth}/get-session` with `Cookie: <that>` and `Origin: http://localhost` → header `set-auth-jwt: <token>` (15 minutes).
- `POST {auth}/sign-out` with the cookie.
- Send the token as `Authorization: Bearer` to the Data API and the function. A first call right after a long idle may answer
  `signed_out` once: fetch a fresh token and try again.

## Desk functions (Data API, `POST {rest}/rpc/<name>`, JSON body)

| Function | Body | Does |
|---|---|---|
| `desk_state` | `{}` | the desk or `null` |
| `desk_claim` | `computer_id, computer_name, force?` | takes the desk if free, already ours, or `force` |
| `desk_check` | `computer_id` | the holder's periodic check; returns the desk with any request |
| `desk_save` | `computer_id, base, key` | records an uploaded snapshot; `not_holder` / `stale` otherwise |
| `desk_request` | `computer_id, computer_name` | asks the holder to hand over |
| `desk_release` | `computer_id` | the holder lets go |
| `desk_vault_salt` | `salt` | sets the salt of the secrets key once, returns the stored one |

Errors come back as HTTP 400 with `{"code":"P0001","message":"not_holder"}` and the like.

## Function `sync` (`POST`, `Authorization: Bearer <token>`)

- `{"op":"sign","method":"PUT"|"GET"|"HEAD"|"DELETE","keys":["files/ab12…", …]}` (up to 200) → `{"signed":[{"method","url"}]}`; each address works for 15 minutes.
- `{"op":"list","prefix":"files/","after":null}` → `{"keys":[{"key","size"}],"next":token|null}`.

## Deploy

1. Schema: apply `schema.sql` to the branch's `neondb` (idempotent).
2. Function: `npx esbuild cloud/sync/index.ts --bundle --platform=node --target=node24 --format=esm --outfile=cloud/dist/index.mjs`,
   zip `index.mjs`, deploy as slug `sync` (runtime `nodejs24`) through the Neon API or console. The bucket is `desk`.
3. Neon Auth: email + password on; after the owner's account exists, sign-up off.
