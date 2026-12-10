import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { maxAnswerLength, maxHistoryCharacters, maxHistoryMessages, maxQuestionLength } from '../../chat-limits.js'
import './styles.css'
import AdmissionsHome from './AdmissionsHome.jsx'
import AdminPanel from './AdminPanel.jsx'

const suggestions = [
  { title: 'Admission', question: 'What are the admission requirements at DIU?' },
  { title: 'Tuition Fees', question: 'What are the tuition fees at DIU?' },
  { title: 'Departments', question: 'What departments and programs does DIU offer?' },
  { title: 'Faculty', question: 'What faculties does DIU have?' },
  { title: 'Contact', question: 'How can I contact DIU Admissions?' },
]

const focusRing = 'focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-violet-700'

function recentHistory(messages) {
  const history = []
  let characters = 0
  for (const { role, text } of messages.slice(-maxHistoryMessages).reverse()) {
    if (role !== 'user' && role !== 'assistant') continue
    const content = text.slice(0, role === 'user' ? maxQuestionLength : maxAnswerLength)
    characters += content.length
    if (characters > maxHistoryCharacters) break
    history.push({ role, content })
  }
  return history.reverse()
}

function ChatMessage({ message, onRetry, pending }) {
  if (message.role === 'user') {
    return (
      <div className="ml-auto max-w-[90%] rounded-2xl rounded-br-sm bg-[#ece5ff] px-4 py-3 text-[#2e214c] sm:max-w-[78%]">
        <p className="mb-1 text-xs font-semibold text-[#5b3c8a]">You</p>
        <p className="whitespace-pre-wrap break-words leading-relaxed">{message.text}</p>
      </div>
    )
  }

  return (
    <article className="flex items-start gap-2 sm:gap-3">
      <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#5c34a4] text-[0.65rem] font-bold text-white">DIU</span>
      <div className="min-w-0 rounded-2xl rounded-tl-sm border border-[#e6dff1] bg-white px-4 py-3 shadow-[0_4px_16px_#30234f08] sm:px-5">
        <p className="mb-1 text-sm font-semibold text-[#3d2d5b]">Campus Assistant</p>
        <div className="break-words leading-relaxed text-[#302741]">
          {message.text.split('\n').map((line, index) => line.startsWith('• ') || line.startsWith('- ')
            ? <p key={index} className="ml-4 list-item list-disc">{line.slice(2)}</p>
            : <p key={index} className={line ? 'whitespace-pre-wrap' : 'h-2'}>{line}</p>)}
        </div>
        {message.notice && <p className="mt-3 text-sm text-[#5c5275]">{message.notice}</p>}
        {message.disclaimer && <p className="mt-3 border-t border-[#eee8f5] pt-2 text-xs text-[#625773]">{message.disclaimer}<br />Knowledge base last updated: {new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${message.lastUpdated}T00:00:00Z`))}.</p>}
        {message.role === 'error' && onRetry && (
          <button type="button" onClick={() => onRetry(message.question)} disabled={pending} className={`mt-3 rounded-md px-2 py-1 text-sm font-semibold text-violet-800 hover:bg-violet-50 disabled:opacity-50 ${focusRing}`}>
            Try again
          </button>
        )}
      </div>
    </article>
  )
}

function CampusChat() {
  const [question, setQuestion] = useState('')
  const [messages, setMessages] = useState([])
  const [pending, setPending] = useState(false)
  const activeRequest = useRef(null)
  const input = useRef(null)
  const transcript = useRef(null)

  useEffect(() => () => activeRequest.current?.abort(), [])

  useEffect(() => {
    const area = transcript.current
    if (area && (messages.length || pending)) area.scrollTop = area.scrollHeight
  }, [messages, pending])

  async function send(value, retryId) {
    const text = value.trim()
    if (!text || activeRequest.current) return

    const history = recentHistory(retryId ? messages.slice(0, -2) : messages)
    const controller = new AbortController()
    activeRequest.current = controller
    setPending(true)
    if (!retryId) {
      setQuestion('')
      setMessages((previous) => [...previous, { id: crypto.randomUUID(), role: 'user', text }])
    }

    let reply
    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: text, history }),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(45000)]),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Could not reach the assistant.')
      reply = { role: 'assistant', text: result.answer, notice: result.notice, disclaimer: result.disclaimer, lastUpdated: result.lastUpdated }
    } catch {
      reply = { role: 'error', text: 'I can’t reach the campus assistant right now. The server may be offline. Please try again in a moment, or contact the Admissions Office below.', question: text }
    } finally {
      if (activeRequest.current === controller) {
        activeRequest.current = null
        const message = { ...reply, id: retryId || crypto.randomUUID() }
        setMessages((previous) => retryId
          ? previous.map((item) => item.id === retryId ? message : item)
          : [...previous, message])
        setPending(false)
      }
    }
  }

  function submit(event) {
    event.preventDefault()
    void send(question)
  }

  function handleInputKey(event) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      void send(question)
    }
  }

  return (
    <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_auto] overflow-hidden bg-[#f9f7ff] text-[#261a3f]">
        <div ref={transcript} className="overflow-y-auto px-4 sm:px-8">
          {!messages.length ? (
            <div className="mx-auto flex min-h-full max-w-[44rem] flex-col justify-center py-8 sm:py-12">
              <p className="mb-3 text-sm font-semibold tracking-wide text-[#6945a4]">Daffodil International University</p>
              <h1 className="max-w-xl text-4xl leading-[1.08] font-bold tracking-tight text-[#281b43] sm:text-5xl lg:text-[3.5rem]">How can I help you?</h1>
              <p className="mt-4 max-w-md text-base leading-relaxed text-[#57496f]">Welcome! I can help with admissions, fees, departments, and campus information. Choose a topic or type your question below.</p>
              <div className="mt-7 grid gap-2 sm:grid-cols-2 sm:gap-3">
                {suggestions.map(({ title, question: sample }) => (
                  <button key={title} type="button" onClick={() => void send(sample)} className={`rounded-xl border border-[#e2d8f2] bg-white px-4 py-3 text-left hover:border-violet-400 hover:bg-[#f5efff] ${focusRing}`}>
                    <span className="block text-sm font-bold text-[#4d2e79]">{title}</span>
                    <span className="mt-1 block text-sm leading-snug text-[#514661]">{sample}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div role="log" aria-label="Chat messages" className="mx-auto flex max-w-[44rem] flex-col gap-5 py-6 sm:py-9">
              <h1 className="sr-only">Campus Assistant chat</h1>
              {messages.map((message, index) => (
                <ChatMessage key={message.id} message={message} pending={pending}
                  onRetry={index === messages.length - 1 ? (text) => void send(text, message.id) : undefined} />
              ))}
              {pending && <p className="px-1 text-sm font-medium text-[#6945a4]" role="status" aria-live="polite">Campus Assistant is typing…</p>}
            </div>
          )}
        </div>

        <div className="border-t border-[#e6dff1] bg-[#f9f7ff] px-4 pt-3 pb-4 sm:px-8 sm:pt-4 sm:pb-6">
          <form onSubmit={submit} className="mx-auto max-w-[44rem]">
            <div className="flex items-end gap-2 rounded-2xl border border-[#d9cde9] bg-white p-2 shadow-[0_5px_20px_#3520520d] focus-within:border-violet-600">
              <label htmlFor="question" className="sr-only">Message the Campus Assistant</label>
              <textarea ref={input} id="question" rows={2} maxLength={maxQuestionLength} value={question} onChange={(event) => setQuestion(event.target.value)} onKeyDown={handleInputKey} placeholder="Message the Campus Assistant…" className="min-w-0 flex-1 resize-none rounded-xl px-3 py-2 text-base leading-6 text-[#302741] placeholder:text-[#6a5e7a] focus:outline-none" />
              <button type="submit" disabled={!question.trim() || pending} className={`min-h-10 rounded-xl bg-[#6137ac] px-4 text-sm font-semibold text-white hover:bg-[#4d2a8d] disabled:cursor-not-allowed disabled:opacity-50 ${focusRing}`}>
                Send
              </button>
            </div>
          </form>
        </div>
    </div>
  )
}

function ChatWidget() {
  const [open, setOpen] = useState(() => window.location.hash === '#chat')
  const chat = useRef(null)
  useEffect(() => {
    const update = () => setOpen(window.location.hash === '#chat')
    window.addEventListener('hashchange', update)
    return () => window.removeEventListener('hashchange', update)
  }, [])
  useEffect(() => { if (open) chat.current?.focus() }, [open])
  function close() {
    setOpen(false)
    if (window.location.hash === '#chat') history.replaceState(null, '', `${location.pathname}${location.search}`)
  }
  return (
    <>
      {open && <section ref={chat} tabIndex={-1} role="dialog" aria-modal="false" aria-labelledby="widget-title" className="chat-widget fixed z-50 flex flex-col overflow-hidden rounded-2xl border border-[#e3d9f1] bg-[#f9f7ff] text-[#261a3f] shadow-2xl">
        <header className="flex shrink-0 items-center justify-between gap-3 bg-[#24183e] px-4 py-3 text-white">
          <div><h2 id="widget-title" className="font-bold">DIU Campus Assistant</h2><p className="text-xs text-[#e4d8f3]">Here to help with your questions</p></div>
          <button type="button" onClick={close} aria-label="Close chat" className="grid size-10 place-items-center rounded-lg text-2xl hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white">×</button>
        </header>
        <CampusChat />
        <div className="shrink-0 border-t border-[#e6dff1] bg-white px-3 py-2 text-xs sm:px-4">
          <span className="font-semibold">Talk to the Admissions Office: </span>
          <a className="text-violet-800 underline" href="tel:+8809617901212">+880 9617-901212</a>
          <span aria-hidden="true"> · </span>
          <a className="break-all text-violet-800 underline" href="mailto:admission@daffodilvarsity.edu.bd">Email admissions</a>
          <p className="mt-1 text-[#625773]">Please don’t share passwords, account details, or personal student information. Full conversations are not stored; an unanswered question may be retained without common contact details for admin review. When AI replies are enabled, your message and recent chat context are sent to the configured AI service.</p>
        </div>
      </section>}
      <a href="#chat" aria-label={open ? 'Chat is open' : 'Open DIU campus assistant'} aria-expanded={open} className="fixed right-4 bottom-4 z-40 inline-flex min-h-14 items-center gap-2 rounded-full bg-[#6137ac] px-5 font-bold text-white shadow-xl hover:bg-[#4d2a8d] focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-violet-700 sm:right-7 sm:bottom-7">
        <span aria-hidden="true">{open ? '●' : '✦'}</span>{open ? 'Chat open' : 'Ask DIU'}
      </a>
    </>
  )
}

function App() {
  const [admin, setAdmin] = useState(() => window.location.hash === '#admin')
  useEffect(() => {
    const update = () => setAdmin(window.location.hash === '#admin')
    window.addEventListener('hashchange', update)
    return () => window.removeEventListener('hashchange', update)
  }, [])
  return admin ? <AdminPanel /> : <><AdmissionsHome /><ChatWidget /></>
}

createRoot(document.getElementById('root')).render(<App />)
