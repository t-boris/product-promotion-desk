import { join } from 'node:path'
import { app, clipboard } from 'electron'
import { createEngines } from '../ai'
import { runProcess } from '../ai/process'
import { ChromeBrowserService } from '../browser/chrome-browser-service'
import { findChrome } from '../browser/chrome-launcher'
import { ElectronBrowserService } from '../browser/electron-browser-service'
import { RoutingBrowserService } from '../browser/routing-browser-service'
import { createConnectors } from '../connectors'
import type { CloudSetup } from '../core/cloud/setup'
import { createCore, type Core } from '../core/core'
import { MEDIA_FOLDER } from '../core/media/store'
import type { TicketVerifier } from '../core/ports'
import type { UiLanguage } from '../shared/language'
import { ElectronImageShrinker, fitPictureForAi } from './image-shrinker'
import { ImapMailClient } from './mail-client'
import type { McpGateway } from './mcp-gateway'
import { ElectronMediaTools } from './media-tools'
import { GmailOutreachMail } from './outreach-mail'
import { drawSubtitle } from './reel-subtitles'
import { shippedProgram } from './shipped-program'
import { NetSiteProbe } from './site-probe'
import { WindowSoundDecoder } from './sound-decoder'
import { TimedClipboard, type FileVault } from './vault'

/** The built-in browser and the language of its toolbar. The core makes the browser before it can say the language, so both are filled in as they appear. */
export interface BuiltInBrowser {
  readLanguage: () => UiLanguage
  service: ElectronBrowserService | null
}

export interface AppCoreParts {
  dataDir: string
  gateway: McpGateway
  vault: FileVault
  cloud: CloudSetup
  builtInBrowser: BuiltInBrowser
}

/** Facebook accounts work in the owner's installed Chrome, every other platform in the built-in browser (DEC-025). */
function browserOf(tickets: TicketVerifier, dataDir: string, builtInBrowser: BuiltInBrowser): RoutingBrowserService {
  const diagnosticsDir = join(dataDir, 'diagnostics')
  const service = new ElectronBrowserService(tickets, { diagnosticsDir, getLanguage: () => builtInBrowser.readLanguage() })
  builtInBrowser.service = service
  return new RoutingBrowserService(service, new ChromeBrowserService(tickets, { dataDir, diagnosticsDir }), { chromeFound: () => findChrome() !== null })
}

/** The core with everything only the desktop application can give it: browsers, mail, the keychain, the clipboard, the shipped programs. */
export function createAppCore({ dataDir, gateway, vault, cloud, builtInBrowser }: AppCoreParts): Core {
  const programPlace = { platform: process.platform, arch: process.arch, packaged: app.isPackaged, resourcesPath: process.resourcesPath, appPath: app.getAppPath() }
  // The engines are shown pictures of the media folder only, each made small enough first (Studio, DEC-103).
  const pictures = { imageRoot: join(dataDir, MEDIA_FOLDER), fitImage: fitPictureForAi }
  return createCore({
    dbPath: join(dataDir, 'ppd.sqlite'),
    dataDir,
    appVersion: app.getVersion(),
    engines: createEngines({ claude: { ...pictures }, codex: { ...pictures } }),
    browser: (tickets) => browserOf(tickets, dataDir, builtInBrowser),
    connectors: createConnectors(),
    agentBridge: gateway,
    imageShrinker: new ElectronImageShrinker(),
    mediaTools: new ElectronMediaTools(),
    mail: new ImapMailClient(),
    // The working mailbox of the work with companies: a connection of its own, the channel above stays read-only (REQ-030).
    outreachMail: new GmailOutreachMail(),
    siteProbe: new NetSiteProbe(),
    // Speech to text on the computer (Studio, DEC-103): the program shipped with the application, where there is one for this computer.
    transcription: { binary: shippedProgram('whisper-cli', programPlace), run: runProcess, decoder: new WindowSoundDecoder(join(import.meta.dirname, '../preload/sound.cjs')) },
    // An AI video is put together on the computer: the program shipped with the application, and subtitles drawn in a page nobody sees.
    reel: { ffmpeg: shippedProgram('ffmpeg', programPlace), run: runProcess, subtitle: drawSubtitle },
    secrets: vault,
    cloud,
    clipboard: new TimedClipboard({ writeText: (text) => clipboard.writeText(text), readText: () => clipboard.readText() }),
    // Channels are checked a few minutes earlier or later than their interval says, so they never start together (DEC-040).
    scheduleJitter: true,
    echoLogs: !app.isPackaged
  })
}
