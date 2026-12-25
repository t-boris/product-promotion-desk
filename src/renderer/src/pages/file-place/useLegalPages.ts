import { useEffect, useState } from 'react'
import type { PublishedLegalPages } from '../../../../shared/types'
import { call, useAction, useQuery } from '../../hooks'

export interface LegalForm {
  appName: string
  email: string
  website: string
}

const legalStamp = (saved: PublishedLegalPages | null): string => (saved ? `${saved.appName}|${saved.contactEmail}|${saved.websiteUrl}|${saved.publishedAt}` : 'none')

/** The words the form opens with: those of the published pages, else the application's own name. */
const openingForm = (saved: PublishedLegalPages | null): LegalForm => ({ appName: saved?.appName || 'Product Promotion Desk', email: saved?.contactEmail || '', website: saved?.websiteUrl || '' })

export type LegalPagesControl = ReturnType<typeof useLegalPages>

/** Privacy Policy & Data Deletion URLs (Meta / LinkedIn developer app setup): what is published, the words of the pages, and publishing and removing them. */
export function useLegalPages(saved: PublishedLegalPages | null) {
  const mailboxes = useQuery('mailboxes.list', undefined, ['accounts'])
  const [form, setForm] = useState<LegalForm>(() => openingForm(saved))
  const [note, setNote] = useState<string | null>(null)
  const change = (part: Partial<LegalForm>): void => setForm((previous) => ({ ...previous, ...part }))

  useEffect(() => {
    if (saved) change({ appName: saved.appName, email: saved.contactEmail, website: saved.websiteUrl })
  }, [legalStamp(saved)])

  // The owner's own mailbox is offered as the contact until the pages are published or an address is typed.
  const defaultMailbox = mailboxes.data?.[0]?.address ?? ''
  useEffect(() => {
    if (!saved && form.email === '' && defaultMailbox !== '') change({ email: defaultMailbox })
  }, [defaultMailbox, saved])

  const [publish, publishing] = useAction(async () => {
    await call('filePlace.publishLegal', {
      appName: form.appName,
      contactEmail: form.email,
      ...(form.website.trim() !== '' ? { websiteUrl: form.website.trim() } : {})
    })
    setNote('Published and verified HTTP 200 OK. Paste these URLs into Meta / LinkedIn App Settings.')
  })
  const [remove, removing] = useAction(async () => {
    await call('filePlace.removeLegal', undefined)
    setNote('Published legal pages were deleted from Vercel Blob.')
  })

  return { saved, form, change, note, publish, publishing, remove, busy: publishing.busy || removing.busy, error: publishing.error ?? removing.error }
}
