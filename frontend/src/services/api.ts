import { useAuthStore } from '../store/auth'
import type {
  User, Course, Enrollment, Note, Bookmark, Assignment, Submission, Quiz, QuizQuestion,
  QuizAttemptResult, ChatSession, ChatMessage, Badge, Streak, Notification, Thread, Post,
  Certificate, Announcement, Recommendation,
} from '../types'

const API_BASE = (import.meta as any).env?.VITE_API_BASE_URL || '/api/v1'

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE'

export class ApiError extends Error {
  code: string
  field?: string
  status: number
  constructor(code: string, message: string, field?: string, status = 0) {
    super(message)
    this.code = code
    this.field = field
    this.status = status
  }
}

let refreshing: Promise<boolean> | null = null

async function tryRefresh(): Promise<boolean> {
  const { refreshToken, setTokens } = useAuthStore.getState()
  if (!refreshToken) return false
  if (!refreshing) {
    refreshing = (async () => {
      try {
        const res = await fetch(`${API_BASE}/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken }),
        })
        if (!res.ok) return false
        const data = await res.json()
        setTokens(data.accessToken, data.refreshToken)
        if (data.user) useAuthStore.getState().setUser(data.user)
        return true
      } catch {
        return false
      } finally {
        setTimeout(() => (refreshing = null), 100)
      }
    })()
  }
  return refreshing
}

async function request<T>(method: Method, path: string, body?: unknown, retry = true): Promise<T> {
  const { token } = useAuthStore.getState()
  const headers: Record<string, string> = {}
  if (token) headers.Authorization = `Bearer ${token}`
  if (body !== undefined && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json'
  }

  let res: globalThis.Response
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body !== undefined ? (body instanceof FormData ? body : JSON.stringify(body)) : undefined,
    })
  } catch {
    throw new ApiError('NETWORK_ERROR', 'Cannot reach the API server. Is the backend running on port 4000?')
  }

  if (res.status === 401 && retry && !path.startsWith('/auth/')) {
    const ok = await tryRefresh()
    if (ok) return request<T>(method, path, body, false)
  }

  if (!res.ok) {
    let code = 'HTTP_ERROR'
    let message = res.statusText || 'Request failed'
    let field: string | undefined
    try {
      const data = await res.json()
      code = data?.error?.code ?? code
      message = data?.error?.message ?? message
      field = data?.error?.field
    } catch {
      /* non-JSON error body */
    }
    if (res.status === 401) {
      useAuthStore.getState().logout()
    }
    throw new ApiError(code, message, field, res.status)
  }

  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

export const authApi = {
  register: (data: { full_name: string; email: string; password: string }) =>
    request<{ user: User; accessToken: string; refreshToken: string }>('POST', '/auth/register', data),
  login: (data: { email: string; password: string }) =>
    request<{ user: User; accessToken: string; refreshToken: string }>('POST', '/auth/login', data),
  logout: (refreshToken?: string | null) => request<void>('POST', '/auth/logout', { refreshToken }),
  me: () => request<User>('GET', '/auth/me'),
}

// ---------------------------------------------------------------------------
// Courses
// ---------------------------------------------------------------------------

export const coursesApi = {
  list: (opts?: { category?: string; difficulty?: string; q?: string }) => {
    const qs = new URLSearchParams()
    if (opts?.category) qs.set('category', opts.category)
    if (opts?.difficulty) qs.set('difficulty', opts.difficulty)
    if (opts?.q) qs.set('q', opts.q)
    const suffix = qs.toString() ? `?${qs}` : ''
    return request<Course[]>('GET', `/courses${suffix}`)
  },
  get: (id: string) => request<Course>('GET', `/courses/${id}`),
  create: (data: Partial<Course> & { student_ids?: string[] }) => request<Course>('POST', '/courses', data),
  update: (id: string, data: Partial<Course>) => request<Course>('PUT', `/courses/${id}`, data),
  addModule: (courseId: string, title: string) => request<any>('POST', `/courses/${courseId}/modules`, { title }),
  addLecture: (moduleId: string, data: { title: string; transcript: string; duration_seconds?: number; video_url?: string }) =>
    request<any>('POST', `/modules/${moduleId}/lectures`, data),
  approve: (courseId: string, decision: 'approved' | 'rejected', comment?: string) =>
    request<Course>('POST', `/courses/${courseId}/approve`, { decision, comment }),
  remove: (id: string) => request<void>('DELETE', `/courses/${id}`),
  uploadMaterial: (courseId: string, file: File, moduleId?: string) => {
    const form = new FormData()
    form.append('file', file)
    if (moduleId) form.append('module_id', moduleId)
    return request<any>('POST', `/courses/${courseId}/materials`, form)
  },
}

export const instructorApi = {
  courses: () => request<Course[]>('GET', '/instructor/courses'),
}

// ---------------------------------------------------------------------------
// Learning
// ---------------------------------------------------------------------------

export const learningApi = {
  enroll: (courseId: string) => request<Enrollment>('POST', `/courses/${courseId}/enroll`),
  myEnrollments: () => request<Enrollment[]>('GET', '/enrollments/me'),
  updateProgress: (lectureId: string, data: { watched_seconds?: number; completed?: boolean }) =>
    request<{ progress: any; enrollment: Enrollment }>('POST', `/lectures/${lectureId}/progress`, data),
  notes: (lectureId: string) => request<Note[]>('GET', `/lectures/${lectureId}/notes`),
  addNote: (lectureId: string, data: { content: string; timestamp_seconds?: number }) =>
    request<Note>('POST', `/lectures/${lectureId}/notes`, data),
  bookmarks: (lectureId: string) => request<Bookmark[]>('GET', `/lectures/${lectureId}/bookmarks`),
  addBookmark: (lectureId: string, timestamp_seconds: number) =>
    request<Bookmark>('POST', `/lectures/${lectureId}/bookmarks`, { timestamp_seconds }),
  announcements: (courseId: string) => request<Announcement[]>('GET', `/courses/${courseId}/announcements`),
}

// ---------------------------------------------------------------------------
// Assessments
// ---------------------------------------------------------------------------

export const assessmentsApi = {
  assignments: (courseId: string) => request<Assignment[]>('GET', `/courses/${courseId}/assignments`),
  createAssignment: (data: { course_id: string; title: string; instructions?: string; rubric?: any; due_date?: string }) =>
    request<Assignment>('POST', '/assignments', data),
  submitAssignment: (id: string, data: { content?: string; file_url?: string }) =>
    request<Submission>('POST', `/assignments/${id}/submit`, data),
  submissions: (assignmentId: string) => request<Submission[]>('GET', `/assignments/${assignmentId}/submissions`),
  gradeSubmission: (id: string, data: { grade: number; feedback?: string }) =>
    request<Submission>('PUT', `/submissions/${id}/grade`, data),
  quizzes: (courseId: string) => request<Quiz[]>('GET', `/courses/${courseId}/quizzes`),
  createQuiz: (data: { module_id: string; title: string; questions: Partial<QuizQuestion>[] }) =>
    request<Quiz>('POST', '/quizzes', data),
  publishQuiz: (id: string) => request<Quiz>('PUT', `/quizzes/${id}/publish`),
  getQuiz: (id: string) => request<Quiz>('GET', `/quizzes/${id}`),
  startAttempt: (id: string) =>
    request<{ attempt_id: string; quiz: Quiz; questions: QuizQuestion[] }>('POST', `/quizzes/${id}/attempt`),
  submitAttempt: (attemptId: string, answers: any[]) =>
    request<QuizAttemptResult>('POST', `/attempts/${attemptId}/submit`, { answers }),
  quizAttempts: (quizId: string) => request<any[]>('GET', `/quizzes/${quizId}/attempts`),
}

// ---------------------------------------------------------------------------
// AI
// ---------------------------------------------------------------------------

export const aiApi = {
  createSession: (courseId: string, mode = 'intermediate') =>
    request<ChatSession>('POST', '/ai/chat/sessions', { course_id: courseId, mode }),
  sessions: (courseId: string) => request<ChatSession[]>('GET', `/ai/chat/sessions?course_id=${courseId}`),
  setMode: (sessionId: string, mode: string) => request<ChatSession>('PUT', `/ai/chat/sessions/${sessionId}/mode`, { mode }),
  sendMessage: (sessionId: string, content: string) =>
    request<ChatMessage>('POST', `/ai/chat/sessions/${sessionId}/messages`, { content }),
  summarizeLecture: (lectureId: string) =>
    request<{ lecture_id: string; lecture_title: string; summary: string; key_points: string[] }>(
      'POST', `/ai/lectures/${lectureId}/summarize`,
    ),
  generateQuiz: (lectureId: string, num_questions = 5) =>
    request<Quiz>('POST', `/ai/lectures/${lectureId}/generate-quiz`, { num_questions }),
  flashcards: (moduleId: string) => request<any[]>('GET', `/ai/modules/${moduleId}/flashcards`),
  generateFlashcards: (moduleId: string) => request<any[]>('POST', `/ai/modules/${moduleId}/flashcards`),
  generateStudyPlan: (courseId: string) => request<any>('POST', '/ai/study-plan', { course_id: courseId }),
  getStudyPlan: (courseId: string) => request<any>('GET', `/ai/study-plan?course_id=${courseId}`),
}

// ---------------------------------------------------------------------------
// Engagement
// ---------------------------------------------------------------------------

export const engagementApi = {
  recommendations: () => request<Recommendation[]>('GET', '/recommendations/me'),
  badges: () => request<Badge[]>('GET', '/users/me/badges'),
  streak: () => request<Streak>('GET', '/users/me/streak'),
  leaderboard: (courseId: string) => request<any[]>('GET', `/leaderboard/${courseId}`),
  notifications: () => request<Notification[]>('GET', '/notifications/me'),
  markRead: (id: string) => request<Notification>('PUT', `/notifications/${id}/read`),
  markAllRead: () => request<{ ok: boolean }>('PUT', '/notifications/read-all'),
  certificates: () => request<Certificate[]>('GET', '/certificates/me'),
}

// ---------------------------------------------------------------------------
// Community
// ---------------------------------------------------------------------------

export const communityApi = {
  allThreads: () => request<Thread[]>('GET', '/threads'),
  createThread: (courseId: string, data: { title: string; content?: string }) =>
    request<Thread>('POST', courseId ? `/courses/${courseId}/threads` : '/threads', data),
  threads: (courseId: string) => request<Thread[]>('GET', `/courses/${courseId}/threads`),
  thread: (id: string) => request<Thread>('GET', `/threads/${id}`),
  addPost: (threadId: string, content: string) => request<Post>('POST', `/threads/${threadId}/posts`, { content }),
  reportPost: (postId: string) => request<any>('POST', `/posts/${postId}/report`, {}),
  createAnnouncement: (courseId: string, content: string) =>
    request<Announcement>('POST', `/courses/${courseId}/announcements`, { content }),
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

export const adminApi = {
  users: (q?: string) => request<User[]>('GET', `/admin/users${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  createUser: (data: { full_name: string; email: string; password: string; role: 'student' | 'instructor' }) =>
    request<User>('POST', '/admin/users', data),
  suspend: (userId: string, is_active: boolean) =>
    request<User>('PUT', `/admin/users/${userId}/suspend`, { is_active }),
  deleteUser: (userId: string) => request<void>('DELETE', `/admin/users/${userId}`),
  pendingCourses: () => request<Course[]>('GET', '/admin/courses/pending'),
  overview: () => request<any>('GET', '/admin/analytics/overview'),
  flaggedPosts: () => request<Post[]>('GET', '/admin/moderation/flagged-posts'),
  dismissPost: (postId: string) => request<Post>('PUT', `/admin/posts/${postId}/dismiss`, {}),
  deletePost: (postId: string) => request<void>('DELETE', `/admin/posts/${postId}`),
  allCourses: () => request<Course[]>('GET', '/admin/courses'),
  createCourse: (data: {
    title: string; description?: string; category?: string; difficulty?: string;
    price?: number; thumbnail_url?: string; instructor_id: string; student_ids: string[];
    status?: 'approved' | 'rejected' | 'pending';
  }) => request<Course>('POST', '/courses', data),
}

// ---------------------------------------------------------------------------
// Uploads (stored in Neon object storage bucket; presigned download)
// ---------------------------------------------------------------------------

export interface UploadItem {
  key: string
  size_bytes: number
  last_modified?: string
}

export const uploadsApi = {
  upload: async (file: File, onProgress?: (pct: number) => void): Promise<{ file: any }> => {
    const { token } = useAuthStore.getState()
    const form = new FormData()
    form.append('file', file)
    const headers: Record<string, string> = {}
    if (token) headers.Authorization = `Bearer ${token}`
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      xhr.open('POST', `${API_BASE}/uploads`)
      if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`)
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && onProgress) onProgress(Math.round((e.loaded / e.total) * 100))
      }
      xhr.onload = () => {
        let data: any = null
        try { data = JSON.parse(xhr.responseText) } catch { /* ignore */ }
        if (xhr.status >= 200 && xhr.status < 300) resolve(data)
        else reject(new ApiError(data?.error?.code ?? 'UPLOAD_FAILED', data?.error?.message ?? `Upload failed (${xhr.status})`))
      }
      xhr.onerror = () => reject(new ApiError('NETWORK_ERROR', 'Cannot reach the API server on port 4000'))
      xhr.send(form)
    })
  },
  list: () => request<{ ok: boolean; items: UploadItem[] }>('GET', '/uploads'),
  getDownloadUrl: async (key: string): Promise<string> => {
    const res = await request<{ ok: boolean; url: string }>('GET', `/uploads/${key}`)
    return res.url
  },
}

export const API_ROOT = API_BASE
