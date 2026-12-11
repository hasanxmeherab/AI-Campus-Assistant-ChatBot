import { useEffect, useState } from 'react'

const categories = ['Faculty', 'Department', 'Fees', 'Deadlines', 'Requirements', 'Other']
const field = 'mt-1 w-full rounded-lg border border-[#d9cde9] bg-white px-3 py-2 text-[#302741] focus-visible:outline-2 focus-visible:outline-violet-700'
const button = 'inline-flex min-h-10 items-center justify-center rounded-lg bg-[#6137ac] px-4 py-2 font-semibold text-white hover:bg-[#4d2a8d] disabled:opacity-50'

async function adminRequest(path, options = {}) {
  const response = await fetch(`/api/admin${path}`, {
    ...options,
    credentials: 'same-origin',
    headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers },
  })
  if (response.status === 204) return null
  const result = response.headers.get('content-type')?.includes('application/json') ? await response.json() : null
  if (!response.ok) throw new Error(result?.error || 'The admin request failed. Please try again.')
  return result
}

export default function AdminPanel() {
  const [enabled, setEnabled] = useState(true)
  const [authenticated, setAuthenticated] = useState(false)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [tab, setTab] = useState('content')
  const [records, setRecords] = useState([])
  const [questions, setQuestions] = useState([])
  const [category, setCategory] = useState('Department')
  const [section, setSection] = useState('')
  const [text, setText] = useState('')
  const [tuition, setTuition] = useState(null)
  const [freshness, setFreshness] = useState({ verified_at: '', valid_until: '', source_url: '' })
  const [editing, setEditing] = useState(null)
  const [filter, setFilter] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  async function loadContent() {
    const result = await adminRequest('/content')
    setRecords(result.records)
  }
  async function loadQuestions() {
    const result = await adminRequest('/unanswered')
    setQuestions(result.questions)
  }

  useEffect(() => {
    adminRequest('/session').then((result) => {
      setEnabled(result.enabled)
      setAuthenticated(result.authenticated)
      if (result.authenticated) return Promise.all([loadContent(), loadQuestions()])
    }).catch((error) => setNotice(error.message))
  }, [])

  async function signIn(event) {
    event.preventDefault()
    setBusy(true); setNotice('')
    try {
      await adminRequest('/login', { method: 'POST', body: JSON.stringify({ username, password }) })
      setPassword(''); setAuthenticated(true)
      await Promise.all([loadContent(), loadQuestions()])
    } catch (error) { setNotice(error.message) } finally { setBusy(false) }
  }

  async function signOut() {
    try { await adminRequest('/logout', { method: 'POST' }) } finally { setAuthenticated(false); setRecords([]); setQuestions([]) }
  }

  function startEdit(record) {
    setEditing(record.id); setSection(record.section); setText(record.text)
    setTuition(record.tuition ? Object.fromEntries(['total_cost', 'admission_payment', 'average_semester_fee', 'tuition_fee', 'other_fees_calculated', 'credits', 'duration_years'].map((key) => [key, record.tuition[key] ?? ''])) : null)
    setFreshness({ verified_at: record.verified_at || '', valid_until: record.valid_until || '', source_url: record.source_url || '' })
    setCategory(categories.find((item) => record.section.toLowerCase().includes(item.toLowerCase())) || 'Other')
    window.scrollTo(0, 0)
  }

  function resetForm() { setEditing(null); setSection(''); setText(''); setTuition(null); setFreshness({ verified_at: '', valid_until: '', source_url: '' }); setCategory('Department') }

  async function save(event) {
    event.preventDefault(); setBusy(true); setNotice('')
    const nextSection = section.trim().toLowerCase().startsWith(category.toLowerCase()) ? section.trim() : `${category}: ${section.trim()}`
    try {
      await adminRequest(editing ? `/content/${encodeURIComponent(editing)}` : '/content', {
        method: editing ? 'PUT' : 'POST', body: JSON.stringify({ section: nextSection, text, verified_at: freshness.verified_at || null, valid_until: freshness.valid_until || null, source_url: freshness.source_url || null, ...(tuition ? { tuition: Object.fromEntries(Object.entries(tuition).map(([key, value]) => [key, value === '' ? null : Number(value)])) } : {}) }),
      })
      await loadContent(); resetForm(); setNotice(editing ? 'Entry updated.' : 'Entry added to the searchable knowledge base.')
    } catch (error) { setNotice(error.message) } finally { setBusy(false) }
  }

  async function remove(record) {
    if (!window.confirm(`Delete “${record.section}” from the searchable knowledge base?`)) return
    setNotice('')
    try { await adminRequest(`/content/${encodeURIComponent(record.id)}`, { method: 'DELETE' }); await loadContent(); setNotice('Entry deleted.') }
    catch (error) { setNotice(error.message) }
  }

  async function removeQuestion(id) {
    setNotice('')
    try { await adminRequest(`/unanswered/${encodeURIComponent(id)}`, { method: 'DELETE' }); await loadQuestions() }
    catch (error) { setNotice(error.message) }
  }

  if (!authenticated) {
    return (
      <main className="min-h-dvh bg-[#f5f1fb] px-4 py-5 text-[#241b32] sm:grid sm:place-items-center sm:px-8 sm:py-10">
        <div className="mx-auto w-full max-w-6xl">
          <a href="#home" className="mb-5 inline-flex items-center gap-2 rounded-lg px-2 py-2 text-sm font-semibold text-[#4d2e79] hover:bg-white/70 focus-visible:outline-2 focus-visible:outline-violet-700">
            <span aria-hidden="true">←</span> Back to admissions guide
          </a>
          <section className="grid overflow-hidden rounded-[1.75rem] bg-white shadow-[0_24px_80px_#30234f1c] lg:min-h-[640px] lg:grid-cols-[1.08fr_.92fr]">
            <div className="relative min-h-[230px] overflow-hidden bg-[#34205a] sm:min-h-[300px] lg:min-h-full">
              <img
                src={`${import.meta.env.BASE_URL}diu-campus.jpg`}
                alt="Daffodil International University campus"
                className="absolute inset-0 h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#21123eeF] via-[#21123e55] to-[#21123e20]" />
              <div className="absolute inset-x-0 bottom-0 p-6 text-white sm:p-9 lg:p-11">
                <span className="inline-grid h-11 w-11 place-items-center rounded-xl border border-white/30 bg-white/15 text-sm font-extrabold tracking-wide backdrop-blur-sm">DIU</span>
                <p className="mt-5 text-xs font-bold uppercase tracking-[.2em] text-white/75">Daffodil International University</p>
                <h1 className="mt-2 max-w-lg text-3xl leading-tight font-bold tracking-tight sm:text-4xl">Knowledge for a brighter campus.</h1>
                <p className="mt-3 max-w-md text-sm leading-relaxed text-white/80">Manage the information that powers the DIU Campus Assistant.</p>
              </div>
            </div>

            <div className="flex items-center justify-center px-6 py-9 sm:px-10 sm:py-12 lg:px-12">
              <div className="w-full max-w-md">
                <div className="mb-8">
                  <p className="text-sm font-bold text-violet-800">CAMPUS ASSISTANT</p>
                  <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-[#241b32]">Admin sign in</h2>
                  <p className="mt-2 text-sm leading-relaxed text-[#625773]">Sign in to manage knowledge entries and review unanswered questions.</p>
                </div>

                {notice && <p role="status" className="mb-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">{notice}</p>}
                {!enabled ? (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
                    <h3 className="font-bold">Admin access is disabled</h3>
                    <p className="mt-1 leading-relaxed">Set ADMIN_PASSWORD in the server environment to enable sign in.</p>
                  </div>
                ) : (
                  <form onSubmit={signIn}>
                    <label className="block text-sm font-semibold" htmlFor="admin-username">Username</label>
                    <input className={`${field} mt-2 min-h-12`} id="admin-username" type="text" autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value)} required />
                    <label className="mt-5 block text-sm font-semibold" htmlFor="admin-password">Password</label>
                    <input className={`${field} mt-2 min-h-12`} id="admin-password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required />
                    <button className={`${button} mt-6 min-h-12 w-full`} disabled={busy}>{busy ? 'Signing in…' : 'Sign in to admin'}</button>
                    <p className="mt-5 text-center text-xs leading-relaxed text-[#746987]">Authorized DIU Campus Assistant administrators only.</p>
                  </form>
                )}
              </div>
            </div>
          </section>
          <p className="mt-5 text-center text-xs text-[#746987]">Daffodil International University · Campus Assistant</p>
        </div>
      </main>
    )
  }

  return (
    <main className="min-h-dvh bg-[#f5f1fb] px-4 py-6 text-[#241b32] sm:px-8 sm:py-9">
      <div className="mx-auto max-w-7xl">
        <header className="mb-7 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#ece5f5] bg-white px-5 py-5 shadow-sm sm:px-7">
          <div className="flex items-center gap-4"><span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-[#6137ac] text-xs font-extrabold tracking-wide text-white shadow-sm">DIU</span><div><a href="#home" className="text-sm font-semibold text-violet-800 hover:underline">← Admissions guide</a><h1 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl">Campus Assistant Admin</h1><p className="mt-1 text-sm text-[#625773]">Manage knowledge entries and review unanswered questions.</p></div></div>
          <button type="button" className="min-h-10 rounded-xl border border-[#d9cde9] px-4 py-2 text-sm font-semibold text-[#4e4262] transition hover:border-violet-300 hover:bg-violet-50" onClick={signOut}>Sign out</button>
        </header>
        {notice && <p role="status" className="mb-5 rounded-xl border border-violet-200 bg-white px-4 py-3 text-sm shadow-sm">{notice}</p>}
          <div className="mb-6 inline-flex flex-wrap gap-2 rounded-2xl border border-[#ece5f5] bg-white p-2 shadow-sm" role="tablist" aria-label="Admin sections">
            {['content', 'unanswered'].map((item) => <button type="button" key={item} role="tab" aria-selected={tab === item} onClick={() => { setTab(item); setNotice(''); if (item === 'unanswered') void loadQuestions() }} className={`min-h-10 rounded-xl px-4 py-2 text-sm font-semibold capitalize transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-700 ${tab === item ? 'bg-[#6137ac] text-white shadow-sm' : 'text-[#4e4262] hover:bg-violet-50'}`}>{item === 'content' ? 'Knowledge base' : `Unanswered (${questions.length})`}</button>)}
          </div>
          {tab === 'content' ? <div className="grid items-start gap-6 lg:grid-cols-[minmax(16rem,.75fr)_minmax(0,1.25fr)]">
            <form onSubmit={save} className="rounded-2xl border border-[#ece5f5] bg-white p-5 shadow-[0_8px_28px_#30234f0b] sm:p-6">
              <h2 className="text-lg font-bold">{editing ? 'Edit entry' : 'Add an entry'}</h2>
              <label className="mt-4 block text-sm font-semibold" htmlFor="entry-category">Category</label>
              <select id="entry-category" className={field} value={category} onChange={(event) => setCategory(event.target.value)}>{categories.map((item) => <option key={item}>{item}</option>)}</select>
              <label className="mt-4 block text-sm font-semibold" htmlFor="entry-section">Title or topic</label>
              <input id="entry-section" className={field} maxLength={160} value={section} onChange={(event) => setSection(event.target.value)} required />
              <label className="mt-4 block text-sm font-semibold" htmlFor="entry-text">Answer content</label>
              <textarea id="entry-text" className={`${field} min-h-40`} maxLength={8000} value={text} onChange={(event) => setText(event.target.value)} required />
              <fieldset className="mt-5 rounded-xl border border-[#e7dff2] p-3"><legend className="px-1 text-sm font-bold">Source and freshness</legend><div className="grid gap-3 sm:grid-cols-2"><label className="text-xs font-semibold">Verified on<input className={field} type="date" value={freshness.verified_at} onChange={(event) => setFreshness((value) => ({ ...value, verified_at: event.target.value }))} /></label><label className="text-xs font-semibold">Valid until<input className={field} type="date" value={freshness.valid_until} onChange={(event) => setFreshness((value) => ({ ...value, valid_until: event.target.value }))} /></label><label className="text-xs font-semibold sm:col-span-2">Official source URL<input className={field} type="url" placeholder="https://..." value={freshness.source_url} onChange={(event) => setFreshness((value) => ({ ...value, source_url: event.target.value }))} /></label></div><p className="mt-2 text-xs text-[#625773]">Leave verification dates empty when they are unknown. Unverified time-sensitive answers will carry a freshness warning.</p></fieldset>
              {tuition && <fieldset className="mt-5 rounded-xl border border-violet-200 p-3"><legend className="px-1 text-sm font-bold">Structured tuition values (BDT unless stated)</legend><p className="mb-3 text-xs text-[#625773]">These values drive program fee answers. Updating them here changes those answers immediately.</p><div className="grid gap-3 sm:grid-cols-2">{[
                ['total_cost', 'Total program cost'], ['admission_payment', 'Admission payment'], ['average_semester_fee', 'Average semester fee'], ['tuition_fee', 'Tuition fee'], ['other_fees_calculated', 'Other fees (calculated)'], ['credits', 'Credit hours'], ['duration_years', 'Duration (years)'],
              ].map(([key, label]) => <label key={key} className="text-xs font-semibold">{label}<input className={field} type="number" min="0" step="any" value={tuition[key]} onChange={(event) => setTuition((current) => ({ ...current, [key]: event.target.value }))} /></label>)}</div></fieldset>}
              {editing && records.find((record) => record.id === editing)?.textOnlyForStructuredAnswers && <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs font-semibold text-amber-900">Text-only edit, does not affect structured answers.</p>}
              <div className="mt-4 flex gap-2"><button className={button} disabled={busy}>{editing ? 'Save changes' : 'Add to knowledge base'}</button>{editing && <button type="button" className="rounded-lg border px-4" onClick={resetForm}>Cancel</button>}</div>
              <p className="mt-3 text-xs text-[#625773]">Entries are indexed immediately. Use one fact or topic per entry and include source details in the text when useful.</p>
            </form>
            <section className="min-w-0 rounded-2xl border border-[#ece5f5] bg-white p-5 shadow-[0_8px_28px_#30234f0b] sm:p-6">
              <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-lg font-bold">Knowledge entries</h2><p className="text-sm text-[#625773]">{records.length} searchable records</p></div><label className="text-sm font-semibold">Filter entries<input className={`${field} mt-1`} placeholder="Search title or content" value={filter} onChange={(event) => setFilter(event.target.value)} /></label></div>
              <ul className="mt-4 max-h-[70dvh] divide-y overflow-y-auto">
                {records.filter((record) => `${record.section} ${record.text} ${record.source}`.toLowerCase().includes(filter.toLowerCase())).map((record) => <li className="py-4" key={record.id}>
                  <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h3 className="font-bold">{record.section}</h3><p className="mt-0.5 text-xs text-[#746987]">{record.source}</p><p className="mt-1 text-xs text-[#746987]">Verified: {record.verified_at || 'unknown'} · Valid until: {record.valid_until || 'unknown'}{record.source_url && <> · <a className="text-violet-800 underline" href={record.source_url} target="_blank" rel="noreferrer">Source</a></>}</p><p className="mt-2 line-clamp-4 whitespace-pre-wrap break-words text-sm text-[#50465d]">{record.text}</p></div>
                    <div className="flex shrink-0 gap-2"><button type="button" className="rounded-md px-2 py-1 text-sm font-semibold text-violet-800 hover:bg-violet-50" onClick={() => startEdit(record)}>Edit</button><button type="button" className="rounded-md px-2 py-1 text-sm font-semibold text-red-700 hover:bg-red-50" onClick={() => void remove(record)}>Delete</button></div>
                  </div>
                </li>)}
              </ul>
            </section>
          </div> : <section className="rounded-2xl border border-[#ece5f5] bg-white p-5 shadow-[0_8px_28px_#30234f0b] sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-bold">Unanswered questions</h2><p className="text-sm text-[#625773]">Only unanswered question text is stored. Chat transcripts and user identities are not collected.</p></div><a className={`${button} no-underline`} href="/api/admin/unanswered/export">Export CSV</a></div>
            <ul className="mt-4 divide-y">{questions.map((item) => <li key={item._id} className="py-3"><p className="whitespace-pre-wrap break-words">{item.question}</p><time className="mt-1 block text-xs text-[#746987]">{new Date(item.createdAt).toLocaleString()}</time><button type="button" className="mt-1 text-sm font-semibold text-red-700 underline" onClick={() => void removeQuestion(item._id)}>Delete</button></li>)}</ul>
            {!questions.length && <p className="py-8 text-center text-[#625773]">No unanswered questions have been recorded.</p>}
          </section>}
      </div>
    </main>
  )
}
