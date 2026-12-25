// Shared set-up for the tests of what the AI suggests while a channel is filled in. Not imported by production code.

import type { PlatformInfo } from '../../shared/types'
import { FakeEngine } from '../testing/fakes'
import type { RoleSuggestInput, SuggestInput } from './ai-help'

export const platforms: PlatformInfo[] = [
  { connectorId: 'reddit', platform: 'reddit', label: 'Reddit', prepared: true, loginUrl: 'https://www.reddit.com/login' },
  { connectorId: 'universal', platform: 'universal', label: 'Other site (universal)', prepared: false, loginUrl: '' }
]

export const suggestInput: SuggestInput = {
  product: { name: 'Natal Mystic', websiteUrl: 'https://natal.example/', description: 'Natal chart calculator for astrology fans' },
  claims: [
    { section: 'offer', text: 'Calculates a natal chart from birth data' },
    { section: 'audience', text: 'Hobby astrologers' }
  ],
  platforms,
  connected: ['r/astrology']
}

export const json = (value: unknown): string => JSON.stringify(value)

export function suggestEngine(answer: string | ((n: number) => string)): FakeEngine {
  let n = 0
  return new FakeEngine().on('channels.suggest', () => (typeof answer === 'string' ? answer : answer(++n))).on('channels.suggest.repair', () => (typeof answer === 'string' ? answer : answer(++n)))
}

export const roleInput: RoleSuggestInput = {
  product: suggestInput.product,
  claims: [
    { section: 'offer', text: 'Calculates a natal chart from birth data' },
    { section: 'identity', text: 'Built by a solo developer who studies astrology' },
    { section: 'audience', text: 'Hobby astrologers' }
  ],
  platform: platforms[0],
  existingRoles: ['Astrologer: writes about charts and houses']
}
