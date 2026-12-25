import type { MaterialFileInfo, MaterialPreview } from '../../../../shared/types'
import { Badge, Button, ErrorNote, IconButton } from '../../ui'
import { kindRole, kindWord, shownFiles, sizeWord } from './material-post'
import type { Material } from './use-material'

/** Files listed at once in the box; the rest is counted. */
const LISTED = 40
/** Items that will not be used, named at once. */
const SKIPPED_LISTED = 20

/** What is in the material the owner chose, before anything is written: its files, what will not be used, and the ways to take something out. */
export function MaterialList({ material, disabled }: { material: Material; disabled: boolean }) {
  const { paths, preview } = material
  const { shown, more } = shownFiles(material.files, LISTED)
  return (
    <div className="material-list" data-testid="post-material-list">
      <div className="material-summary">
        <strong data-testid="post-material-summary">{preview ? preview.summary : 'Reading your files…'}</strong>
        <Button variant="quiet" onClick={material.clear} disabled={disabled} data-testid="post-material-clear">
          Clear all
        </Button>
      </div>
      <ErrorNote error={material.error} />
      {preview && shown.length > 0 && (
        <ul className="material-files" aria-label="The files the post is made from">
          {shown.map((file) => (
            <MaterialFile key={file.path} file={file} onLeaveOut={() => material.leaveOut(file.path)} disabled={disabled} />
          ))}
        </ul>
      )}
      {more > 0 && <span className="muted small">…and {more} more files.</span>}
      {preview && preview.skipped.length > 0 && <SkippedItems skipped={preview.skipped} />}
      {preview?.cut && <span className="hint">The folder holds more than is read: the first files, a few levels deep.</span>}
      {paths.length > 1 && (
        <div className="material-roots">
          {paths.map((path) => (
            <Button key={path} variant="quiet" onClick={() => material.remove(path)} disabled={disabled} title={path}>
              Remove {path.replace(/[\\/]+$/, '').split(/[\\/]/).pop()}
            </Button>
          ))}
        </div>
      )}
    </div>
  )
}

function MaterialFile({ file, onLeaveOut, disabled }: { file: MaterialFileInfo; onLeaveOut: () => void; disabled: boolean }) {
  return (
    <li className="material-file" data-testid="post-material-file">
      <Badge>{kindWord(file.kind)}</Badge>
      <span className="material-file-name" title={file.path}>
        {file.relative}
      </span>
      <span className="muted small material-file-note">{kindRole(file.kind)}</span>
      <span className="muted small">{sizeWord(file.size)}</span>
      <IconButton icon="xmark" label={`Leave out ${file.relative}`} onClick={onLeaveOut} disabled={disabled} />
    </li>
  )
}

/** What the application will not use of the material, and why, folded away. */
function SkippedItems({ skipped }: { skipped: MaterialPreview['skipped'] }) {
  return (
    <details className="more">
      <summary>{skipped.length === 1 ? 'One item will not be used' : `${skipped.length} items will not be used`}</summary>
      <ul className="material-skipped">
        {skipped.slice(0, SKIPPED_LISTED).map((item) => (
          <li key={item.relative}>
            <code>{item.relative}</code> <span className="muted small">{item.reason}</span>
          </li>
        ))}
      </ul>
    </details>
  )
}
