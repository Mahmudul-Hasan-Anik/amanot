begin;
create table public.backup_email_requests (
  somiti_id uuid primary key references public.somitis(id) on delete cascade,
  requested_at timestamptz not null
);
alter table public.backup_email_requests enable row level security;
revoke all on public.backup_email_requests from public, anon, authenticated;

create function public.request_backup_email(expected_id uuid)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not coalesce(public.session_ready(),false)
     or coalesce(public.my_role(),'') not in ('admin','super_admin')
     or expected_id is null or public.current_somiti_id() is distinct from expected_id then
    return 'denied';
  end if;
  insert into public.backup_email_requests values (expected_id, now())
  on conflict (somiti_id) do update set requested_at=now()
    where backup_email_requests.requested_at <= now() - interval '1 minute';
  if not found then return 'busy'; end if;
  return 'ok';
end $$;
revoke all on function public.request_backup_email(uuid) from public,anon;
grant execute on function public.request_backup_email(uuid) to authenticated;
commit;
