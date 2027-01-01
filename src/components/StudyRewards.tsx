'use client'

import { useEffect, useState } from 'react'
import { Award, ChevronDown, Flame, Sparkles } from 'lucide-react'
import { request } from '@/lib/api'

type Summary = {
  level: number; xp: number; next: number; current: number; best: number; active: boolean
  badges: {title: string; description: string; earned: boolean}[]
  history: {day: string; xp: number}[]
  note: string
}

export default function StudyRewards({ user }: { user: string }) {
  const [summary, setSummary] = useState<Summary>()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    let loading = false
    async function refresh() {
      if (loading || document.hidden) return
      loading = true
      try {
        const data = await request<Summary>('rewards','GET',undefined,user,controller.signal)
        if (!controller.signal.aborted) { setSummary(data); setFailed(false) }
      } catch {
        if (!controller.signal.aborted) setFailed(true)
      } finally { loading = false }
    }
    void refresh()
    const interval = window.setInterval(refresh,60_000)
    document.addEventListener('visibilitychange',refresh)
    window.addEventListener('online',refresh)
    return () => {
      controller.abort()
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange',refresh)
      window.removeEventListener('online',refresh)
    }
  }, [user,attempt])
  if (!summary && !failed) return null
  return (
    <section aria-label="Thành tích học tập" className="rounded-2xl border border-border bg-card">
      {failed && <button type="button" className="p-4 text-sm underline" onClick={() => setAttempt(i => i+1)}>
        Chưa thể cập nhật thành tích · Thử lại
      </button>}
      {summary && <details className="group">
        <summary className="flex cursor-pointer list-none items-center gap-3 rounded-2xl p-4 sm:p-5 focus-visible:outline-2 focus-visible:outline-offset-4">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300"><Flame aria-hidden="true" /></span>
          <div className="flex flex-1 flex-wrap items-center gap-x-7 gap-y-1 text-sm">
            <strong className="text-base">{summary.current ? `Chuỗi ${summary.current} ngày` : 'Bắt đầu chuỗi ngày học'}</strong>
            <span className="flex items-center gap-2 font-semibold text-brand-600 dark:text-brand-400"><Sparkles size={16} aria-hidden="true" /> Cấp {summary.level} · {summary.xp} XP</span>
            {summary.note.startsWith('Tạm tính') && <span className="text-xs text-muted-foreground">Tạm tính</span>}
          </div>
          <span className="hidden text-sm sm:block">Xem thành tích</span>
          <ChevronDown aria-hidden="true" className="size-5 shrink-0 group-open:rotate-180" />
        </summary>
        <div className="space-y-4 border-t p-4 sm:p-5">
          <p className="text-sm">{summary.active ? 'Đã ghi nhận hôm nay' : 'Hôm nay chưa ghi nhận lượt học'} · Kỷ lục {summary.best} ngày · Còn {summary.next-summary.xp} XP lên cấp tiếp theo</p>
          <div className="grid gap-3 sm:grid-cols-3">
            {summary.badges.map(b => <div key={b.title} className="rounded-xl border p-4">
              <Award aria-hidden="true" className={b.earned ? 'text-orange-500' : 'text-muted-foreground'} />
              <h3 className="mt-2 font-semibold">{b.title}</h3>
              <p className="my-1 text-sm text-muted-foreground">{b.description}</p>
              <span className="text-xs font-semibold">{b.earned ? 'Đã đạt' : 'Chưa đạt'}</span>
            </div>)}
          </div>
          {!!summary.history.length && <div><h3 className="mb-2 font-semibold">XP gần đây</h3>
            <ul className="divide-y text-sm">{summary.history.map(d => <li key={d.day} className="flex justify-between py-2"><span>{d.day}</span><strong>+{d.xp} XP</strong></li>)}</ul>
          </div>}
          <p className="text-sm text-muted-foreground">{summary.note}</p>
        </div>
      </details>}
    </section>
  )
}
