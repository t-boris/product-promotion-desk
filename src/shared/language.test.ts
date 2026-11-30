import { describe, expect, it } from 'vitest'
import {
  DEFAULT_LANGUAGE,
  LANGUAGES,
  UI_LANGUAGES,
  isUiLanguage,
  languageFromSettings,
  languageOf,
  localeTagOf,
  pluralEn,
  pluralRu
} from './language'

describe('interface language rules (src/shared/language.ts)', () => {
  it('defaults to English and defines metadata for every supported language', () => {
    expect(DEFAULT_LANGUAGE).toBe('en')
    expect(UI_LANGUAGES).toEqual(['en', 'ru'])
    expect(LANGUAGES.en).toMatchObject({ code: 'en', nativeLabel: 'English', shortLabel: 'EN', localeTag: 'en-US' })
    expect(LANGUAGES.ru).toMatchObject({ code: 'ru', nativeLabel: 'Русский', shortLabel: 'RU', localeTag: 'ru-RU' })
  })

  it('recognizes only known language codes and falls back safely on anything else', () => {
    expect(isUiLanguage('en')).toBe(true)
    expect(isUiLanguage('ru')).toBe(true)
    for (const bad of ['', 'EN', 'RU', 'ru-RU', 'de', 'fr', null, undefined, 0, true, {}]) {
      expect(isUiLanguage(bad), String(bad)).toBe(false)
      expect(languageOf(bad), String(bad)).toBe('en')
    }
    expect(languageOf('ru')).toBe('ru')
    expect(languageOf('en')).toBe('en')
  })

  it('reads language from partial or malformed settings objects safely', () => {
    expect(languageFromSettings(undefined)).toBe('en')
    expect(languageFromSettings(null)).toBe('en')
    expect(languageFromSettings({})).toBe('en')
    expect(languageFromSettings({ language: 'ru' })).toBe('ru')
    expect(languageFromSettings({ language: 'en' })).toBe('en')
    expect(languageFromSettings({ language: 'fr' })).toBe('en')
    expect(languageFromSettings({ language: 42 })).toBe('en')
  })

  it('maps languages to BCP 47 locale tags', () => {
    expect(localeTagOf('en')).toBe('en-US')
    expect(localeTagOf('ru')).toBe('ru-RU')
  })

  it('selects Russian plural forms accurately across edge cases', () => {
    const cases: [number, string][] = [
      [0, 'постов'],
      [1, 'пост'],
      [2, 'поста'],
      [3, 'поста'],
      [4, 'поста'],
      [5, 'постов'],
      [10, 'постов'],
      [11, 'постов'],
      [12, 'постов'],
      [13, 'постов'],
      [14, 'постов'],
      [19, 'постов'],
      [20, 'постов'],
      [21, 'пост'],
      [22, 'поста'],
      [24, 'поста'],
      [25, 'постов'],
      [101, 'пост'],
      [111, 'постов'],
      [112, 'постов'],
      [121, 'пост'],
      [-1, 'пост'],
      [-2, 'поста'],
      [-11, 'постов']
    ]
    for (const [n, expected] of cases) {
      expect(pluralRu(n, 'пост', 'поста', 'постов'), String(n)).toBe(expected)
    }
  })

  it('selects English plural forms accurately', () => {
    expect(pluralEn(0, 'post', 'posts')).toBe('posts')
    expect(pluralEn(1, 'post', 'posts')).toBe('post')
    expect(pluralEn(-1, 'post', 'posts')).toBe('post')
    expect(pluralEn(2, 'post', 'posts')).toBe('posts')
  })
})
