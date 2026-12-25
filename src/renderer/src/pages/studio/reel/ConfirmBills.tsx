import type { ReactNode } from 'react'
import type { ReelEstimate, ReelScene } from '../../../../../shared/reel'
import { useDesk } from './desk'
import { Kv, Own } from './parts'
import { chosenService, languageName, numberList, numbersOf, priceText, sceneList } from './reel-view'

type BillRow = { name: string; value: ReactNode }

function Bill({ title, price, rows }: { title: string; price: string; rows: BillRow[] }) {
  return (
    <section className="reel-bill">
      <div className="row reel-between">
        <h3>{title}</h3>
        <b>{price}</b>
      </div>
      <Kv rows={rows} />
    </section>
  )
}

const pictures = (count: number): string => `${count} approved ${count === 1 ? 'picture' : 'pictures'} and the text of the script`

type VideoPart = NonNullable<ReelEstimate['video']>
type VoicePart = NonNullable<ReelEstimate['voice']>

/** What goes to the video service: all approved pictures, or only those of the scenes that are made again. */
function sentToVideo(video: VideoPart, kept: readonly number[], again: boolean): string {
  if (again) return `The approved pictures of ${sceneList(video.sceneNumbers)}, its text and your remark`
  return kept.length > 0 ? `The approved pictures and the text of ${sceneList(video.sceneNumbers)}` : pictures(video.pictures)
}

/** The real people whose photos are behind the pictures that are sent. */
function PeopleSent({ people }: { people: readonly string[] }) {
  if (people.length === 0) return 'No photos of real people'
  return (
    <>
      <span>A picture made from a photo of a real person, with the consent confirmed:</span> <Own>{people.join(', ')}</Own>
    </>
  )
}

/** The site's material, which never leaves this Mac. */
function NotSent({ shots, clips }: { shots: readonly number[]; clips: readonly number[] }) {
  return (
    <>
      {shots.length > 0 && <span>{`Screenshots of the site (${sceneList(shots)}).`}</span>} {clips.length > 0 && <span>{`The screen recording (${sceneList(clips)}).`}</span>} <span>They are added on this Mac.</span>
    </>
  )
}

/** Which scenes of the whole video are paid for, which stay, and what is not sent. */
function sceneRows(video: VideoPart, kept: readonly number[], scenes: readonly ReelScene[]): BillRow[] {
  const shots = numbersOf(scenes, 'screenshot')
  const clips = numbersOf(scenes, 'recording')
  const rows: BillRow[] = [{ name: 'Paid scenes', value: numberList(video.sceneNumbers) }]
  if (kept.length > 0) rows.push({ name: 'Stay as they are', value: `Finished ${sceneList(kept)}` })
  if (shots.length + clips.length > 0) rows.push({ name: 'Not sent', value: <NotSent shots={shots} clips={clips} /> })
  return rows
}

/** What the video service gets and for how much. `again`: one scene is made again, and only it is told about. */
export function VideoBill({ video, kept, scenes, again }: { video: VideoPart | null; kept: readonly number[]; scenes: readonly ReelScene[]; again: boolean }) {
  if (!video) return <Bill title="Video" price="$0" rows={[{ name: 'Who gets it', value: 'Nobody: all scenes are ready' }]} />
  const who = (
    <>
      <b translate="no">{video.service}</b>, <span>with your key</span>
    </>
  )
  return (
    <Bill
      title="Video"
      price={priceText(video.usd)}
      rows={[
        { name: 'Who gets it', value: who },
        { name: 'What is sent', value: sentToVideo(video, kept, again) },
        { name: 'Among them', value: <PeopleSent people={video.people} /> },
        ...(again ? [] : sceneRows(video, kept, scenes))
      ]}
    />
  )
}

/** What the voice service gets and for how much, and in whose voice it speaks. */
export function VoiceBill({ voice, scenes, again }: { voice: VoicePart | null; scenes: readonly ReelScene[]; again: boolean }) {
  const { reel, services } = useDesk()
  if (!voice) return <Bill title="Voice-over" price="$0" rows={[{ name: 'Who gets it', value: again ? 'Nobody: the words do not change, the voice-over stays' : 'Nobody: the voice-over is ready' }]} />
  const speaker = chosenService(services, 'voice')?.voices.find((known) => known.id === reel.voice)?.name
  const who = (
    <>
      <b translate="no">{voice.service}</b>, <span>with the key of its own field</span>
    </>
  )
  const sent = voice.sceneNumbers.length === scenes.length ? `The text of the script: the words of all ${scenes.length} scenes. No pictures` : `The words of ${sceneList(voice.sceneNumbers)}. No pictures`
  return (
    <Bill
      title="Voice-over"
      price={priceText(voice.usd)}
      rows={[
        { name: 'Who gets it', value: who },
        { name: 'What is sent', value: sent },
        { name: 'Voice', value: <Own>{[languageName(reel.language), speaker].filter(Boolean).join(', ')}</Own> }
      ]}
    />
  )
}
