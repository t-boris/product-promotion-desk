import { useRef, useState, type FormEvent } from 'react'
import type { Product } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { applySiteProposal, proposalFits, siteProposalNote, type ProductForm } from './site-proposal'

/** The fields as they are saved: without the spaces around them. */
const trimmed = (form: ProductForm): ProductForm => ({ name: form.name.trim(), websiteUrl: form.websiteUrl.trim(), description: form.description.trim() })

/** What the product is created from; a field left empty is not sent. */
const productArgs = ({ name, websiteUrl, description }: ProductForm): Parameters<typeof call<'products.create'>>[1] => ({ name, websiteUrl: websiteUrl || undefined, description: description || undefined })

/** What is typed for a new product, the AI's help that fills it from the website, and the create itself. */
export function useNewProduct(onCreated: (product: Product) => void) {
  const [form, setForm] = useState<ProductForm>({ name: '', websiteUrl: '', description: '' })
  const [siteNote, setSiteNote] = useState<string | null>(null)
  // The form as it is when the answer arrives, not as it was when the question was asked: the owner may type while the AI reads the site.
  const latest = useRef(form)
  latest.current = form
  const [create, creating] = useAction((args: Parameters<typeof call<'products.create'>>[1]) => call('products.create', args))
  const [fillFromSite, filling] = useAction(async () => {
    setSiteNote(null)
    const asked = form.websiteUrl
    const proposal = await call('products.draftFromSite', { url: asked })
    if (!proposal) {
      setSiteNote('The site says nothing usable about a product. Type the name and a description yourself.')
      return
    }
    if (!proposalFits(asked, latest.current.websiteUrl)) {
      setSiteNote('You changed the address while the AI was reading the site, so its proposal was not used. Press "Fill from the website" again.')
      return
    }
    const applied = applySiteProposal(latest.current, proposal)
    setForm(applied.form)
    setSiteNote(siteProposalNote(applied))
  })

  const typed = trimmed(form)
  const missingSource = typed.websiteUrl === '' && typed.description === ''
  const canSubmit = typed.name !== '' && !missingSource && !creating.busy

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault()
    if (!canSubmit) return
    const product = await create(productArgs(typed))
    if (product) onCreated(product)
  }

  const change = (patch: Partial<ProductForm>): void => setForm((current) => ({ ...current, ...patch }))
  return { form, change, siteNote, fillFromSite, filling, creating, submit, canSubmit, needsSource: typed.name !== '' && missingSource }
}

export type NewProductState = ReturnType<typeof useNewProduct>
