// What an address says by itself: its domain, and whether that domain belongs to one company or to a mail service many unrelated people share.
/** Mail hosts that many unrelated people share: such a domain never says which company somebody works for. */
const SHARED_HOSTS = new Set(['gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com', 'yahoo.com', 'icloud.com', 'me.com', 'mac.com', 'aol.com', 'proton.me', 'protonmail.com', 'gmx.com', 'gmx.net', 'mail.com', 'zoho.com', 'yandex.ru', 'yandex.com', 'mail.ru', 'fastmail.com', 'comcast.net', 'att.net', 'verizon.net'])
export const domainOf = (address: string): string => address.slice(address.lastIndexOf('@') + 1).trim().toLowerCase()
export const sharedHost = (domain: string): boolean => SHARED_HOSTS.has(domain.toLowerCase())
export const plainDomain = (raw: string): string => raw.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/?#]/)[0]!.replace(/\.$/, '')
