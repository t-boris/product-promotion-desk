// The platform catalog (DEC-009, DEC-013): what the application can connect. Prepared platforms come from the registered connectors;
// named platforms such as Instagram are presets served by the universal connector; "Other website" is the universal connector itself.

import type { AccountAccess, PlatformInfo } from '../../shared/types'
import { UNIVERSAL_CONNECTOR_ID } from '../connector-registry'
import type { ApiAccess, Connector, ConnectorRegistry } from '../ports'
import { PLATFORM_PRESETS, presetFor, type PlatformPreset } from './presets'

const capitalize = (text: string): string => (text ? text[0].toUpperCase() + text.slice(1) : text)

/** What a prepared connector says about its channels (DEC-028): where they are found, a typical address, what to give. */
function guideFields(connector: Connector): Pick<PlatformInfo, 'browseUrl' | 'example' | 'hint'> | Record<string, never> {
  const guide = connector.channelGuide?.()
  return guide ? { browseUrl: guide.browseUrl, example: guide.example, hint: guide.hint } : {}
}

export function platformInfo(connector: Connector): PlatformInfo {
  return {
    connectorId: connector.id,
    platform: connector.platform,
    label: connector.label?.trim() || capitalize(connector.platform),
    prepared: connector.id !== UNIVERSAL_CONNECTOR_ID,
    loginUrl: connector.loginUrl(),
    ...(connector.signupUrl ? { signupUrl: connector.signupUrl() } : {}),
    ...(connector.membership ? { canJoin: true } : {}),
    ...guideFields(connector)
  }
}

/** A named platform as the catalog shows it; `connectorId` is the universal connector that serves it. */
function presetInfo(preset: PlatformPreset, connectorId: string): PlatformInfo {
  return {
    connectorId,
    platform: preset.platform,
    label: preset.label,
    prepared: false,
    loginUrl: preset.loginUrl,
    browseUrl: preset.browseUrl,
    ...(preset.signupUrl ? { signupUrl: preset.signupUrl } : {}),
    ...(preset.signupNote ? { signupNote: preset.signupNote } : {}),
    ...(preset.signsInWith ? { signsInWith: preset.signsInWith } : {}),
    hint: preset.hint,
    example: preset.example,
    handleUrl: preset.handleUrl,
    accepts: preset.accepts,
    note: preset.note,
    ...(preset.kinds ? { kinds: preset.kinds } : {}),
    ...(preset.guides ? { guides: preset.guides } : {})
  }
}

/** What a platform's own API asks of the owner: what the key is called, how to get it, and what an account that works through it does. */
function apiInfo(connector: Connector, api: ApiAccess): NonNullable<PlatformInfo['api']> {
  // The address such an account takes may be another than the one its browser account takes (Pinterest: a board, not the profile).
  const guide = connector.channelGuide?.()
  return {
    accountKind: api.accountKind,
    keyLabel: api.keyLabel,
    ...(api.keyName ? { keyName: api.keyName } : {}),
    steps: api.steps,
    ...(api.onceSecret ? { onceSecret: api.onceSecret } : {}),
    ...(connector.renewKey ? { renews: true as const } : {}),
    ...(api.work ? { work: api.work } : {}),
    ...(api.keyDays ? { keyDays: api.keyDays } : {}),
    ...(api.keyId ? { keyId: api.keyId } : {}),
    ...(guide ? { channel: { example: guide.example, hint: guide.hint } } : {}),
    ...(api.signIn ? { signIn: api.signIn } : {})
  }
}

const byLabel = (a: PlatformInfo, b: PlatformInfo): number => a.label.localeCompare(b.label)

/** Prepared platforms first (alphabetical), then the named platforms (alphabetical), then the universal connector for any other website. */
export function listPlatforms(connectors: ConnectorRegistry): PlatformInfo[] {
  const all = connectors.list()
  const universal = all.find((c) => c.id === UNIVERSAL_CONNECTOR_ID)
  const prepared = all.filter((c) => c.id !== UNIVERSAL_CONNECTOR_ID && !c.api).map(platformInfo)
  // A named platform exists only while the universal connector that serves it does, and never twice: a prepared connector wins.
  const named = universal
    ? PLATFORM_PRESETS.filter((p) => !prepared.some((info) => info.platform === p.platform)).map((p) => presetInfo(p, universal.id))
    : []
  // A platform that can also be worked through its own API says so (DEC-055): what the key is called and how the owner gets it.
  const withApi = (info: PlatformInfo): PlatformInfo => {
    const connector = all.find((c) => c.api !== undefined && c.platform === info.platform)
    return connector?.api ? { ...info, api: apiInfo(connector, connector.api) } : info
  }
  return [...prepared.sort(byLabel), ...named.sort(byLabel), ...(universal ? [platformInfo(universal)] : [])].map(withApi)
}

/** The connector that serves a platform key: its own prepared connector, or the universal one for a named platform. */
export function connectorForPlatform(connectors: ConnectorRegistry, platform: string, access: AccountAccess = 'browser'): Connector | undefined {
  const all = connectors.list()
  if (access === 'api') return all.find((c) => c.api !== undefined && c.platform === platform)
  const own = all.find((c) => c.platform === platform && !c.api)
  if (own) return own
  return presetFor(platform) ? all.find((c) => c.id === UNIVERSAL_CONNECTOR_ID) : undefined
}
