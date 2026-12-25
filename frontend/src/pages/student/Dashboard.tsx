import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../hooks/useAuth'
import { engagementApi } from '../../services/api'
import type { Badge, Certificate, Enrollment, Notification, Recommendation, Streak } from '../../types'
import { Award, Bell, BookOpen, Flame, Plus, Sparkles, TrendingUp, Trophy } from 'lucide-react'
import toast from 'react-hot-toast'

export default function StudentDashboard() {
  const { user } = useAuth()
  const [enrollments, setEnrollments] = useState<Enrollment[]>([])
  const [streak, setStreak] = useState<Streak | null>(null)
  const [badges, setBadges] = useState<Badge[]>([])
  const [recs, setRecs] = useState<Recommendation[]>([])
  const [notifications, setNotifications] = useState<Notification[]>([])
  const [certificates, setCertificates] = useState<Certificate[]>([])
  const [loading, setLoading] = useState(true)

  async function load() {
    try {
      const [enr, st, bd, rc, nt, ct] = await Promise.all([
        import('../../services/api').then((m) => m.learningApi.myEnrollments()),
        engagementApi.streak(),
        engagementApi.badges(),
        engagementApi.recommendations(),
        engagementApi.notifications(),
        engagementApi.certificates(),
      ])
      setEnrollments(enr)
      setStreak(st)
      setBadges(bd)
      setRecs(rc)
      setNotifications(nt)
      setCertificates(ct)
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  async function markAllRead() {
    try {
      await engagementApi.markAllRead()
      setNotifications((n) => n.map((x) => ({ ...x, is_read: true })))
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

  const unread = notifications.filter((n) => !n.is_read).length

  return (
    <div className="space-y-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">Welcome back, {user?.full_name?.split(' ')[0]}!</h1>
          <p className="mt-1 text-slate-600">Keep going. You're building real momentum.</p>
        </div>
        <Link to="/app/catalog" className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-primary-700">
          <Plus className="h-4 w-4" /> Browse catalog
        </Link>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between"><span className="text-sm text-slate-500">Enrolled courses</span><BookOpen className="h-5 w-5 text-primary-600" /></div>
          <div className="mt-2 text-3xl font-bold text-slate-900">{enrollments.length}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between"><span className="text-sm text-slate-500">Current streak</span><Flame className="h-5 w-5 text-orange-500" /></div>
          <div className="mt-2 text-3xl font-bold text-slate-900">{streak?.current_streak ?? 0} <span className="text-base font-medium text-slate-500">days</span></div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between"><span className="text-sm text-slate-500">Badges earned</span><Award className="h-5 w-5 text-amber-500" /></div>
          <div className="mt-2 text-3xl font-bold text-slate-900">{badges.length}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between"><span className="text-sm text-slate-500">Certificates</span><Trophy className="h-5 w-5 text-emerald-600" /></div>
          <div className="mt-2 text-3xl font-bold text-slate-900">{certificates.length}</div>
        </div>
      </div>

      <section>
        <h2 className="mb-4 text-xl font-semibold text-slate-900">Continue learning</h2>
        {enrollments.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
            <p className="text-slate-500">You are not enrolled in any course yet.</p>
            <Link to="/app/catalog" className="mt-4 inline-block rounded-lg bg-primary-600 px-5 py-2 text-sm font-medium text-white hover:bg-primary-700">Explore courses</Link>
          </div>
        ) : (
          <div className="grid gap-5 md:grid-cols-2">
            {enrollments.map((e) => (
              <div key={e.id} className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-semibold text-slate-900">{e.course?.title}</h3>
                    <p className="mt-1 text-xs text-slate-500">{e.course?.category} · {e.course?.difficulty}</p>
                  </div>
                  <span className="rounded-full bg-primary-50 px-2.5 py-1 text-xs font-semibold text-primary-700">{Math.round(Number(e.progress_percent))}%</span>
                </div>
                <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full rounded-full bg-primary-600 transition-all" style={{ width: `${Math.min(100, Number(e.progress_percent))}%` }} />
                </div>
                <div className="mt-2 text-xs text-slate-500">{e.lectures_completed ?? 0} of {e.lectures_total ?? 0} lectures complete</div>
                <div className="mt-4 flex items-center justify-between">
                  <Link to={`/app/courses/${e.course_id}`} className="text-sm font-medium text-primary-600 hover:text-primary-700">Open course →</Link>
                  <Link to={`/app/courses/${e.course_id}/tutor`} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
                    <Sparkles className="h-3.5 w-3.5 text-primary-600" /> AI Tutor
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        <section className="lg:col-span-2 rounded-xl border border-slate-200 bg-white p-6">
          <div className="mb-4 flex items-center gap-2">
            <TrendingUp className="h-5 w-5 text-primary-600" />
            <h2 className="text-lg font-semibold text-slate-900">Recommended for you</h2>
          </div>
          {recs.length === 0 ? (
            <p className="text-sm text-slate-500">No recommendations right now. Browse the catalog for more courses.</p>
          ) : (
            <div className="space-y-4">
              {recs.map((r) => (
                <Link key={r.id} to={`/app/courses/${r.recommended_course_id}`} className="block rounded-lg border border-slate-200 p-4 hover:border-primary-300">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-900">{r.course?.title}</span>
                    <span className="text-xs font-semibold text-primary-600">{Math.round(r.score)}% match</span>
                  </div>
                  <p className="mt-1 text-sm text-slate-500">{r.reason}</p>
                </Link>
              ))}
            </div>
          )}
        </section>

        <div className="space-y-6">
          <section className="rounded-xl border border-slate-200 bg-white p-6">
            <div className="mb-3 flex items-center gap-2">
              <Award className="h-5 w-5 text-amber-500" />
              <h2 className="text-lg font-semibold text-slate-900">Badges</h2>
            </div>
            {badges.length === 0 ? (
              <p className="text-sm text-slate-500">Complete lectures and quizzes to earn badges.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {badges.map((b) => (
                  <span key={b.id} className="rounded-full bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800 border border-amber-200" title={b.description}>{b.name}</span>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-6">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Bell className="h-5 w-5 text-primary-600" />
                <h2 className="text-lg font-semibold text-slate-900">Notifications</h2>
                {unread > 0 && <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">{unread}</span>}
              </div>
              {unread > 0 && (
                <button onClick={markAllRead} className="text-xs font-medium text-primary-600 hover:text-primary-700">Mark all read</button>
              )}
            </div>
            <div className="space-y-3 max-h-72 overflow-y-auto">
              {notifications.length === 0 && <p className="text-sm text-slate-500">No notifications.</p>}
              {notifications.map((n) => (
                <div key={n.id} className={`rounded-lg p-3 text-sm ${n.is_read ? 'bg-slate-50' : 'bg-primary-50'}`}>
                  <div className="font-medium text-slate-800">{n.title}</div>
                  <div className="mt-0.5 text-slate-600">{n.body}</div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}
