import { useEffect, useState } from 'react'
import { uploadsApi, type UploadItem } from '../services/api'
import { Upload, File, Download, RefreshCw, AlertCircle } from 'lucide-react'
import toast from 'react-hot-toast'

function fmtSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function filenameFromKey(key: string) {
  return key.split('/').pop() ?? key
}

export default function Uploads() {
  const [items, setItems] = useState<UploadItem[]>([])
  const [loading, setLoading] = useState(true)
  const [uploading, setUploading] = useState(false)
  const [progress, setProgress] = useState(0)
  const [dragging, setDragging] = useState(false)

  const load = () => {
    setLoading(true)
    uploadsApi
      .list()
      .then((res) => setItems(res.items ?? []))
      .catch((err) => toast.error(err.message))
      .finally(() => setLoading(false))
  }

  useEffect(load, [])

  async function handleFile(file: File | undefined | null) {
    if (!file) return
    if (file.size > 50 * 1024 * 1024) {
      toast.error('File too large (max 50 MB)')
      return
    }
    setUploading(true)
    setProgress(0)
    try {
      const res = await uploadsApi.upload(file, setProgress)
      toast.success(`Uploaded ${filenameFromKey(res.file?.key ?? file.name)}`)
      load()
    } catch (err: any) {
      toast.error(err.message ?? 'Upload failed')
    } finally {
      setUploading(false)
      setProgress(0)
    }
  }

  async function download(key: string) {
    try {
      const url = await uploadsApi.getDownloadUrl(key)
      const a = document.createElement('a')
      a.href = url
      a.download = filenameFromKey(key)
      document.body.appendChild(a)
      a.click()
      a.remove()
      toast.success('Starting download')
    } catch (err: any) {
      toast.error(err.message ?? 'Could not create download link')
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">File Uploads</h1>
          <p className="text-sm text-slate-500">Files are stored in your Neon bucket (object storage).</p>
        </div>
        <button
          onClick={load}
          className="flex items-center space-x-1.5 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      <div
        onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); handleFile(e.dataTransfer.files?.[0]) }}
        onClick={() => document.getElementById('file-input')?.click()}
        className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-10 text-center transition-colors ${
          dragging ? 'border-primary-500 bg-primary-50' : 'border-slate-300 bg-white hover:border-primary-400'
        }`}
      >
        <input id="file-input" type="file" className="hidden" onChange={(e) => handleFile(e.target.files?.[0])} />
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-primary-100">
          <Upload className="h-6 w-6 text-primary-600" />
        </div>
        <p className="text-sm font-medium text-slate-700">Click or drop a file to upload</p>
        <p className="mt-1 text-xs text-slate-500">Max 50 MB · stored in the Neon bucket</p>
        {uploading && (
          <div className="mt-4 w-full max-w-xs">
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
              <div className="h-full bg-primary-600 transition-all" style={{ width: `${progress}%` }} />
            </div>
            <p className="mt-1 text-xs text-slate-500">Uploading… {progress}%</p>
          </div>
        )}
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-800">Your uploads ({items.length})</h2>
        </div>
        {loading ? (
          <div className="p-6 text-sm text-slate-500">Loading…</div>
        ) : items.length === 0 ? (
          <div className="flex items-center space-x-2 p-6 text-sm text-slate-500">
            <AlertCircle className="h-4 w-4" /> No files yet.
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {items.map((it) => (
              <li key={it.key} className="flex items-center justify-between gap-4 px-4 py-3">
                <div className="flex min-w-0 items-center space-x-3">
                  <File className="h-5 w-5 shrink-0 text-slate-400" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-800">{filenameFromKey(it.key)}</p>
                    <p className="truncate text-xs text-slate-500">{it.key} · {fmtSize(it.size_bytes)}</p>
                  </div>
                </div>
                <button
                  onClick={() => download(it.key)}
                  className="flex shrink-0 items-center space-x-1.5 rounded-lg bg-primary-50 px-3 py-1.5 text-sm font-medium text-primary-700 hover:bg-primary-100"
                >
                  <Download className="h-4 w-4" />
                  Download
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}