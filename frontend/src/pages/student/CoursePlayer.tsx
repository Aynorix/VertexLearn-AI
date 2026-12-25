import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  coursesApi, learningApi, assessmentsApi, communityApi, aiApi, engagementApi, API_ROOT,
} from '../../services/api'
import { useAuth } from '../../hooks/useAuth'
import type {
  Assignment, Bookmark, Course, Enrollment, Lecture, Note, Quiz, QuizQuestion, QuizAttemptResult,
  Thread, Announcement,
} from '../../types'
import {
  ArrowLeft, Bookmark as BookmarkIcon, CheckCircle2, ChevronRight, Clock, Download, FileText,
  Flag, MessageSquare, NotebookPen, PlayCircle, Plus, Send, Sparkles, Star, Users, X, Layers, HelpCircle,
} from 'lucide-react'
import toast from 'react-hot-toast'
import ReactMarkdown from 'react-markdown'

type Tab = 'lectures' | 'quizzes' | 'assignments' | 'forum'

function fmtTime(sec?: number | null) {
  const s = Math.max(0, Math.floor(sec || 0))
  const m = Math.floor(s / 60)
  return `${m}:${String(s % 60).padStart(2, '0')}`
}

export default function StudentCoursePlayer() {
  const { courseId = '' } = useParams()
  const { user, hasRole } = useAuth()
  const isStudent = hasRole('student')

  const [course, setCourse] = useState<Course | null>(null)
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null)
  const [progressList, setProgressList] = useState<any[]>([])
  const [activeLecture, setActiveLecture] = useState<Lecture | null>(null)
  const [tab, setTab] = useState<Tab>('lectures')
  const [loading, setLoading] = useState(true)

  // Lectures / notes / bookmarks
  const [notes, setNotes] = useState<Note[]>([])
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([])
  const [noteText, setNoteText] = useState('')
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const [currentTime, setCurrentTime] = useState(0)
  const [playbackRate, setPlaybackRate] = useState(1)

  // AI extras
  const [summary, setSummary] = useState<{ lecture_title: string; summary: string; key_points: string[] } | null>(null)
  const [summarizing, setSummarizing] = useState(false)
  const [flashcards, setFlashcards] = useState<any[]>([])
  const [showCards, setShowCards] = useState(false)
  const [revealed, setRevealed] = useState<Record<string, boolean>>({})

  // Quizzes
  const [quizzes, setQuizzes] = useState<Quiz[]>([])
  const [attemptState, setAttemptState] = useState<{
    attemptId: string; title: string; questions: QuizQuestion[];
    answers: Record<string, { selected: string[]; text: string }>;
  } | null>(null)
  const [attemptResult, setAttemptResult] = useState<QuizAttemptResult | null>(null)
  const [submittingAttempt, setSubmittingAttempt] = useState(false)

  // Assignments
  const [assignments, setAssignments] = useState<Assignment[]>([])
  const [submissionText, setSubmissionText] = useState<Record<string, string>>({})

  // Community
  const [threads, setThreads] = useState<Thread[]>([])
  const [thread, setThread] = useState<Thread | null>(null)
  const [newThreadTitle, setNewThreadTitle] = useState('')
  const [newThreadContent, setNewThreadContent] = useState('')
  const [replyText, setReplyText] = useState('')
  const [announcements, setAnnouncements] = useState<Announcement[]>([])

  const lectures = useMemo(
    () => (course?.modules || []).flatMap((m) => m.lectures || []),
    [course],
  )
  const completedIds = useMemo(
    () => new Set(progressList.filter((p) => p.completed).map((p) => p.lecture_id)),
    [progressList],
  )

  async function refreshCourseState() {
    const [c, enrs] = await Promise.all([coursesApi.get(courseId), learningApi.myEnrollments()])
    setCourse(c)
    const e = enrs.find((x) => x.course_id === courseId) || null
    setEnrollment(e)
    if (e) {
      setProgressList((e as any).lecture_progress || [])
    }
    return { c, e }
  }

  useEffect(() => {
    let mounted = true
    async function init() {
      try {
        const { c } = await refreshCourseState()
        if (!mounted) return
        const first = (c.modules || [])[0]?.lectures?.[0] || null
        setActiveLecture(first)
        const [qs, asg, th, ann] = await Promise.all([
          assessmentsApi.quizzes(courseId).catch(() => []),
          assessmentsApi.assignments(courseId).catch(() => []),
          communityApi.threads(courseId).catch(() => []),
          learningApi.announcements(courseId).catch(() => []),
        ])
        if (!mounted) return
        setQuizzes(qs)
        setAssignments(asg)
        setThreads(th)
        setAnnouncements(ann)
      } catch (err: any) {
        toast.error(err.message)
      } finally {
        if (mounted) setLoading(false)
      }
    }
    init()
    return () => {
      mounted = false
    }
  }, [courseId])

  useEffect(() => {
    if (!activeLecture) return
    setSummary(null)
    setShowCards(false)
    setFlashcards([])
    setCurrentTime(0)
    setPlaybackRate(1)
    if (enrollment) {
      learningApi.notes(activeLecture.id).then(setNotes).catch(() => setNotes([]))
      learningApi.bookmarks(activeLecture.id).then(setBookmarks).catch(() => setBookmarks([]))
    } else {
      setNotes([])
      setBookmarks([])
    }
  }, [activeLecture?.id, enrollment?.id])

  async function markComplete() {
    if (!activeLecture || !enrollment) return
    try {
      const res = await learningApi.updateProgress(activeLecture.id, {
        completed: true,
        watched_seconds: Math.round(currentTime || activeLecture.duration_seconds || 0),
      })
      await refreshCourseState()
      setProgressList((prev) => {
        const others = prev.filter((p) => p.lecture_id !== activeLecture.id)
        return [...others, res.progress]
      })
      toast.success('Lecture completed!')
      if (Number(res.enrollment.progress_percent) >= 100) {
        toast.success('Course complete! Your certificate is ready.')
      }
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  async function addNote() {
    if (!activeLecture || !noteText.trim()) return
    try {
      const n = await learningApi.addNote(activeLecture.id, { content: noteText.trim(), timestamp_seconds: Math.round(currentTime) })
      setNotes((prev) => [n, ...prev])
      setNoteText('')
      toast.success('Note saved')
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  async function addBookmark() {
    if (!activeLecture || !enrollment) return
    try {
      const b = await learningApi.addBookmark(activeLecture.id, Math.round(currentTime))
      setBookmarks((prev) => [...prev, b])
      toast.success(`Bookmarked at ${fmtTime(currentTime)}`)
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  async function summarize() {
    if (!activeLecture) return
    setSummarizing(true)
    try {
      const res = await aiApi.summarizeLecture(activeLecture.id)
      setSummary(res)
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setSummarizing(false)
    }
  }

  async function loadFlashcards() {
    if (!activeLecture) return
    try {
      const cards = await aiApi.generateFlashcards(activeLecture.module_id)
      setFlashcards(cards)
      setShowCards(true)
      setRevealed({})
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  async function startQuiz(quiz: Quiz) {
    try {
      const res = await assessmentsApi.startAttempt(quiz.id)
      const answers: Record<string, { selected: string[]; text: string }> = {}
      for (const q of res.questions) answers[q.id] = { selected: [], text: '' }
      setAttemptState({ attemptId: res.attempt_id, title: quiz.title, questions: res.questions, answers })
      setAttemptResult(null)
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  async function submitQuiz() {
    if (!attemptState) return
    setSubmittingAttempt(true)
    try {
      const payload = attemptState.questions.map((q) => ({
        question_id: q.id,
        selected_option_ids: attemptState.answers[q.id]?.selected || [],
        text_answer: attemptState.answers[q.id]?.text || '',
      }))
      const res = await assessmentsApi.submitAttempt(attemptState.attemptId, payload)
      setAttemptResult(res)
      if (res.score >= 90) toast.success('Excellent! 90% or higher.')
      else toast.success(`Quiz submitted. Score: ${res.score}%`)
      const [qs] = await Promise.all([assessmentsApi.quizzes(courseId)])
      setQuizzes(qs)
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setSubmittingAttempt(false)
    }
  }

  function toggleOption(question: QuizQuestion, optionId: string) {
    if (!attemptState) return
    const current = attemptState.answers[question.id]?.selected || []
    let selected: string[]
    if (question.question_type === 'mcq') {
      selected = [optionId]
    } else {
      selected = current.includes(optionId) ? current.filter((x) => x !== optionId) : [...current, optionId]
    }
    setAttemptState({
      ...attemptState,
      answers: { ...attemptState.answers, [question.id]: { ...attemptState.answers[question.id], selected } },
    })
  }

  function setTextAnswer(questionId: string, text: string) {
    if (!attemptState) return
    setAttemptState({
      ...attemptState,
      answers: { ...attemptState.answers, [questionId]: { ...attemptState.answers[questionId], text } },
    })
  }

  async function submitAssignment(assignmentId: string) {
    const content = (submissionText[assignmentId] || '').trim()
    if (!content) return toast.error('Write your answer first')
    try {
      await assessmentsApi.submitAssignment(assignmentId, { content })
      toast.success('Assignment submitted!')
      const asg = await assessmentsApi.assignments(courseId)
      setAssignments(asg)
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  async function createThread() {
    if (!newThreadTitle.trim()) return toast.error('Add a thread title')
    try {
      await communityApi.createThread(courseId, { title: newThreadTitle.trim(), content: newThreadContent.trim() })
      setNewThreadTitle('')
      setNewThreadContent('')
      setThreads(await communityApi.threads(courseId))
      toast.success('Thread posted')
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  async function openThread(id: string) {
    try {
      setThread(await communityApi.thread(id))
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  async function postReply() {
    if (!thread || !replyText.trim()) return
    try {
      await communityApi.addPost(thread.id, replyText.trim())
      setReplyText('')
      setThread(await communityApi.thread(thread.id))
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  async function reportPost(id: string) {
    try {
      await communityApi.reportPost(id)
      toast.success('Post reported to moderators')
      if (thread) setThread(await communityApi.thread(thread.id))
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  if (loading) {
    return (
      <div className="flex justify-center py-24">
        <div className="h-10 w-10 animate-spin rounded-full border-b-2 border-primary-600" />
      </div>
    )
  }

  if (!course) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
        <p className="text-slate-600">Course not found.</p>
        <Link to="/app/catalog" className="mt-4 inline-block text-primary-600">Back to catalog</Link>
      </div>
    )
  }

  const progress = Number(enrollment?.progress_percent || 0)
  const activeDone = activeLecture ? completedIds.has(activeLecture.id) || false : false

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <Link to="/app/catalog" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
          <ArrowLeft className="h-4 w-4" /> Back to catalog
        </Link>
        <div className="mt-3 flex flex-col justify-between gap-4 md:flex-row md:items-start">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">{course.title}</h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-600">{course.description}</p>
            <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-slate-500">
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600">{course.category}</span>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 capitalize text-slate-600">{course.difficulty}</span>
              <span className="flex items-center gap-1"><Star className="h-3 w-3 fill-amber-400 text-amber-400" />{course.rating?.toFixed(1)}</span>
              <span className="flex items-center gap-1"><Users className="h-3 w-3" />{course.students_count} students</span>
              <span className="flex items-center gap-1"><Clock className="h-3 w-3" />{lectures.length} lectures</span>
              <span>By {course.instructor_name}</span>
            </div>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            {isStudent && enrollment && (
              <Link to={`/app/courses/${courseId}/tutor`} className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-primary-700">
                <Sparkles className="h-4 w-4" /> AI Tutor
              </Link>
            )}
            {isStudent && !enrollment && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                You are not enrolled in this course. Your instructor must enroll you.
              </div>
            )}
          </div>
        </div>
        {enrollment && (
          <div className="mt-5">
            <div className="mb-1.5 flex items-center justify-between text-xs text-slate-500">
              <span>Your progress</span>
              <span className="font-semibold text-slate-700">{Math.round(progress)}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full bg-primary-600 transition-all" style={{ width: `${Math.min(100, progress)}%` }} />
            </div>
          </div>
        )}
      </div>

      {announcements.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
          <div className="text-xs font-semibold uppercase tracking-wide text-amber-700">Announcements</div>
          <div className="mt-2 space-y-1.5">
            {announcements.slice(0, 2).map((a) => (
              <p key={a.id} className="text-sm text-amber-900"><span className="font-medium">{a.author_name}:</span> {a.content}</p>
            ))}
          </div>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[300px_1fr]">
        {/* Sidebar */}
        <aside className="rounded-xl border border-slate-200 bg-white p-4 h-fit">
          <h2 className="mb-3 px-1 text-sm font-semibold uppercase tracking-wide text-slate-500">Course content</h2>
          <div className="space-y-4 max-h-[600px] overflow-y-auto pr-1">
            {(course.modules || []).map((mod, idx) => (
              <div key={mod.id}>
                <div className="px-1 text-xs font-semibold text-slate-700">Module {idx + 1}: {mod.title}</div>
                <div className="mt-1.5 space-y-1">
                  {(mod.lectures || []).map((lec) => {
                    const active = activeLecture?.id === lec.id
                    const done = completedIds.has(lec.id)
                    return (
                      <button
                        key={lec.id}
                        onClick={() => setActiveLecture(lec)}
                        className={`flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm transition-colors ${
                          active ? 'bg-primary-50 text-primary-700' : 'text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {done ? <CheckCircle2 className="h-4 w-4 flex-shrink-0 text-emerald-500" /> : <PlayCircle className="h-4 w-4 flex-shrink-0 text-slate-400" />}
                        <span className="flex-1 truncate">{lec.title}</span>
                        <span className="text-[11px] text-slate-400">{fmtTime(lec.duration_seconds)}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        </aside>

        {/* Main */}
        <div className="min-w-0">
          <div className="mb-4 flex flex-wrap gap-2 border-b border-slate-200">
            {([
              ['lectures', 'Lectures'],
              ['quizzes', 'Quizzes'],
              ['assignments', 'Assignments'],
              ['forum', 'Discussion'],
            ] as [Tab, string][]).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setTab(key)}
                className={`px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors ${
                  tab === key ? 'border-primary-600 text-primary-700' : 'border-transparent text-slate-500 hover:text-slate-700'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Lectures tab */}
          {tab === 'lectures' && activeLecture && (
            <div className="space-y-5">
              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4">
                  <div>
                    <h2 className="text-lg font-semibold text-slate-900">{activeLecture.title}</h2>
                    <p className="text-xs text-slate-500">Duration {fmtTime(activeLecture.duration_seconds)}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button onClick={summarize} disabled={summarizing} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">
                      <Sparkles className="h-3.5 w-3.5 text-primary-600" /> {summarizing ? 'Summarizing…' : 'AI summary'}
                    </button>
                    <button onClick={loadFlashcards} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
                      <Layers className="h-3.5 w-3.5 text-primary-600" /> Flashcards
                    </button>
                  </div>
                </div>

                <div className="bg-slate-950">
                  {activeLecture.video_url ? (
                    <video
                      ref={videoRef}
                      key={activeLecture.id}
                      src={activeLecture.video_url}
                      controls
                      className="aspect-video w-full bg-black"
                      poster=""
                      onTimeUpdate={(e) => setCurrentTime((e.target as HTMLVideoElement).currentTime)}
                      onLoadedMetadata={(e) => {
                        const v = e.target as HTMLVideoElement
                        const saved = progressList.find((p) => p.lecture_id === activeLecture.id)?.watched_seconds
                        if (saved && saved > 5 && saved < (v.duration || 99999) - 5) v.currentTime = saved
                        v.playbackRate = playbackRate
                      }}
                    />
                  ) : (
                    <div className="flex aspect-video w-full items-center justify-center bg-slate-900 text-slate-400">
                      <div className="text-center">
                        <PlayCircle className="mx-auto h-14 w-14" />
                        <p className="mt-2 text-sm">Video for this lecture is not uploaded yet. Read the transcript below.</p>
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-4 py-3">
                  <div className="flex items-center gap-1.5 text-xs text-slate-500">
                    Speed:
                    {[0.75, 1, 1.25, 1.5, 2].map((rate) => (
                      <button
                        key={rate}
                        onClick={() => {
                          setPlaybackRate(rate)
                          if (videoRef.current) videoRef.current.playbackRate = rate
                        }}
                        className={`rounded px-2 py-1 text-xs ${playbackRate === rate ? 'bg-primary-100 font-semibold text-primary-700' : 'text-slate-500 hover:bg-slate-100'}`}
                      >
                        {rate}x
                      </button>
                    ))}
                  </div>
                  <div className="ml-auto flex items-center gap-2">
                    {isStudent && enrollment && (
                      <>
                        <button onClick={addBookmark} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
                          <BookmarkIcon className="h-3.5 w-3.5" /> Bookmark {fmtTime(currentTime)}
                        </button>
                        <button
                          onClick={markComplete}
                          disabled={activeDone}
                          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${
                            activeDone ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-primary-600 text-white hover:bg-primary-700'
                          }`}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> {activeDone ? 'Completed' : 'Mark complete'}
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {activeLecture.transcript && (
                  <div className="p-4">
                    <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Transcript</div>
                    <p className="max-h-48 overflow-y-auto whitespace-pre-line text-sm leading-relaxed text-slate-700">{activeLecture.transcript}</p>
                  </div>
                )}
              </div>

              {summary && (
                <div className="rounded-xl border border-primary-200 bg-primary-50 p-5">
                  <div className="flex items-center justify-between">
                    <h3 className="flex items-center gap-2 font-semibold text-primary-800"><Sparkles className="h-4 w-4" /> AI Summary</h3>
                    <button onClick={() => setSummary(null)} className="text-primary-600"><X className="h-4 w-4" /></button>
                  </div>
                  <p className="mt-2 text-sm text-primary-900">{summary.summary}</p>
                  <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-primary-900">
                    {summary.key_points.map((k, i) => <li key={i}>{k}</li>)}
                  </ul>
                </div>
              )}

              {showCards && (
                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="flex items-center gap-2 font-semibold text-slate-900"><Layers className="h-4 w-4 text-primary-600" /> Flashcards</h3>
                    <button onClick={() => setShowCards(false)} className="text-slate-400 hover:text-slate-600"><X className="h-4 w-4" /></button>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {flashcards.map((c) => (
                      <button
                        key={c.id}
                        onClick={() => setRevealed((r) => ({ ...r, [c.id]: !r[c.id] }))}
                        className="rounded-lg border border-slate-200 p-4 text-left hover:border-primary-300"
                      >
                        <div className="text-xs font-semibold uppercase text-slate-400">Question</div>
                        <div className="mt-1 text-sm font-medium text-slate-800">{c.question}</div>
                        {revealed[c.id] && <div className="mt-3 border-t border-dashed border-slate-200 pt-2 text-sm text-slate-600">{c.answer}</div>}
                        {!revealed[c.id] && <div className="mt-2 text-xs text-primary-600">Click to reveal answer</div>}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {isStudent && enrollment && (
                <div className="grid gap-5 md:grid-cols-2">
                  <div className="rounded-xl border border-slate-200 bg-white p-5">
                    <h3 className="flex items-center gap-2 font-semibold text-slate-900"><NotebookPen className="h-4 w-4 text-primary-600" /> Notes</h3>
                    <div className="mt-3 flex gap-2">
                      <input
                        value={noteText}
                        onChange={(e) => setNoteText(e.target.value)}
                        placeholder={`Take a note at ${fmtTime(currentTime)}…`}
                        className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-primary-500 focus:ring-2 focus:ring-primary-500"
                      />
                      <button onClick={addNote} className="rounded-lg bg-primary-600 px-3 py-2 text-sm font-medium text-white hover:bg-primary-700">Save</button>
                    </div>
                    <div className="mt-3 space-y-2 max-h-56 overflow-y-auto">
                      {notes.length === 0 && <p className="text-sm text-slate-500">No notes for this lecture yet.</p>}
                      {notes.map((n) => (
                        <button
                          key={n.id}
                          onClick={() => { if (videoRef.current) videoRef.current.currentTime = n.timestamp_seconds }}
                          className="block w-full rounded-lg bg-slate-50 p-3 text-left hover:bg-slate-100"
                        >
                          <div className="text-xs font-semibold text-primary-600">{fmtTime(n.timestamp_seconds)}</div>
                          <div className="mt-0.5 text-sm text-slate-700">{n.content}</div>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white p-5">
                    <h3 className="flex items-center gap-2 font-semibold text-slate-900"><BookmarkIcon className="h-4 w-4 text-primary-600" /> Bookmarks</h3>
                    <div className="mt-3 space-y-2 max-h-64 overflow-y-auto">
                      {bookmarks.length === 0 && <p className="text-sm text-slate-500">No bookmarks yet. Use the button near the video.</p>}
                      {bookmarks.map((b) => (
                        <button
                          key={b.id}
                          onClick={() => { if (videoRef.current) videoRef.current.currentTime = b.timestamp_seconds }}
                          className="flex w-full items-center justify-between rounded-lg bg-slate-50 p-3 text-left hover:bg-slate-100"
                        >
                          <span className="text-sm font-medium text-slate-700">Saved position {fmtTime(b.timestamp_seconds)}</span>
                          <ChevronRight className="h-4 w-4 text-slate-400" />
                        </button>
                      ))}
                    </div>
                    {isStudent && enrollment && (
                      <Link to={`/app/courses/${courseId}/tutor`} className="mt-4 inline-flex items-center gap-2 text-sm font-medium text-primary-600 hover:text-primary-700">
                        <HelpCircle className="h-4 w-4" /> Ask the AI tutor about this lecture
                      </Link>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'lectures' && !activeLecture && (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-slate-500">
              This course has no lectures yet.
            </div>
          )}

          {/* Quizzes tab */}
          {tab === 'quizzes' && (
            <div className="space-y-4">
              {!enrollment && isStudent && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">Enroll in this course to attempt quizzes.</div>
              )}
              {attemptState ? (
                <div className="rounded-xl border border-slate-200 bg-white p-6">
                  <div className="mb-4 flex items-center justify-between">
                    <h2 className="text-lg font-semibold text-slate-900">{attemptState.title}</h2>
                    <button onClick={() => { setAttemptState(null); setAttemptResult(null) }} className="text-slate-400 hover:text-slate-600"><X className="h-5 w-5" /></button>
                  </div>
                  {!attemptResult ? (
                    <>
                      <div className="space-y-5">
                        {attemptState.questions.map((q, idx) => (
                          <div key={q.id} className="rounded-lg border border-slate-200 p-4">
                            <div className="flex items-start justify-between gap-2">
                              <p className="font-medium text-slate-800">{idx + 1}. {q.question_text}</p>
                              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] uppercase text-slate-500">{q.question_type.replace('_', ' ')}</span>
                            </div>
                            {q.question_type === 'short_answer' ? (
                              <>
                                <textarea
                                  value={attemptState.answers[q.id]?.text || ''}
                                  onChange={(e) => setTextAnswer(q.id, e.target.value)}
                                  rows={2}
                                  placeholder="Write your answer (reviewed by instructor)"
                                  className="mt-3 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                                />
                                <p className="mt-1 text-xs text-slate-400">Short answers go to manual review.</p>
                              </>
                            ) : (
                              <div className="mt-3 space-y-2">
                                {q.options.map((o) => {
                                  const selected = attemptState.answers[q.id]?.selected?.includes(o.id)
                                  return (
                                    <label key={o.id} className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm hover:bg-slate-50">
                                      <input
                                        type={q.question_type === 'multi_select' ? 'checkbox' : 'radio'}
                                        name={q.id}
                                        checked={!!selected}
                                        onChange={() => toggleOption(q, o.id)}
                                      />
                                      <span className="text-slate-700">{o.option_text}</span>
                                    </label>
                                  )
                                })}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                      <button onClick={submitQuiz} disabled={submittingAttempt} className="mt-5 rounded-lg bg-primary-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-50">
                        {submittingAttempt ? 'Grading…' : 'Submit quiz'}
                      </button>
                    </>
                  ) : (
                    <div>
                      <div className="rounded-lg bg-primary-50 p-5 text-center">
                        <div className="text-4xl font-bold text-primary-700">{attemptResult.score}%</div>
                        <p className="mt-1 text-sm text-primary-800">{attemptResult.correct} of {attemptResult.total} objective questions correct</p>
                        {attemptResult.pending_review > 0 && <p className="mt-1 text-xs text-primary-700">{attemptResult.pending_review} short answer(s) are waiting for instructor review.</p>}
                      </div>
                      <div className="mt-4 space-y-2">
                        {attemptState.questions.map((q, idx) => {
                          const r = attemptResult.results.find((x) => x.question_id === q.id)
                          return (
                            <div key={q.id} className="rounded-lg border border-slate-200 p-3 text-sm">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-medium text-slate-800">{idx + 1}. {q.question_text}</span>
                                {r?.is_correct === null ? (
                                  <span className="text-xs font-medium text-amber-600">Pending review</span>
                                ) : r?.is_correct ? (
                                  <span className="text-xs font-medium text-emerald-600">Correct</span>
                                ) : (
                                  <span className="text-xs font-medium text-red-600">Incorrect</span>
                                )}
                              </div>
                              {r && r.is_correct === false && (
                                <div className="mt-1 text-xs text-slate-500">Correct option(s): {q.options.filter((o) => r.correct_option_ids.includes(o.id)).map((o) => o.option_text).join(', ')}</div>
                              )}
                            </div>
                          )
                        })}
                      </div>
                      <button onClick={() => { setAttemptState(null); setAttemptResult(null) }} className="mt-4 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Back to quizzes</button>
                    </div>
                  )}
                </div>
              ) : quizzes.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-slate-500">No quizzes published for this course yet.</div>
              ) : (
                quizzes.map((quiz) => (
                  <div key={quiz.id} className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-semibold text-slate-900">{quiz.title}</h3>
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${quiz.status === 'published' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>{quiz.status}</span>
                        {quiz.is_ai_generated && <span className="rounded-full bg-primary-50 px-2 py-0.5 text-[11px] font-medium text-primary-700">AI draft</span>}
                      </div>
                      <p className="mt-1 text-xs text-slate-500">{quiz.questions_count} questions · {quiz.attempts_count} attempts</p>
                      {quiz.my_best_score !== null && quiz.my_best_score !== undefined && (
                        <p className="mt-1 text-xs font-medium text-primary-600">Your best score: {quiz.my_best_score}%</p>
                      )}
                    </div>
                    <div>
                      {quiz.status === 'published' && isStudent && enrollment && (
                        <button onClick={() => startQuiz(quiz)} className="rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700">Start quiz</button>
                      )}
                      {quiz.status === 'draft' && <span className="text-xs text-slate-400">Draft — not visible to students</span>}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* Assignments tab */}
          {tab === 'assignments' && (
            <div className="space-y-4">
              {assignments.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-slate-500">No assignments yet.</div>
              ) : (
                assignments.map((a) => (
                  <div key={a.id} className="rounded-xl border border-slate-200 bg-white p-5">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-semibold text-slate-900">{a.title}</h3>
                      {a.due_date && <span className="text-xs text-slate-500">Due {new Date(a.due_date).toLocaleDateString()}</span>}
                    </div>
                    <p className="mt-2 text-sm text-slate-600">{a.instructions}</p>
                    {a.rubric && Object.keys(a.rubric).length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {Object.entries(a.rubric).map(([k, v]) => (
                          <span key={k} className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{k.replace('_', ' ')}: {String(v)}%</span>
                        ))}
                      </div>
                    )}
                    {a.my_submission ? (
                      <div className="mt-4 rounded-lg bg-slate-50 p-4">
                        <div className="text-xs font-semibold uppercase text-slate-500">Your submission</div>
                        <p className="mt-1 whitespace-pre-line text-sm text-slate-700">{a.my_submission.content}</p>
                        {a.my_submission.grade !== null && a.my_submission.grade !== undefined ? (
                          <div className="mt-2 text-sm font-medium text-emerald-700">Grade: {a.my_submission.grade}{a.my_submission.feedback ? ` — ${a.my_submission.feedback}` : ''}</div>
                        ) : (
                          <div className="mt-2 text-xs text-amber-600">Awaiting instructor grading</div>
                        )}
                      </div>
                    ) : isStudent && enrollment ? (
                      <div className="mt-4">
                        <textarea
                          value={submissionText[a.id] || ''}
                          onChange={(e) => setSubmissionText({ ...submissionText, [a.id]: e.target.value })}
                          rows={3}
                          placeholder="Write your answer or paste a link to your file…"
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        />
                        <button onClick={() => submitAssignment(a.id)} className="mt-2 rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700">Submit assignment</button>
                      </div>
                    ) : !enrollment && isStudent ? (
                      <p className="mt-3 text-xs text-amber-600">Enroll in this course to submit assignments.</p>
                    ) : null}
                  </div>
                ))
              )}
            </div>
          )}

          {/* Forum tab */}
          {tab === 'forum' && (
            <div className="space-y-4">
              {thread ? (
                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <button onClick={() => setThread(null)} className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700"><ArrowLeft className="h-4 w-4" /> All threads</button>
                  <h3 className="mt-2 text-lg font-semibold text-slate-900">{thread.title}</h3>
                  <p className="text-xs text-slate-500">Started by {thread.author_name}</p>
                  <div className="mt-4 space-y-3">
                    {(thread.posts || []).map((p) => (
                      <div key={p.id} className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-medium text-slate-700">{p.author_name}</span>
                          <span className="text-xs text-slate-400">{new Date(p.created_at).toLocaleString()}</span>
                        </div>
                        <p className="mt-1.5 text-sm text-slate-700">{p.content}</p>
                        <div className="mt-2 flex items-center gap-3">
                          {p.is_flagged && <span className="text-xs font-medium text-red-600">Reported</span>}
                          {p.user_id !== user?.id && !p.is_flagged && (
                            <button onClick={() => reportPost(p.id)} className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-red-600"><Flag className="h-3 w-3" /> Report</button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-4 flex gap-2">
                    <input value={replyText} onChange={(e) => setReplyText(e.target.value)} placeholder="Write a reply…" className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                    <button onClick={postReply} className="inline-flex items-center gap-1.5 rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700"><Send className="h-4 w-4" /> Reply</button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="rounded-xl border border-slate-200 bg-white p-5">
                    <h3 className="flex items-center gap-2 font-semibold text-slate-900"><MessageSquare className="h-4 w-4 text-primary-600" /> Start a discussion</h3>
                    <input value={newThreadTitle} onChange={(e) => setNewThreadTitle(e.target.value)} placeholder="Thread title" className="mt-3 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                    <textarea value={newThreadContent} onChange={(e) => setNewThreadContent(e.target.value)} rows={2} placeholder="Describe your question (optional)" className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                    <button onClick={createThread} className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700"><Plus className="h-4 w-4" /> Post thread</button>
                  </div>
                  {threads.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-slate-500">No discussions yet. Start the first one.</div>
                  ) : (
                    threads.map((t) => (
                      <button key={t.id} onClick={() => openThread(t.id)} className="block w-full rounded-xl border border-slate-200 bg-white p-4 text-left hover:border-primary-300">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-slate-900">{t.title}</span>
                          <span className="text-xs text-slate-400">{t.posts_count} posts</span>
                        </div>
                        <p className="mt-1 line-clamp-1 text-sm text-slate-500">{t.first_post}</p>
                        <p className="mt-1 text-xs text-slate-400">By {t.author_name}</p>
                      </button>
                    ))
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {enrollment && progress >= 100 && isStudent && <CertificateBox courseTitle={course.title} />}
    </div>
  )
}

function CertificateBox({ courseTitle }: { courseTitle: string }) {
  const { token } = useAuth()
  const [cert, setCert] = useState<any>(null)
  useEffect(() => {
    engagementApi.certificates().then((list) => {
      const c = list.find((x) => x.course_title === courseTitle)
      setCert(c || null)
    }).catch(() => {})
  }, [courseTitle])
  if (!cert) return null
  const downloadUrl = `${API_ROOT}/certificates/${cert.id}/download?token=${encodeURIComponent(token || '')}`
  return (
    <div className="flex flex-col items-start justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-5 sm:flex-row sm:items-center">
      <div>
        <div className="font-semibold text-emerald-900">Course completed — certificate ready</div>
        <div className="text-sm text-emerald-700">Download your certificate of completion for {courseTitle}.</div>
      </div>
      <a href={downloadUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700">
        <Download className="h-4 w-4" /> Download certificate
      </a>
    </div>
  )
}
