// Shared set-up for the tests of accounts. Not imported by production code.

import { FakeConnector } from '../testing/fake-connector'

export class FakeApiConnector extends FakeConnector {
  override readonly id = 'fake-api'
  readonly api = {
    accountKind: 'Fake API account',
    keyLabel: 'API token',
    steps: [{ text: 'Create an API token.' }],
    keyLooksValid: (key: string) => key.length >= 10
  }
  strictPrefix: string | null = null

  override matches(input: string): boolean {
    if (this.strictPrefix && !input.includes(this.strictPrefix)) return false
    return super.matches(input)
  }
}
