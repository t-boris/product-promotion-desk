import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { Account, Channel, ChannelSuggestion, PlatformInfo, Product } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { accountAddress, accountsFor, chosenAccount, connectReason, followAccountAddress, ideasForPlatform } from './add-channel'
import { isSameAddress, typedAddress } from './model'

/** What the flow is opened with: the product, what the library holds, and the choices already made elsewhere. */
export interface AddChannelStart {
  product: Product
  /** Every account of the library: any of them can serve this product. */
  accounts: Account[]
  /** This product's channels, to say what happens when a second login joins the same community. */
  channels: Channel[]
  /** The channels of every product, to say which other products an account already serves. */
  allChannels: Channel[]
  platforms: PlatformInfo[]
  productName: (productId: string | null) => string
  /** The platform the flow starts on (an account was just made for it, or a link named it); null: the owner chooses. */
  startPlatform: string | null
  /** The address the flow starts with (a place found elsewhere); null: empty. */
  startTarget?: string | null
  /** The account to choose first (the one just made from here). */
  firstAccountId: string | null
  onConnected: (channel: Channel) => void
}

/** The address field: what it holds, whose words they are, and the idea they came from. */
function useAddressField(startTarget: string | null | undefined) {
  const [target, setTarget] = useState(startTarget ?? '')
  // Once the owner types in the field, the address is theirs: the flow no longer fills it.
  const [typed, setTyped] = useState(false)
  const [fromIdea, setFromIdea] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  /** The owner's address: typed, or taken from the page their browser is on. */
  function type(address: string): void {
    setTarget(address)
    setTyped(true)
    setFromIdea(null)
  }
  function takeIdea(idea: ChannelSuggestion): void {
    setTarget(idea.target)
    setTyped(true)
    setFromIdea(idea.target)
    inputRef.current?.focus({ preventScroll: true })
  }
  function startOver(): void {
    // An address the flow was opened with (a place found elsewhere) is the owner's subject, whatever the platform: it stays.
    setTarget((current) => (startTarget && current === startTarget ? current : ''))
    setTyped(false)
    setFromIdea(null)
  }
  return { target, setTarget, typed, fromIdea, inputRef, type, takeIdea, startOver }
}

/** The address the flow put in the field follows the account; one the owner typed or chose stays. */
function useFollowAccount(field: ReturnType<typeof useAddressField>, ownAddress: string | null): void {
  const { setTarget, typed } = field
  const prefilled = useRef<string | null>(null)
  useEffect(() => {
    const previous = prefilled.current
    prefilled.current = ownAddress
    setTarget((current) => followAccountAddress({ current, previous, own: ownAddress, typed }))
    // Only a change of the account's address moves the field; typing is read as it is at that moment.
  }, [ownAddress])
}

/** The AI's ideas for the chosen platform; null until it was asked. */
function useIdeas(productId: string, platformKey: string | null) {
  const [ideas, setIdeas] = useState<ChannelSuggestion[] | null>(null)
  const [find, finding] = useAction((platform: string) => call('channels.suggest', { productId, platform }))

  // A platform chosen again starts the address over: what was typed or suggested was for the other one.
  useEffect(() => {
    setIdeas(null)
  }, [platformKey])

  async function ask(): Promise<void> {
    if (!platformKey) return
    const result = await find(platformKey)
    if (result) setIdeas(result)
  }
  return { ideas, ask, finding }
}

/** What the chosen account already does: a channel it has in this product, the other products it serves, and another login in the same community. */
function accountUse({ product, channels, allChannels, productName }: AddChannelStart, account: Account | undefined, ownAddress: string | null, address: string) {
  if (!account) return { placeChannel: undefined, alsoServes: [], otherLoginThere: false }
  const elsewhere = allChannels.filter((c) => c.accountId === account.id && c.productId !== product.id)
  return {
    // An account that holds one place usually has one channel per product: a second one is most often the same Page under another number.
    placeChannel: ownAddress === null ? undefined : channels.find((c) => c.productId === product.id && c.accountId === account.id),
    alsoServes: [...new Set(elsewhere.map((c) => productName(c.productId)))],
    // Another login of this product is already in that community: say how discussions are shared between logins.
    otherLoginThere: channels.some((c) => c.productId === product.id && c.accountId !== account.id && isSameAddress(address, c))
  }
}

/** The state of the add-a-channel flow: the platform, the account, the address and the name chosen so far, and connecting them. */
export function useAddChannel(start: AddChannelStart) {
  const { product, accounts, channels, platforms, onConnected } = start
  const [platformKey, setPlatformKey] = useState<string | null>(start.startPlatform)
  const [accountId, setAccountId] = useState<string | null>(start.firstAccountId)
  const [name, setName] = useState('')
  const field = useAddressField(start.startTarget)
  const { target } = field
  const { ideas, ask, finding } = useIdeas(product.id, platformKey)
  const [connect, connecting] = useAction((args: { productId: string; accountId: string; target: string; name?: string | null }) => call('channels.connect', args))

  const info = platforms.find((p) => p.platform === platformKey)
  const choices = accountsFor(platformKey, accounts, product.id, channels)
  const address = typedAddress(info, target)
  // Until the owner picks one, the account is the one the address belongs to: the brand's Instagram is not connected with the founder's login.
  const account = chosenAccount(choices, accountId, address)
  // An account that works through the platform's API holds one place (a Page, a profile): the field starts at its address, so the channel is that place.
  const ownAddress = accountAddress(account)
  useFollowAccount(field, ownAddress)
  const reason = connectReason({ platformLabel: info?.label ?? null, hasAccount: account !== undefined, target })

  function pick(key: string): void {
    if (key === platformKey) return
    setPlatformKey(key)
    field.startOver()
  }
  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault()
    if (reason !== null || !account) return
    const channel = await connect({ productId: product.id, accountId: account.id, target: target.trim(), ...(name.trim() ? { name: name.trim() } : {}) })
    if (channel) onConnected(channel)
  }

  const use = accountUse(start, account, ownAddress, address)
  const ideasHere = ideasForPlatform(ideas ?? [], info, platforms)
  return { platformKey, pick, info, choices, account, setAccountId, address, ownAddress, field, name, setName, ...use, asked: ideas !== null, ideasHere, ask, finding, reason, connecting, submit }
}

export type AddChannelFlow = ReturnType<typeof useAddChannel>
