import React, { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './style.css'

function App() {
  const [status, setStatus] = useState('checking')

  async function checkServer() {
    setStatus('checking')
    try {
      const response = await fetch('/api/health', { signal: AbortSignal.timeout(5000) })
      const data = await response.json()
      setStatus(response.ok && data.status === 'ok' ? 'online' : 'unavailable')
    } catch {
      setStatus('unavailable')
    }
  }

  useEffect(() => { checkServer() }, [])

  return (
    <main className="grid min-h-dvh place-items-center bg-slate-950 px-5 text-white">
      <section className="w-full max-w-sm border-l-4 border-lime-300 pl-5">
        <p className="text-xs font-bold uppercase tracking-widest text-lime-300">Match centre</p>
        <h1 className="my-3 text-4xl font-black">Krikbuzz Live</h1>
        <p role="status" className="text-slate-300">
          {status === 'checking' ? 'Checking server…' : `Server ${status}`}
        </p>
        <button className="mt-5 rounded-lg bg-lime-300 px-5 py-3 font-bold text-slate-950 disabled:opacity-50"
          disabled={status === 'checking'} onClick={checkServer}>Check again</button>
      </section>
    </main>
  )
}

createRoot(document.getElementById('root')).render(<App />)
