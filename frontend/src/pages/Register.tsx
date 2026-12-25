import { Link } from 'react-router-dom'
import { Mail, Lock, AlertCircle } from 'lucide-react'
import toast from 'react-hot-toast'

export default function Register() {
  return (
    <div className="w-full max-w-md mx-auto">
      <div className="bg-white rounded-xl border border-slate-200 p-8 shadow-sm">
        <div className="text-center mb-8">
          <AlertCircle className="mx-auto h-8 w-8 text-amber-500" />
          <h1 className="font-display text-2xl font-bold text-slate-900">Registration is managed by your institution</h1>
          <p className="mt-2 text-slate-600">
            Student and instructor accounts are created by your institution. Please contact your administrator to receive
            your login credentials, then sign in below.
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50 p-6">
          <h3 className="text-sm font-semibold text-slate-700 mb-4">Sign in</h3>
          <Link to="/login" className="inline-flex items-center gap-1.5 rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700">
            <Mail className="h-4 w-4" /> Go to sign in
          </Link>
        </div>
      </div>
    </div>
  )
}
