import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { coursesApi, assessmentsApi, aiApi, communityApi, adminApi } from '../../services/api'
import type { Announcement, Course, Module, Quiz, Thread, User } from '../../types'
import {
  ArrowLeft, BookOpen, CheckCircle2, ChevronDown, ChevronUp, Layers, Megaphone, MessageSquare, Plus, Save, Send, Sparkles, Users, Wand2,
} from 'lucide-react'
import toast from 'react-hot-toast'
import { useAuth } from '../../hooks/useAuth'

const CATEGORIES = ['Data Science', 'Web Development', 'Cloud', 'Design', 'Business', 'General']
const LEVELS = ['beginner', 'intermediate', 'advanced']

export default function InstructorCourseEditor() {
  const { courseId } = useParams()
  const navigate = useNavigate()
  const isNew = !courseId

  const [course, setCourse] = useState<Course | null>(null)
  const [form, setForm] = useState({ title: '', description: '', category: 'Data Science', difficulty: 'beginner', price: 0, thumbnail_url: '' })
  const [modules, setModules] = useState<Module[]>([])
  const [quizzes, setQuizzes] = useState<Quiz[]>([])
  const [announcements, setAnnouncements] = useState<Announcement[]>([])
  const [loading, setLoading] = useState(!isNew)
  const [saving, setSaving] = useState(false)

  const [newModuleTitle, setNewModuleTitle] = useState('')
  const [openLectureForm, setOpenLectureForm] = useState<string | null>(null)
  const [lectureForm, setLectureForm] = useState({ title: '', transcript: '', duration_seconds: '' })
  const [expandedModule, setExpandedModule] = useState<string | null>(null)

  // AI busy state per lecture
  const [busyLecture, setBusyLecture] = useState<string | null>(null)

  // Material upload
  const [materialFile, setMaterialFile] = useState<File | null>(null)
  const [materialModuleId, setMaterialModuleId] = useState<string>('')
  const [uploadingMaterial, setUploadingMaterial] = useState(false)

  // Manual quiz builder
  const [showQuizForm, setShowQuizForm] = useState(false)
  const [quizForm, setQuizForm] = useState({
    module_id: '', title: '',
    question_text: '', question_type: 'mcq',
    options: ['', '', '', ''], correct: 0,
  })

  const [announcementText, setAnnouncementText] = useState('')

  // Students to enroll at creation
  const [allUsers, setAllUsers] = useState<User[]>([])
  const [userSearch, setUserSearch] = useState('')
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([])

  // Course discussion (instructor + students in this course)
  const [chatThreads, setChatThreads] = useState<Thread[]>([])
  const [activeChatThread, setActiveChatThread] = useState<Thread | null>(null)
  const [newChatTitle, setNewChatTitle] = useState('')
  const [newChatContent, setNewChatContent] = useState('')
  const [chatReply, setChatReply] = useState('')

  async function loadCourse(id: string) {
    const c = await coursesApi.get(id)
    setCourse(c)
    setModules(c.modules || [])
    setExpandedModule(c.modules?.[0]?.id || null)
    setForm({
      title: c.title || '',
      description: c.description || '',
      category: c.category || 'General',
      difficulty: c.difficulty || 'beginner',
      price: c.price || 0,
      thumbnail_url: c.thumbnail_url || '',
    })
    const [qs, anns] = await Promise.all([
      assessmentsApi.quizzes(id).catch(() => []),
      learningAnnouncements(id),
    ])
    setQuizzes(qs)
    setAnnouncements(anns)
    if (qs.length === 0 && c.modules?.length) {
      setQuizForm((f) => ({ ...f, module_id: c.modules![0].id }))
    } else {
      setQuizForm((f) => ({ ...f, module_id: f.module_id || c.modules?.[0]?.id || '' }))
    }
  }

  async function learningAnnouncements(id: string) {
    try {
      const { learningApi } = await import('../../services/api')
      return await learningApi.announcements(id)
    } catch {
      return []
    }
  }

  useEffect(() => {
    if (!courseId) return
    setLoading(true)
    loadCourse(courseId)
      .then(() => loadChatThreads())
      .catch((err) => toast.error(err.message))
      .finally(() => setLoading(false))
  }, [courseId])

  useEffect(() => {
    adminApi
      .users(undefined)
      .then((us) => setAllUsers(us))
      .catch(() => {})
  }, [])

  async function saveCourse(e: React.FormEvent) {
    e.preventDefault()
    if (!form.title.trim()) return toast.error('Title is required')
    setSaving(true)
    try {
      if (isNew) {
        const created = await coursesApi.create({ ...form, price: Number(form.price), student_ids: selectedStudentIds })
        toast.success('Course created. It is pending super admin approval.')
        navigate(`/app/instructor/courses/${created.id}/edit`, { replace: true })
      } else if (courseId) {
        await coursesApi.update(courseId, { ...form, price: Number(form.price) })
        toast.success('Course saved')
        await loadCourse(courseId)
      }
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setSaving(false)
    }
  }

  async function addModule() {
    if (!courseId || !newModuleTitle.trim()) return
    try {
      await coursesApi.addModule(courseId, newModuleTitle.trim())
      setNewModuleTitle('')
      toast.success('Module added')
      await loadCourse(courseId)
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  async function addLecture(moduleId: string) {
    if (!lectureForm.title.trim()) return toast.error('Lecture title is required')
    try {
      await coursesApi.addLecture(moduleId, {
        title: lectureForm.title.trim(),
        transcript: lectureForm.transcript,
        duration_seconds: lectureForm.duration_seconds ? Number(lectureForm.duration_seconds) : undefined,
      })
      setLectureForm({ title: '', transcript: '', duration_seconds: '' })
      setOpenLectureForm(null)
      toast.success('Lecture added and ready for the AI tutor')
      if (courseId) await loadCourse(courseId)
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  async function uploadMaterial() {
    if (!courseId || !materialFile) return toast.error('Select a file')
    setUploadingMaterial(true)
    try {
      await coursesApi.uploadMaterial(courseId, materialFile, materialModuleId || undefined)
      setMaterialFile(null)
      setMaterialModuleId('')
      toast.success('Material uploaded and ready for the AI tutor')
      if (courseId) await loadCourse(courseId)
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setUploadingMaterial(false)
    }
  }

  async function aiGenerateQuiz(lectureId: string) {
    setBusyLecture(lectureId)
    try {
      const quiz = await aiApi.generateQuiz(lectureId, 5)
      toast.success(`AI draft "${quiz.title}" created (${quiz.questions?.length || 0} questions)`)
      if (courseId) {
        const qs = await assessmentsApi.quizzes(courseId)
        setQuizzes(qs)
      }
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setBusyLecture(null)
    }
  }

  async function summarizeLecture(lectureId: string) {
    setBusyLecture(lectureId)
    try {
      const res = await aiApi.summarizeLecture(lectureId)
      toast.success(`Summary: ${res.summary.slice(0, 140)}…`, { duration: 6000 })
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setBusyLecture(null)
    }
  }

  async function publishQuiz(id: string) {
    try {
      await assessmentsApi.publishQuiz(id)
      toast.success('Quiz published to students')
      if (courseId) setQuizzes(await assessmentsApi.quizzes(courseId))
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  async function createManualQuiz() {
    if (!courseId) return
    if (!quizForm.title.trim() || !quizForm.module_id) return toast.error('Pick a module and add a title')
    if (!quizForm.question_text.trim()) return toast.error('Add a question')
    const questions: any[] = []
    if (quizForm.question_type === 'short_answer') {
      questions.push({ question_text: quizForm.question_text, question_type: 'short_answer', options: [] })
    } else {
      const filled = quizForm.options.filter((o) => o.trim())
      if (filled.length < 2) return toast.error('Add at least two options')
      questions.push({
        question_text: quizForm.question_text,
        question_type: quizForm.question_type,
        options: quizForm.options.map((o, i) => ({ option_text: o, is_correct: i === quizForm.correct })).filter((o) => o.option_text.trim()),
      })
    }
    try {
      await assessmentsApi.createQuiz({ module_id: quizForm.module_id, title: quizForm.title.trim(), questions })
      toast.success('Quiz created as draft')
      setShowQuizForm(false)
      setQuizForm({ ...quizForm, title: '', question_text: '', options: ['', '', '', ''], correct: 0 })
      setQuizzes(await assessmentsApi.quizzes(courseId))
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  async function postAnnouncement() {
    if (!courseId || !announcementText.trim()) return
    try {
      await communityApi.createAnnouncement(courseId, announcementText.trim())
      setAnnouncementText('')
      toast.success('Announcement posted to all enrolled students')
      setAnnouncements(await learningAnnouncements(courseId))
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  async function loadChatThreads() {
    if (!courseId) return
    communityApi
      .threads(courseId)
      .then(setChatThreads)
      .catch(() => {})
  }

  async function createChatThread() {
    if (!courseId || !newChatTitle.trim()) return toast.error('Add a thread title')
    try {
      await communityApi.createThread(courseId, { title: newChatTitle.trim(), content: newChatContent.trim() })
      setNewChatTitle('')
      setNewChatContent('')
      await loadChatThreads()
      toast.success('Thread posted')
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  async function openChatThread(id: string) {
    try {
      setActiveChatThread(await communityApi.thread(id))
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  async function postChatReply() {
    if (!activeChatThread || !chatReply.trim()) return
    try {
      await communityApi.addPost(activeChatThread.id, chatReply.trim())
      setChatReply('')
      setActiveChatThread(await communityApi.thread(activeChatThread.id))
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

  const students = allUsers.filter((u) => (u.roles || []).includes('student'))

  return (
    <div className="space-y-6">
      <div>
        <Link to="/app/instructor" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700"><ArrowLeft className="h-4 w-4" /> Back to workspace</Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold text-slate-900">{isNew ? 'Create a new course' : 'Edit course'}</h1>
          {course && (
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
              course.status === 'approved' ? 'bg-emerald-50 text-emerald-700' : course.status === 'rejected' ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-700'
            }`}>{course.status}</span>
          )}
        </div>
        {course?.status === 'pending' && (
          <p className="mt-1 text-sm text-amber-700">This course is waiting for super admin approval. It will appear in the public catalog once approved.</p>
        )}
      </div>

      {/* Course details */}
      <form onSubmit={saveCourse} className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900"><BookOpen className="h-5 w-5 text-primary-600" /> Course details</h2>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">Title</label>
          <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" placeholder="e.g. Introduction to Python" />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">Description</label>
          <textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} rows={3} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" placeholder="What will students learn?" />
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Category</label>
            <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
              {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Difficulty</label>
            <select value={form.difficulty} onChange={(e) => setForm({ ...form, difficulty: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm capitalize">
              {LEVELS.map((l) => <option key={l} className="capitalize">{l}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Price (USD)</label>
            <input type="number" min={0} value={form.price} onChange={(e) => setForm({ ...form, price: Number(e.target.value) })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
        </div>
        {isNew && (
          <div className="space-y-2">
            <label className="block text-sm font-medium text-slate-700 mb-1">Students to enroll</label>
            <input
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Search students…"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <div className="max-h-48 overflow-y-auto border border-slate-300 rounded-lg p-2 space-y-1">
              {students
                .filter((u) => (u.full_name + ' ' + u.email).toLowerCase().includes(userSearch.toLowerCase()))
                .map((u) => (
                  <label key={u.id} className="flex items-center gap-2 rounded px-2 py-1.5 text-sm cursor-pointer hover:bg-slate-50">
                    <input
                      type="checkbox"
                      checked={selectedStudentIds.includes(u.id)}
                      onChange={(e) => {
                        if (e.target.checked) setSelectedStudentIds([...selectedStudentIds, u.id])
                        else setSelectedStudentIds(selectedStudentIds.filter((id) => id !== u.id))
                      }}
                      className="rounded text-primary-600 focus:ring-primary-500"
                    />
                    <span className="flex-1">{u.full_name}</span>
                    <span className="text-xs text-slate-500">({u.email})</span>
                  </label>
                ))}
            </div>
            {selectedStudentIds.length > 0 && (
              <p className="mt-1 text-xs text-slate-500">{selectedStudentIds.length} student(s) selected. They will be enrolled when the course is created.</p>
            )}
          </div>
        )}

        <div className="mt-5 space-y-3">
          <button type="submit" disabled={saving} className="inline-flex items-center gap-2 rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-50">
            <Save className="h-4 w-4" /> {isNew ? 'Create course' : 'Save changes'}
          </button>
        </div>
      </form>

      {!isNew && courseId && (
        <>
          {/* Modules & lectures */}
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900"><Layers className="h-5 w-5 text-primary-600" /> Modules & lectures</h2>
            <div className="mt-4 flex gap-2">
              <input value={newModuleTitle} onChange={(e) => setNewModuleTitle(e.target.value)} placeholder="New module title" className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              <button onClick={addModule} className="inline-flex items-center gap-1.5 rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700"><Plus className="h-4 w-4" /> Add module</button>
            </div>

            <div className="mt-4 rounded-lg border border-slate-200 p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Plus className="h-4 w-4 text-primary-600" /> Upload material to module
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                {modules.length > 0 ? (
                  <select
                    value={materialModuleId}
                    onChange={(e) => setMaterialModuleId(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="">Select module</option>
                    {modules.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
                  </select>
                ) : (
                  <span className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
                    Will create 'Course Materials' module
                  </span>
                )}
                <input
                  type="file"
                  accept=".txt,.md,.py,.js,.ts,.html,.css,.json,.csv,.log,.xml,.yaml,.yml"
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null
                    setMaterialFile(f)
                    if (f && !materialModuleId && modules.length > 0) setMaterialModuleId(modules[0].id)
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                />
                <button
                  onClick={uploadMaterial}
                  disabled={uploadingMaterial || !materialFile || (modules.length > 0 && !materialModuleId)}
                  className="rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-50"
                >
                  {uploadingMaterial ? 'Uploading…' : 'Upload material'}
                </button>
              </div>
              <p className="text-xs text-slate-500">
                Uploaded text files become lectures with transcripts, so the AI tutor can answer questions from them.
              </p>
            </div>

            <div className="mt-5 space-y-3">
              {modules.length === 0 && <p className="text-sm text-slate-500">No modules yet. Add a module, then add lectures with transcripts so the AI tutor can answer questions.</p>}
              {modules.map((mod, idx) => {
                const expanded = expandedModule === mod.id
                return (
                  <div key={mod.id} className="rounded-lg border border-slate-200">
                    <button onClick={() => setExpandedModule(expanded ? null : mod.id)} className="flex w-full items-center justify-between px-4 py-3 text-left">
                      <span className="font-medium text-slate-800">Module {idx + 1}: {mod.title}</span>
                      <span className="flex items-center gap-2 text-xs text-slate-400">{(mod.lectures || []).length} lectures {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}</span>
                    </button>
                    {expanded && (
                      <div className="border-t border-slate-100 px-4 py-3 space-y-2">
                        {(mod.lectures || []).map((lec) => (
                          <div key={lec.id} className="rounded-lg bg-slate-50 p-3">
                            <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                              <div>
                                <div className="text-sm font-medium text-slate-800">{lec.title}</div>
                                <div className="text-xs text-slate-500">{Math.round((lec.duration_seconds || 0) / 60)} min · {(lec.transcript || '').split(/\s+/).filter(Boolean).length} words in transcript</div>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <button onClick={() => summarizeLecture(lec.id)} disabled={busyLecture === lec.id} className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">
                                  <Wand2 className="h-3.5 w-3.5 text-primary-600" /> {busyLecture === lec.id ? 'Working…' : 'Summarize'}
                                </button>
                                <button onClick={() => aiGenerateQuiz(lec.id)} disabled={busyLecture === lec.id} className="inline-flex items-center gap-1 rounded-md bg-primary-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-primary-700 disabled:opacity-50">
                                  <Sparkles className="h-3.5 w-3.5" /> Generate quiz draft
                                </button>
                              </div>
                            </div>
                            {lec.transcript && <p className="mt-2 line-clamp-2 text-xs text-slate-500">{lec.transcript}</p>}
                          </div>
                        ))}

                        {openLectureForm === mod.id ? (
                          <div className="rounded-lg border border-primary-200 bg-primary-50/40 p-3 space-y-2">
                            <input value={lectureForm.title} onChange={(e) => setLectureForm({ ...lectureForm, title: e.target.value })} placeholder="Lecture title" className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
                            <textarea value={lectureForm.transcript} onChange={(e) => setLectureForm({ ...lectureForm, transcript: e.target.value })} rows={4} placeholder="Paste the lecture transcript here. The AI tutor uses this text to answer student questions." className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
                            <div className="flex flex-wrap items-center gap-2">
                              <input type="number" value={lectureForm.duration_seconds} onChange={(e) => setLectureForm({ ...lectureForm, duration_seconds: e.target.value })} placeholder="Duration (seconds, optional)" className="w-48 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
                              <button onClick={() => addLecture(mod.id)} className="rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700">Save lecture</button>
                              <button onClick={() => setOpenLectureForm(null)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-600">Cancel</button>
                            </div>
                          </div>
                        ) : (
                          <button onClick={() => { setOpenLectureForm(mod.id); setLectureForm({ title: '', transcript: '', duration_seconds: '' }) }} className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-slate-300 px-3 py-2 text-sm font-medium text-slate-600 hover:border-primary-400 hover:text-primary-700">
                            <Plus className="h-4 w-4" /> Add lecture
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>

          {/* Quizzes */}
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900"><CheckCircle2 className="h-5 w-5 text-primary-600" /> Quizzes</h2>
              <button onClick={() => setShowQuizForm(!showQuizForm)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
                <Plus className="h-4 w-4" /> Build quiz manually
              </button>
            </div>

            {showQuizForm && (
              <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <select value={quizForm.module_id} onChange={(e) => setQuizForm({ ...quizForm, module_id: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
                    {modules.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
                  </select>
                  <input value={quizForm.title} onChange={(e) => setQuizForm({ ...quizForm, title: e.target.value })} placeholder="Quiz title" className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
                </div>
                <textarea value={quizForm.question_text} onChange={(e) => setQuizForm({ ...quizForm, question_text: e.target.value })} rows={2} placeholder="Question text" className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
                <div className="flex flex-wrap gap-2">
                  {['mcq', 'multi_select', 'short_answer'].map((t) => (
                    <button key={t} onClick={() => setQuizForm({ ...quizForm, question_type: t })} className={`rounded-full px-3 py-1 text-xs font-medium ${quizForm.question_type === t ? 'bg-primary-600 text-white' : 'bg-white border border-slate-300 text-slate-600'}`}>{t.replace('_', ' ')}</button>
                  ))}
                </div>
                {quizForm.question_type !== 'short_answer' && (
                  <div className="space-y-2">
                    {quizForm.options.map((o, i) => (
                      <div key={i} className="flex items-center gap-2">
                        <input type={quizForm.question_type === 'mcq' ? 'radio' : 'checkbox'} checked={quizForm.correct === i} onChange={() => setQuizForm({ ...quizForm, correct: i })} name="correct-option" title="Mark as correct" />
                        <input value={o} onChange={(e) => { const options = [...quizForm.options]; options[i] = e.target.value; setQuizForm({ ...quizForm, options }) }} placeholder={`Option ${i + 1}`} className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
                      </div>
                    ))}
                    <p className="text-xs text-slate-400">Select the radio button next to the correct option.</p>
                  </div>
                )}
                <button onClick={createManualQuiz} className="rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700">Save quiz as draft</button>
              </div>
            )}

            <div className="mt-4 space-y-2">
              {quizzes.length === 0 && <p className="text-sm text-slate-500">No quizzes yet. Generate a draft from any lecture above, or build one manually.</p>}
              {quizzes.map((q) => (
                <div key={q.id} className="flex flex-col justify-between gap-2 rounded-lg border border-slate-200 p-4 sm:flex-row sm:items-center">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-slate-800">{q.title}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${q.status === 'published' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>{q.status}</span>
                      {q.is_ai_generated && <span className="rounded-full bg-primary-50 px-2 py-0.5 text-[11px] font-medium text-primary-700">AI draft</span>}
                    </div>
                    <div className="mt-1 text-xs text-slate-500">{q.questions_count} questions · {q.attempts_count} attempts</div>
                  </div>
                  <div>
                    {q.status === 'draft' ? (
                      <button onClick={() => publishQuiz(q.id)} className="rounded-lg bg-primary-600 px-3 py-2 text-sm font-medium text-white hover:bg-primary-700">Publish quiz</button>
                    ) : (
                      <span className="text-xs font-medium text-emerald-700">Live for students</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Announcements */}
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900"><Megaphone className="h-5 w-5 text-primary-600" /> Announcements</h2>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <input value={announcementText} onChange={(e) => setAnnouncementText(e.target.value)} placeholder="Post an update to all enrolled students…" className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              <button onClick={postAnnouncement} className="rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700">Post announcement</button>
            </div>
            <div className="mt-4 space-y-2">
              {announcements.map((a) => (
                <div key={a.id} className="rounded-lg bg-slate-50 p-3 text-sm">
                  <div className="text-xs text-slate-400">{new Date(a.created_at).toLocaleString()}</div>
                  <div className="mt-0.5 text-slate-700">{a.content}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Course discussion (instructor + enrolled students only) */}
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
              <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900">
                <MessageSquare className="h-5 w-5 text-primary-600" /> Course discussion
              </h2>
              <span className="text-xs text-slate-500">Instructor and enrolled students only</span>
            </div>
            {activeChatThread ? (
              <div className="space-y-3">
                <button onClick={() => setActiveChatThread(null)} className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700 mb-2"><ArrowLeft className="h-4 w-4" /> All threads</button>
                <h3 className="text-lg font-semibold text-slate-900">{activeChatThread.title}</h3>
                <p className="text-xs text-slate-500">Started by {activeChatThread.author_name}</p>
                <div className="mt-4 space-y-3">
                  {(activeChatThread.posts || []).map((p) => (
                    <div key={p.id} className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium text-slate-700">{p.author_name}</span>
                        <span className="text-xs text-slate-400">{new Date(p.created_at).toLocaleString()}</span>
                      </div>
                      <p className="mt-1.5 text-sm text-slate-700">{p.content}</p>
                    </div>
                  ))}
                </div>
                <div className="mt-4 flex gap-2">
                  <input value={chatReply} onChange={(e) => setChatReply(e.target.value)} placeholder="Write a reply…" className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                  <button onClick={postChatReply} className="inline-flex items-center gap-1.5 rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700"><Send className="h-4 w-4" /> Reply</button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <h3 className="flex items-center gap-2 font-semibold text-slate-900"><Plus className="h-4 w-4 text-primary-600" /> Start a discussion</h3>
                  <input value={newChatTitle} onChange={(e) => setNewChatTitle(e.target.value)} placeholder="Thread title" className="mt-3 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                  <textarea value={newChatContent} onChange={(e) => setNewChatContent(e.target.value)} rows={2} placeholder="Describe your question (optional)" className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                  <button onClick={createChatThread} className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700"><Plus className="h-4 w-4" /> Post thread</button>
                </div>
                {chatThreads.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-slate-500">No discussions yet. Start the first one.</div>
                ) : (
                  <div className="space-y-2">
                    {chatThreads.map((t) => (
                      <button key={t.id} onClick={() => openChatThread(t.id)} className="block w-full rounded-xl border border-slate-200 bg-white p-4 text-left hover:border-primary-300">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-slate-900">{t.title}</span>
                          <span className="text-xs text-slate-400">{t.posts_count} posts</span>
                        </div>
                        <p className="mt-1 line-clamp-1 text-sm text-slate-500">{t.first_post}</p>
                        <p className="mt-1 text-xs text-slate-400">By {t.author_name}</p>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}
