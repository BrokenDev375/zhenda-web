// Run only on the disposable local cluster used by the notification tests.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'

const pg = createRequire(import.meta.url)(process.env.ZHENDA_TEST_PG_MODULE || 'pg')
const password = process.env.ZHENDA_TEST_PG_PASSWORD
if (!password) throw Error('Missing local test configuration')
const opts = {host:'127.0.0.1',port:15478,user:'zhenda_qa',password}
const name = 'rewards_' + randomUUID().replaceAll('-', '')
const admin = new pg.Client({...opts,database:'postgres'})
await admin.connect()
await admin.query('create database '+name)
const db = new pg.Pool({...opts,database:name})
const [a,b,first,second] = Array.from({length:4},()=>randomUUID())
async function run(user, sql, values=[]) {
  const client = await db.connect()
  try {
    await client.query('begin')
    await client.query('set local role '+(user ? 'authenticated' : 'anon'))
    if (user) await client.query("select set_config('request.jwt.claim.sub',$1,true)",[user])
    const {rows}=await client.query(sql,values)
    await client.query('commit')
    return rows[0]?.result
  } finally { await client.query('rollback'); client.release() }
}
const days = user => run(user,'select public.zhenda_reward_days() as result')
const save = (card,correct,incorrect=0) => run(a,`insert into study_progress values($1,$2,$3,$4,$5)
 on conflict(user_id,card_id) do update set correct_count=excluded.correct_count,
 incorrect_count=excluded.incorrect_count,status=excluded.status`,[a,card,correct,incorrect,correct?'learning':'new'])
try {
  await db.query(`create schema auth;
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
    $$;
    create table public.profiles(id uuid primary key);
    create table public.study_progress(user_id uuid,card_id uuid,correct_count int,incorrect_count int,status text,primary key(user_id,card_id));
    grant select,insert,update on study_progress to authenticated;`)
  await db.query('insert into profiles values($1),($2)',[a,b])
  const migration = await readFile(new URL('../supabase/rewards.sql',import.meta.url),'utf8')
  await db.query(migration)
  await db.query(migration)
  await assert.rejects(days(null),{code:'42501'})
  await assert.rejects(run(a,'select * from zhenda_rewards.days'),{code:'42501'})
  await Promise.all([save(first,1),save(first,1),save(first,2)])
  assert.equal((await days(a))[0].xp,5)
  assert.deepEqual(await days(b),[])
  await save(second,0,1)
  await save(second,1,1)
  assert.equal((await days(a))[0].xp,5)
  await db.query('update zhenda_rewards.cards set first_seen=first_seen-1,last_credit=last_credit-1')
  await db.query('update zhenda_rewards.days set studied_on=studied_on-1')
  await save(first,3)
  assert.equal((await days(a))[0].reviewed,true)
  assert.equal((await days(a)).length,2)
  await Promise.all(Array.from({length:45},()=>save(randomUUID(),1)))
  assert.equal((await days(a))[0].xp,200)
  const before = await days(a)
  const rollback = await readFile(new URL('../supabase/rewards-rollback.sql',import.meta.url),'utf8')
  await db.query(rollback)
  await db.query(rollback)
  await assert.rejects(days(a),{code:'42883'})
  await save(first,4)
  assert.equal((await db.query('select correct_count from study_progress where card_id=$1',[first])).rows[0].correct_count,4)
  assert.equal((await db.query("select count(*)::int as count from pg_trigger where tgname='zhenda_learn_rewards'")).rows[0].count,0)
  await db.query(migration)
  assert.deepEqual(await days(a),before)
  console.log('PASS repeated rollback, legacy progress writes, reactivation without losing XP')
  await db.query('delete from profiles where id=$1',[a])
  assert.deepEqual(await days(a),[])
  console.log('PASS migration twice, role isolation, concurrent retries, correction, next day, daily cap and account cleanup')
} finally {
  await db.end()
  await admin.query('drop database '+name)
  await admin.end()
}
