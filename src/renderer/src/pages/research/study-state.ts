// The state of one opened study: what is loaded, what the owner opened and chose, what they can do to it, and the stories the filters leave.
import { useEffect, useMemo, useState } from 'react'
import type { AnalysisStory, AnalysisView, ResearchSample, StudyDetail, StudyPost } from '../../../../shared/research'
import {
  DEFAULT_RESEARCH_FILTERS,
  computeFilteredAssumptions,
  computeFilteredSample,
  computeFilteredThemes,
  filterAnswerStories,
  filterCountedStories,
  type ResearchDrilldown,
  type ResearchDrilldownOptions,
  type ResearchFilters
} from '../../../../shared/research-filters'
import type { Id } from '../../../../shared/types'
import { call, useAction, useQuery } from '../../hooks'
import { researchHref, searchPlanAsked, storyAsked, type ResearchTab } from '../../route'
import { useHash } from '../../use-hash'

export interface StudyRef {
  productId: Id
  studyId: Id
}

export type StudyData = ReturnType<typeof useStudyData>
export type StudyScreen = ReturnType<typeof useStudyScreen>
export type StudyActions = ReturnType<typeof useStudyActions>
export type StorySelection = ReturnType<typeof useStorySelection>
export type StudyMoves = ReturnType<typeof studyMoves>

/** An opened study as its parts on the screen need it. */
export interface OpenStudy {
  study: StudyDetail
  tab: ResearchTab
  data: StudyData
  screen: StudyScreen
  selection: StorySelection
  moves: StudyMoves
}

export function useStudyData(ref: StudyRef) {
  const detail = useQuery('research.get', ref, ['research', 'opportunities', 'channels', 'accounts'])
  const analysis = useQuery('research.analysis', ref, ['research'])
  const evidence = useQuery('research.evidence', ref, ['research'])
  const replies = useQuery('research.replies', ref, ['research', 'channels', 'accounts'])
  const reloadAll = (): void => {
    detail.reload()
    analysis.reload()
    evidence.reload()
    replies.reload()
  }
  return { detail, analysis, evidence, replies, reloadAll }
}

/** What the owner opened and chose on the study's screen. */
export function useStudyScreen() {
  const [editing, setEditing] = useState<StudyDetail | null>(null)
  const [filters, setFilters] = useState<ResearchFilters>(DEFAULT_RESEARCH_FILTERS)
  const [drilldown, setDrilldown] = useState<ResearchDrilldown | null>(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const [saved, setSaved] = useState(false)

  // A link to one story (the assistant names its basis with such links) selects exactly that story.
  const hash = useHash()
  const story = storyAsked(hash)
  const planAsked = searchPlanAsked(hash)
  useEffect(() => {
    if (planAsked) setSearchOpen(true)
  }, [planAsked])
  useEffect(() => {
    if (story) setDrilldown({ label: 'Story the assistant refers to', evidenceIds: [story] })
  }, [story])

  return { editing, setEditing, filters, setFilters, drilldown, setDrilldown, searchOpen, setSearchOpen, saved, setSaved }
}

export function useStudyActions(ref: StudyRef, reloadAll: () => void) {
  const [pause, pausing] = useAction(async (paused: boolean) => {
    await call('research.setPaused', { ...ref, paused })
    reloadAll()
  })
  const [remove, removing] = useAction(async () => {
    await call('research.delete', ref)
    window.location.hash = researchHref()
  })
  const [cancel, cancelling] = useAction(async (post: StudyPost) => {
    await call('research.cancelScheduled', { ...ref, opportunityId: post.opportunityId, scheduledAt: post.scheduledAt })
    reloadAll()
  })
  const [refreshReplies, refreshingReplies] = useAction(async () => {
    await call('research.replies.refresh', ref)
    reloadAll()
  })
  return {
    pause,
    remove,
    cancel,
    refreshReplies,
    refreshing: refreshingReplies.busy,
    busy: pausing.busy || cancelling.busy || refreshingReplies.busy || removing.busy,
    error: removing.error ?? pausing.error ?? cancelling.error ?? refreshingReplies.error
  }
}

/** The saved snapshot a drill-down looks into; undefined when it looks into the current analysis. */
function openedSnapshot(view: AnalysisView | undefined, drilldown: ResearchDrilldown | null) {
  return drilldown?.snapshotId ? view?.snapshots.find((snapshot) => snapshot.id === drilldown.snapshotId) : undefined
}

/** The stories of the study and what the filters and the drill-down leave of them, with the numbers counted from those. */
export function useStorySelection(view: AnalysisView | undefined, filters: ResearchFilters, drilldown: ResearchDrilldown | null) {
  const selectedSnapshot = openedSnapshot(view, drilldown)
  const allStories: AnalysisStory[] = view?.current.stories ?? []
  const filteredCounted = useMemo(
    () => filterCountedStories(allStories, filters),
    [allStories, filters]
  )
  const visibleAnswers = useMemo(
    () => drilldown?.snapshotId
      ? (selectedSnapshot?.result.stories ?? []).filter((story) => drilldown.evidenceIds.includes(story.evidence.id))
      : filterAnswerStories(allStories, filters, drilldown),
    [allStories, filters, drilldown, selectedSnapshot]
  )
  const filteredSample = useMemo<ResearchSample | null>(
    () => (view ? computeFilteredSample(view.current.sample, filteredCounted) : null),
    [view, filteredCounted]
  )
  const filteredAssumptions = useMemo(
    () => (view ? computeFilteredAssumptions(view.current.assumptions, filteredCounted) : []),
    [view, filteredCounted]
  )
  const filteredThemes = useMemo(
    () => (view ? computeFilteredThemes(view.current, filteredCounted) : []),
    [view, filteredCounted]
  )
  return {
    allStories,
    filteredCounted,
    visibleAnswers,
    filteredSample,
    filteredAssumptions,
    filteredThemes,
    totalIncluded: view?.current.sample.stories.evidenceIds.length ?? 0,
    privacyRedacted: !!selectedSnapshot?.privacyRedaction
  }
}

const beforeSummary = ({ stage }: StudyDetail): boolean => stage !== 'summary' && stage !== 'decision' && stage !== 'ended'

const moveToSummary = (ref: StudyRef, study: StudyDetail) => call('research.update', { ...ref, version: study.version, changes: { stage: 'summary' } })

/** The ways between the tabs of a study, with what each of them opens, clears or saves. */
export function studyMoves(ref: StudyRef, study: StudyDetail, screen: StudyScreen, reloadAll: () => void) {
  const selectTab = (next: ResearchTab): void => {
    window.location.hash = researchHref(study.id, next)
  }
  const changeFilters = (next: ResearchFilters): void => {
    screen.setDrilldown(null)
    screen.setFilters(next)
  }
  return {
    selectTab,
    changeFilters,
    clearFilters: () => changeFilters(DEFAULT_RESEARCH_FILTERS),
    clearDrilldown: () => screen.setDrilldown(null),
    findStories: () => {
      screen.setSearchOpen(true)
      selectTab('answers')
    },
    openDrilldown: (label: string, evidenceIds: Id[], options?: ResearchDrilldownOptions): void => {
      screen.setDrilldown({ label, evidenceIds, ...options })
      selectTab('answers')
    },
    continueToConclusions: async (): Promise<void> => {
      if (beforeSummary(study)) {
        await moveToSummary(ref, study)
        reloadAll()
      }
      screen.setSearchOpen(false)
      selectTab('conclusions')
    }
  }
}
