import type { ReactNode } from 'react'
import { buildDataDeletionHtml, buildPrivacyPolicyHtml } from '../../../../shared/legal-pages'
import type { PublishedLegalPages } from '../../../../shared/types'
import { Badge, Button, ConfirmAction, ErrorNote, Field, Hint, More, formatTime } from '../../ui'
import { CopyButton } from '../channels/CopyButton'
import { PANEL } from './panel'
import type { LegalForm, LegalPagesControl } from './useLegalPages'

/** The address of one published page, to copy or to look at. */
function PublishedPage({ title, url, name, busy, onOpen }: { title: ReactNode; url: string; /** The page's part of the test ids. */ name: 'privacy' | 'deletion'; busy: boolean; onOpen: (url: string) => void }) {
  return (
    <div className="stack" style={{ gap: 'var(--space-1)' }}>
      <span className="small">{title}</span>
      <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--space-1)', alignItems: 'center' }}>
        <code style={{ flex: '1 1 280px', wordBreak: 'break-all', fontSize: 'var(--fs-small)' }} data-testid={`file-place-${name}-url`}>
          {url}
        </code>
        <CopyButton text={url} label="Copy URL" testId={`file-place-${name}-copy`} />
        <Button variant="secondary" onClick={() => onOpen(url)} disabled={busy} data-testid={`file-place-${name}-open`}>
          Open
        </Button>
      </div>
    </div>
  )
}

function PublishedPagesPanel({ saved, busy, onOpen }: { saved: PublishedLegalPages; busy: boolean; onOpen: (url: string) => void }) {
  const privacyTitle = (
    <>
      <strong>Privacy Policy URL</strong> <span className="muted">(published {formatTime(saved.publishedAt)})</span>
    </>
  )
  return (
    <div className="stack" style={PANEL} data-testid="file-place-legal-urls">
      <PublishedPage title={privacyTitle} url={saved.privacyPolicyUrl} name="privacy" busy={busy} onOpen={onOpen} />
      <PublishedPage title={<strong>User Data Deletion URL</strong>} url={saved.dataDeletionUrl} name="deletion" busy={busy} onOpen={onOpen} />
    </div>
  )
}

function LegalFields({ form, change, busy }: { form: LegalForm; change: LegalPagesControl['change']; busy: boolean }) {
  return (
    <>
      <div className="form-row">
        <Field label="App / publisher name">
          <input
            className="input"
            value={form.appName}
            onChange={(e) => change({ appName: e.target.value })}
            placeholder="Product Promotion Desk"
            disabled={busy}
            data-testid="file-place-legal-app"
          />
        </Field>
        <Field label="Contact e-mail" hint="Shown in the policy for privacy and data-deletion requests.">
          <input
            className="input"
            type="email"
            value={form.email}
            onChange={(e) => change({ email: e.target.value })}
            placeholder="you@gmail.com"
            disabled={busy}
            data-testid="file-place-legal-email"
          />
        </Field>
      </div>
      <Field label="Website (optional)" hint="Optional site URL listed at the bottom of the policy.">
        <input
          className="input"
          value={form.website}
          onChange={(e) => change({ website: e.target.value })}
          placeholder="https://yourdomain.com/"
          disabled={busy}
          data-testid="file-place-legal-website"
        />
      </Field>
    </>
  )
}

function LegalButtons({ legal, vercelReady, busy }: { legal: LegalPagesControl; vercelReady: boolean; busy: boolean }) {
  const { saved, form, publishing } = legal
  const filled = form.appName.trim().length >= 2 && form.email.includes('@')
  const publishLabel = saved ? 'Update published pages' : 'Publish to Vercel Blob'
  return (
    <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--space-2)', alignItems: 'center' }}>
      <Button
        variant="secondary"
        onClick={() => void legal.publish()}
        disabled={busy || !vercelReady || !filled}
        data-testid="file-place-legal-publish"
      >
        {publishing.busy ? 'Publishing…' : publishLabel}
      </Button>
      {saved && (
        <ConfirmAction
          label="Remove published pages"
          question="Deletes privacy-policy.txt and data-deletion.txt from your Vercel Blob store. Update Meta/LinkedIn settings if they still link there."
          confirmLabel="Remove pages"
          onConfirm={() => void legal.remove()}
          testId="file-place-legal-remove"
          confirmTestId="file-place-legal-remove-confirm"
        />
      )}
      {!vercelReady && (
        <Hint data-testid="file-place-legal-need-vercel">
          Connect a Public Vercel Blob store above to publish directly (or copy the standalone HTML below for your own site).
        </Hint>
      )}
    </div>
  )
}

/** The same pages as files, for a site of the owner's own. */
function StandaloneHtml({ form }: { form: LegalForm }) {
  const input = {
    appName: form.appName.trim() || 'Product Promotion Desk',
    contactEmail: form.email.trim() || 'owner@example.com',
    ...(form.website.trim() !== '' ? { websiteUrl: form.website.trim() } : {}),
    updatedDate: new Date().toISOString().slice(0, 10)
  }
  return (
    <More label="Need HTML pages for your own website instead?">
      <div className="stack" style={{ gap: 'var(--space-2)' }} data-testid="file-place-legal-html">
        <Hint>
          If you prefer hosting a styled HTML page on your own domain (for example <code>/privacy.html</code> on Vercel or your product site), copy the generated standalone HTML files below:
        </Hint>
        <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--space-2)' }}>
          <CopyButton text={buildPrivacyPolicyHtml(input)} label="Copy privacy-policy.html" testId="file-place-privacy-html-copy" />
          <CopyButton text={buildDataDeletionHtml(input)} label="Copy data-deletion.html" testId="file-place-deletion-html-copy" />
        </div>
      </div>
    </More>
  )
}

/** Privacy Policy & Data Deletion URLs, asked for when a developer app is made on Meta or LinkedIn: published to the owner's Vercel Blob store. */
export function LegalPages({ legal, vercelReady, busy, onOpen }: { legal: LegalPagesControl; vercelReady: boolean; busy: boolean; onOpen: (url: string) => void }) {
  const { saved } = legal
  return (
    <div
      className="stack"
      style={{
        gap: 'var(--space-2)',
        marginTop: 'var(--space-3)',
        paddingTop: 'var(--space-3)',
        borderTop: '1px solid var(--line)'
      }}
      data-testid="file-place-legal"
    >
      <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--space-2)', alignItems: 'center' }}>
        <strong>Privacy Policy &amp; Data Deletion URLs</strong>
        <Badge tone={saved ? 'good' : 'neutral'}>{saved ? 'Published' : 'For Meta / LinkedIn apps'}</Badge>
      </div>
      <Hint>
        Facebook, Instagram, Threads, and LinkedIn ask for a public <strong>Privacy Policy URL</strong> (and Meta also asks for a <strong>User Data Deletion URL</strong>) when creating or taking live a developer app. Publish both directly to your Public Vercel Blob store as plain-text pages (Vercel Blob serves <code>.txt</code> inline with HTTP 200 OK, whereas <code>.html</code> on Vercel Blob forces a file download).
      </Hint>

      {saved && <PublishedPagesPanel saved={saved} busy={busy} onOpen={onOpen} />}

      <LegalFields form={legal.form} change={legal.change} busy={busy} />

      <LegalButtons legal={legal} vercelReady={vercelReady} busy={busy} />

      <StandaloneHtml form={legal.form} />

      {legal.note && (
        <div className="note good" data-testid="file-place-legal-note">
          {legal.note}
        </div>
      )}
      <ErrorNote error={legal.error} />
    </div>
  )
}
