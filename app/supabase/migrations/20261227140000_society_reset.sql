-- Installs definitions only. No reset is run by this migration.
begin;
create schema if not exists reset_private;
revoke all on schema reset_private from public,anon,authenticated,amanot_rpc;
create table reset_private.archives (
 id uuid primary key default gen_random_uuid(),
 sid uuid not null, actor uuid not null, session_id uuid not null,
 mode text not null check(mode in ('financial','full')),
 prepared timestamptz not null default clock_timestamp(),
 digest bytea not null, payload jsonb, applied bigint unique
);
alter table reset_private.archives enable row level security;
revoke all on reset_private.archives from public,anon,authenticated,amanot_rpc;
create index reset_lookup on reset_private.archives(sid,actor);

create function reset_private.snapshot(s uuid) returns jsonb
language plpgsql stable set search_path=pg_catalog,public as $$
declare t text; part jsonb; result jsonb:='{}';
begin
 foreach t in array array['somiti_settings','members','profiles','cash_accounts','projects',
 'transactions','expenses','approvals','notices','profit_distributions','profit_shares','sms_logs',
 'investment_contracts','investment_payment_events','investment_reminder_attempts',
 'investment_proposals','withdrawal_requests','cash_counts','investment_documents','audit_logs'] loop
   execute format('select coalesce(jsonb_agg(r order by r),''[]''::jsonb) from
     (select to_jsonb(x)-''pin_hash''-''updated_at'' as r from public.%I x where somiti_id=$1) a',t)
     into part using s;
   result:=result||jsonb_build_object(t,part);
 end loop;
 return result;
end $$;

create function public.prepare_society_reset(p_mode text) returns text
language plpgsql security definer set search_path=pg_catalog,public as $$
declare s uuid:=public.current_somiti_id(); ticket uuid:=gen_random_uuid(); doc text;
begin
 if s is null or public.my_role() is distinct from 'super_admin' or public.session_ready() is not true
    or p_mode is null or p_mode not in ('financial','full') then raise exception 'Owner required' using errcode='42501'; end if;
 perform 1 from public.somitis where id=s for update;
 delete from reset_private.archives where sid=s and actor=auth.uid() and applied is null;
 doc:=jsonb_build_object('format','N11-reset-v1','society',s,'ticket',ticket,'mode',p_mode,
   'created',clock_timestamp(),'records',reset_private.snapshot(s))::text;
 insert into reset_private.archives(id,sid,actor,session_id,mode,digest)
 values(ticket,s,auth.uid(),(auth.jwt()->>'session_id')::uuid,p_mode,sha256(convert_to(doc,'UTF8')));
 return doc;
end $$;

-- A private archive in this exact transaction authorizes only its own society's deletes.
-- Never disable the ledger trigger or trust a client-controlled session setting.
create or replace function public.prevent_transaction_modification()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if tg_op='DELETE' and exists(select 1 from reset_private.archives
   where applied=txid_current() and sid=old.somiti_id and actor=auth.uid() and payload is not null)
   then return old; end if;
 raise exception 'Ledger is immutable';
end $$;

create function public.execute_society_reset(p_mode text,p_backup text,p_pin text,p_confirmation text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public set lock_timeout='3s' as $$
declare s uuid:=public.current_somiti_id(); owner_member uuid;
 ticket reset_private.archives%rowtype; doc jsonb; checked jsonb; active_ids uuid[]; other_users uuid[];
begin
 if s is null or public.my_role() is distinct from 'super_admin' or public.session_ready() is not true
    or p_confirmation is distinct from 'RESET' or p_mode is null or p_mode not in ('financial','full')
    or p_pin is null or p_pin !~ '^[0-9]{4,6}$' then raise exception 'Owner confirmation required' using errcode='42501'; end if;
 select * into ticket from reset_private.archives a where a.sid=s and a.actor=auth.uid()
   and a.session_id=(auth.jwt()->>'session_id')::uuid and a.mode=p_mode and a.applied is null
   and a.prepared>clock_timestamp()-interval '15 minutes' and a.digest=sha256(convert_to(p_backup,'UTF8')) for update;
 if not found then raise exception 'RESET_BACKUP_REQUIRED'; end if;
 checked:=public.confirm_pin_session(p_pin);
 if (checked->>'ok')::boolean is not true then return checked; end if;
 -- Fail closed on concurrent writes. Hold these locks only during final verification and reset.
 lock table public.profiles,public.members,public.somiti_settings,public.cash_accounts,public.projects,
 public.transactions,public.expenses,public.approvals,public.notices,public.profit_distributions,
 public.profit_shares,public.sms_logs,public.investment_contracts,public.investment_payment_events,
 public.investment_reminder_attempts,public.investment_proposals,public.withdrawal_requests,
 public.cash_counts,public.investment_documents,public.audit_logs in share row exclusive mode nowait;
 select member_id into owner_member from public.profiles where id=auth.uid() and somiti_id=s and is_active and role='super_admin';
 if owner_member is null or not exists(select 1 from public.members where id=owner_member and somiti_id=s and user_id=auth.uid()
    and deleted_at is null and status<>'inactive') then raise exception 'Invalid owner'; end if;
 doc:=p_backup::jsonb;
 if (doc->'records') is distinct from reset_private.snapshot(s) then raise exception 'RESET_DATA_CHANGED'; end if;
 update reset_private.archives set payload=doc,applied=txid_current() where id=ticket.id;
 delete from public.investment_documents where somiti_id=s;
 delete from public.investment_reminder_attempts where somiti_id=s;
 delete from public.investment_payment_events where somiti_id=s;
 delete from public.investment_proposals where somiti_id=s;
 delete from public.investment_contracts where somiti_id=s;
 delete from public.withdrawal_requests where somiti_id=s;
 delete from public.cash_counts where somiti_id=s;
 delete from public.profit_shares where somiti_id=s;
 delete from public.profit_distributions where somiti_id=s;
 delete from public.approvals where somiti_id=s;
 delete from public.expenses where somiti_id=s;
 delete from public.transactions where somiti_id=s;
 delete from public.projects where somiti_id=s;
 update public.cash_accounts set amount=0,updated_at=now() where somiti_id=s;
 if p_mode='full' then
   delete from public.sms_logs where somiti_id=s;
   delete from public.notices where somiti_id=s;
   select array_agg(id) into other_users from public.profiles where somiti_id=s and id<>auth.uid();
   if exists(select 1 from public.members where user_id=any(other_users) and somiti_id<>s) then raise exception 'Account mismatch'; end if;
   if exists(select 1 from public.members where somiti_id=s and id<>owner_member and user_id is not null and not (user_id=any(coalesce(other_users,'{}'::uuid[])))) then raise exception 'Unlinked login'; end if;
   delete from auth.sessions where user_id=any(other_users);
   delete from auth.users where id=any(other_users);
   delete from public.members where somiti_id=s and id<>owner_member;
   update public.cash_accounts set holder='',note=null where somiti_id=s;
   update public.somiti_settings set info=jsonb_build_object('name',info->>'name'),updated_at=now() where somiti_id=s;
 end if;
 select array_agg(id) into active_ids from public.members where somiti_id=s and status<>'inactive' and deleted_at is null;
 update public.members set total_deposit=0,total_withdrawn=0,last_profit_year=null,dues_start_month=null,profit_balance=0,profit_2025=0,estimated_profit_2026=0,
   due_amount=0,due_months=0,months_status='{}',next_followup=null,updated_at=now() where somiti_id=s;
 -- Ordinary withdrawal-to-zero deactivates members. A reset must preserve login status.
 update public.members set status='paid' where somiti_id=s and id=any(active_ids);
 insert into public.audit_logs(somiti_id,action,details) values(s,'society_reset',jsonb_build_object('mode',p_mode,'archive',ticket.id));
 update public.sync_clock set revision=revision+1 where somiti_id=s;
 return jsonb_build_object('ok',true);
end $$;
revoke all on function public.prepare_society_reset(text), public.execute_society_reset(text,text,text,text) from public,anon,amanot_rpc;
grant execute on function public.prepare_society_reset(text), public.execute_society_reset(text,text,text,text) to authenticated;
notify pgrst,'reload schema';
commit;
