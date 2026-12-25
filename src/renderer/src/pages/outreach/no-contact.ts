/** Whether the address, or the whole domain it is in, asked not to be written to. */
export function isBlocked(list: { address: string }[], email: string): boolean {
  const at = email.lastIndexOf('@')
  return list.some((n) => n.address === email || (n.address.startsWith('@') && (email.slice(at) === n.address || email.slice(at + 1).endsWith(`.${n.address.slice(1)}`))))
}
