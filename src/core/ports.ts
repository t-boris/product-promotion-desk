// Ports: the interfaces the core depends on. Implementations live in src/ai, src/connectors and
// src/browser (Electron). The core never imports Electron (DEC-005), so everything here is testable
// with fakes.
// The ports of each subject are in a file of their own under ports/; everything is imported from here.

export * from './ports/mail'
export * from './ports/clock'
export * from './ports/ai'
export * from './ports/tickets'
export * from './ports/secrets'
export * from './ports/browser'
export * from './ports/http'
export * from './ports/api-access'
export * from './ports/remote-content'
export * from './ports/publishing'
export * from './ports/connector'
export * from './ports/media-tools'
