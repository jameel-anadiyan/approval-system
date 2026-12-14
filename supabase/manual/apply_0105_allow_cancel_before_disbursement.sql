-- ============================================================================
-- Migration 0105: Allow Cancel / Withdraw Before Any Disbursement Happens
-- Safe to run multiple times in Supabase SQL Editor.
--
-- Fixes:
-- 1. `public.cancel_approved_request(uuid, text)`:
--    - Allows Admin on any approved request not yet paid.
--    - Allows associated Department Heads (owner_head_id, department_id,
--      decided_by, reviewed_by, requester_id, or head who approved/forwarded).
--    - Allows Requester or Assigned Regional Head when NO disbursement/payment
--      has happened yet (`paid_amount = 0`, no `request_payments`, no paid
--      `disbursement_entries`, and stock transfer not completed).
-- 2. `public.withdraw_request(uuid, text)`:
--    - Allows Requester to cancel/withdraw their own unapproved request across
--      all pre-approval statuses (`submitted`, `pending_regional_review`,
--      `pending_head_review`, `pending_head_approval`,
--      `pending_admin_approval`, `returned`).
-- 3. `public.reject_request(uuid, text)`:
--    - Allows Admin on any pending unapproved stage (as well as approved), and
--      allows Owning Head to reject a request they forwarded while still
--      `pending_admin_approval`.
-- ============================================================================

-- 1. Cancel approved request RPC
create or replace function public.cancel_approved_request(p_request_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles;
  r public.requests;
  ids uuid[];
  v_reason text := btrim(coalesce(p_reason, ''));
  v_no_disbursement boolean := false;
  v_allowed boolean := false;
begin
  me := public._me();
  select * into r from public.requests where id = p_request_id for update;
  if r.id is null then
    raise exception 'Not found';
  end if;

  if r.status = 'paid' then
    raise exception 'This request is already fully paid and can no longer be cancelled';
  end if;
  if r.status <> 'approved' then
    raise exception 'Only approved requests can be cancelled';
  end if;
  if (to_jsonb(r)->>'transfer_completed_at') is not null then
    raise exception 'This stock transfer has already been completed and can no longer be cancelled';
  end if;

  v_no_disbursement := coalesce(r.paid_amount, 0) <= 0
    and (to_jsonb(r)->>'transfer_completed_at') is null
    and not exists (
      select 1
      from public.request_payments rp
      where rp.request_id = r.id
        and coalesce(rp.amount, 0) > 0
    )
    and not exists (
      select 1
      from public.disbursement_entries de
      where de.request_id = r.id
        and de.status <> 'cancelled'
        and (de.status = 'paid' or coalesce(de.paid_amount, 0) > 0)
    );

  v_allowed := (me.role = 'admin')
    or (
      me.role = 'head' and (
        r.owner_head_id = me.id
        or (me.department_id is not null and r.department_id = me.department_id)
        or r.decided_by = me.id
        or r.reviewed_by = me.id
        or r.requester_id = me.id
        or exists (
          select 1
          from public.request_actions ra
          where ra.request_id = r.id
            and ra.actor_id = me.id
            and ra.action in ('approved', 'forwarded')
        )
      )
    )
    or (
      v_no_disbursement and (
        r.requester_id = me.id
        or (me.role = 'regional_head' and r.regional_head_id = me.id)
      )
    );

  if not v_allowed then
    raise exception 'Only Admin, the associated Department Head, or (before disbursement) the Requester / Regional Head can cancel this approval';
  end if;

  if char_length(v_reason) < 3 then
    raise exception 'Please give a reason for cancelling';
  end if;

  update public.requests set
    status = 'cancelled',
    cancelled_by = me.id,
    cancelled_by_name = me.full_name,
    cancelled_at = now(),
    cancel_reason = left(v_reason, 1000),
    updated_at = now()
  where id = r.id;

  -- Decline all pending disbursement clarifications for this request
  update public.disbursement_clarifications
  set status = 'declined',
      resolved_at = coalesce(resolved_at, now()),
      responded_at = coalesce(responded_at, now()),
      response_note = coalesce(response_note, 'Approval cancelled: ' || v_reason),
      updated_at = now()
  where request_id = r.id
    and status = 'pending_head';

  -- Mark any clarification notifications as read
  update public.notifications
  set read_at = coalesce(read_at, now())
  where request_id = r.id
    and (title ilike '%clarification%' or body ilike '%clarification%');

  -- Cancel non-paid disbursement entries so they completely leave disbursement queues
  update public.disbursement_entries
  set status = 'cancelled',
      updated_at = now()
  where request_id = r.id
    and status not in ('paid', 'completed');

  -- Delete any entry locks
  delete from public.request_entry_locks
  where request_id = r.id;

  perform public._log_action(
    r.id,
    me,
    'cancelled',
    'approved',
    'cancelled',
    v_reason || case
      when coalesce(r.paid_amount, 0) > 0
      then ' · ₹' || to_char(r.paid_amount, 'FM999999999990.00') || ' already paid before cancellation'
      else ''
    end,
    true
  );

  select array_agg(id) into ids
  from public.profiles
  where is_active
    and id <> me.id
    and (
      id = r.requester_id
      or id = r.regional_head_id
      or id = r.decided_by
      or (role = 'disbursement' and r.request_type <> 'discount')
      or role = 'admin'
      or (role in ('clerk', 'head') and (department_id = r.department_id or id = r.owner_head_id))
    );

  perform public._notify(
    ids,
    r.id,
    'Approval cancelled - ' || coalesce(r.approval_no, r.request_no, ''),
    coalesce(r.request_no, 'Request') || ' - ' || r.title || ' · ' || v_reason
  );
end $$;

revoke execute on function public.cancel_approved_request(uuid, text) from public, anon;
grant execute on function public.cancel_approved_request(uuid, text) to authenticated;

-- 2. Withdraw / cancel pending unapproved request RPC
create or replace function public.withdraw_request(p_request_id uuid, p_remarks text default null::text)
returns void language plpgsql security definer set search_path to '' as $function$
declare
  me public.profiles;
  r public.requests;
begin
  me := public._me();
  select * into r from public.requests where id = p_request_id for update;
  if r.id is null or r.requester_id <> me.id then
    raise exception 'Not found';
  end if;
  if r.status not in (
    'submitted',
    'pending_regional_review',
    'pending_head_review',
    'pending_head_approval',
    'pending_admin_approval',
    'returned'
  ) then
    raise exception 'A request can only be withdrawn before it is approved';
  end if;
  update public.requests
  set status = 'withdrawn',
      updated_at = now()
  where id = r.id;
  perform public._log_action(
    r.id,
    me,
    'withdrawn',
    r.status,
    'withdrawn',
    coalesce(nullif(btrim(p_remarks), ''), 'Cancelled / withdrawn by requester'),
    true
  );
end $function$;

revoke execute on function public.withdraw_request(uuid, text) from public, anon;
grant execute on function public.withdraw_request(uuid, text) to authenticated;

-- 3. Reject request RPC (allows Admin on any pending/approved stage, and Owning Head on pending_admin_approval)
create or replace function public.reject_request(p_request_id uuid, p_remarks text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles;
  r public.requests;
  allowed boolean;
begin
  me := public._me();
  if p_remarks is null or btrim(p_remarks) = '' then
    raise exception 'A reason is required to reject a request';
  end if;

  select * into r from public.requests where id = p_request_id for update;
  if r.id is null or not public.can_view_request(r.id) then
    raise exception 'Not found';
  end if;

  allowed := (
      r.status in ('pending_head_approval', 'pending_head_review', 'pending_admin_approval', 'approving')
      and me.role = 'head'
      and (r.department_id = me.department_id or r.owner_head_id = me.id)
      and r.requester_id <> me.id
    )
    or (
      r.status in (
        'submitted',
        'pending_regional_review',
        'pending_head_review',
        'pending_head_approval',
        'pending_admin_approval',
        'approving'
      )
      and me.role = 'admin'
    )
    or (
      r.status = 'approved'
      and (
        me.role = 'admin'
        or (me.role = 'head' and (r.owner_head_id = me.id or r.department_id = me.department_id))
      )
    );

  if not allowed then
    raise exception 'You cannot reject this request now';
  end if;

  update public.requests set
    status = 'rejected',
    decided_by = me.id,
    decided_at = now(),
    approver_role = me.role,
    approver_name = me.full_name,
    updated_at = now()
  where id = r.id;

  update public.disbursement_clarifications
  set status = 'declined',
      resolved_at = coalesce(resolved_at, now()),
      responded_at = coalesce(responded_at, now()),
      response_note = coalesce(response_note, 'Request rejected: ' || btrim(p_remarks)),
      updated_at = now()
  where request_id = r.id
    and status = 'pending_head';

  update public.notifications
  set read_at = coalesce(read_at, now())
  where request_id = r.id
    and (title ilike '%clarification%' or body ilike '%clarification%');

  update public.disbursement_entries
  set status = 'cancelled',
      updated_at = now()
  where request_id = r.id
    and status not in ('paid', 'completed');

  delete from public.request_entry_locks
  where request_id = r.id;

  perform public._log_action(r.id, me, 'rejected', r.status, 'rejected', p_remarks, true);
  perform public.notify_next_actor(r.id, 'rejected');
end $$;

revoke execute on function public.reject_request(uuid, text) from public, anon;
grant execute on function public.reject_request(uuid, text) to authenticated;

-- Verification check
select
  check_name,
  ok
from (
  values
    (
      'cancel_approved_request allows admin, head, and pre-disbursement requester/regional_head',
      pg_get_functiondef('public.cancel_approved_request(uuid, text)'::regprocedure) ilike '%v_no_disbursement%'
    ),
    (
      'withdraw_request allows all pre-approval pending statuses',
      pg_get_functiondef('public.withdraw_request(uuid, text)'::regprocedure) ilike '%pending_head_approval%'
    ),
    (
      'reject_request allows admin and owning head across pending stages',
      pg_get_functiondef('public.reject_request(uuid, text)'::regprocedure) ilike '%pending_regional_review%'
    )
) as checks(check_name, ok);
