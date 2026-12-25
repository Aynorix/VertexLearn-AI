import { Link, useNavigate } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { coursesApi } from '../services/api'
import type { Course } from '../types'
import { ArrowRight, BookOpen, TrendingUp, Sparkles, CheckCircle, Clock, PlayCircle } from 'lucide-react'

export default function Landing() {
  const navigate = useNavigate()
  const [courses, setCourses] = useState<Course[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    coursesApi
      .list()
      .then((data) => {
        setCourses(data)
        setLoading(false)
      })
      .catch((err) => {
        setError(err.message)
        setLoading(false)
      })
  }, [])

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-primary-600" />
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Hero */}
      <section className="relative overflow-hidden bg-gradient-to-b from-slate-50 to-white py-20 lg:py-32">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="text-center">
            <h1 className="font-display text-4xl font-bold tracking-tight text-slate-900 sm:text-6xl">
              Learn Faster with <span className="text-primary-600">AI Tutors</span>
            </h1>
            <p className="mt-6 text-lg text-slate-600 max-w-2xl mx-auto">
              VertexLearn AI is an LMS with an embedded RAG-powered tutor. Every answer is grounded in
              your course material — complete with citations. Build, teach, and master any topic.
            </p>
            <div className="mt-10 flex flex-col items-center justify-center gap-4 sm:flex-row">
              <Link
                to="/login"
                className="rounded-lg bg-primary-600 px-8 py-3 text-base font-medium text-white hover:bg-primary-700 transition-colors w-full sm:w-auto"
              >
                Start Learning
              </Link>
              <Link
                to="/login"
                className="rounded-lg border border-slate-300 bg-white px-8 py-3 text-base font-medium text-slate-700 hover:bg-slate-50 transition-colors w-full sm:w-auto"
              >
                Sign In
              </Link>
            </div>
          </div>

          {/* Stats row */}
          <div className="mt-16 grid grid-cols-2 gap-8 md:grid-cols-4">
            {[
              { icon: BookOpen, label: 'Courses', value: '50+' },
              { icon: TrendingUp, label: 'Completion Rate', value: '+25%' },
              { icon: Sparkles, label: 'AI Answers <10s', value: '98%' },
              { icon: CheckCircle, label: 'Auto-graded Quizzes', value: '85%+' },
            ].map((stat) => (
              <div key={stat.label} className="text-center p-4 rounded-xl bg-white border border-slate-100">
                <stat.icon className="h-8 w-8 mx-auto text-primary-600" aria-hidden="true" />
                <div className="mt-2 text-3xl font-bold text-slate-900">{stat.value}</div>
                <div className="text-sm text-slate-500">{stat.label}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Course catalog */}
      <section className="py-16 bg-white">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between mb-8">
            <h2 className="font-display text-3xl font-bold text-slate-900">Browse Courses</h2>
            {error && (
              <p className="text-sm text-amber-600">Showing demo data — connect backend for live data.</p>
            )}
          </div>

          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {courses.map((course) => (
              <Link
                key={course.id}
                to={`/app/courses/${course.id}`}
                className="group block rounded-xl border border-slate-200 bg-white p-6 shadow-sm hover:border-primary-300 hover:shadow-md transition-all duration-200"
              >
                <div className="flex items-start space-x-3">
                  <div className="h-12 w-12 flex-shrink-0 rounded-lg bg-primary-50 flex items-center justify-center">
                    <BookOpen className="h-6 w-6 text-primary-600" aria-hidden="true" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="text-lg font-semibold text-slate-900 group-hover:text-primary-600 transition-colors">
                      {course.title}
                    </h3>
                    <p className="mt-1 text-sm text-slate-500 line-clamp-2">{course.description}</p>
                    <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600">
                        {course.category}
                      </span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600 capitalize">
                        {course.difficulty}
                      </span>
                      <span className="flex items-center space-x-1 text-slate-400">
                        <Clock className="h-3 w-3" />
                        <span>~{Math.round((course.modules?.[0]?.lectures?.length ?? 4) * 0.5)}h</span>
                      </span>
                    </div>
                  </div>
                </div>
                <div className="mt-4 pt-4 border-t border-slate-100 flex items-center justify-between">
                  <span className="text-sm font-medium text-slate-700">Start Course</span>
                  <ArrowRight className="h-5 w-5 text-slate-400 group-hover:text-primary-600 transition-colors" />
                </div>
              </Link>
            ))}
          </div>

          {courses.length === 0 && (
            <div className="text-center py-12">
              <p className="text-slate-500">No courses found. Be the first to create one!</p>
              <Link
                to="/login"
                className="mt-4 inline-block rounded-lg bg-primary-600 px-6 py-2 text-sm font-medium text-white hover:bg-primary-700"
              >
                Sign In
              </Link>
            </div>
          )}
        </div>
      </section>

      {/* Features */}
      <section className="py-16 bg-slate-50">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <h2 className="font-display text-3xl font-bold text-center text-slate-900 mb-12">
            Built for Modern Learning
          </h2>
          <div className="grid gap-8 md:grid-cols-3">
            {[
              {
                icon: Sparkles,
                title: 'AI Tutor with Citations',
                desc: 'Ask questions in natural language. Get answers grounded in your course material with inline citations linking to exact lecture timestamps.',
              },
              {
                icon: PlayCircle,
                title: 'Video-First Courses',
                desc: 'Upload videos or PDFs. Automatic transcription, chunking, and embedding makes every second searchable and referenceable.',
              },
              {
                icon: CheckCircle,
                title: 'Smart Quizzes & Grading',
                desc: 'AI generates draft quizzes from transcripts. MCQs auto-grade instantly; short answers route to instructor review.',
              },
            ].map((f) => (
              <div key={f.title} className="rounded-xl bg-white p-6 border border-slate-100 hover:border-slate-200 transition-colors">
                <div className="h-12 w-12 rounded-lg bg-primary-50 flex items-center justify-center mb-4">
                  <f.icon className="h-6 w-6 text-primary-600" aria-hidden="true" />
                </div>
                <h3 className="text-xl font-semibold text-slate-900">{f.title}</h3>
                <p className="mt-2 text-slate-600">{f.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="py-16 bg-slate-900">
        <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8 text-center">
          <h2 className="font-display text-3xl font-bold text-white">
            Ready to Build Your First Course?
          </h2>
          <p className="mt-4 text-lg text-slate-300">
            Join instructors creating AI-powered learning experiences. Free to start, no credit card required.
          </p>
          <div className="mt-8 flex flex-col items-center justify-center gap-4 sm:flex-row">
            <Link
              to="/login"
              className="rounded-lg bg-primary-600 px-8 py-3 text-base font-medium text-white hover:bg-primary-700 transition-colors w-full sm:w-auto"
            >
              Sign In
            </Link>
            <Link
              to="/login"
              className="rounded-lg border border-slate-700 bg-transparent px-8 py-3 text-base font-medium text-white hover:bg-slate-800 transition-colors w-full sm:w-auto"
            >
              Sign In
            </Link>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="bg-slate-950 py-8 text-slate-400">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 text-center text-sm">
          <p>© {new Date().getFullYear()} VertexLearn AI. Built with React, Node, Python & PostgreSQL.</p>
        </div>
      </footer>
    </div>
  )
}
