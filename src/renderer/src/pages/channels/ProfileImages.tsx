import type { ReactNode } from 'react'
import { FileLoader, type useFileDrop } from '../../FileLoader'
import { ViewableImage } from '../../pictures/ViewableImage'
import { drawnPicture, profilePicture } from '../../pictures/picture-viewer'
import { Button } from '../../ui'
import { PROFILE_WORDS } from './profile-words'
import type { ProfileEditor } from './useProfileEditor'

/** The picture of the profile and the cover of its Page, each made by the AI or taken from a file, which can also be dropped on it. */
export function ProfileImages({ editor }: { editor: ProfileEditor }) {
  const { profile, draft, picture, cover, images, busy } = editor
  const words = PROFILE_WORDS[draft.kind]
  return (
    <div className="profile-media-stack">
      <ImageSlot
        testId={(part) => `profile-picture${part}-${profile.id}`}
        label="Picture"
        drop={editor.pictureDrop}
        making={images.making.busy ? 'Making it…' : null}
        makeLabel={profile.hasPicture ? 'Create new' : words.createPicture}
        onMake={() => void images.makePicture()}
        makeDisabled={busy || !draft.fields.pictureIdea.trim()}
        ownLabel={images.usingFile.busy ? 'Checking…' : 'Use my own file…'}
        onFile={(path) => void images.useFile(path)}
        disabled={busy}
      >
        <div className="profile-thumb">{picture ? <ViewableImage src={picture} alt="Profile" picture={profilePicture(profile.id, picture)} /> : <span className="muted small">{words.noPicture}</span>}</div>
      </ImageSlot>
      <ImageSlot
        testId={(part) => `profile-cover${part}-${profile.id}`}
        label="Page cover"
        drop={editor.coverDrop}
        making={images.makingCover.busy ? 'Making cover…' : null}
        makeLabel={profile.hasCover ? 'Create new cover' : 'Create Page cover'}
        onMake={() => void images.makeCover()}
        makeDisabled={busy}
        ownLabel={images.usingCoverFile.busy ? 'Checking…' : 'Use my own cover…'}
        onFile={(path) => void images.useCoverFile(path)}
        disabled={busy}
      >
        <div className="profile-cover-thumb">
          {cover ? <ViewableImage src={cover} alt="Page cover" picture={drawnPicture(cover, 'Page cover', 'Page cover')} /> : <span className="muted small">No Page cover yet</span>}
        </div>
      </ImageSlot>
    </div>
  )
}

interface ImageSlotProps {
  testId: (part: '' | '-make' | '-own') => string
  label: string
  drop: ReturnType<typeof useFileDrop>
  /** What the button says while the AI makes the image; null when it does not. */
  making: string | null
  makeLabel: string
  onMake: () => void
  makeDisabled: boolean
  ownLabel: string
  onFile: (path: string) => void
  disabled: boolean
  /** The image as it is now, small. */
  children: ReactNode
}

function ImageSlot({ testId, label, drop, making, makeLabel, onMake, makeDisabled, ownLabel, onFile, disabled, children }: ImageSlotProps) {
  return (
    <div className={`profile-picture${drop.over ? ' file-over' : ''}`} {...drop.handlers} data-testid={testId('')}>
      {children}
      <Button variant="secondary" onClick={onMake} disabled={makeDisabled} data-testid={testId('-make')}>
        {making ?? makeLabel}
      </Button>
      <FileLoader purpose="picture" label={label} compact buttonLabel={ownLabel} onChoose={([path]) => onFile(path)} disabled={disabled} testId={testId('-own')} />
      {drop.notice && (
        <span className="hint" role="status">
          {drop.notice}
        </span>
      )}
    </div>
  )
}
