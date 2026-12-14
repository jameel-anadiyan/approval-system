// Small workflow helpers shared by inbox pages, navigation badges and the request detail page.
import type { Profile, RequestRecord } from '../types/database';
import { isRequestAssociatedWithPaymentUser } from './disbursementRouting';

type Me = (Profile | (Pick<Profile, 'id' | 'role' | 'department_id'> & Partial<Profile>)) | null | undefined;

/**
 * Clerk queue: a submitted request of my department whose work category is handled by me
 * (a category without an active clerk falls back to every clerk — the server computes
 * `routing_clerk_ids` for that).
 */
export function isMyRoutingRequest(r: RequestRecord, me: Me): boolean {
  if (!me || me.role !== 'clerk' || r.status !== 'submitted') return false;
  if (me.department_id && r.department_id !== me.department_id) return false;
  return !r.routing_clerk_ids || r.routing_clerk_ids.length === 0 || r.routing_clerk_ids.includes(me.id);
}

/** Regional Head queue: an employee's request waiting for me to forward or return it. */
export function isMyRegionalRequest(r: RequestRecord, me: Me): boolean {
  return !!me && me.role === 'regional_head' && r.status === 'pending_regional_review' && r.regional_head_id === me.id;
}

/** True when `me` is the owning Department Head for request `r` (not requester unless Head-only type, not a consulted head). */
export function isOwningDepartmentHead(r: RequestRecord, me: Me): boolean {
  if (!me || me.role !== 'head') return false;
  if (
    r.requester_id === me.id &&
    !(r.request_type === 'agreement' || r.request_type === 'statutory_payment')
  ) {
    return false;
  }
  if ((r.consultations || []).some((c) => c.head_id === me.id)) return false;
  if (r.request_type === 'petty_cash' && r.owner_head_id) {
    return r.owner_head_id === me.id;
  }
  return Boolean(
    (r.owner_head_id && r.owner_head_id === me.id) ||
    (me.department_id && r.department_id === me.department_id)
  );
}

/**
 * Department Head can escalate a Route B request (`pending_head_approval`) to Route A (`pending_head_review`)
 * so it moves to the To Review tab and can be forwarded to Admin for approval.
 */
export function canHeadChangeRouteToA(r: RequestRecord, me: Me): boolean {
  if (!isOwningDepartmentHead(r, me)) return false;
  if (r.requester_id === me?.id) return false;
  if (r.request_type === 'agreement' || r.request_type === 'statutory_payment') return false;
  if (r.status !== 'pending_head_approval') return false;
  return true;
}

/**
 * Department Head can switch a Route A request (`pending_head_review`) to Route B (`pending_head_approval`)
 * only when policy allows direct Head approval (not own/head request, not exhibition/audit_report, quote selected if asset,
 * and within the high-value threshold for general/asset requests).
 */
export function canHeadChangeRouteToB(r: RequestRecord, me: Me, threshold: number): boolean {
  if (!isOwningDepartmentHead(r, me)) return false;
  if (r.requester_id === me?.id) return false;
  if (r.status !== 'pending_head_review') return false;
  if (r.request_type === 'exhibition' || r.request_type === 'audit_report') return false;
  if (
    r.requester_role === 'head' &&
    r.request_type !== 'agreement' &&
    r.request_type !== 'statutory_payment'
  ) {
    return false;
  }
  if ((r.request_type === 'asset' || r.request_type === 'asset_below_20k') && !r.selected_quote_id) {
    return false;
  }
  const t = r.request_type ?? 'general';
  if (
    t !== 'discount' &&
    t !== 'stock_transfer' &&
    t !== 'non_cash' &&
    t !== 'agreement' &&
    t !== 'statutory_payment' &&
    Number(r.amount) > threshold
  ) {
    return false;
  }
  return true;
}

/** True when the Department Head can change the approval route of `r` in either direction. */
export function canHeadChangeRoute(r: RequestRecord, me: Me, threshold: number): boolean {
  return canHeadChangeRouteToA(r, me) || canHeadChangeRouteToB(r, me, threshold);
}

/**
 * Approved requests tab visibility:
 * - Admin: sees all approved requests across all departments/heads
 * - Disbursement: sees all approved/paid requests that require disbursement
 * - Requester: always sees their own approved requests
 * - Employee: strictly their own approved requests
 * - Regional Head: only applications they touched (forwarded/managed by them or acted on), approved by head or admin
 * - Clerk: only applications they touched (routed by them or acted on), approved by head or admin
 * - Head: only the respective head's approvals (approved by this head himself, or department/targeted requests
 *   approved by admin, or requests requested by this head, or consultations agreed by this head)
 */
export function canUserViewApprovedRequest(r: RequestRecord, me: Me, allUsers: Profile[] = []): boolean {
  if (!me || !me.role) return false;

  // Request must be approved or paid
  if (r.status !== 'approved' && r.status !== 'paid') return false;

  // 1. Admin sees all approved requests
  if (me.role === 'admin') return true;

  // 2. Disbursement: Payment-Only cashiers only see requests associated with their account
  if (me.role === 'disbursement') {
    if (me.disbursement_type === 'payment_only') {
      return isRequestAssociatedWithPaymentUser(me as Profile, r, allUsers);
    }
    return true;
  }

  // 3. User is the requester: always see their own approved requests
  if (r.requester_id === me.id) return true;

  // 4. Employee: strictly their own requests
  if (me.role === 'employee') {
    return r.requester_id === me.id;
  }

  // 5. Regional Head: only applications they touched (assigned regional head or acted on)
  if (me.role === 'regional_head') {
    if (r.regional_head_id === me.id) return true;
    if ((r.actions || []).some((a) => a.actor_id === me.id)) return true;
    return false;
  }

  // 6. Clerk: only applications they touched (routed by them or acted on)
  if (me.role === 'clerk') {
    if (r.routed_by === me.id) return true;
    if ((r.actions || []).some((a) => a.actor_id === me.id)) return true;
    return false;
  }

  // 7. Department Head:
  // "approved tab only show the respective heads approval only dont show all approved"
  // "approved by admin and thier on approved also showned"
  if (me.role === 'head') {
    // Approved by this head himself
    if (r.decided_by === me.id) return true;
    if ((r.actions || []).some((a) => a.actor_id === me.id && a.action === 'approved')) return true;

    // Respective head's scope (owner_head_id, or department fallback without another head)
    const isRespectiveHead =
      r.owner_head_id === me.id ||
      (!r.owner_head_id && r.department_id === me.department_id);

    if (isRespectiveHead) return true;

    // Consulted on this request
    if ((r.consultations || []).some((c) => c.head_id === me.id)) return true;

    // Acted on this request
    if ((r.actions || []).some((a) => a.actor_id === me.id)) return true;

    return false;
  }

  return false;
}

/**
 * Returned requests tab & notification visibility:
 * "in returned request now all head get notified, only the associated head and clerk know the return"
 *
 * - Admin: sees all returned requests across all departments
 * - Requester: always sees their own returned requests
 * - Employee: strictly their own returned requests
 * - Regional Head: strictly requests for their region (r.regional_head_id === me.id or r.requester_id === me.id)
 * - Associated Clerk: only applications of their department or routed by them
 *   (r.routed_by === me.id || (r.department_id && me.department_id && r.department_id === me.department_id) || acted on by me)
 * - Associated Head: only applications of their department or assigned to them as owner head
 *   (r.owner_head_id === me.id || (r.department_id && me.department_id && r.department_id === me.department_id) || acted on by me || consulted on it)
 */
export function canUserViewReturnedRequest(r: RequestRecord, me: Me): boolean {
  if (!me || !me.role) return false;
  if (r.status !== 'returned') return false;

  // 1. Admin sees all returned requests
  if (me.role === 'admin') return true;

  // 2. Requester always sees their own returned requests
  if (r.requester_id === me.id) return true;

  // 3. Employee: strictly their own requests
  if (me.role === 'employee') {
    return r.requester_id === me.id;
  }

  // 4. Regional Head: only if assigned regional head or requester
  if (me.role === 'regional_head') {
    return r.regional_head_id === me.id || r.requester_id === me.id;
  }

  // 5. Associated Clerk:
  // Must be the clerk who routed the request, or a clerk of the request's department, or acted on it
  if (me.role === 'clerk') {
    if (r.routed_by === me.id) return true;
    if (r.department_id && me.department_id && r.department_id === me.department_id) return true;
    if ((r.actions || []).some((a) => a.actor_id === me.id)) return true;
    return false;
  }

  // 6. Associated Head:
  // Must be the assigned owner head, or head of the request's department, or acted on it
  if (me.role === 'head') {
    if (r.owner_head_id === me.id) return true;
    if (r.department_id && me.department_id && r.department_id === me.department_id) return true;
    if ((r.actions || []).some((a) => a.actor_id === me.id)) return true;
    if ((r.consultations || []).some((c) => c.head_id === me.id)) return true;
    return false;
  }

  return false;
}

/**
 * Bill Missing visibility:
 * "only users that associated with specif request will get their requests only .
 * entry also they get only their specif requests only not every users bill not submmit will get it
 * need to filtered according to the users."
 */
export function canUserViewBillMissingRequest(r: RequestRecord, me: Me): boolean {
  if (!me || !me.role) return false;
  if (!r.is_bill_missing) return false;

  // 1. Admin sees all requests with missing bills
  if (me.role === 'admin') return true;

  // 2. Disbursement entry accounts:
  // Sees requests assigned to them, created by them, or flagged by them
  if (me.role === 'disbursement') {
    if (r.bill_missing_by === me.id) return true;
    if (r.assigned_entry_user_id === me.id) return true;
    if (!r.assigned_entry_user_id) return true; // unassigned available to entry officers
    if ((r.disbursement_entries || []).some((e) => e.created_by === me.id)) return true;
    return false;
  }

  // 3. Requester / Employee: strictly their own requests
  if (r.requester_id === me.id) return true;
  if (me.role === 'employee') {
    return r.requester_id === me.id;
  }

  // 4. Regional Head: their region's requests or covering shops
  if (me.role === 'regional_head') {
    if (r.regional_head_id === me.id) return true;
    if (r.shop_id && me.rh_shops && me.rh_shops.some((s) => s.shop_id === r.shop_id)) return true;
    if ((r.actions || []).some((a) => a.actor_id === me.id)) return true;
    return false;
  }

  // 5. Clerk: of the request's department or routed by them
  if (me.role === 'clerk') {
    if (r.routed_by === me.id) return true;
    if (r.department_id && me.department_id && r.department_id === me.department_id) return true;
    if (r.routing_clerk_ids && r.routing_clerk_ids.includes(me.id)) return true;
    if ((r.actions || []).some((a) => a.actor_id === me.id)) return true;
    return false;
  }

  // 6. Head: of the request's department or owner head
  if (me.role === 'head') {
    if (r.owner_head_id === me.id) return true;
    if (r.department_id && me.department_id && r.department_id === me.department_id) return true;
    if ((r.actions || []).some((a) => a.actor_id === me.id)) return true;
    return false;
  }

  return false;
}

/**
 * Checks whether the current user (Department Head or Admin) is authorized to approve the request,
 * and returns whether approval is allowed along with any blocking reason.
 */
export function canUserApproveRequest(
  r: RequestRecord,
  me: Me
): { canApprove: boolean; blockedReason?: string } {
  if (!me || !r) return { canApprove: false };

  const isHead = me.role === 'head';
  const isAdmin = me.role === 'admin';
  if (!isHead && !isAdmin) return { canApprove: false };

  // Status check
  if (isHead) {
    if (r.status !== 'pending_head_approval') {
      return { canApprove: false, blockedReason: 'Request is not waiting for Head approval' };
    }
    if (r.request_type === 'audit_report') {
      return { canApprove: false, blockedReason: 'Audit Report requests can only be approved by Admin' };
    }
    if (!isOwningDepartmentHead(r, me)) {
      return { canApprove: false, blockedReason: 'Request does not belong to your department' };
    }
  } else if (isAdmin) {
    const isApprovingStale =
      r.status === 'approving' &&
      (!r.approving_started_at || Date.now() - new Date(r.approving_started_at).getTime() > 60000);
    if (r.status !== 'pending_admin_approval' && !isApprovingStale) {
      return { canApprove: false, blockedReason: 'Request is not waiting for Admin approval' };
    }
  }

  // Asset quotations check
  if (
    (r.request_type === 'asset' || r.request_type === 'asset_below_20k') &&
    !r.selected_quote_id
  ) {
    return { canApprove: false, blockedReason: 'Select quotation before approving' };
  }

  // Inter-department consultations check
  const consultations = r.consultations || [];
  const pendingConsults = consultations.filter((c) => c.status === 'pending');
  const disagreedConsults = consultations.filter((c) => c.status === 'disagreed');
  if (pendingConsults.length > 0) {
    return {
      canApprove: false,
      blockedReason: `Awaiting response from ${pendingConsults.map((c) => c.head_name).join(', ')}`,
    };
  }
  if (disagreedConsults.length > 0) {
    return {
      canApprove: false,
      blockedReason: `Consulted head (${disagreedConsults.map((c) => c.head_name).join(', ')}) disagreed`,
    };
  }

  // Mandatory head consultation check (only applies to Head approving their own department staff request)
  if (
    isHead &&
    r.request_type !== 'petty_cash' &&
    r.requester_role !== 'head' &&
    me.mandatory_head_consultation &&
    me.mandatory_consultation_head_id
  ) {
    const designated = consultations.find((c) => c.head_id === me.mandatory_consultation_head_id);
    if (designated?.status !== 'agreed') {
      const name = me.mandatory_consultation_head_name || designated?.head_name || 'designated head';
      return {
        canApprove: false,
        blockedReason: `Mandatory consultation with ${name} must be agreed first`,
      };
    }
  }

  return { canApprove: true };
}

/**
 * True when any cash/bank payment, adjustment settlement, or stock transfer completion
 * has already occurred on `r`. Unpaid disbursement entries (`pending`, `pending_approval`,
 * `approved`, `on_hold`, `rejected`, `cancelled` with `paid_amount = 0`) do NOT count as
 * disbursed yet because `cancel_approved_request` automatically cancels unpaid entries.
 */
export function hasAnyDisbursementHappened(r: RequestRecord): boolean {
  if (!r) return false;
  if (r.status === 'paid') return true;
  if (Number(r.paid_amount || 0) > 0) return true;
  if ((r.payments || []).some((p) => Number(p.amount || 0) > 0)) return true;
  if (
    (r.disbursement_entries || []).some(
      (e) => e.status !== 'cancelled' && (e.status === 'paid' || Number(e.paid_amount || 0) > 0)
    )
  ) {
    return true;
  }
  if (r.request_type === 'stock_transfer' && Boolean(r.transfer_completed_at)) {
    return true;
  }
  return false;
}

/**
 * Who can cancel an approved request (`status === 'approved'`):
 * - Admin: any approved request before full payment (`status !== 'paid'`)
 * - Department Head: owner head, department head, approver (`decided_by`), reviewer (`reviewed_by`),
 *   requester head, or any head who approved/forwarded it in workflow actions
 * - Requester or Assigned Regional Head: allowed strictly when NO disbursement/payment has happened yet
 */
export function canUserCancelApprovedRequest(r: RequestRecord, me: Me): boolean {
  if (!me || !me.role || !r) return false;
  if (r.status !== 'approved') return false;
  if (r.request_type === 'stock_transfer' && Boolean(r.transfer_completed_at)) return false;

  if (me.role === 'admin') return true;

  if (me.role === 'head') {
    if (r.owner_head_id === me.id) return true;
    if (Boolean(me.department_id) && r.department_id === me.department_id) return true;
    if (r.decided_by === me.id) return true;
    if (r.reviewed_by === me.id) return true;
    if (r.requester_id === me.id) return true;
    if (
      (r.actions || []).some(
        (a) => a.actor_id === me.id && (a.action === 'approved' || a.action === 'forwarded')
      )
    ) {
      return true;
    }
  }

  // Before any disbursement happens, the requester or assigned Regional Head may also cancel
  if (!hasAnyDisbursementHappened(r)) {
    if (r.requester_id === me.id) return true;
    if (me.role === 'regional_head' && r.regional_head_id === me.id) return true;
  }

  return false;
}

/**
 * True when the requester (`r.requester_id === me.id`) can cancel/withdraw their unapproved request
 * across any pre-approval or returned status.
 */
export function canRequesterWithdrawPendingRequest(r: RequestRecord, me: Me): boolean {
  if (!me || !r || r.requester_id !== me.id) return false;
  return (
    r.status === 'submitted' ||
    r.status === 'pending_regional_review' ||
    r.status === 'pending_head_review' ||
    r.status === 'pending_head_approval' ||
    r.status === 'pending_admin_approval' ||
    r.status === 'returned'
  );
}



