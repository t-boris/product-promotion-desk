import { describe, expect, it } from 'vitest'
import { cleanLocation, DEFAULT_POST_LOCATION, effectiveLocation, facebookPlaceId, placeKey, samePlace, takesLocation } from './post-location'

describe('which posts get a place (REQ-002 AC4, DEC-003)', () => {
  it('is Instagram and Facebook only: Threads, Reddit and the rest stay as they are', () => {
    expect(takesLocation('instagram')).toBe(true)
    expect(takesLocation('facebook')).toBe(true)
    for (const platform of ['threads', 'reddit', 'x', 'linkedin', 'telegram', 'pinterest', 'fake']) expect(takesLocation(platform)).toBe(false)
  })
})

describe('the place in effect (REQ-002 AC1-AC3, DEC-002)', () => {
  it('is Miami, Florida when nothing is set', () => {
    expect(DEFAULT_POST_LOCATION).toBe('Miami, Florida')
    expect(effectiveLocation({})).toBe('Miami, Florida')
    expect(effectiveLocation({ channel: null, product: null, app: null })).toBe('Miami, Florida')
  })

  it('takes the channel’s over the product’s, and the product’s over the application’s', () => {
    expect(effectiveLocation({ app: 'Austin, Texas' })).toBe('Austin, Texas')
    expect(effectiveLocation({ product: 'Boston, Massachusetts', app: 'Austin, Texas' })).toBe('Boston, Massachusetts')
    expect(effectiveLocation({ channel: 'Paris, France', product: 'Boston, Massachusetts', app: 'Austin, Texas' })).toBe('Paris, France')
  })

  it('treats blank text as not set', () => {
    expect(effectiveLocation({ channel: '   ', product: '', app: 'Austin, Texas' })).toBe('Austin, Texas')
  })
})

describe('cleanLocation', () => {
  it('trims, joins spaces and gives null for nothing', () => {
    expect(cleanLocation('  Miami,   Florida ')).toBe('Miami, Florida')
    expect(cleanLocation('')).toBeNull()
    expect(cleanLocation('   ')).toBeNull()
    expect(cleanLocation(null)).toBeNull()
    expect(cleanLocation(42)).toBeNull()
  })
})

describe('samePlace: a site’s suggestion is chosen only when it names exactly the place (REQ-001 AC4)', () => {
  it('ignores case, punctuation and spacing', () => {
    expect(samePlace('Miami, Florida', 'miami florida')).toBe(true)
    expect(samePlace('Miami, Florida', 'Miami,  Florida.')).toBe(true)
    expect(placeKey('Café São Paulo')).toBe(placeKey('café são paulo'))
  })

  it('refuses a different or a wider place', () => {
    expect(samePlace('Miami, Florida', 'Miami Beach, Florida')).toBe(false)
    expect(samePlace('Miami, Florida', 'Miami')).toBe(false)
    expect(samePlace('Miami, Florida', 'Miami International Airport')).toBe(false)
    expect(samePlace('', '')).toBe(false)
  })
})

describe('facebookPlaceId: the number of a Facebook place from what the owner pasted (DEC-004)', () => {
  it('reads a bare number and the usual addresses of a place page', () => {
    expect(facebookPlaceId('108233792538196')).toBe('108233792538196')
    expect(facebookPlaceId('https://www.facebook.com/pages/Miami-Florida/108233792538196')).toBe('108233792538196')
    expect(facebookPlaceId('https://www.facebook.com/Miami-Florida-108233792538196/')).toBe('108233792538196')
    expect(facebookPlaceId('https://www.facebook.com/profile.php?id=108233792538196')).toBe('108233792538196')
    expect(facebookPlaceId('facebook.com/pages/Miami-Florida/108233792538196')).toBe('108233792538196')
  })

  it('gives null for an address with no number, or of another site', () => {
    expect(facebookPlaceId('https://www.facebook.com/MiamiFlorida')).toBeNull()
    expect(facebookPlaceId('https://example.com/pages/Miami/108233792538196')).toBeNull()
    expect(facebookPlaceId('https://www.facebook.com.evil.test/pages/x/108233792538196')).toBeNull()
    expect(facebookPlaceId('Miami, Florida')).toBeNull()
    expect(facebookPlaceId('')).toBeNull()
  })
})
