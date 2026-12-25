import { useState } from 'react'
import type { MaterialFileInfo, MaterialPreview } from '../../../../shared/types'
import { useQuery } from '../../hooks'
import { addPaths, leaveOut, removePath } from './material-post'

/** The files and folders the owner chose for one post, what is in them, and what changes the choice. */
export interface Material {
  paths: readonly string[]
  /** The files the owner took out of what is in the paths. */
  excluded: readonly string[]
  /** What the application read in the paths; undefined until it is known. */
  preview: MaterialPreview | undefined
  error: string | null
  /** Something is chosen, and what is in it is not known yet. */
  loading: boolean
  files: readonly MaterialFileInfo[]
  add: (chosen: readonly string[]) => void
  remove: (path: string) => void
  leaveOut: (path: string) => void
  clear: () => void
}

export function useMaterial(): Material {
  const [paths, setPaths] = useState<string[]>([])
  const [excluded, setExcluded] = useState<string[]>([])
  // What is in the material, read by the application (no AI): shown before anything is written.
  const preview = useQuery('material.preview', { paths, exclude: excluded }, [], { skip: paths.length === 0 })
  return {
    paths,
    excluded,
    preview: preview.data,
    error: preview.error,
    loading: paths.length > 0 && preview.loading && !preview.data,
    files: paths.length === 0 ? [] : (preview.data?.files ?? []),
    add: (chosen) => setPaths((current) => addPaths(current, chosen)),
    remove: (path) => setPaths((current) => removePath(current, path)),
    leaveOut: (path) => setExcluded((current) => leaveOut(current, path)),
    clear: () => {
      setPaths([])
      setExcluded([])
    }
  }
}
