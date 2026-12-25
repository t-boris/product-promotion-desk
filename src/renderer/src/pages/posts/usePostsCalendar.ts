import { useMemo, useState } from 'react'
import { localDay } from '../../../../shared/local-day'
import type { Channel, Id } from '../../../../shared/types'
import { useQuery } from '../../hooks'
import { datesByDay, withCampaignDays } from './dates-ahead'
import { monthGrid, monthOf, rhythmMarkers, type YearMonth } from './posts-calendar'
import { useMixCards } from './useMixCards'

/** The viewer's offset from UTC in minutes, east positive: the calendar puts a post on the day the owner lives it on. */
const localOffsetMinutes = (): number => -new Date().getTimezoneOffset()

/** What the calendar shows beside the posts: the month and the day it is on, the rhythm of the channels' content mix, and the dates ahead. */
export function usePostsCalendar(productId: Id, channels: Channel[], shown: boolean) {
  const offset = localOffsetMinutes()
  const today = localDay(new Date(), offset)
  const [month, setMonth] = useState<YearMonth>(() => monthOf(today))
  const [day, setDay] = useState<string | null>(null)
  const { cards: mixCards, unread: mixUnread } = useMixCards(
    channels.map((c) => c.id),
    shown
  )
  const rhythm = useMemo(() => {
    const grid = monthGrid(month, [], { today, offsetMinutes: offset }).flat()
    return rhythmMarkers(mixCards, grid[0].date, grid[grid.length - 1].date, offset)
  }, [mixCards, month, today, offset])

  // The product's dates ahead (DEC-060): named in the cells of the month and listed under it.
  const seasonal = useQuery('seasonal.get', { productId }, ['products', 'channels', 'opportunities'])
  const campaigns = useQuery('themes.list', { productId }, ['products'])
  const dateNames = useMemo(() => withCampaignDays(datesByDay(seasonal.data?.events ?? [], offset), campaigns.data ?? []), [seasonal.data, campaigns.data, offset])
  return { offset, today, month, setMonth, day, setDay, mixUnread, rhythm, seasonal: seasonal.data, dateNames }
}

export type PostsCalendarState = ReturnType<typeof usePostsCalendar>
