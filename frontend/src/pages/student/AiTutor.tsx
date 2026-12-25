import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { coursesApi, aiApi } from '../../services/api'
import type { ChatMessage, ChatSession, Course, Lecture } from '../../types'
import ReactMarkdown from 'react-markdown'
import {
  ArrowLeft, BookOpen, Clock, FileText, GraduationCap, Loader2, Send, Sparkles, Wand2,
} from 'lucide-react'
import toast from 'react-hot-toast'
import { useAuth } from '../../hooks/useAuth'

const MODES = [
  { value: 'beginner', label: 'Beginner' },
  { value: 'intermediate', label: 'Intermediate' },
  { value: 'advanced', label: 'Advanced' },
] as const

function fmtTime(sec?: number | null) {
  const s = Math.max(0, Math.floor(sec || 0))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export default function StudentAiTutor() {
  const { courseId = '' } = useParams()
  const { hasRole } = useAuth()
  const isInstructor = hasRole('instructor') || hasRole('super_admin')

  const [course, setCourse] = useState<Course | null>(null)
  const [session, setSession] = useState<ChatSession | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [mode, setMode] = useState<'beginner' | 'intermediate' | 'advanced'>('intermediate')
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [loading, setLoading] = useState(true)
  const [selectedLecture, setSelectedLecture] = useState<Lecture | null>(null)
  const [summary, setSummary] = useState<any>(null)
  const [busyAction, setBusyAction] = useState<string | null>(null)
  const bottomRef = useRef<HTMLDivElement | null>(null)

  const lectures = (course?.modules || []).flatMap((m) => m.lectures || [])

  useEffect(() => {
    async function init() {
      try {
        const c = await coursesApi.get(courseId)
        setCourse(c)
        const first = (c.modules || [])[0]?.lectures?.[0] || null
        setSelectedLecture(first)
        const sessions = await aiApi.sessions(courseId)
        if (sessions.length > 0) {
          const s = sessions[sessions.length - 1]
          setSession(s)
          setMessages(s.messages || [])
          setMode(s.mode || 'intermediate')
        }
      } catch (err: any) {
        toast.error(err.message)
      } finally {
        setLoading(false)
      }
    }
    init()
  }, [courseId])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, sending])

  async function ensureSession() {
    if (session) return session
    const s = await aiApi.createSession(courseId, mode)
    setSession(s)
    return s
  }

  async function changeMode(next: 'beginner' | 'intermediate' | 'advanced') {
    setMode(next)
    if (session) {
      try {
        await aiApi.setMode(session.id, next)
      } catch {
        /* ignore */
      }
    }
  }

  async function send(text?: string) {
    const content = (text ?? input).trim()
    if (!content || sending) return
    setInput('')
    setSending(true)
    const optimistic: ChatMessage = {
      id: `temp-${Date.now()}`,
      role: 'user',
      content,
      created_at: new Date().toISOString(),
    }
    setMessages((m) => [...m, optimistic])
    try {
      const s = await ensureSession()
      const reply: any = await aiApi.sendMessage(s.id, content)
      setMessages((m) => [
        ...m.filter((x) => x.id !== optimistic.id),
        reply.user_message || optimistic,
        { id: reply.id, role: 'assistant', content: reply.content, sources: reply.sources, mode: reply.mode, created_at: reply.created_at },
      ])
    } catch (err: any) {
      setMessages((m) => m.filter((x) => x.id !== optimistic.id))
      toast.error(err.message)
    } finally {
      setSending(false)
    }
  }

  async function summarize() {
    if (!selectedLecture) return
    setBusyAction('summary')
    try {
      const res = await aiApi.summarizeLecture(selectedLecture.id)
      setSummary(res)
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setBusyAction(null)
    }
  }

  async function generateQuiz() {
    if (!selectedLecture) return
    setBusyAction('quiz')
    try {
      const quiz = await aiApi.generateQuiz(selectedLecture.id, 5)
      toast.success(`Draft quiz "${quiz.title}" created with ${quiz.questions?.length || 0} questions`)
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setBusyAction(null)
    }
  }

  const suggestions = [
    'Explain the main idea of this lecture in simple words.',
    'What is gradient descent and how does the learning rate affect it?',
    'Why do we use mean squared error for linear regression?',
  ]

  if (loading) {
    return (
      <div className="flex justify-center py-24">
        <div className="h-10 w-10 animate-spin rounded-full border-b-2 border-primary-600" />
      </div>
    )
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <Link to={`/app/courses/${courseId}`} className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
            <ArrowLeft className="h-4 w-4" /> Back to course
          </Link>
          <h1 className="mt-2 flex items-center gap-2 text-2xl font-bold text-slate-900">
            <Sparkles className="h-6 w-6 text-primary-600" /> AI Tutor
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Answers are grounded in <span className="font-medium text-slate-800">{course?.title}</span> with cited sources.
          </p>
        </div>
        <div className="flex rounded-lg border border-slate-200 bg-white p-1">
          {MODES.map((m) => (
            <button
              key={m.value}
              onClick={() => changeMode(m.value)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium ${mode === m.value ? 'bg-primary-600 text-white' : 'text-slate-600 hover:bg-slate-50'}`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_300px]">
        {/* Chat */}
        <div className="flex min-h-[600px] flex-col rounded-xl border border-slate-200 bg-white">
          <div className="flex-1 space-y-4 overflow-y-auto p-5 max-h-[600px]">
            {messages.length === 0 && (
              <div className="py-8 text-center">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-primary-50">
                  <Sparkles className="h-7 w-7 text-primary-600" />
                </div>
                <h2 className="mt-4 text-lg font-semibold text-slate-900">Ask anything about this course</h2>
                <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
                  I only answer from the course lectures and show the exact sources. Try one of these questions:
                </p>
                <div className="mt-5 flex flex-wrap justify-center gap-2">
                  {suggestions.map((s) => (
                    <button key={s} onClick={() => send(s)} className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-700 hover:border-primary-300 hover:text-primary-700">
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((m) => (
              <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm ${m.role === 'user' ? 'bg-primary-600 text-white' : 'bg-slate-50 text-slate-800 border border-slate-200'}`}>
                  {m.role === 'assistant' ? (
                    <div className="prose prose-sm max-w-none prose-p:my-1.5 prose-ul:my-1.5">
                      <ReactMarkdown>{m.content}</ReactMarkdown>
                    </div>
                  ) : (
                    <p className="whitespace-pre-line">{m.content}</p>
                  )}
                  {m.role === 'assistant' && m.sources && m.sources.length > 0 && (
                    <div className="mt-3 border-t border-slate-200 pt-2">
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Sources</div>
                      <div className="mt-1.5 space-y-1.5">
                        {m.sources.map((s, i) => (
                          <div key={i} className="flex items-start gap-2 rounded-lg bg-white p-2 border border-slate-100">
                            <FileText className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-primary-600" />
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 text-xs font-medium text-slate-700">
                                <span>{s.lecture_title}</span>
                                <span className="flex items-center gap-0.5 text-slate-400"><Clock className="h-3 w-3" />{fmtTime(s.timestamp_seconds)}</span>
                              </div>
                              <p className="mt-0.5 line-clamp-2 text-[11px] text-slate-500">{s.text}</p>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ))}

            {sending && (
              <div className="flex justify-start">
                <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-500">
                  <Loader2 className="h-4 w-4 animate-spin" /> Thinking using course material…
                </div>
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault()
              send()
            }}
            className="border-t border-slate-200 p-3"
          >
            <div className="flex items-end gap-2">
              <textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    send()
                  }
                }}
                rows={1}
                placeholder="Ask about the course material…"
                className="flex-1 resize-none rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-primary-500 focus:ring-2 focus:ring-primary-500"
              />
              <button type="submit" disabled={sending || !input.trim()} className="inline-flex items-center gap-2 rounded-lg bg-primary-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-50">
                <Send className="h-4 w-4" /> Send
              </button>
            </div>
          </form>
        </div>

        {/* Side panel */}
        <aside className="space-y-5">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-slate-500">
              <BookOpen className="h-4 w-4" /> Lecture tools
            </h2>
            <select
              value={selectedLecture?.id || ''}
              onChange={(e) => {
                const l = lectures.find((x) => x.id === e.target.value) || null
                setSelectedLecture(l)
                setSummary(null)
              }}
              className="mt-3 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              {lectures.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}
            </select>
            <div className="mt-3 space-y-2">
              <button onClick={summarize} disabled={busyAction !== null} className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">
                <Wand2 className="h-4 w-4 text-primary-600" /> {busyAction === 'summary' ? 'Summarizing…' : 'Summarize lecture'}
              </button>
              {isInstructor && (
                <button onClick={generateQuiz} disabled={busyAction !== null} className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">
                  <GraduationCap className="h-4 w-4 text-primary-600" /> {busyAction === 'quiz' ? 'Generating…' : 'Generate quiz draft'}
                </button>
              )}
            </div>
            {summary && (
              <div className="mt-4 rounded-lg bg-primary-50 p-3 text-sm">
                <div className="text-xs font-semibold uppercase text-primary-700">Summary</div>
                <p className="mt-1 text-primary-900">{summary.summary}</p>
                <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-primary-900">
                  {summary.key_points?.map((k: string, i: number) => <li key={i}>{k}</li>)}
                </ul>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">How it works</h2>
            <ul className="mt-3 space-y-2 text-xs text-slate-600">
              <li>1. Your question is matched to the best matching lecture passages.</li>
              <li>2. The tutor answers only from those passages.</li>
              <li>3. Every answer lists its sources with lecture titles.</li>
              <li>4. If the course does not cover a topic, the tutor says so.</li>
            </ul>
            <div className="mt-3 rounded-lg bg-slate-50 p-3 text-[11px] text-slate-500">
              Mode: <span className="font-semibold capitalize text-slate-700">{mode}</span>. The answer depth changes with the selected mode.
            </div>
          </div>
        </aside>
      </div>
    </div>
  )
}
