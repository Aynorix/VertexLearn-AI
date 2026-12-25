export interface User {
  id: string
  full_name: string
  email: string
  roles: string[]
  avatar_url?: string | null
  is_active?: boolean
  created_at?: string
}

export interface Lecture {
  id: string
  module_id: string
  title: string
  video_url?: string | null
  transcript?: string | null
  duration_seconds?: number | null
  order_index: number
  start_seconds?: number | null
}

export interface Module {
  id: string
  course_id: string
  title: string
  order_index: number
  lectures?: Lecture[]
}

export interface Course {
  id: string
  title: string
  description?: string | null
  category?: string | null
  difficulty?: string | null
  thumbnail_url?: string | null
  instructor_id?: string | null
  instructor_name?: string
  status: string
  price?: number
  modules_count?: number
  lectures_count?: number
  duration_seconds?: number
  students_count?: number
  rating?: number
  modules?: Module[]
  created_at?: string
  analytics?: any
}

export interface Enrollment {
  id: string
  user_id: string
  course_id: string
  progress_percent: number
  enrolled_at: string
  course?: Course | null
  lectures_total?: number
  lectures_completed?: number
}

export interface Note {
  id: string
  user_id: string
  lecture_id: string
  timestamp_seconds: number
  content: string
  created_at: string
}

export interface Bookmark {
  id: string
  user_id: string
  lecture_id: string
  timestamp_seconds: number
  created_at: string
}

export interface Assignment {
  id: string
  course_id: string
  title: string
  instructions?: string
  rubric?: any
  due_date?: string | null
  my_submission?: Submission | null
  submissions_count?: number
}

export interface Submission {
  id: string
  assignment_id: string
  user_id: string
  content?: string
  file_url?: string | null
  submitted_at: string
  grade?: number | null
  feedback?: string | null
  student_name?: string
}

export interface QuizOption {
  id: string
  option_text: string
  is_correct?: boolean
}

export interface QuizQuestion {
  id: string
  quiz_id?: string
  question_text: string
  question_type: 'mcq' | 'multi_select' | 'short_answer'
  order_index?: number
  options: QuizOption[]
}

export interface Quiz {
  id: string
  module_id: string
  course_id: string
  title: string
  status: 'draft' | 'published'
  is_ai_generated?: boolean
  questions?: QuizQuestion[]
  questions_count?: number
  attempts_count?: number
  my_best_score?: number | null
}

export interface QuizAttemptResult {
  attempt_id: string
  score: number
  correct: number
  total: number
  pending_review: number
  results: { question_id: string; is_correct: boolean | null; correct_option_ids: string[] }[]
}

export interface Source {
  lecture_id: string
  lecture_title: string
  timestamp_seconds: number
  score: number
  text: string
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant' | 'system'
  content: string
  sources?: Source[]
  mode?: string
  created_at: string
}

export interface ChatSession {
  id: string
  course_id: string
  mode: 'beginner' | 'intermediate' | 'advanced'
  messages: ChatMessage[]
  created_at?: string
}

export interface Badge {
  id: number
  name: string
  description: string
  earned_at?: string
}

export interface Streak {
  user_id: string
  current_streak: number
  longest_streak: number
  last_active_date?: string | null
}

export interface Notification {
  id: string
  user_id: string
  title: string
  body: string
  is_read: boolean
  created_at: string
}

export interface Thread {
  id: string
  course_id: string
  title: string
  author_name?: string
  posts_count?: number
  first_post?: string
  created_at: string
  posts?: Post[]
}

export interface Post {
  id: string
  thread_id: string
  user_id: string
  author_name?: string
  content: string
  is_flagged?: boolean
  created_at: string
  thread_title?: string
  course_title?: string
}

export interface Certificate {
  id: string
  user_id: string
  course_id: string
  certificate_url: string
  issued_at: string
  course_title?: string
}

export interface Announcement {
  id: string
  course_id: string
  content: string
  author_name?: string
  created_at: string
}

export interface Recommendation {
  id: string
  recommended_course_id: string
  reason: string
  score: number
  course: Course
}
