-- Zhenda 0.20.0. Additive. No changes to study rows or to their RLS policies.
begin;
set local lock_timeout = '4s';
create schema if not exists zhenda_rewards;
revoke all on schema zhenda_rewards from public, anon, authenticated;

-- Deliberately retain earned days across card edits, resets and set deletion.
-- A deleted profile removes all associated history.
create table if not exists zhenda_rewards.days (
  owner_id uuid references public.profiles(id) on delete cascade,
  studied_on date not null,
  xp smallint not null default 0 check (xp between 0 and 200),
  reviewed boolean not null default false,
  primary key(owner_id, studied_on)
);
create table if not exists zhenda_rewards.cards (
  owner_id uuid references public.profiles(id) on delete cascade,
  card_id uuid not null,
  first_seen date not null,
  last_credit date,
  primary key(owner_id,card_id)
);
alter table zhenda_rewards.days enable row level security;
alter table zhenda_rewards.cards enable row level security;
revoke all on zhenda_rewards.days, zhenda_rewards.cards from public, anon, authenticated;

-- Use the database's receipt day. A re-upload with unchanged learning counters
-- is not a new answer. Server awards at most once per card per local day.
create or replace function zhenda_rewards.track_learn() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  d date := (statement_timestamp() at time zone 'Asia/Ho_Chi_Minh')::date;
  seen date;
  credited date;
  initial boolean;
begin
  if new.user_id is null or new.card_id is null or new.user_id is distinct from auth.uid() then return new; end if;
  if tg_op = 'UPDATE' and
     (old.correct_count,old.incorrect_count) is not distinct from (new.correct_count,new.incorrect_count)
     then return new; end if;
  if coalesce(new.correct_count,0) <= 0 and coalesce(new.incorrect_count,0) <= 0 then return new; end if;
  insert into zhenda_rewards.cards(owner_id,card_id,first_seen)
    values(new.user_id,new.card_id,d) on conflict do nothing;
  initial := found;
  if coalesce(new.correct_count,0) < 1 or new.status is null or new.status not in ('learning','mastered') then return new; end if;
  select first_seen,last_credit into seen,credited from zhenda_rewards.cards
    where owner_id=new.user_id and card_id=new.card_id for update;
  if credited >= d then return new; end if;
  -- A correction on the first day earns activity, but not a second try at new-card XP.
  insert into zhenda_rewards.days(owner_id,studied_on) values(new.user_id,d) on conflict do nothing;
  if seen = d and (not initial or coalesce(new.incorrect_count,0) > 0) then return new; end if;
  update zhenda_rewards.cards set last_credit=d where owner_id=new.user_id and card_id=new.card_id;
  update zhenda_rewards.days set xp=least(200,xp+5), reviewed=reviewed or seen<d
    where owner_id=new.user_id and studied_on=d;
  return new;
exception when others then
  -- Reward accounting must not prevent a learner's regular save.
  raise warning 'Zhenda rewards write failed (%)', sqlstate;
  return new;
end;
$$;
revoke all on function zhenda_rewards.track_learn() from public, anon, authenticated;
create or replace trigger zhenda_learn_rewards
  after insert or update of correct_count, incorrect_count on public.study_progress
  for each row execute function zhenda_rewards.track_learn();

-- Only daily totals of the authenticated caller. The RPC has no user-id argument.
create or replace function public.zhenda_reward_days() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('date', studied_on, 'xp', xp, 'reviewed', reviewed)
    order by studied_on desc),'[]'::jsonb)
  from zhenda_rewards.days where owner_id = (select auth.uid());
$$;
revoke all on function public.zhenda_reward_days() from public, anon;
grant execute on function public.zhenda_reward_days() to authenticated;
notify pgrst, 'reload schema';
commit;
