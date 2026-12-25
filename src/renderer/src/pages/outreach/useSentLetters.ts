import { useState } from 'react'
import type { Company, ImportChoice, SentCandidate } from '../../../../shared/outreach'
import { call, useAction } from '../../hooks'
import { useDesk } from './parts'

/** A letter that was found, with what the owner chose for it. */
export type FoundLetter = SentCandidate & { picked: boolean; company: string; name: string; group: 'first' | 'reserve'; offer: string }
export type ChangeLetter = (key: string, patch: Partial<FoundLetter>) => void

/** Where to look in the sent mail, as it is typed. */
export interface SentSearch {
  from: string
  to: string
  domains: string
  words: string
}

const nameFrom = (to: string): string => { const part = to.slice(to.indexOf('@') + 1).split('.')[0] ?? ''; return part.charAt(0).toUpperCase() + part.slice(1) }
const today = (): string => new Date().toISOString().slice(0, 10)

/** The domains of the companies and the addresses the letters go to. */
function knownRecipients(companies: Company[]): string[] {
  return [...new Set(companies.flatMap((c) => [c.domain, ...c.contacts.filter((p) => p.id === c.contactId).map((p) => p.email)]).filter(Boolean))]
}

function foundLetter(f: SentCandidate): FoundLetter {
  return {
    ...f,
    // A letter whose recipient differs from the card waits for the owner's own choice.
    picked: f.state === 'match' || f.state === 'new',
    company: f.state === 'match' ? f.companyId ?? '' : '',
    name: nameFrom(f.to),
    group: 'first',
    offer: f.offerVersion === null ? '' : String(f.offerVersion)
  }
}

function choiceOf(r: FoundLetter): ImportChoice {
  return { key: r.key, companyId: r.company || null, companyName: r.company ? '' : r.name, group: r.group, offerVersion: r.offer ? Number(r.offer) : null }
}

/** The letters that will be linked: the ones chosen, without those linked already. */
export const pickedLetters = (rows: FoundLetter[] | null): FoundLetter[] => (rows ?? []).filter((r) => r.picked && r.state !== 'linked')

/** The search in the sent mail, the letters it found and the linking of the chosen ones to the campaign. */
export function useSentLetters() {
  const { view, campaign } = useDesk()
  const [search, setSearch] = useState<SentSearch>(() => ({ from: today(), to: today(), domains: knownRecipients(view.companies).join(', '), words: '' }))
  const [rows, setRows] = useState<FoundLetter[] | null>(null)
  const [linked, setLinked] = useState<number | null>(null)
  const [find, finding] = useAction(async () => {
    const found = await call('outreach.sent.find', { ...campaign, input: { ...search, domains: search.domains.split(/[\s,;]+/).filter(Boolean) } })
    setLinked(null)
    setRows(found.map(foundLetter))
  })
  const [link, linking] = useAction(async () => {
    const done = await call('outreach.sent.link', { ...campaign, choices: pickedLetters(rows).map(choiceOf) })
    setRows(null)
    setLinked(done.linked)
  })
  const changeSearch = (patch: Partial<SentSearch>): void => setSearch((now) => ({ ...now, ...patch }))
  const changeLetter: ChangeLetter = (key, patch) => setRows((now) => now?.map((r) => (r.key === key ? { ...r, ...patch } : r)) ?? null)
  return { search, changeSearch, rows, changeLetter, linked, find, finding, link, linking }
}
