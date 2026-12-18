// Russian for the place of published posts: the screens' words, the mark on a post and the application's own reasons; a place's name stays as written.

import { describe, expect, it } from 'vitest'
import { translateText } from './translate'

const ru = (text: string): string => translateText(text, 'ru')

describe('the place of posts in Russian', () => {
  it('translates the card, the fields and the mark', () => {
    expect(ru('Location of posts')).toBe('Место в постах')
    expect(ru('Not attached')).toBe('Не поставлено')
    expect(ru('Location:')).toBe('Место:')
    expect(ru('Used by Settings, Natal Mystic')).toBe('Используется: Настройки, Natal Mystic')
    expect(ru('Miami, Florida (Settings)')).toBe('Miami, Florida (из настроек)')
    expect(ru('Empty: Miami, Florida (Settings). Posts on Instagram and Facebook are published with this place; a channel can have its own.')).toBe(
      'Пусто — Miami, Florida (из настроек). С этим местом публикуются посты в Instagram и Facebook; у канала может быть своё.'
    )
    expect(ru("Empty: Boston (the product's). Posts on this channel are published with this place.")).toBe('Пусто — Boston (у продукта). С этим местом публикуются посты этого канала.')
    expect(ru('A place is at most 120 characters.')).toBe('Место — не длиннее 120 символов.')
  })

  it('translates the application’s own reasons and leaves Meta’s words as they are', () => {
    expect(ru('this way of publishing puts no place on a post.')).toBe('этот способ публикации не ставит место на пост.')
    expect(ru('Facebook could not be asked (network down).')).toBe('не удалось спросить Facebook (network down).')
    expect(ru('the site offered no place named "Miami, Florida".')).toBe('сайт не предложил место с названием «Miami, Florida».')
    expect(ru('Facebook refused the post with this place: (#100) Invalid parameter.')).toBe('Facebook отклонил пост с этим местом: (#100) Invalid parameter.')
    expect(ru('The place "Miami, Florida" was not put on the post: the site did not show the place as chosen.')).toBe('Место «Miami, Florida» не поставлено на пост: сайт не показал место выбранным.')
    // A text with a colon that is not about a place is left to the other rules.
    expect(ru('Error: something else')).not.toMatch(/место/i)
    expect(ru('Posts through the API go without a place: no channel sends through the Facebook or Instagram API with a key that may ask Facebook for places.')).toBe(
      'Посты через API уходят без места: ни один канал не отправляет через API Facebook или Instagram с ключом, которому можно искать места в Facebook.'
    )
    expect(ru('Posts through the API go without a place: (#10) Requires Page Public Metadata Access')).toBe('Посты через API уходят без места: (#10) Requires Page Public Metadata Access')
  })
})
