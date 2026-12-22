-- Platebar: cloud sync table. Run this once in Supabase → SQL Editor → New query → Run.
-- Each signed-in user gets one row per data collection (profile, food log, workouts, ...).

create table if not exists public.user_data (
  user_id    uuid        not null references auth.users (id) on delete cascade,
  key        text        not null,
  data       jsonb       not null,
  updated_at bigint      not null,   -- client timestamp (ms) used for last-write-wins
  primary key (user_id, key)
);

alter table public.user_data enable row level security;

drop policy if exists "own rows: select" on public.user_data;
drop policy if exists "own rows: insert" on public.user_data;
drop policy if exists "own rows: update" on public.user_data;
drop policy if exists "own rows: delete" on public.user_data;

create policy "own rows: select" on public.user_data for select using (auth.uid() = user_id);
create policy "own rows: insert" on public.user_data for insert with check (auth.uid() = user_id);
create policy "own rows: update" on public.user_data for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own rows: delete" on public.user_data for delete using (auth.uid() = user_id);

-- Lets a signed-in user permanently delete their own account (Settings → Delete account).
-- Their user_data rows are removed automatically by "on delete cascade".
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Not signed in';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
