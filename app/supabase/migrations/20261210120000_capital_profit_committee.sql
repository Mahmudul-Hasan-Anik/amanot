begin;
grant create on schema public to amanot_rpc;

alter table public.members drop constraint members_app_role_check;
alter table public.members add constraint members_app_role_check
  check (app_role in ('super_admin','admin','cashier','field_worker','committee_viewer','member'));
alter table public.profiles drop constraint profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('super_admin','admin','cashier','field_worker','committee_viewer','member'));

create function public.is_committee_viewer() returns boolean
language sql stable set search_path=public as $$
  select coalesce(public.my_role()='committee_viewer',false)
$$;
revoke all on function public.is_committee_viewer() from public,anon;
grant execute on function public.is_committee_viewer() to authenticated,amanot_rpc;

-- Extend read access while leaving every existing staff/admin write guard intact.
do $$
declare p record; d text;
begin
  for p in select * from pg_policies
    where schemaname in ('public','storage') and cmd='SELECT'
      and 'authenticated'=any(roles) and qual ~ 'is_(staff|admin)\('
  loop
    execute format('alter policy %I on %I.%I using (%s)',p.policyname,p.schemaname,p.tablename,
      regexp_replace(p.qual,'(?:public\.)?(is_staff|is_admin)\(\)','(public.\1() or public.is_committee_viewer())','g'));
  end loop;
  d:=pg_get_functiondef('public.set_member_app_role(uuid,text,text)'::regprocedure);
  execute replace(d,'''field_worker'',''member''','''field_worker'',''committee_viewer'',''member''');
  d:=pg_get_functiondef('public.get_ledger_summary(date,date)'::regprocedure);
  execute replace(d,'not public.is_staff()','not (public.is_staff() or public.is_committee_viewer())');
  d:=pg_get_functiondef('public.profit_preview_fy(integer,text,numeric,numeric,numeric)'::regprocedure);
  execute replace(d,'perform require_staff();','if not is_committee_viewer() then perform require_staff(); end if;');
  d:=pg_get_functiondef('public.profit_preview(integer)'::regprocedure);
  execute replace(d,'perform require_staff();','if not is_committee_viewer() then perform require_staff(); end if;');
  d:=pg_get_functiondef('public.submit_withdrawal(jsonb)'::regprocedure);
  execute replace(d,'if not session_ready() then','if not session_ready() or is_committee_viewer() then');
  d:=pg_get_functiondef('public.decide_withdrawal(uuid,text,text)'::regprocedure);
  execute replace(d,'if not session_ready() then','if not session_ready() or is_committee_viewer() then');
  d:=pg_get_functiondef('public.record_withdrawal(jsonb)'::regprocedure);
  execute replace(replace(d,'if amt>m.total_deposit then','if amt>greatest(0,m.total_deposit-m.profit_balance) then'),
    'm.total_deposit;end if;', 'greatest(0,m.total_deposit-m.profit_balance);end if;');
end $$;

create or replace function public.member_savings_at(p_member uuid,p_before date)
returns numeric language sql stable security definer set search_path=public as $$
  select greatest(0,m.total_deposit-m.profit_balance-coalesce((
    select sum(case t.type when 'withdrawal' then -t.amount else t.amount end)
    from transactions_effective t where t.member_id=m.id and t.date>=p_before
      and t.type in ('deposit','withdrawal','withdrawal_reversal')
  ),0)) from members m where m.id=p_member
$$;

-- Imported contracts can lack the original cash posting. Their recorded principal
-- is the baseline. Post only the adjustment to the same account in that case.
do $$
declare d text;
begin
  d:=pg_get_functiondef('public.update_investment_contract(jsonb)'::regprocedure);
  d:=replace(d,'v_principal numeric;', 'v_principal numeric; cash_change numeric;');
  d:=replace(d,'if oldt.id is not null then', $patch$
  if oldt.id is not null and oldt.amount<>c.principal then
    raise exception 'মূল বিনিয়োগ ও লেজারের অঙ্ক মিলছে না / Principal does not match the original ledger entry';
  end if;
  if oldt.id is null then
    if v_method<>c.payment_method or v_disbursed<>c.disbursed_date then
      raise exception 'মূল লেজার এন্ট্রি ছাড়া তারিখ বা হিসাব বদলানো যাবে না / Original ledger entry required to change account or date';
    end if;
    cash_change:=v_principal-c.principal;
    select * into a from cash_accounts where id=account_for(v_method) for update;
    if a.id is null or a.amount<cash_change then raise exception 'হিসাবে পর্যাপ্ত টাকা নেই / Insufficient account funds'; end if;
    insert into transactions(id,receipt_no,project_id,party_name,party_code,date,amount,type,payment_method,note,created_by)
    values(gen_random_uuid(),next_receipt(),pid,v_recipient,case when cash_change>0 then 'INV-ADJ-OUT' else 'INV-ADJ-IN' end,
      v_disbursed,abs(cash_change),'transfer',v_method,'বিনিয়োগের মূলধন সংশোধন',rpc_caller_id());
    update cash_accounts set amount=amount-cash_change,updated_at=now() where id=a.id;
  else
$patch$);
  d:=regexp_replace(d,'(account_for\(oldt\.payment_method\);)\s+end if;\s+(select \* into a from cash_accounts where id=account_for\(v_method\))',
    '\1'||chr(10)||'  \2');
  d:=replace(d,'update cash_accounts set amount=amount-v_principal,updated_at=now() where id=a.id;',
    'update cash_accounts set amount=amount-v_principal,updated_at=now() where id=a.id; end if;');
  if position('INV-ADJ-OUT' in d)=0 then raise exception 'Unexpected investment correction implementation'; end if;
  execute d;
end $$;

create or replace function public.upsert_project(p jsonb) returns projects
language plpgsql security definer set search_path=public as $$
declare pid uuid:=nullif(p->>'id','')::uuid; pr projects%rowtype; a cash_accounts%rowtype;
  principal numeric:=(p->>'revisedPrincipal')::numeric; cash_change numeric;
  method text:=p->>'correctionMethod'; today date:=investment_business_date();
begin
  perform require_admin();
  if exists(select 1 from investment_contracts where id=pid) then
    raise exception 'চুক্তির বিনিয়োগ সরাসরি পরিবর্তন করা যাবে না';
  end if;
  if principal is null then return upsert_legacy_project(p); end if;
  if principal<=0 or principal>999999999999.99 or principal<>round(principal,2)
    or method is null or method not in ('cash','bank','bkash','nagad') then
    raise exception 'মূলধন বা হিসাব সঠিক নয় / Invalid principal or account';
  end if;
  select * into pr from projects where id=pid for update;
  if pr.id is null then raise exception 'বিনিয়োগ পাওয়া যায়নি'; end if;
  if pr.invested_amount=principal then return upsert_legacy_project(p); end if;
  if pr.invested_amount is distinct from (p->>'previousPrincipal')::numeric then
    raise exception 'মূলধন বদলেছে, বিনিয়োগটি আবার খুলুন / Reopen the investment to refresh its principal';
  end if;
  if pr.returned_amount<>0 or pr.status='completed' or p->>'status'='completed' then
    raise exception 'আদায় শুরু হলে বা বিনিয়োগ সমাপ্ত হলে মূলধন সংশোধন করা যায় না';
  end if;
  perform require_open_investment_date(today);
  cash_change:=principal-pr.invested_amount;
  select * into a from cash_accounts where id=account_for(method) for update;
  if a.id is null or a.amount<cash_change then raise exception 'হিসাবে পর্যাপ্ত টাকা নেই / Insufficient account funds'; end if;
  pr:=upsert_legacy_project(p);
  update projects set invested_amount=principal,remaining_amount=principal where id=pid returning * into pr;
  insert into transactions(id,receipt_no,project_id,party_name,party_code,date,amount,type,payment_method,note,created_by)
  values(gen_random_uuid(),next_receipt(),pid,pr.name,case when cash_change>0 then 'INV-ADJ-OUT' else 'INV-ADJ-IN' end,
    today,abs(cash_change),'transfer',method,'বিনিয়োগের মূলধন সংশোধন',rpc_caller_id());
  update cash_accounts set amount=amount-cash_change,updated_at=now() where id=a.id;
  perform write_audit('investment_principal_corrected',jsonb_build_object('project_id',pid,'delta',cash_change,'principal',principal));
  return pr;
end $$;

alter table public.transactions add column profit_period_start date, add column profit_period_end date;
create unique index transactions_profit_period_uq on public.transactions(somiti_id,profit_period_end)
  where profit_period_end is not null;

create function public.profit_totals(p_start date,p_end date) returns jsonb
language sql stable security definer set search_path=public as $$
  select jsonb_build_object('gross',gross,'otherIncome',income,'expenses',expenses,'net',gross+income-expenses)
  from (select project_profit_between(p_start,p_end) gross,
    coalesce(sum(amount) filter(where type='fund' and party_code='FUND-INC'),0) income,
    coalesce(sum(amount) filter(where type='expense'),0) expenses
    from transactions_effective where date>=p_start and date<p_end) totals
$$;
alter function public.profit_totals(date,date) owner to amanot_rpc;
revoke all on function public.profit_totals(date,date) from public,anon,authenticated;

create function public.get_profit_account(p_year integer default null) returns jsonb
language plpgsql stable security definer set search_path=public as $$
declare today date:=investment_business_date(); fy integer; ps date; pe date; totals jsonb;
  paid numeric; lifetime_net numeric; period_paid numeric; first_year integer; overlaps_payout boolean;
begin
  if not session_ready() or not (is_staff() or is_committee_viewer()) then
    raise exception 'অনুমতি নেই / Not permitted' using errcode='42501';
  end if;
  fy:=coalesce(p_year,fiscal_year_of(today));
  if fy<2000 or fy>fiscal_year_of(today) then raise exception 'Invalid fiscal year'; end if;
  select period_start,period_end into ps,pe from fiscal_period(fy);
  totals:=profit_totals(ps,least(pe,today+1));
  select fiscal_year_of(min(date)) into first_year from transactions where date<=today;
  select coalesce(sum(greatest(0,(profit_totals(period.period_start,least(period.period_end,today+1))->>'net')::numeric)),0)
    into lifetime_net
    from generate_series(first_year,fiscal_year_of(today)) as years(y)
    cross join lateral fiscal_period(years.y) as period;
  select coalesce(sum(amount),0),
    coalesce(sum(amount) filter(where profit_period_start=ps and profit_period_end=pe-1),0),
    coalesce(bool_or(profit_period_start<pe and profit_period_end>=ps),false)
    into paid,period_paid,overlaps_payout from transactions where profit_period_end is not null;
  return totals||jsonb_build_object('year',fy,'periodStart',ps,'periodEnd',pe-1,
    'closed',pe<=today,'paid',period_paid,'profitBalance',lifetime_net-paid,
    'available',case when pe<=today and not overlaps_payout then greatest(0,(totals->>'net')::numeric) else 0 end);
end $$;
alter function public.get_profit_account(integer) owner to amanot_rpc;
revoke all on function public.get_profit_account(integer) from public,anon;
grant execute on function public.get_profit_account(integer) to authenticated;

create function public.withdraw_year_profit(p_id uuid,p_year integer,p_method text,p_expected numeric) returns void
language plpgsql security definer set search_path=public as $$
declare totals jsonb; a cash_accounts%rowtype; prior transactions%rowtype; value numeric; ps date; pe date; y integer;
begin
  perform require_admin();
  if p_id is null or p_year is null or p_year<2000 or p_year>=fiscal_year_of(investment_business_date())
    or p_method is null or p_method not in ('cash','bank','bkash','nagad') then raise exception 'Invalid profit withdrawal'; end if;
  perform pg_advisory_xact_lock(hashtextextended(current_somiti_id()::text||'/profit-withdrawal',0));
  select period_start,period_end into ps,pe from fiscal_period(p_year);
  for y in extract(year from ps)::int..extract(year from pe)::int loop
    perform pg_advisory_xact_lock(714206,y);
  end loop;
  select * into prior from transactions where id=p_id;
  if prior.id is not null then
    if prior.profit_period_start=ps and prior.profit_period_end=pe-1 and prior.payment_method=p_method and prior.amount=p_expected then return; end if;
    raise exception 'Withdrawal ID already used';
  end if;
  totals:=get_profit_account(p_year);
  value:=(totals->>'available')::numeric;
  if (totals->>'paid')::numeric>0 or value<=0 or value is distinct from p_expected then
    raise exception 'উত্তোলনযোগ্য মুনাফা বদলেছে / Refresh available profit';
  end if;
  select * into a from cash_accounts where id=account_for(p_method) for update;
  if a.id is null or a.amount<value then raise exception 'হিসাবে পর্যাপ্ত টাকা নেই / Insufficient account funds'; end if;
  insert into transactions(id,receipt_no,party_name,party_code,date,amount,type,payment_method,note,created_by,profit_period_start,profit_period_end)
  values(p_id,next_receipt(),'মুনাফা উত্তোলন','PROFIT-PAYOUT',investment_business_date(),value,'transfer',p_method,p_year::text,rpc_caller_id(),ps,pe-1);
  update cash_accounts set amount=amount-value,updated_at=now() where id=a.id;
  perform write_audit('year_profit_withdrawn',jsonb_build_object('year',p_year,'amount',value,'transaction_id',p_id));
end $$;
alter function public.withdraw_year_profit(uuid,integer,text,numeric) owner to amanot_rpc;
revoke all on function public.withdraw_year_profit(uuid,integer,text,numeric) from public,anon;
grant execute on function public.withdraw_year_profit(uuid,integer,text,numeric) to authenticated;

do $$
declare d text;
begin
  d:=pg_get_functiondef('public.require_open_investment_date(date)'::regprocedure);
  execute replace(d,'if exists(select 1 from profit_distributions',
    'if exists(select 1 from transactions where profit_period_end>=d) or exists(select 1 from profit_distributions');
end $$;

revoke create on schema public from amanot_rpc;
notify pgrst,'reload schema';
commit;
