import { useEffect, useState } from 'react'
import { adminApi, coursesApi } from '../../services/api'
import { communityApi } from '../../services/api'
import type { Course, Post, Thread, User } from '../../types'
import {
  ArrowLeft, BadgeCheck, BookOpen, Check, CheckCircle2, Flag, MessageSquare, Plus, Search, Send, Trash2, UserPlus, UserX, Users, X,
} from 'lucide-react'
import toast from 'react-hot-toast'

type Tab = 'overview' | 'approvals' | 'users' | 'community'
type NewUserRole = 'student' | 'instructor'
type NewUserForm = { full_name: string; email: string; password: string; role: NewUserRole }

const ROLE_OPTIONS = [
  { value: 'student', label: 'Student' },
  { value: 'instructor', label: 'Instructor' },
]
const ROLE_LABELS: Record<string, string> = { student: 'Student', instructor: 'Instructor', super_admin: 'Super Admin' }
const emptyNewUser = (): NewUserForm => ({ full_name: '', email: '', password: '', role: 'student' })

export default function AdminDashboard() {
  const [tab, setTab] = useState<Tab>('overview')
  const [overview, setOverview] = useState<any>(null)
  const [pending, setPending] = useState<Course[]>([])
  const [users, setUsers] = useState<User[]>([])
  const [flagged, setFlagged] = useState<Post[]>([])
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [comment, setComment] = useState<Record<string, string>>({})
  const [createUserOpen, setCreateUserOpen] = useState(false)
  const [newUser, setNewUser] = useState<NewUserForm>(emptyNewUser)
  const [creatingUser, setCreatingUser] = useState(false)

  // community state
  const [threads, setThreads] = useState<Thread[]>([])
  const [activeThread, setActiveThread] = useState<Thread | null>(null)
  const [newThreadTitle, setNewThreadTitle] = useState('')
  const [newThreadContent, setNewThreadContent] = useState('')
  const [replyText, setReplyText] = useState('')

  async function loadAll() {
    try {
      const [ov, pend, us] = await Promise.all([
        adminApi.overview(),
        adminApi.pendingCourses(),
        adminApi.users(search || undefined),
      ])
      setOverview(ov)
      setPending(pend)
      setUsers(us)
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadAll()
  }, [])

  useEffect(() => {
    if (tab === 'users') {
      adminApi.users(search || undefined).then(setUsers).catch((err) => toast.error(err.message))
    }
  }, [search, tab])

  useEffect(() => {
    if (tab === 'community') {
      communityApi.allThreads().then(setThreads).catch((err) => toast.error(err.message))
    }
  }, [tab])

  async function decide(course: Course, decision: 'approved' | 'rejected') {
    try {
      await coursesApi.approve(course.id, decision, comment[course.id] || '')
      toast.success(`Course ${decision}`)
      setPending((p) => p.filter((c) => c.id !== course.id))
      adminApi.overview().then(setOverview)
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  async function createUser(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setCreatingUser(true)
    try {
      const created = await adminApi.createUser(newUser)
      if (!search) setUsers((list) => [created, ...list])
      setCreateUserOpen(false)
      setNewUser(emptyNewUser())
      toast.success(`${created.roles[0] === 'instructor' ? 'Instructor' : 'Student'} account created`)
      adminApi.overview().then(setOverview).catch(() => {})
      if (search) adminApi.users(search).then(setUsers).catch((err) => toast.error(err.message))
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setCreatingUser(false)
    }
  }

  async function toggleSuspend(u: User) {
    try {
      const updated = await adminApi.suspend(u.id, !(u.is_active !== false))
      setUsers((list) => list.map((x) => (x.id === u.id ? updated : x)))
      toast.success(updated.is_active ? 'Account activated' : 'Account suspended')
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  async function deleteUser(u: User) {
    if (!window.confirm(`Delete ${u.full_name} (${u.email})? This cannot be undone.`)) return
    try {
      await adminApi.deleteUser(u.id)
      setUsers((list) => list.filter((x) => x.id !== u.id))
      toast.success('User deleted')
      adminApi.overview().then(setOverview)
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  async function dismissPost(p: Post) {
    try {
      await adminApi.dismissPost(p.id)
      setFlagged((list) => list.filter((x) => x.id !== p.id))
      toast.success('Report dismissed')
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  async function deletePost(p: Post) {
    try {
      await adminApi.deletePost(p.id)
      setFlagged((list) => list.filter((x) => x.id !== p.id))
      toast.success('Post removed')
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  async function createThread() {
    if (!newThreadTitle.trim()) return toast.error('Add a thread title')
    try {
      await communityApi.createThread('', { title: newThreadTitle.trim(), content: newThreadContent.trim() })
      setNewThreadTitle('')
      setNewThreadContent('')
      communityApi.allThreads().then(setThreads).catch((err) => toast.error(err.message))
      toast.success('Thread posted')
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  async function openThread(id: string) {
    try {
      setActiveThread(await communityApi.thread(id))
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  async function postReply() {
    if (!activeThread || !replyText.trim()) return
    try {
      await communityApi.addPost(activeThread.id, replyText.trim())
      setReplyText('')
      setActiveThread(await communityApi.thread(activeThread.id))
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

  const stats = [
    { label: 'Total users', value: overview?.total_users, icon: Users, color: 'text-primary-600' },
    { label: 'Students', value: overview?.students, icon: Users, color: 'text-indigo-600' },
    { label: 'Instructors', value: overview?.instructors, icon: BadgeCheck, color: 'text-emerald-600' },
    { label: 'Enrollments', value: overview?.enrollments, icon: BookOpen, color: 'text-amber-600' },
    { label: 'Avg. quiz score', value: `${overview?.avg_quiz_score ?? 0}%`, icon: BadgeCheck, color: 'text-amber-600' },
  ]

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-slate-900">Dashboard</h1>
        <p className="mt-1 text-slate-600">Platform overview, course approvals, user management, courses and community.</p>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-slate-200">
        {([
          ['overview', 'Overview'],
          ['approvals', `Approvals${pending.length ? ` (${pending.length})` : ''}`],
          ['users', 'Users'],
          ['community', 'Community'],
        ] as [Tab, string][]).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`px-4 py-2.5 text-sm font-medium border-b-2 -mb-px ${tab === key ? 'border-primary-600 text-primary-700' : 'border-transparent text-slate-500 hover:text-slate-700'}`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {stats.map((s) => (
              <div key={s.label} className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex items-center justify-between"><span className="text-sm text-slate-500">{s.label}</span><s.icon className={`h-5 w-5 ${s.color}`} /></div>
                <div className="mt-2 text-3xl font-bold text-slate-900">{s.value ?? 0}</div>
              </div>
            ))}
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="text-sm text-slate-500">Courses</div>
              <div className="mt-1 text-2xl font-bold text-slate-900">{overview?.courses}</div>
              <div className="text-xs text-slate-500">{overview?.approved_courses} approved · {overview?.pending_courses} pending</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="text-sm text-slate-500">Pending approvals</div>
              <div className="mt-1 text-2xl font-bold text-slate-900">{pending.length}</div>
              {pending.length > 0 && <button onClick={() => setTab('approvals')} className="mt-1 text-xs font-medium text-primary-600">Review now →</button>}
            </div>
          </div>
        </div>
      )}

      {tab === 'approvals' && (
        <div className="space-y-4">
          {pending.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-slate-500">No courses are waiting for approval.</div>
          ) : (
            pending.map((c) => (
              <div key={c.id} className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-semibold text-slate-900">{c.title}</h3>
                    <p className="mt-1 max-w-2xl text-sm text-slate-600">{c.description}</p>
                    <div className="mt-2 flex flex-wrap gap-3 text-xs text-slate-500">
                      <span>{c.category}</span>
                      <span className="capitalize">{c.difficulty}</span>
                      <span>By {c.instructor_name}</span>
                      <span>{c.modules_count} modules · {c.lectures_count} lectures</span>
                      <span>{c.price ? `$${c.price}` : 'Free'}</span>
                    </div>
                  </div>
                  <a href={`/app/courses/${c.id}`} className="text-sm font-medium text-primary-600 hover:text-primary-700">Preview →</a>
                </div>
                <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                  <input value={comment[c.id] || ''} onChange={(e) => setComment({ ...comment, [c.id]: e.target.value })} placeholder="Review comment (optional)" className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                  <button onClick={() => decide(c, 'approved')} className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700"><Check className="h-4 w-4" /> Approve</button>
                  <button onClick={() => decide(c, 'rejected')} className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700"><X className="h-4 w-4" /> Reject</button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'users' && (
        <div className="rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4">
            <div className="relative max-w-sm">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name or email…" className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm" />
            </div>
            <button onClick={() => setCreateUserOpen(true)} className="inline-flex items-center gap-1.5 rounded-lg bg-primary-600 px-3 py-2 text-sm font-medium text-white hover:bg-primary-700">
              <UserPlus className="h-4 w-4" /> Add user
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Roles</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-800">{u.full_name}</div>
                      <div className="text-xs text-slate-500">{u.email}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        {(u.roles || []).map((role) => (
                          <span key={role} className="rounded-full bg-primary-100 px-2.5 py-0.5 text-xs font-medium capitalize text-primary-700">
                            {ROLE_LABELS[role] ?? role}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${u.is_active !== false ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>
                        {u.is_active !== false ? 'Active' : 'Suspended'}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-2">
                        <button onClick={() => toggleSuspend(u)} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
                          <UserX className="h-3.5 w-3.5" /> {u.is_active !== false ? 'Suspend' : 'Activate'}
                        </button>
                        <button onClick={() => deleteUser(u)} className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50">
                          <Trash2 className="h-3.5 w-3.5" /> Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'community' && (
        <div className="space-y-6">
          {activeThread ? (
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <button onClick={() => setActiveThread(null)} className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700 mb-2"><ArrowLeft className="h-4 w-4" /> All threads</button>
              <h3 className="text-lg font-semibold text-slate-900">{activeThread.title}</h3>
              <p className="text-xs text-slate-500">Started by {activeThread.author_name}</p>
              <div className="mt-4 space-y-3">
                {(activeThread.posts || []).map((p) => (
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
                <input value={replyText} onChange={(e) => setReplyText(e.target.value)} placeholder="Write a reply…" className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                <button onClick={postReply} className="inline-flex items-center gap-1.5 rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700"><Send className="h-4 w-4" /> Reply</button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <h3 className="flex items-center gap-2 font-semibold text-slate-900"><MessageSquare className="h-4 w-4 text-primary-600" /> Start a discussion</h3>
                <input value={newThreadTitle} onChange={(e) => setNewThreadTitle(e.target.value)} placeholder="Thread title" className="mt-3 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                <textarea value={newThreadContent} onChange={(e) => setNewThreadContent(e.target.value)} rows={2} placeholder="Describe your question (optional)" className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                <button onClick={createThread} className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700"><Plus className="h-4 w-4" /> Post thread</button>
              </div>
              {threads.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-slate-500">No discussions yet. Start the first one.</div>
              ) : (
                <div className="space-y-2">
                  {threads.map((t) => (
                    <button key={t.id} onClick={() => openThread(t.id)} className="block w-full rounded-xl border border-slate-200 bg-white p-4 text-left hover:border-primary-300">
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
      )}

      {createUserOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget && !creatingUser) setCreateUserOpen(false)
        }}>
          <section className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl" role="dialog" aria-modal="true" aria-labelledby="create-user-title">
            <h2 id="create-user-title" className="text-lg font-semibold text-slate-900">Add user</h2>
            <p className="mt-1 text-sm text-slate-500">Create a student or instructor account.</p>
            <form onSubmit={createUser} className="mt-5 space-y-4">
              <label className="block text-sm font-medium text-slate-700">
                Full name
                <input required autoComplete="name" value={newUser.full_name} onChange={(event) => setNewUser({ ...newUser, full_name: event.target.value })} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 font-normal" />
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Email
                <input required type="email" autoComplete="email" value={newUser.email} onChange={(event) => setNewUser({ ...newUser, email: event.target.value })} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 font-normal" />
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Temporary password
                <input required type="password" minLength={8} autoComplete="new-password" value={newUser.password} onChange={(event) => setNewUser({ ...newUser, password: event.target.value })} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 font-normal" />
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Role
                <select value={newUser.role} onChange={(event) => setNewUser({ ...newUser, role: event.target.value as NewUserRole })} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                  {ROLE_OPTIONS.map((role) => <option key={role.value} value={role.value}>{role.label}</option>)}
                </select>
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setCreateUserOpen(false)} disabled={creatingUser} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 disabled:opacity-50">Cancel</button>
                <button type="submit" disabled={creatingUser} className="rounded-lg bg-primary-600 px-3 py-2 text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-50">
                  {creatingUser ? 'Creating...' : 'Create user'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  )
}
