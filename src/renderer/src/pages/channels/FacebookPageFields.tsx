import type { ReactNode } from 'react'
import type { Profile } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { Button } from '../../ui'
import { CopyButton } from './CopyButton'
import type { PageTexts } from './facebook-page'

/** Saving and making the two pictures of the Page, for the profile it belongs to. */
export function usePagePictures(profile: Profile | null) {
  const [saveLogo, savingLogo] = useAction(async () => {
    if (!profile) return
    await call('profiles.savePicture', { id: profile.id })
  })
  const [makeLogo, makingLogo] = useAction(async () => {
    if (!profile) return
    await call('profiles.makePicture', { id: profile.id })
  })
  const [saveCover, savingCover] = useAction(async () => {
    if (!profile) return
    await call('profiles.saveCover', { id: profile.id })
  })
  const [makeCover, makingCover] = useAction(async () => {
    if (!profile) return
    await call('profiles.makeCover', { id: profile.id })
  })
  const error = savingLogo.error ?? makingLogo.error ?? savingCover.error ?? makingCover.error
  return { saveLogo, savingLogo: savingLogo.busy, makeLogo, makingLogo: makingLogo.busy, saveCover, savingCover: savingCover.busy, makeCover, makingCover: makingCover.busy, error }
}

type PagePictures = ReturnType<typeof usePagePictures>

/** One text of the Page with its Copy button. */
function CopyRow({ title, copy, testId, children }: { title: string; copy: string; testId: string; children: ReactNode }) {
  return (
    <>
      <dt>{title}</dt>
      <dd>
        {children}
        <CopyButton text={copy} testId={testId} />
      </dd>
    </>
  )
}

/** One picture of the Page: whether it is there, and the button that saves or makes it. */
function PictureRow({ title, ready, children }: { title: string; ready: boolean; children: ReactNode }) {
  return (
    <>
      <dt>{title}</dt>
      <dd>
        <span className="muted small">{ready ? 'Ready for upload' : 'Not created yet'}</span>
        <div className="row">{children}</div>
      </dd>
    </>
  )
}

function AvatarButton({ accountId, profile, pictures }: { accountId: string; profile: Profile; pictures: PagePictures }) {
  if (profile.hasPicture) {
    return (
      <Button onClick={() => void pictures.saveLogo()} disabled={pictures.savingLogo} data-testid={`fb-page-save-logo-${accountId}`}>
        {pictures.savingLogo ? 'Saving…' : 'Save avatar file…'}
      </Button>
    )
  }
  const described = profile.pictureIdea.trim() !== ''
  return (
    <Button
      variant="secondary"
      onClick={() => void pictures.makeLogo()}
      disabled={pictures.makingLogo || !described}
      title={described ? undefined : 'Propose or describe the avatar in the profile first'}
      data-testid={`fb-page-make-logo-${accountId}`}
    >
      {pictures.makingLogo ? 'Making…' : 'Create avatar'}
    </Button>
  )
}

function CoverButton({ accountId, profile, pictures }: { accountId: string; profile: Profile; pictures: PagePictures }) {
  if (profile.hasCover) {
    return (
      <Button onClick={() => void pictures.saveCover()} disabled={pictures.savingCover} data-testid={`fb-page-save-cover-${accountId}`}>
        {pictures.savingCover ? 'Saving…' : 'Save cover file…'}
      </Button>
    )
  }
  return (
    <Button variant="secondary" onClick={() => void pictures.makeCover()} disabled={pictures.makingCover} data-testid={`fb-page-make-cover-${accountId}`}>
      {pictures.makingCover ? 'Making cover…' : 'Create Page cover'}
    </Button>
  )
}

/** What the Page is filled with: its texts, ready to copy, and its two pictures. Not drawn while nothing is known about it. */
export function FacebookPageFields({ accountId, texts, profile, pictures }: { accountId: string; texts: PageTexts; profile: Profile | null; pictures: PagePictures }) {
  const { name, category, categorySearch, bio, website } = texts
  if (!name && !bio && !website && !profile) return null
  return (
    <dl className="fb-page-fields" data-testid={`fb-page-fields-${accountId}`}>
      {name && (
        <CopyRow title="Page name" copy={name} testId={`fb-page-copy-name-${accountId}`}>
          <span data-no-i18n>{name}</span>
        </CopyRow>
      )}
      <CopyRow title="Category" copy={categorySearch} testId={`fb-page-copy-category-${accountId}`}>
        <span>{category}</span>
      </CopyRow>
      {bio && (
        <CopyRow title="Bio / About" copy={bio} testId={`fb-page-copy-bio-${accountId}`}>
          <span className="fb-page-field-text" data-no-i18n>
            {bio}
          </span>
        </CopyRow>
      )}
      {website && (
        <CopyRow title="Website" copy={website} testId={`fb-page-copy-website-${accountId}`}>
          <span data-no-i18n>{website}</span>
        </CopyRow>
      )}
      {profile && (
        <>
          <PictureRow title={profile.kind === 'personal' ? 'Profile avatar' : 'Brand avatar'} ready={profile.hasPicture}>
            <AvatarButton accountId={accountId} profile={profile} pictures={pictures} />
          </PictureRow>
          <PictureRow title="Page cover" ready={profile.hasCover}>
            <CoverButton accountId={accountId} profile={profile} pictures={pictures} />
          </PictureRow>
        </>
      )}
    </dl>
  )
}
