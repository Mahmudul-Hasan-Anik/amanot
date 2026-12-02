begin;

alter table public.investment_contracts
  add column if not exists fixed_profit numeric(14,2) check (fixed_profit >= 0),
  add column if not exists payout text not null default 'monthly' check (payout in ('monthly','maturity','annual')),
  add column if not exists retain_principal boolean not null default false,
  add column if not exists renewals jsonb not null default '[]'::jsonb;

create or replace function public.investment_profit_for_terms(p jsonb)
returns numeric language sql immutable set search_path=public as $$
  select case when p->>'fixedProfit' is null then round((p->>'principal')::numeric * (p->>'profitPct')::numeric / 100,2)
    when p->>'payout'='annual' then (p->>'fixedProfit')::numeric * ((p->>'termMonths')::int / 12)
    else (p->>'fixedProfit')::numeric end;
$$;

create or replace function public.investment_end_date(first_due date, months integer, payout text)
returns date language sql immutable set search_path=public as $$
  select (first_due + make_interval(months => case payout
    when 'maturity' then 0 when 'annual' then months-12 else months-1 end))::date;
$$;

create or replace function public.validate_direct_investment(p jsonb)
returns void language plpgsql stable security definer set search_path=public as $$
declare principal numeric;pct numeric;profit numeric;months int;disbursed date;first_due date;contact jsonb;
 fixed numeric:=(p->>'fixedProfit')::numeric;
 payout text:=coalesce(p->>'payout','monthly');
 retain boolean:=coalesce((p->>'retainPrincipal')::boolean,false);
begin
 principal:=(p->>'principal')::numeric;pct:=(p->>'profitPct')::numeric;months:=(p->>'termMonths')::int;
 disbursed:=(p->>'disbursedDate')::date;first_due:=(p->>'firstDueDate')::date;
 if principal is null or principal<=0 or principal>999999999999.99 or principal<>round(principal,2)
  or pct is null or pct<0 or pct>100 or pct<>round(pct,4) or months is null or months not between 1 and 120 then raise exception 'বিনিয়োগের শর্ত সঠিক নয়';end if;
 if payout not in ('monthly','maturity','annual')
   or (fixed is not null and (fixed<0 or fixed<>round(fixed,2) or fixed>999999999999.99 or pct<>0))
   or (payout='annual' and (fixed is null or months%12<>0))
   or (retain and payout='monthly') then raise exception 'লাভের শর্ত সঠিক নয়'; end if;
 profit:=investment_profit_for_terms(p);
 if principal+profit>999999999999.99 or (retain and profit<=0) then raise exception 'লাভের অঙ্ক সঠিক নয়'; end if;
 if payout='monthly' and (principal+profit)*100<months then raise exception 'বিনিয়োগের পরিমাণ মেয়াদের তুলনায় কম';end if;
 if disbursed is null or first_due is null or first_due<disbursed then raise exception 'তারিখ সঠিক নয়';end if;
 if coalesce(p->>'paymentMethod','') not in ('cash','bank','bkash','nagad') then raise exception 'পেমেন্ট পদ্ধতি সঠিক নয়';end if;
 if coalesce(trim(p->>'recipientName'),'')='' and nullif(p->>'memberId','') is null then raise exception 'গ্রহীতার নাম দিন';end if;
 if norm_phone(p->>'phone') !~ '^01[3-9][0-9]{8}$' then raise exception 'সঠিক মোবাইল নম্বর দিন';end if;
 if coalesce(p->>'whatsapp','')<>'' and norm_phone(p->>'whatsapp') !~ '^01[3-9][0-9]{8}$' then raise exception 'WhatsApp নম্বর সঠিক নয়';end if;
 if coalesce(trim(p->>'nid'),'')<>'' and translate(trim(p->>'nid'),'০১২৩৪৫৬৭৮৯','0123456789') !~ '^[0-9]+$' then raise exception 'NID শুধু সংখ্যায় দিন';end if;
 if jsonb_typeof(coalesce(p->'contacts','[]'::jsonb))<>'array' or jsonb_array_length(coalesce(p->'contacts','[]'::jsonb))>3 then raise exception 'সর্বোচ্চ ৩ জন জরুরি যোগাযোগ';end if;
 for contact in select value from jsonb_array_elements(coalesce(p->'contacts','[]'::jsonb)) loop
  if coalesce(trim(contact->>'name'),'')='' or norm_phone(contact->>'phone') !~ '^01[3-9][0-9]{8}$' then raise exception 'জরুরি যোগাযোগের নাম ও সঠিক ফোন দিন';end if;
 end loop;
end $$;

create or replace function public.create_investment(p jsonb)
returns projects language plpgsql security definer set search_path=public as $$
declare pr projects%rowtype;m members%rowtype;a cash_accounts%rowtype;pid uuid;mid uuid;recipient text;
 principal numeric;pct numeric;profit numeric;months int;disbursed date;first_due date;method text;
begin
 perform require_entry_role();
 pid:=(p->>'id')::uuid;if pid is null then raise exception 'Request ID required';end if;
 perform pg_advisory_xact_lock(hashtextextended(current_somiti_id()::text||pid::text,0));
 if exists(select 1 from investment_contracts where id=pid) then
  if not exists(select 1 from investment_contracts where id=pid and request_payload=p) then raise exception 'এই আইডির অনুরোধের তথ্য ভিন্ন';end if;
  select * into pr from projects where id=pid;return pr;
 end if;
 perform validate_direct_investment(p);
 principal:=(p->>'principal')::numeric;pct:=(p->>'profitPct')::numeric;months:=(p->>'termMonths')::int;
 disbursed:=(p->>'disbursedDate')::date;first_due:=(p->>'firstDueDate')::date;method:=p->>'paymentMethod';profit:=investment_profit_for_terms(p);
 perform require_open_investment_date(disbursed);
 recipient:=trim(coalesce(p->>'recipientName',''));mid:=nullif(p->>'memberId','')::uuid;
 if mid is not null then
  select * into m from members where id=mid and deleted_at is null;
  if m.id is null then raise exception 'সদস্য পাওয়া যায়নি';end if;recipient:=m.name;
 end if;
 select * into a from cash_accounts where id=account_for(method) for update;
 if a.id is null or a.amount<principal then raise exception '% হিসাবে পর্যাপ্ত টাকা নেই (আছে ৳%)',coalesce(a.name,method),coalesce(a.amount,0);end if;
 insert into projects(id,name,type,location,manager,status,invested_amount,remaining_amount,start_date,expected_end)
 values(pid,recipient,'বিনিয়োগ',coalesce(p->>'address',''),'','ongoing',principal,principal,disbursed::text,investment_end_date(first_due,months,coalesce(p->>'payout','monthly'))::text) returning * into pr;
 insert into investment_contracts(id,member_id,contract_no,recipient_name,phone,whatsapp,address,nid,father_name,mother_name,emergency_contacts,
  principal,profit_pct,profit_amount,term_months,disbursed_date,first_due_date,purpose,payment_method,request_payload,fixed_profit,payout,retain_principal)
 values(pid,mid,'INV-'||nextval('receipt_seq')::text,recipient,norm_phone(p->>'phone'),coalesce(p->>'whatsapp',''),coalesce(p->>'address',''),coalesce(p->>'nid',''),
  coalesce(p->>'fatherName',''),coalesce(p->>'motherName',''),coalesce(p->'contacts','[]'::jsonb),principal,pct,profit,months,disbursed,first_due,coalesce(p->>'purpose',''),method,p,(p->>'fixedProfit')::numeric,coalesce(p->>'payout','monthly'),coalesce((p->>'retainPrincipal')::boolean,false));
 insert into transactions(id,receipt_no,project_id,party_name,party_code,date,amount,type,payment_method,note,created_by)
 values(gen_random_uuid(),next_receipt(),pid,recipient,'INV',disbursed,principal,'transfer',method,'বিনিয়োগ প্রদান',rpc_caller_id());
 update cash_accounts set amount=amount-principal,updated_at=now() where id=a.id;
 -- Keep the proposals table complete for history screens.
 insert into investment_proposals(id,status,payload,submitted_by,decided_by,disbursed_by,approved_at,disbursed_at,decision_note)
 values(pid,'disbursed',p,rpc_caller_id(),rpc_caller_id(),rpc_caller_id(),now(),now(),'সরাসরি এন্ট্রি') on conflict do nothing;
 perform write_audit('investment_created',jsonb_build_object('investment_id',pid,'principal',principal,'profit_pct',pct));
 return pr;
end $$;

create or replace function public.update_investment_contract(p jsonb)
returns projects language plpgsql security definer set search_path=public as $$
declare c investment_contracts%rowtype;pr projects%rowtype;oldt transactions%rowtype;a cash_accounts%rowtype;pid uuid;merged jsonb;
 v_principal numeric;v_pct numeric;v_months int;v_disbursed date;v_first_due date;v_method text;terms_changed boolean;v_recipient text;v_before jsonb;
begin
 perform require_entry_role();
 pid:=(p->>'id')::uuid;
 select * into pr from projects where id=pid for update;
 select * into c from investment_contracts where id=pid for update;
 if c.id is null then raise exception 'বিনিয়োগ পাওয়া যায়নি';end if;
 v_before:=to_jsonb(c)-'request_payload';
 merged:=jsonb_build_object('id',pid,'memberId',c.member_id,'recipientName',c.recipient_name,'phone',c.phone,'whatsapp',c.whatsapp,'address',c.address,
  'nid',c.nid,'fatherName',c.father_name,'motherName',c.mother_name,'contacts',c.emergency_contacts,'purpose',c.purpose,'principal',c.principal,
  'profitPct',c.profit_pct,'fixedProfit',c.fixed_profit,'payout',c.payout,'retainPrincipal',c.retain_principal,'termMonths',c.term_months,'disbursedDate',c.disbursed_date,'firstDueDate',c.first_due_date,'paymentMethod',c.payment_method)
  ||(p-'id'-'memberId'-'reason');
 perform validate_direct_investment(merged);
 v_principal:=(merged->>'principal')::numeric;v_pct:=(merged->>'profitPct')::numeric;v_months:=(merged->>'termMonths')::int;
 v_disbursed:=(merged->>'disbursedDate')::date;v_first_due:=(merged->>'firstDueDate')::date;v_method:=merged->>'paymentMethod';
 terms_changed:=v_principal<>c.principal or v_pct<>c.profit_pct or v_months<>c.term_months or v_disbursed<>c.disbursed_date or v_first_due<>c.first_due_date or v_method<>c.payment_method
  or (merged->>'fixedProfit')::numeric is distinct from c.fixed_profit
  or (merged->>'payout') is distinct from c.payout
  or (merged->>'retainPrincipal')::boolean is distinct from c.retain_principal;
 if terms_changed and (pr.returned_amount>0 or jsonb_array_length(c.renewals)>0) then raise exception 'কিস্তি নেওয়া শুরু হয়েছে; টাকার শর্ত বদলাতে আগে কিস্তি বাতিল করুন / Reverse collections first';end if;
 v_recipient:=case when c.member_id is null then trim(merged->>'recipientName') else c.recipient_name end;
 if v_principal<>c.principal or v_method<>c.payment_method or v_disbursed<>c.disbursed_date then
  perform require_open_investment_date(c.disbursed_date);perform require_open_investment_date(v_disbursed);
  select * into oldt from transactions t where t.project_id=pid and t.party_code='INV' and t.type='transfer'
   and not exists(select 1 from transactions v where v.reverses_transaction_id=t.id) order by t.created_at desc limit 1;
  if oldt.id is not null then
   insert into transactions(id,receipt_no,project_id,party_name,party_code,amount,type,payment_method,note,date,created_by,reverses_transaction_id)
   values(gen_random_uuid(),next_receipt(),pid,oldt.party_name,'INV',oldt.amount,'reversal',oldt.payment_method,'বিনিয়োগ সংশোধন',oldt.date,rpc_caller_id(),oldt.id);
   update cash_accounts set amount=amount+oldt.amount,updated_at=now() where id=account_for(oldt.payment_method);
  end if;
  select * into a from cash_accounts where id=account_for(v_method) for update;
  if a.id is null or a.amount<v_principal then raise exception '% হিসাবে পর্যাপ্ত টাকা নেই (আছে ৳%)',coalesce(a.name,v_method),coalesce(a.amount,0);end if;
  insert into transactions(id,receipt_no,project_id,party_name,party_code,date,amount,type,payment_method,note,created_by)
  values(gen_random_uuid(),next_receipt(),pid,v_recipient,'INV',v_disbursed,v_principal,'transfer',v_method,'বিনিয়োগ প্রদান (সংশোধিত)',rpc_caller_id());
  update cash_accounts set amount=amount-v_principal,updated_at=now() where id=a.id;
 end if;
 update investment_contracts set recipient_name=v_recipient,phone=norm_phone(merged->>'phone'),whatsapp=coalesce(merged->>'whatsapp',''),address=coalesce(merged->>'address',''),
  nid=coalesce(merged->>'nid',''),father_name=coalesce(merged->>'fatherName',''),mother_name=coalesce(merged->>'motherName',''),
  emergency_contacts=coalesce(merged->'contacts','[]'::jsonb),purpose=coalesce(merged->>'purpose',''),principal=v_principal,profit_pct=v_pct,
  profit_amount=case when terms_changed then investment_profit_for_terms(merged) else c.profit_amount end,
  fixed_profit=(merged->>'fixedProfit')::numeric,payout=merged->>'payout',retain_principal=(merged->>'retainPrincipal')::boolean,term_months=v_months,disbursed_date=v_disbursed,first_due_date=v_first_due,payment_method=v_method where id=pid;
 update projects set name=v_recipient,location=coalesce(merged->>'address',''),invested_amount=v_principal,
  remaining_amount=case when terms_changed then v_principal else pr.remaining_amount end,start_date=v_disbursed::text,expected_end=case when terms_changed then investment_end_date(v_first_due,v_months,merged->>'payout')::text else pr.expected_end end
  where id=pid returning * into pr;
 perform write_audit('investment_edited',jsonb_build_object('investment_id',pid,'reason',coalesce(p->>'reason',''),'before',v_before,'after',merged));
 return pr;
end $$;

create or replace function public.guard_investment_project()
returns trigger language plpgsql security definer set search_path=public as $$
declare c investment_contracts%rowtype; collected numeric; recovered numeric; profit numeric;
begin
  select * into c from investment_contracts where id=old.id;
  if c.id is null then return new; end if;
  select coalesce(sum(case when reverses is null then amount else -amount end),0),
    coalesce(sum(case when reverses is null then principal_part else -principal_part end),0),
    coalesce(sum(case when reverses is null then profit_part else -profit_part end),0)
    into collected,recovered,profit from investment_payment_events where investment_id=c.id;
  if new.invested_amount<>c.principal or new.returned_amount<>collected or new.remaining_amount<>c.principal-recovered
    or new.net_profit<>profit or new.name<>c.recipient_name
    or new.start_date<>c.disbursed_date::text or (new.expected_end is distinct from old.expected_end and new.expected_end is distinct from
      coalesce(c.renewals->-1->>'dueDate',investment_end_date(c.first_due_date,c.term_months,c.payout)::text))
    or new.status<>(case when collected=c.principal+c.profit_amount then 'completed' else 'ongoing' end) then
    raise exception 'বিনিয়োগের চুক্তি বা হিসাব সরাসরি পরিবর্তন করা যাবে না';
  end if;
  return new;
end $$;

create or replace function public.collect_investment_payment(p jsonb)
returns transactions language plpgsql security definer set search_path=public as $$
<<payment>>
declare c investment_contracts%rowtype; pr projects%rowtype; e investment_payment_events%rowtype; t transactions%rowtype;
  amount numeric; principal_part numeric; profit_part numeric; d date; method text; pid uuid; eid uuid; book_no text;
begin
  perform require_staff();
  eid:=(p->>'id')::uuid;pid:=(p->>'projectId')::uuid;
  if eid is null then raise exception 'Request ID required'; end if;
  amount:=(p->>'amount')::numeric;d:=(p->>'date')::date;method:=p->>'paymentMethod';
  book_no:=nullif(trim(p->>'bookReceiptNo'),'');
  if book_no is null or book_no !~ '^[0-9]+$' or length(book_no)>50 then raise exception 'কিস্তি বইয়ের সংখ্যার রশিদ নম্বর দিন';end if;
  book_no:=book_no::numeric::text;
  select * into pr from projects where id=pid for update;
  select * into c from investment_contracts where id=pid;
  if c.id is null then raise exception 'বিনিয়োগ পাওয়া যায়নি'; end if;
  select * into e from investment_payment_events where id=eid;
  if e.id is not null then
    if e.investment_id is distinct from pid or e.amount is distinct from amount or e.date is distinct from d or e.payment_method is distinct from method or e.note<>coalesce(p->>'note','') or e.reverses is not null then raise exception 'এই আইডির অনুরোধের তথ্য ভিন্ন'; end if;
    select * into t from transactions where id=e.transaction_id;
    if t.book_receipt_no is not null and t.book_receipt_no<>book_no then raise exception 'এই আইডির রশিদ নম্বর ভিন্ন';end if;
    return t;
  end if;
  if amount is null or amount<=0 or amount<>round(amount,2) or amount+pr.returned_amount>c.principal+c.profit_amount then raise exception 'আদায়ের পরিমাণ সঠিক নয় বা বাকি টাকার বেশি'; end if;
  perform require_open_investment_date(d);
  if d<c.disbursed_date or d<coalesce((select max(date) from investment_payment_events where investment_id=pid),c.disbursed_date) then raise exception 'সর্বশেষ আদায়ের আগের তারিখ দেওয়া যাবে না'; end if;
  if method is null or method not in ('cash','bank','bkash','nagad') or not exists(select 1 from cash_accounts where id=account_for(method)) then raise exception 'পেমেন্ট হিসাব সঠিক নয়'; end if;
  if c.retain_principal and pr.net_profit<c.profit_amount then
    if amount>c.profit_amount-pr.net_profit then raise exception 'লাভের বাকি টাকার বেশি';end if;
    principal_part:=0;
  elsif c.payout<>'monthly' then
    principal_part:=greatest(0,amount-(c.profit_amount-pr.net_profit));
    if principal_part>0 and d<pr.expected_end::date then raise exception 'মূলধন ফেরতের জন্য মেয়াদ শেষ হতে হবে';end if;
  else
    principal_part:=least(amount,greatest(0,c.principal-pr.returned_amount));
  end if;
  profit_part:=amount-principal_part;
  insert into transactions(id,receipt_no,book_receipt_no,book_receipt_series,project_id,party_name,party_code,date,amount,type,payment_method,note,created_by,principal_part,profit_part)
  values(eid,next_receipt(),book_no,'installment',pid,c.recipient_name,c.contract_no,d,amount,'profit',method,coalesce(nullif(p->>'note',''),'বিনিয়োগের কিস্তি আদায়'),rpc_caller_id(),principal_part,profit_part) returning * into t;
  insert into investment_payment_events(id,investment_id,transaction_id,date,amount,principal_part,profit_part,payment_method,note)
  values(eid,pid,t.id,d,amount,principal_part,profit_part,method,coalesce(p->>'note',''));
  update projects set returned_amount=returned_amount+payment.amount,
    remaining_amount=remaining_amount-payment.principal_part,net_profit=net_profit+payment.profit_part,
    roi_pct=round((net_profit+payment.profit_part)/c.principal*100),
    recovery_pct=round((c.principal-remaining_amount+payment.principal_part)/c.principal*100),
    status=case when returned_amount+payment.amount=c.principal+c.profit_amount then 'completed' else 'ongoing' end
    where id=pid;
  update cash_accounts set amount=cash_accounts.amount+payment.amount,updated_at=now() where id=account_for(method);
  perform write_audit('investment_collected',jsonb_build_object('investment_id',pid,'transaction_id',eid,'principal',principal_part,'profit',profit_part));
  return t;
end $$;

create or replace function public.reverse_investment_payment(p_id uuid,p_payment_id uuid,p_reason text)
returns transactions language plpgsql security definer set search_path=public as $$
declare e investment_payment_events%rowtype; c investment_contracts%rowtype; pr projects%rowtype; t transactions%rowtype; a cash_accounts%rowtype;
begin
  perform require_admin();
  if p_id is null or coalesce(length(trim(p_reason)),0)<3 then raise exception 'সংশোধনের কারণ দিন'; end if;
  select * into e from investment_payment_events where id=p_payment_id and reverses is null;
  if e.id is null then raise exception 'আদায় পাওয়া যায়নি'; end if;
  select * into pr from projects where id=e.investment_id for update;
  select * into c from investment_contracts where id=pr.id;
  if exists(select 1 from investment_payment_events where id=p_id and reverses=e.id and note=p_reason) then
    select * into t from transactions where id=p_id;return t;
  end if;
  perform require_open_investment_date(e.date);
  perform require_open_investment_date(investment_business_date());
  if exists(select 1 from investment_payment_events where reverses=e.id) or exists(
    select 1 from investment_payment_events newer where newer.investment_id=e.investment_id and newer.reverses is null and newer.created_at>e.created_at
    and not exists(select 1 from investment_payment_events r where r.reverses=newer.id)) then raise exception 'শুধু সর্বশেষ সক্রিয় আদায় সংশোধন করা যাবে'; end if;
  select * into a from cash_accounts where id=account_for(e.payment_method) for update;
  if a.id is null or a.amount<e.amount then raise exception 'ফেরত দেওয়ার পর্যাপ্ত ব্যালেন্স নেই'; end if;
  insert into transactions(id,receipt_no,project_id,party_name,party_code,date,amount,type,payment_method,note,created_by,principal_part,profit_part,investment_reversal)
  values(p_id,next_receipt(),pr.id,c.recipient_name,c.contract_no,investment_business_date(),e.amount,'transfer',e.payment_method,'আদায় বাতিল: '||p_reason,rpc_caller_id(),e.principal_part,e.profit_part,true) returning * into t;
  insert into investment_payment_events(id,investment_id,transaction_id,date,amount,principal_part,profit_part,reverses,payment_method,note)
  values(p_id,pr.id,p_id,investment_business_date(),e.amount,e.principal_part,e.profit_part,e.id,e.payment_method,p_reason);
  update projects set returned_amount=returned_amount-e.amount,remaining_amount=remaining_amount+e.principal_part,
    net_profit=net_profit-e.profit_part,roi_pct=round((net_profit-e.profit_part)/c.principal*100),
    recovery_pct=round((c.principal-remaining_amount-e.principal_part)/c.principal*100),status='ongoing',completed_at=null where id=pr.id;
  update cash_accounts set amount=amount-e.amount,updated_at=now() where id=a.id;
  perform write_audit('investment_payment_reversed',jsonb_build_object('investment_id',pr.id,'payment_id',e.id,'reversal_id',p_id,'reason',p_reason));
  return t;
end $$;

-- Renew under the same project lock as collection. The cycle changes the
-- receivable and maturity date without posting a cash transaction.
create or replace function public.renew_investment(p jsonb)
returns projects language plpgsql security definer set search_path=public as $$
declare
  pr projects%rowtype;
  c investment_contracts%rowtype;
  request_id uuid:=(p->>'id')::uuid;
  previous_due date:=(p->>'previousDue')::date;
  months int:=(p->>'months')::int;
  profit numeric:=(p->>'profit')::numeric;
  due date;
  cycle jsonb;
begin
  perform require_entry_role();
  if request_id is null or previous_due is null or months is null or months not between 1 and 120
    or profit is null or profit<=0 or profit<>round(profit,2) then raise exception 'নবায়নের শর্ত সঠিক নয়';end if;
  select * into pr from projects where id=(p->>'projectId')::uuid for update;
  select * into c from investment_contracts where id=pr.id;
  if c.id is null then raise exception 'বিনিয়োগ পাওয়া যায়নি';end if;
  due:=(previous_due+make_interval(months=>months))::date;
  cycle:=jsonb_build_object('id',request_id,'months',months,'profit',profit,'dueDate',due);
  if exists(select 1 from jsonb_array_elements(c.renewals) r where r->>'id'=request_id::text) then
    if not c.renewals @> jsonb_build_array(cycle) then raise exception 'এই আইডির অনুরোধের তথ্য ভিন্ন';end if;
    return pr;
  end if;
  if not c.retain_principal or pr.remaining_amount<>c.principal or pr.net_profit<>c.profit_amount
    or pr.expected_end::date is distinct from previous_due or previous_due>investment_business_date()
    or c.principal+c.profit_amount+profit>999999999999.99 then
    raise exception 'মূলধন নবায়নের আগে মেয়াদ শেষ ও বাকি লাভ আদায় হতে হবে';
  end if;
  update investment_contracts set profit_amount=profit_amount+profit,
    renewals=renewals||jsonb_build_array(cycle) where id=c.id;
  update projects set expected_end=due::text where id=c.id returning * into pr;
  perform write_audit('investment_renewed',jsonb_build_object('investment_id',c.id,'principal',c.principal,'previous_due',previous_due,'cycle',cycle));
  return pr;
end $$;

alter function public.renew_investment(jsonb) owner to amanot_rpc;
revoke all on function public.renew_investment(jsonb) from public,anon;
grant execute on function public.renew_investment(jsonb) to authenticated;
create or replace function public.app_build_version() returns integer language sql immutable as $$select 25$$;
notify pgrst,'reload schema';
commit;
