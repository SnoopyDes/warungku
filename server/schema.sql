create table if not exists public.warungku_state (
 id int primary key check(id=1),
 revision bigint not null default 0,
 payload jsonb not null
);
alter table public.warungku_state enable row level security;
revoke all on public.warungku_state from anon, authenticated;
grant select, insert, update on public.warungku_state to service_role;
