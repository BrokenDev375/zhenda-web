-- Emergency rollback of the integration, keeping all earned XP and existing learning data.
-- Restore the prior web version if needed. Reapply rewards.sql to turn tracking back on.
begin;
set local lock_timeout = '4s';
drop trigger if exists zhenda_learn_rewards on public.study_progress;
drop function if exists public.zhenda_reward_days();
notify pgrst, 'reload schema';
commit;
