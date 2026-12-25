/**
 * The channel address as this connector stores it: the host and the path, with no closing slash. It is what a site profile's {{target}} stands for.
 * The channel's name may be a handle ("@yourbrand") instead (DEC-034), so the placeholder is taken from the address, never from the name.
 */
export function addressOf(url: string): string {
  const page = new URL(url)
  return `${page.hostname}${page.pathname.replace(/\/+$/, '')}`
}
