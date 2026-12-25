import { useState } from 'react'
import type { StudioSessionDetail } from '../../../../shared/studio'
import { SERIES_RHYTHM_DEFAULT, planSeries, seriesRowProblems, tomorrowOf, type SeriesRhythm } from '../../../../shared/studio-series'
import { useQuery } from '../../hooks'
import { defaultAngleIds, defaultChannelIds, previewRows, seriesAngles } from './series-view'

const toggled = (ids: readonly string[], id: string): string[] => (ids.includes(id) ? ids.filter((known) => known !== id) : [...ids, id])

/** What the owner changed in the rows of the plan by hand: the times set and the rows removed, by the key of the row. */
function useRowChanges() {
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [removed, setRemoved] = useState<string[]>([])
  return {
    edits,
    removed,
    setRowTime: (key: string, at: string): void => setEdits((known) => ({ ...known, [key]: at })),
    removeRow: (key: string): void => setRemoved((known) => [...known, key]),
    /** A change of what is planned lays the posts anew: the times set by hand and the removed rows were about the plan before it. */
    forgetRowChanges: (): void => {
      setEdits({})
      setRemoved([])
    }
  }
}

/** The choices of a new series and the posts they lay on dates: reads the channels, and plans anew with every change of the choices. */
export function useSeriesPlan(session: StudioSessionDetail) {
  const options = useQuery('studio.series.options', { sessionId: session.id }, [])
  const angles = seriesAngles(session)
  const channels = options.data?.channels ?? []
  const [angleIds, setAngleIds] = useState(() => defaultAngleIds(session))
  // Until the owner ticks a channel, the ticked ones are those the ticked angles name.
  const [ownChannelIds, setChannelIds] = useState<string[] | null>(null)
  const [rhythm, setRhythm] = useState<SeriesRhythm>(SERIES_RHYTHM_DEFAULT)
  const [firstDay, setFirstDay] = useState(() => tomorrowOf(new Date()))
  const { edits, removed, setRowTime, removeRow, forgetRowChanges } = useRowChanges()

  const live = angleIds.filter((angleId) => angles.some((angle) => angle.id === angleId))
  const ticked = angles.filter((angle) => live.includes(angle.id))
  const channelIds = (ownChannelIds ?? defaultChannelIds(channels, ticked)).filter((channelId) => channels.some((channel) => channel.id === channelId))
  const now = new Date()
  // The angles go out in the order the session shows them, whatever order they were ticked in.
  const plan = planSeries({ angleIds: ticked.map((angle) => angle.id), channels: channels.filter((channel) => channelIds.includes(channel.id)), rhythm, firstDay, now })
  const rows = previewRows(plan, edits, removed)

  return {
    angles,
    angleIds: live,
    channels,
    channelIds,
    rhythm,
    firstDay,
    rows,
    problems: seriesRowProblems(rows, channels, now),
    loading: options.loading,
    error: options.error,
    toggleAngle: (angleId: string): void => {
      setAngleIds(toggled(live, angleId))
      forgetRowChanges()
    },
    toggleChannel: (channelId: string): void => {
      setChannelIds(toggled(channelIds, channelId))
      forgetRowChanges()
    },
    changeRhythm: (next: SeriesRhythm): void => {
      setRhythm(next)
      forgetRowChanges()
    },
    changeFirstDay: (day: string): void => {
      setFirstDay(day)
      forgetRowChanges()
    },
    setRowTime,
    removeRow
  }
}
