// The words of the profile form for a person and for a brand: the same form, said for the one it is about.

import type { ProfileKind } from '../../../../shared/types'

export interface ProfileWords {
  kindHint: string
  product: string
  purposeHint: string
  platformsHint: string
  roleHint: string
  /** Who writes, inside "How this … writes". */
  who: string
  noPicture: string
  createPicture: string
  displayName: string
  username: string
  place: string
  about: string
  pictureIdea: string
  propose: string
  proposeAgainNote: string
}

export const PROFILE_WORDS: Record<ProfileKind, ProfileWords> = {
  business: {
    kindHint: 'Official product/brand identity. New accounts default to Platform API (Pages / Professional accounts) where supported, with no fictional human details or personal-life posts.',
    product: 'Product',
    purposeHint: 'Your words: the AI plans the official brand identity around it. Change it and press “Propose again” to refresh.',
    platformsHint: 'Where this brand will have official Pages or API accounts. An account for each can be made below.',
    roleHint: 'The brand voice on every platform, for example official brand or studio.',
    who: 'brand',
    noPicture: 'No logo yet',
    createPicture: 'Create avatar',
    displayName: 'Brand / business name',
    username: 'Handle / user name',
    place: 'Location / region (optional)',
    about: 'About / brand bio',
    pictureIdea: 'Brand avatar / emblem idea',
    propose: 'Propose brand profile',
    proposeAgainNote: '“Propose again” replaces the brand identity above with a new one. A mission types only an approved profile.'
  },
  personal: {
    kindHint:
      'Individual human person (e.g. you as founder/co-founder). On Facebook you can run a Public Founder Page (Platform API) under your real Facebook login or use Web browser for personal groups; Instagram Creator and Threads also support Platform API.',
    product: 'Product (optional)',
    purposeHint: 'Your words: the AI plans the person around it. Change it and press “Propose again” for a new person.',
    platformsHint: 'Where this person will have accounts. The AI plans the person for all of them; an account is made for each below.',
    roleHint: 'The same voice on every platform, for example astrologer or developer.',
    who: 'person',
    noPicture: 'No picture yet',
    createPicture: 'Create picture',
    displayName: 'Name shown on the platform',
    username: 'User name',
    place: 'Place',
    about: 'About',
    pictureIdea: 'What the picture shows',
    propose: 'Propose a profile',
    proposeAgainNote: '“Propose again” replaces the person above with a new one. A mission types only an approved profile.'
  }
}
