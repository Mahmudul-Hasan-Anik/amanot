begin;
create table public.backup_destinations (
  somiti_id uuid primary key references public.somitis(id) on delete cascade,
  email text,
  pending text,
  requester uuid,
  code_hash bytea,
  issued timestamptz not null,
  attempts int not null default 0
);
alter table public.backup_destinations enable row level security;
revoke all on public.backup_destinations from public,anon,authenticated;

-- Only the mail function can register a challenge. Never return the code to the client.
create function public.start_backup_verification(sid uuid, actor uuid, address text, otp text)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
begin
  insert into public.backup_destinations(somiti_id,pending,requester,code_hash,issued)
    values(sid,address,actor,sha256(convert_to(otp,'UTF8')),now())
  on conflict(somiti_id) do update set pending=excluded.pending, requester=excluded.requester,
    code_hash=excluded.code_hash, issued=now(), attempts=0
    where backup_destinations.issued <= now()-interval '1 minute';
  return found;
end $$;
revoke all on function public.start_backup_verification(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.start_backup_verification(uuid,uuid,text,text) to service_role;

create function public.backup_destination(sid uuid, address text default null, otp text default null)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare dest public.backup_destinations%rowtype;
begin
  if sid is null or public.current_somiti_id() is distinct from sid
     or not coalesce(public.session_ready(),false)
     or coalesce(public.my_role(),'') not in ('admin','super_admin') then
    raise exception 'Access denied' using errcode='42501';
  end if;
  select * into dest from public.backup_destinations where somiti_id=sid for update;
  if otp is not null then
    if dest.requester is distinct from auth.uid() or dest.pending is distinct from address
       or dest.issued <= now()-interval '10 minutes' or dest.attempts >= 5 or dest.code_hash is null then
      return jsonb_build_object('status','expired');
    end if;
    if dest.code_hash <> sha256(convert_to(otp,'UTF8')) then
      update public.backup_destinations set attempts=attempts+1 where somiti_id=sid;
      return jsonb_build_object('status',case when dest.attempts>=4 then 'expired' else 'incorrect' end);
    end if;
    update public.backup_destinations set email=pending,pending=null,code_hash=null,requester=null
      where somiti_id=sid returning * into dest;
  end if;
  return jsonb_build_object('status','ok','actor',auth.uid(),'email',dest.email);
end $$;
revoke all on function public.backup_destination(uuid,text,text) from public,anon;
grant execute on function public.backup_destination(uuid,text,text) to authenticated;
commit;
