import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { coursesApi, adminApi } from '../services/api'
import type { Course, User } from '../types'
import { BookOpen, Clock, Search, Star, Users, Plus, UserPlus, UserX } from 'lucide-react'
import toast from 'react-hot-toast'
import { useAuth } from '../hooks/useAuth'

const CATEGORIES = ['All', 'Data Science', 'Web Development', 'Cloud', 'General']
const LEVELS = ['All', 'beginner', 'intermediate', 'advanced']

export default function Catalog() {
  const { user } = useAuth()
  const isAdmin = user?.roles?.includes('super_admin') ?? false
  const [courses, setCourses] = useState<Course[]>([])
  const [loading, setLoading] = useState(true)
  const [category, setCategory] = useState('All')
  const [difficulty, setDifficulty] = useState('All')
  const [q, setQ] = useState('')
  const [search, setSearch] = useState('')

  // Create course modal state (super admin only)
  const [createCourseOpen, setCreateCourseOpen] = useState(false)
  const [newCourse, setNewCourse] = useState({
    title: '', description: '', category: 'General', difficulty: 'beginner' as const,
    price: 0, thumbnail_url: '', instructor_id: '', student_ids: [] as string[], status: 'approved' as const,
  })
  const [allUsers, setAllUsers] = useState<User[]>([])
  const [creatingCourse, setCreatingCourse] = useState(false)

  const instructors = allUsers.filter((u) => (u.roles || []).includes('instructor'))
  const students = allUsers.filter((u) => (u.roles || []).includes('student'))

  useEffect(() => {
    setLoading(true)
    coursesApi
      .list({
        category: category === 'All' ? undefined : category,
        difficulty: difficulty === 'All' ? undefined : difficulty,
        q: search || undefined,
      })
      .then(setCourses)
      .catch((err) => toast.error(err.message))
      .finally(() => setLoading(false))
  }, [category, difficulty, search])

  useEffect(() => {
    adminApi.users(undefined).then(setAllUsers).catch(() => {})
  }, [])

  async function createCourse(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!newCourse.title.trim()) return toast.error('Title is required')
    if (!newCourse.instructor_id) return toast.error('Select an instructor')
    setCreatingCourse(true)
    try {
      const created = await adminApi.createCourse({
        title: newCourse.title.trim(),
        description: newCourse.description,
        category: newCourse.category,
        difficulty: newCourse.difficulty,
        price: newCourse.price,
        thumbnail_url: newCourse.thumbnail_url || undefined,
        instructor_id: newCourse.instructor_id,
        student_ids: newCourse.student_ids,
        status: newCourse.status,
      })
      toast.success('Course created')
      setCourses((prev) => [created, ...prev])
      setCreateCourseOpen(false)
      setNewCourse({
        title: '', description: '', category: 'General', difficulty: 'beginner',
        price: 0, thumbnail_url: '', instructor_id: '', student_ids: [], status: 'approved',
      })
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setCreatingCourse(false)
    }
  }

  function fmtDuration(seconds?: number) {
    const h = (seconds || 0) / 3600
    if (h < 1) return `${Math.max(1, Math.round((seconds || 0) / 60))} min`
    return `${h.toFixed(1)} h`
  }

  return (
    <div>
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-slate-900">Course catalog</h1>
        <p className="mt-2 text-slate-600">Find your next course and learn with a course-grounded AI tutor.</p>
      </div>

      <div className="mb-6 flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4 md:flex-row md:items-center">
        <form
          className="relative flex-1"
          onSubmit={(e) => {
            e.preventDefault()
            setSearch(q.trim())
          }}
        >
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search courses…"
            className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-primary-500 focus:ring-2 focus:ring-primary-500"
          />
        </form>
        <div className="flex flex-wrap gap-2">
          <select value={category} onChange={(e) => setCategory(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
            {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
          </select>
          <select value={difficulty} onChange={(e) => setDifficulty(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm capitalize">
            {LEVELS.map((l) => <option key={l} className="capitalize">{l}</option>)}
          </select>
          <button onClick={() => setSearch(q.trim())} className="rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700">Search</button>
        </div>
      </div>

      {isAdmin && (
        <div className="mb-4 flex justify-end">
          <button onClick={() => setCreateCourseOpen(true)} className="inline-flex items-center gap-2 rounded-lg bg-primary-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-primary-700">
            <Plus className="h-4 w-4" /> Add course
          </button>
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-20">
          <div className="h-10 w-10 animate-spin rounded-full border-b-2 border-primary-600" />
        </div>
      ) : courses.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-12 text-center text-slate-500">
          No courses match your filters.
        </div>
      ) : (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {courses.map((course) => (
            <Link
              key={course.id}
              to={`/app/courses/${course.id}`}
              className="group flex flex-col rounded-xl border border-slate-200 bg-white p-6 shadow-sm transition-all hover:border-primary-300 hover:shadow-md"
            >
              <div className="flex items-start gap-3">
                <div className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-lg bg-primary-50">
                  <BookOpen className="h-6 w-6 text-primary-600" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-lg font-semibold text-slate-900 group-hover:text-primary-600">{course.title}</h3>
                  <p className="mt-1 line-clamp-2 text-sm text-slate-500">{course.description}</p>
                </div>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600">{course.category}</span>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 capitalize text-slate-600">{course.difficulty}</span>
                <span className="flex items-center gap-1 text-slate-500"><Star className="h-3 w-3 fill-amber-400 text-amber-400" />{course.rating?.toFixed(1)}</span>
                <span className="flex items-center gap-1 text-slate-500"><Users className="h-3 w-3" />{course.students_count}</span>
                <span className="flex items-center gap-1 text-slate-500"><Clock className="h-3 w-3" />{fmtDuration(course.duration_seconds)}</span>
              </div>
              <div className="mt-auto pt-4 border-t border-slate-100 mt-4 flex items-center justify-between">
                <span className="text-xs text-slate-500">By {course.instructor_name}</span>
                <span className="text-sm font-medium text-primary-600">{course.price ? `$${course.price}` : 'Free'}</span>
              </div>
            </Link>
          ))}
        </div>
      )}

      {createCourseOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget && !creatingCourse) setCreateCourseOpen(false)
        }}>
          <section className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl" role="dialog" aria-modal="true" aria-labelledby="create-course-title">
            <h2 id="create-course-title" className="text-lg font-semibold text-slate-900">Add course</h2>
            <p className="mt-1 text-sm text-slate-500">Assign an instructor and students. Course is approved immediately.</p>
            <form onSubmit={createCourse} className="mt-5 space-y-4">
              <label className="block text-sm font-medium text-slate-700">
                Title
                <input required autoComplete="off" value={newCourse.title} onChange={(event) => setNewCourse({ ...newCourse, title: event.target.value })} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 font-normal" />
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Description
                <textarea value={newCourse.description} onChange={(event) => setNewCourse({ ...newCourse, description: event.target.value })} rows={2} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 font-normal" />
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-sm font-medium text-slate-700">
                  Category
                  <select value={newCourse.category} onChange={(event) => setNewCourse({ ...newCourse, category: event.target.value })} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                    {['General', 'Data Science', 'Web Development', 'Cloud', 'Design', 'Business'].map((c) => <option key={c}>{c}</option>)}
                  </select>
                </label>
                <label className="block text-sm font-medium text-slate-700">
                  Difficulty
                  <select value={newCourse.difficulty} onChange={(event) => setNewCourse({ ...newCourse, difficulty: event.target.value as any })} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                    {['beginner', 'intermediate', 'advanced'].map((d) => <option key={d}>{d}</option>)}
                  </select>
                </label>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-sm font-medium text-slate-700">
                  Price (USD)
                  <input type="number" min={0} value={newCourse.price} onChange={(event) => setNewCourse({ ...newCourse, price: Number(event.target.value) || 0 })} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 font-normal" />
                </label>
                <label className="block text-sm font-medium text-slate-700">
                  Instructor
                  <select value={newCourse.instructor_id} onChange={(event) => setNewCourse({ ...newCourse, instructor_id: event.target.value })} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                    <option value="">Select instructor</option>
                    {instructors.map((u) => <option key={u.id} value={u.id}>{u.full_name} ({u.email})</option>)}
                  </select>
                </label>
              </div>
              <label className="block text-sm font-medium text-slate-700">
                Students
                <div className="mt-1 max-h-48 overflow-y-auto grid gap-2 border border-slate-300 rounded-lg p-2">
                  {students.map((u) => (
                    <label key={u.id} className="flex items-center gap-2 rounded px-2 py-1.5 text-sm cursor-pointer hover:bg-slate-50">
                      <input
                        type="checkbox"
                        checked={newCourse.student_ids.includes(u.id)}
                        onChange={(e) => {
                          if (e.target.checked) setNewCourse({ ...newCourse, student_ids: [...newCourse.student_ids, u.id] })
                          else setNewCourse({ ...newCourse, student_ids: newCourse.student_ids.filter((id) => id !== u.id) })
                        }}
                        className="rounded text-primary-600 focus:ring-primary-500"
                      />
                      <span className="flex-1">{u.full_name}</span>
                      <span className="text-xs text-slate-500">({u.email})</span>
                    </label>
                  ))}
                  {students.length === 0 && <p className="text-sm text-slate-500">No students available.</p>}
                </div>
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setCreateCourseOpen(false)} disabled={creatingCourse} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 disabled:opacity-50">Cancel</button>
                <button type="submit" disabled={creatingCourse} className="rounded-lg bg-primary-600 px-3 py-2 text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-50">
                  {creatingCourse ? 'Creating...' : 'Create course'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

    </div>
  )
}
