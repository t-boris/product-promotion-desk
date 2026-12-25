// Which key presses belong to the list of a screen that shows the selected item beside it (Inbox, Feed).

/** True while the key goes to a field the owner is typing in: the arrow keys then belong to the caret. */
function isEditable(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null
  return element !== null && (element.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName))
}

const hasModifier = (event: KeyboardEvent): boolean => event.metaKey || event.ctrlKey || event.altKey || event.shiftKey

/**
 * True when a key that walks a list is meant for the list `selector` names: pressed alone, from the list or with nothing focused. A focused
 * field, button or link of the item beside the list keeps its own keys.
 */
export function isForList(event: KeyboardEvent, selector: string): boolean {
  if (hasModifier(event) || isEditable(event.target)) return false
  const target = event.target as HTMLElement
  return target === document.body || target.closest(selector) !== null
}
