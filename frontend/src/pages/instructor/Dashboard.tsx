import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { coursesApi, instructorApi } from '../../services/api'
import type { Course } from '../../types'
import { BarChart3, BookOpen, Edit3, Eye, Plus, Star, TrendingUp, Trash2, Users } from 'lucide-react'
import toast from 'react-hot-toast'

export default function InstructorDashboard() {
  const [courses, setCourses] = useState<Course[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    instructorApi
      .courses()
      .then(setCourses)
      .catch((err) => toast.error(err.message))
      .finally(() => setLoading(false))
  }, [])

  async function deleteCourse(id: string, title: string) {
    if (!window.confirm(`Delete course "${title}"? This removes its modules, lectures, enrollments and certificates.`)) return
    try {
      await coursesApi.remove(id)
      toast.success('Course deleted')
      setCourses((prev) => prev.filter((c) => c.id !== id))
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

  const totalStudents = courses.reduce((s, c) => s + (c.analytics?.enrollments || 0), 0)
  const avgProgress = courses.length
    ? Math.round(courses.reduce((s, c) => s + (c.analytics?.avg_progress || 0), 0) / courses.length)
    : 0
  const scored = courses.filter((c) => c.analytics?.avg_quiz_score !== null && c.analytics?.avg_quiz_score !== undefined)
  const avgQuiz = scored.length
    ? Math.round(scored.reduce((s, c) => s + Number(c.analytics.avg_quiz_score), 0) / scored.length)
    : 0

  return (
    <div className="space-y-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">Courses</h1>
          <p className="mt-1 text-slate-600">Manage your courses, content and learner analytics.</p>
        </div>
        <Link to="/app/instructor/courses/new" className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-primary-700">
          <Plus className="h-4 w-4" /> New course
        </Link>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between"><span className="text-sm text-slate-500">Your courses</span><BookOpen className="h-5 w-5 text-primary-600" /></div>
          <div className="mt-2 text-3xl font-bold text-slate-900">{courses.length}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between"><span className="text-sm text-slate-500">Enrollments</span><Users className="h-5 w-5 text-primary-600" /></div>
          <div className="mt-2 text-3xl font-bold text-slate-900">{totalStudents}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between"><span className="text-sm text-slate-500">Avg. progress</span><TrendingUp className="h-5 w-5 text-emerald-600" /></div>
          <div className="mt-2 text-3xl font-bold text-slate-900">{avgProgress}%</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between"><span className="text-sm text-slate-500">Avg. quiz score</span><BarChart3 className="h-5 w-5 text-amber-500" /></div>
          <div className="mt-2 text-3xl font-bold text-slate-900">{scored.length ? `${avgQuiz}%` : '—'}</div>
        </div>
      </div>

      <section>
        <h2 className="mb-4 text-xl font-semibold text-slate-900">Your courses</h2>
        {courses.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
            <p className="text-slate-500">You have not created a course yet.</p>
            <Link to="/app/instructor/courses/new" className="mt-4 inline-block rounded-lg bg-primary-600 px-5 py-2 text-sm font-medium text-white">Create your first course</Link>
          </div>
        ) : (
          <div className="space-y-5">
            {courses.map((c) => (
              <div key={c.id} className="rounded-xl border border-slate-200 bg-white p-6">
                <div className="flex flex-col justify-between gap-4 md:flex-row md:items-start">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-lg font-semibold text-slate-900">{c.title}</h3>
                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                        c.status === 'approved' ? 'bg-emerald-50 text-emerald-700' : c.status === 'rejected' ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-700'
                      }`}>{c.status}</span>
                    </div>
                    <p className="mt-1 max-w-2xl text-sm text-slate-600">{c.description}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                      <span>{c.category}</span>
                      <span className="capitalize">{c.difficulty}</span>
                      <span className="flex items-center gap-1"><Star className="h-3 w-3 fill-amber-400 text-amber-400" />{c.rating?.toFixed(1)}</span>
                      <span>{c.modules_count} modules · {c.lectures_count} lectures</span>
                    </div>
                  </div>
                  <div className="flex flex-shrink-0 items-center gap-2">
                    <Link to={`/app/courses/${c.id}`} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
                      <Eye className="h-4 w-4" /> View
                    </Link>
                    <Link to={`/app/instructor/courses/${c.id}/edit`} className="inline-flex items-center gap-1.5 rounded-lg bg-primary-600 px-3 py-2 text-sm font-medium text-white hover:bg-primary-700">
                      <Edit3 className="h-4 w-4" /> Edit
                    </Link>
                    <button onClick={() => deleteCourse(c.id, c.title)} className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-100 hover:text-red-900">
                      <Trash2 className="h-4 w-4" /> Delete
                    </button>
                  </div>
                </div>

                <div className="mt-5 grid gap-4 border-t border-slate-100 pt-4 sm:grid-cols-4">
                  <div>
                    <div className="text-xs text-slate-500">Students</div>
                    <div className="text-xl font-bold text-slate-900">{c.analytics?.enrollments ?? 0}</div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Avg. progress</div>
                    <div className="text-xl font-bold text-slate-900">{Math.round(c.analytics?.avg_progress ?? 0)}%</div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Avg. quiz score</div>
                    <div className="text-xl font-bold text-slate-900">{c.analytics?.avg_quiz_score !== null && c.analytics?.avg_quiz_score !== undefined ? `${c.analytics.avg_quiz_score}%` : '—'}</div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Quiz attempts</div>
                    <div className="text-xl font-bold text-slate-900">{c.analytics?.quiz_attempts ?? 0}</div>
                  </div>
                </div>

                {c.analytics?.per_lecture_completion?.length > 0 && (
                  <div className="mt-4">
                    <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Completions per lecture</div>
                    <div className="space-y-1.5">
                      {c.analytics.per_lecture_completion.slice(0, 6).map((l: any) => {
                        const max = Math.max(1, c.analytics.enrollments || 0)
                        const pct = Math.min(100, Math.round((l.completed / max) * 100))
                        return (
                          <div key={l.lecture_id} className="flex items-center gap-3 text-xs">
                            <span className="w-48 truncate text-slate-600">{l.title}</span>
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                              <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
                            </div>
                            <span className="w-14 text-right text-slate-500">{l.completed} done</span>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
