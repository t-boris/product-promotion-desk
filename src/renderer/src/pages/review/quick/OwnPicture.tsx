import { useState, type ReactNode } from 'react'
import type { Attachment, MediaItem } from '../../../../../shared/types'
import { pictureRulesText } from '../../../../../shared/post-pictures'
import { useQuery } from '../../../hooks'
import { Badge, Button, ErrorNote, Hint } from '../../../ui'
import { MakePicture } from '../MakePicture'
import { useThumb } from '../useMedia'
import { libraryPictures } from './own-files'
import { factsOfMedia, pictureCheck, shapeHint } from './picture-check'
import { PictureDropzone } from './PictureDropzone'
import { usePictureIntake } from './use-own-picture'

interface Props {
  productId: string
  picture: Attachment | null
  caption: string
  platforms: readonly string[]
  disabled: boolean
  /** `told`: what to say about the file; for a video it is said under "Video", where the post moves. */
  onChoose: (file: Attachment, told: string[]) => void
  onRemove: () => void
  /** The description an illustration is made from, kept by the form (the AI's help proposes one into it). */
  wish: string
  onWish: (wish: string) => void
  extras?: ReactNode
}

/**
 * The picture of a quick post when it is not the card: one picture, from the AI ("Make a picture"), from a file, pasted or dropped, or from the
 * library of the product. Choosing one replaces the one before; the card stays as it was in case the owner goes back. What the ticked platforms
 * refuse about the picture is said under it, from the one table the approval reads (`pictureCheck`). A video dropped here is taken as the post's
 * video (`onChoose` then moves the post to "Video", with the lines to say about it there), as a video chosen in the file dialog is. "Remove from the
 * post" takes the picture out of the post (`onRemove`); the library keeps it.
 */
export function OwnPicture({ productId, picture, caption, platforms, disabled, onChoose, onRemove, wish, onWish, extras }: Props) {
  const status = useQuery('media.status', {}, [])
  const library = useQuery('media.list', { productId }, ['media'])
  const [making, setMaking] = useState(false)
  const canPick = status.data?.canPick === true
  const intake = usePictureIntake({ productId, canPick, onChoose })
  const { row, missing, unused } = libraryFacts(library.data, picture)
  const remove = (): void => {
    intake.clearNotices()
    onRemove()
  }

  return (
    <div className="quick-own" data-testid="quick-own-picture">
      <PictureDropzone picture={picture} disabled={disabled} canPick={canPick} onPasted={intake.paste} onDropped={intake.drop} />
      <PictureSources
        making={{ open: making, toggle: () => setMaking(!making) }}
        pick={canPick ? { run: intake.pick, busy: intake.busy } : null}
        unused={unused}
        onUse={intake.use}
        remove={picture ? remove : null}
        disabled={disabled}
      >
        {intake.addingPicture && <Hint>Adding the picture…</Hint>}
        {intake.addingVideo && <Hint>Adding the video…</Hint>}
      </PictureSources>
      {making && !disabled && (
        <MakePicture
          productId={productId}
          title=""
          text={caption}
          description={wish}
          onDescription={onWish}
          onUse={(item) => {
            intake.use(item)
            setMaking(false)
          }}
          onClose={() => setMaking(false)}
        />
      )}
      <PictureRules platforms={platforms} row={row} />
      {missing && <Badge tone="warn">This picture is not in the library any more.</Badge>}
      <ErrorNote error={intake.error} />
      {intake.notices.map((line) => (
        <ErrorNote key={line} error={line} />
      ))}
      {extras}
    </div>
  )
}

/** The library beside the chosen picture: the picture's own row, whether it is gone from there (`missing`), and the pictures that are not in the post. */
function libraryFacts(library: readonly MediaItem[] | undefined, picture: Attachment | null): { row: MediaItem | undefined; missing: boolean; unused: MediaItem[] } {
  if (library === undefined) return { row: undefined, missing: false, unused: [] }
  const row = picture?.mediaId ? library.find((item) => item.id === picture.mediaId) : undefined
  return { row, missing: picture !== null && row === undefined, unused: libraryPictures(library, picture?.mediaId) }
}

interface ActionsProps {
  making: { open: boolean; toggle: () => void }
  pick: { run: () => void; busy: boolean } | null
  library: { count: number; open: boolean; toggle: () => void } | null
  remove: (() => void) | null
}

/** Where another picture comes from: the buttons, what is being added now (`children`), and the pictures of the library once they are asked for. */
function PictureSources({ making, pick, unused, onUse, remove, disabled, children }: Pick<ActionsProps, 'making' | 'pick' | 'remove'> & { /** The pictures of the library that are not in the post. */ unused: MediaItem[]; onUse: (item: MediaItem) => void; disabled: boolean; children: ReactNode }) {
  const [showLibrary, setShowLibrary] = useState(false)
  const library = unused.length > 0 ? { count: unused.length, open: showLibrary, toggle: () => setShowLibrary(!showLibrary) } : null
  return (
    <>
      {!disabled && <PictureActions making={making} pick={pick} library={library} remove={remove} />}
      {children}
      {showLibrary && !disabled && unused.length > 0 && (
        <div className="post-thumbs post-library" data-testid="quick-library-list">
          {unused.map((item) => (
            <LibraryPicture key={item.id} item={item} onUse={() => onUse(item)} />
          ))}
        </div>
      )}
    </>
  )
}

/** What the ticked platforms take, and what they refuse about the picture chosen (`row`: its facts in the library). */
function PictureRules({ platforms, row }: { platforms: readonly string[]; row: MediaItem | undefined }) {
  const problems = row ? pictureCheck(platforms, factsOfMedia(row)) : []
  const hint = shapeHint(platforms)
  const rules = [...new Set(platforms)].map(pictureRulesText).filter((line): line is string => line !== null)
  return (
    <>
      {hint && <Hint data-testid="quick-shape-hint">{hint}</Hint>}
      {rules.length > 0 && (
        <ul className="quick-rules muted small" data-testid="quick-picture-rules">
          {rules.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      {problems.length > 0 && (
        <ul className="quick-problems small" data-testid="quick-picture-problems">
          {problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      )}
    </>
  )
}

/** A tile of the library: the whole tile is the button that uses the picture, so its thumbnail is a plain picture (a second button inside it would be wrong). */
function LibraryPicture({ item, onUse }: { item: MediaItem; onUse: () => void }) {
  const url = useThumb(item.id, 128)
  return (
    <button type="button" className="post-picture library" onClick={onUse} title={item.description || item.name}>
      <div className="post-thumb">{url ? <img src={url} alt={item.name} /> : <span className="muted small">{url === null ? 'Picture removed' : '…'}</span>}</div>
      <div className="post-picture-name">{item.name}</div>
    </button>
  )
}

/** The buttons under the picture: make one, choose a file, choose one of the library, take it out of the post. Each is shown when it can be used. */
function PictureActions({ making, pick, library, remove }: ActionsProps) {
  return (
    <div className="quick-own-actions">
      <Button onClick={making.toggle} aria-expanded={making.open} data-testid="quick-make">
        Make a picture…
      </Button>
      {pick && (
        <Button onClick={pick.run} disabled={pick.busy} data-testid="quick-choose">
          Choose a file…
        </Button>
      )}
      {library && (
        <Button onClick={library.toggle} aria-expanded={library.open} data-testid="quick-library">
          From the library ({library.count})
        </Button>
      )}
      {remove && (
        <Button onClick={remove} data-testid="quick-picture-remove">
          Remove from the post
        </Button>
      )}
    </div>
  )
}
