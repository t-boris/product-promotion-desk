import { describe, expect, it } from 'vitest'
import { translateText } from './i18n'
import { keyPlaceMismatch, keyPlaceRefusal } from './key-place'

describe('the words for a channel that is another place than the account\'s key', () => {
  const page = { platformLabel: 'Facebook', noun: 'Page', name: '“VIVAA”', own: 'https://www.facebook.com/1463573286846963', address: 'https://www.facebook.com/miaminewtimes' }
  const profile = { platformLabel: 'Instagram', noun: 'profile', name: '@vivaa', own: 'https://www.instagram.com/vivaa/', address: 'https://www.instagram.com/other/' }

  it('say what does watch somebody else\'s place, at connecting and at the check', () => {
    expect(keyPlaceRefusal({ accountLabel: 'Vivaa · Facebook', ...page })).toBe(
      'Vivaa · Facebook works with the key of the Page “VIVAA” (https://www.facebook.com/1463573286846963), and a key reads and posts only on its own Page. https://www.facebook.com/miaminewtimes is another one. To watch a Page that is not yours, use a Facebook account that works in the browser; if it is yours, save its own key on the account\'s page.'
    )
    expect(keyPlaceMismatch(profile)).toMatch(/use an Instagram account that works in the browser; .+ “Change” beside its account, or press Correct the channel's address on the channel's card\.$/)
  })

  it('are said in Russian, for a Page and for a profile', () => {
    for (const text of [keyPlaceRefusal({ accountLabel: 'Vivaa · Facebook', ...page }), keyPlaceMismatch(page), keyPlaceRefusal({ accountLabel: 'IG', ...profile }), keyPlaceMismatch(profile)]) {
      const russian = translateText(text, 'ru')
      expect(russian).not.toBe(text)
      expect(russian).toMatch(/работает в браузере/)
    }
    expect(translateText(keyPlaceMismatch(page), 'ru')).toContain('чужой Страницей')
    expect(translateText(keyPlaceMismatch(profile), 'ru')).toContain('чужим профилем')
    expect(translateText(keyPlaceMismatch(profile), 'ru')).toMatch(/или нажмите «Исправить адрес канала» на карточке канала\.$/)
  })
})
