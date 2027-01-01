import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { result } from './http'

const daySchema = z.object({ date: z.iso.date(), xp: z.int().min(0).max(200), reviewed: z.boolean() })
type Day = z.infer<typeof daySchema>
const calendar = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' })
const dayNumber = (date: string) => Date.parse(date + 'T00:00:00Z') / 86400000

function summarize(days: Day[], preview: boolean) {
  const today = calendar.format(new Date())
  const activeDays = days.filter(d => d.date <= today).sort((a,b) => b.date.localeCompare(a.date))
  const xp = activeDays.reduce((sum, d) => sum + d.xp, 0)
  const level = Math.floor((1 + Math.sqrt(1 + 0.8 * xp)) / 2)
  let best = 0, current = 0, run = 0, previous = Infinity
  for (const day of activeDays) {
    const number = dayNumber(day.date)
    run = previous - number === 1 ? run + 1 : 1
    if (dayNumber(activeDays[0].date) >= dayNumber(today) - 1 &&
        number === dayNumber(activeDays[0].date) - current) current++
    best = Math.max(best, run)
    previous = number
  }
  return {
    xp, level, next: 5 * level * (level + 1), current, best,
    active: activeDays[0]?.date === today,
    badges: [
      {title: 'Bài học đầu tiên', description: 'Trả lời đúng trong chế độ Học.', earned: activeDays.length > 0},
      {title: 'Ôn lại', description: 'Trả lời đúng một thẻ đã học từ ngày trước.', earned: activeDays.some(d => d.reviewed)},
      {title: 'Bảy ngày liên tiếp', description: 'Duy trì thói quen học suốt một tuần.', earned: best >= 7},
    ],
    history: activeDays.slice(0,7).map(d => ({day: d.date.split('-').reverse().join('/'), xp:d.xp})),
    note: preview
      ? 'Tạm tính từ lần ôn gần nhất của mỗi thẻ. Điểm và chuỗi có thể thay đổi khi ôn lại hoặc xóa thẻ.'
      : 'Học đúng thẻ mới ngay lần đầu hoặc ôn đúng vào ngày khác để nhận 5 XP. Tối đa 200 XP/ngày, tính theo ngày đồng bộ tại Việt Nam.',
  }
}

// During rollout, a project without the private journal can display a clearly
// labelled snapshot. Never use it to replace a ledger on transient failures.
async function snapshot(db: SupabaseClient, user: string) {
  const days = new Map<string, Day>()
  for (let offset = 0; ; offset += 1000) {
    const rows = result(await db.from('study_progress').select('card_id,last_reviewed,correct_count,incorrect_count')
      .eq('user_id',user).gt('correct_count',0).order('card_id').range(offset,offset + 999))
    for (const row of rows) {
      if (!row.last_reviewed) continue
      const date = calendar.format(new Date(row.last_reviewed))
      const day = days.get(date) ?? {date,xp:0,reviewed:false}
      if (row.incorrect_count === 0) day.xp = Math.min(200,day.xp + 5)
      days.set(date,day)
    }
    if (rows.length < 1000) break
  }
  return summarize([...days.values()],true)
}

export async function rewards(db: SupabaseClient, user: string) {
  const response = await db.rpc('zhenda_reward_days')
  if (response.error?.code === 'PGRST202') return snapshot(db,user)
  return summarize(daySchema.array().parse(result(response)),false)
}
