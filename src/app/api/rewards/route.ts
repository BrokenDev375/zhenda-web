import { api, requireUser } from '@/server/http'
import { rewards } from '@/server/rewards'

export const GET = api(async ctx => rewards(ctx.db, requireUser(ctx)))
