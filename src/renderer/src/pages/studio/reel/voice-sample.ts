import { useEffect, useRef, useState } from 'react'
import { call } from '../../../hooks'

/** The page may play only what it holds itself (its rules allow `blob:`), so the data address the core gives is turned into one. */
function blobAddress(dataUrl: string): string {
  const parts = /^data:([^;,]+)[^,]*,(.*)$/s.exec(dataUrl)
  if (!parts) throw new Error('The sample could not be read.')
  const bytes = Uint8Array.from(atob(parts[2]), (letter) => letter.charCodeAt(0))
  return URL.createObjectURL(new Blob([bytes], { type: parts[1] }))
}

/** Plays a short sample of a voice; another press while it plays stops it. */
export function useVoiceSample(): { at: 'idle' | 'loading' | 'playing'; error: string | null; play: (voice: string, language: string) => void; stop: () => void } {
  const [at, setAt] = useState<'idle' | 'loading' | 'playing'>('idle')
  const [error, setError] = useState<string | null>(null)
  const sound = useRef<{ audio: HTMLAudioElement; url: string } | null>(null)
  /** Grows with every press: a sample that arrives after another press, or after the screen was left, is not played. */
  const turn = useRef(0)
  const letGo = (): void => {
    turn.current++
    sound.current?.audio.pause()
    if (sound.current) URL.revokeObjectURL(sound.current.url)
    sound.current = null
  }
  useEffect(() => letGo, [])
  const stop = (): void => {
    letGo()
    setAt('idle')
  }
  const play = async (voice: string, language: string): Promise<void> => {
    letGo()
    const mine = turn.current
    setError(null)
    setAt('loading')
    try {
      const url = blobAddress(await call('reels.voice.sample', { voice, language }))
      if (mine !== turn.current) return URL.revokeObjectURL(url)
      const audio = new Audio(url)
      sound.current = { audio, url }
      audio.onended = stop
      await audio.play()
      if (mine === turn.current) setAt('playing')
    } catch (problem) {
      if (mine !== turn.current) return
      stop()
      setError(problem instanceof Error ? problem.message : String(problem))
    }
  }
  return { at, error, play: (voice, language) => void play(voice, language), stop }
}
