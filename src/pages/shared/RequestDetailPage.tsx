import React, { useState, useRef, useEffect } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useRequests } from '../../context/RequestContext';
import { StatusBadge, TypeBadge } from '../../components/common/StatusBadge';
import { DocumentViewer } from '../../components/requests/DocumentViewer';
import { SignedDocuments, VoiceNoteItem } from '../../components/requests/SignedDocuments';
import { EditDraftModal } from '../../components/requests/EditDraftModal';
import { EditBankDetailsModal } from '../../components/requests/EditBankDetailsModal';
import { EditExhibitionShopModal } from '../../components/requests/EditExhibitionShopModal';
import { RequestTimeline } from '../../components/requests/RequestTimeline';
import { RequestDetailsPanel } from '../../components/requests/RequestDetailsPanel';
import { getExhibitionPerDayMetrics } from '../../components/requests/TypedRequestFields';
import { QuotationsPanel } from '../../components/requests/AssetQuotations';
import { RouteModal } from '../../components/portals/RouteModal';
import { ApproveModal } from '../../components/portals/ApproveModal';
import { ReturnModal } from '../../components/portals/ReturnModal';
import { RejectModal } from '../../components/portals/RejectModal';
import { ForwardModal } from '../../components/portals/ForwardModal';
import { RegionalForwardModal } from '../../components/portals/RegionalForwardModal';
import { ChangeRouteModal } from '../../components/portals/ChangeRouteModal';
import {
  isMyRoutingRequest,
  canHeadChangeRoute,
  canHeadChangeRouteToA,
  canHeadChangeRouteToB,
  canUserCancelApprovedRequest,
  canRequesterWithdrawPendingRequest,
} from '../../lib/workflow';
import { supabase } from '../../lib/supabase';
import { MarkPaidModal } from '../../components/portals/MarkPaidModal';
import { AddDisbursementEntryModal } from '../../components/portals/AddDisbursementEntryModal';
import { AssignEntryAccountModal } from '../../components/portals/AssignEntryAccountModal';
import { EditDisbursementEntryModal } from '../../components/portals/EditDisbursementEntryModal';
import { ConsultHeadsModal } from '../../components/portals/ConsultHeadsModal';
import { RespondConsultationModal } from '../../components/portals/RespondConsultationModal';
import { DisbursementClarificationModal } from '../../components/portals/DisbursementClarificationModal';
import { RespondClarificationModal } from '../../components/portals/RespondClarificationModal';
import { CancelApprovalModal } from '../../components/portals/CancelApprovalModal';
import { HeadConsultationsSection } from '../../components/requests/HeadConsultationsSection';
import { DisbursementClarificationSection } from '../../components/requests/DisbursementClarificationSection';
import { RequesterProfileCard } from '../../components/requests/RequesterProfileCard';
import { UserAvatar } from '../../components/common/UserAvatar';
import { VoiceRecorder } from '../../components/requests/VoiceRecorder';
import { CompleteTransferModal } from '../../components/portals/CompleteTransferModal';
import { errMsg } from '../../lib/errorUtils';
import {
  formatINR,
  formatINRWhole,
  formatISTDate,
  ROLE_LABELS,
  typeOf,
} from '../../lib/formatters';
import {
  DisbursementEntry,
  entriesTotal,
  entryAvailable,
  entryPayable,
  entryOutstanding,
  entryHasBalanceAwaitingApproval,
  paymentSummary,
  isDisbursementAssociated,
  isNonCashRequestType,
  isSpecialRequestType,
  HeadConsultation,
  RequestFile,
} from '../../types/database';
import { useDirectory } from '../../lib/directory';
import { useEntryLock } from '../../lib/entryLock';
import { isPaymentUserAllowedForEntry, isEntryAssociatedWithPaymentUser } from '../../lib/disbursementRouting';
import { SignedDocPreviewModal } from '../../components/requests/SignedDocPreviewModal';
import { BillMissingBanner } from '../../components/requests/BillMissingBanner';
import { ExhibitionHistoryBanner } from '../../components/requests/ExhibitionHistoryBanner';
import { MarkBillMissingModal } from '../../components/portals/MarkBillMissingModal';
import { downloadStoredFile } from '../../lib/files';
import { sendApprovalWhatsAppNotification } from '../../lib/whatsapp';
import {
  ArrowLeft,
  ArrowLeftRight,
  Send,
  RotateCcw,
  XCircle,
  CornerDownRight,
  CheckCircle2,
  Banknote,
  ShieldAlert,
  Building2,
  FileCheck,
  Copy,
  Check,
  Pencil,
  Trash2,
  Loader2,
  Store,
  Users,
  AlertCircle,
  PlusCircle,
  ThumbsUp,
  ThumbsDown,
  Clock,
  UserCheck,
  HelpCircle,
  Ban,
  AlertTriangle,
  MapPin,
  PackageCheck,
  Truck,
  Eye,
  Lock,
  Paperclip,
  FileWarning,
  PauseCircle,
  MessageSquare,
  Mic,
} from 'lucide-react';

export const RequestDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { user, role } = useAuth();
  const {
    getRequestById,
    isLoading,
    threshold,
    submitRequest,
    withdrawRequest,
    deleteDraft,
    routeRequest,
    headChangeRoute,
    forwardRequest,
    regionalForwardRequest,
    returnRequest,
    rejectRequest,
    approveRequest,
    markAsPaid,
    addDisbursementEntry,
    cancelDisbursementEntry,
    editRejectedDisbursementEntry,
    cancelApprovedRequest,
    selectQuote,
    decideExhibitionWaitlist,
    deleteSpecificRequest,
    markTransferComplete,
    requestHeadConsultations,
    addFiles,
    refreshRequests,
  } = useRequests();

  const [modalState, setModalState] = useState<
    | 'route'
    | 'change_route'
    | 'approve'
    | 'return'
    | 'reject'
    | 'forward'
    | 'regional_forward'
    | 'pay'
    | 'add_disb_entry'
    | 'edit'
    | 'consult'
    | 'consult_respond'
    | 'disb_clarify'
    | 'disb_respond'
    | 'cancel'
    | 'complete_transfer'
    | 'assign_entry_user'
    | 'edit_rejected_entry'
    | null
  >(null);
  const [selectedEntry, setSelectedEntry] = useState<DisbursementEntry | null>(null);
  const [entryToEdit, setEntryToEdit] = useState<DisbursementEntry | null>(null);
  const [consultInitialStatus, setConsultInitialStatus] = useState<'agreed' | 'disagreed' | null>(null);
  const [copiedNo, setCopiedNo] = useState(false);
  const [busy, setBusy] = useState(false);
  const actionLockRef = useRef(false);
  const [banner, setBanner] = useState<{
    ok: boolean;
    text: string;
    actionLabel?: string;
    onAction?: () => void;
  } | null>(
    (location.state as { notice?: string } | null)?.notice
      ? { ok: false, text: (location.state as { notice: string }).notice }
      : null
  );
  const [showBillMissingModal, setShowBillMissingModal] = useState(false);

  const request = id ? getRequestById(id) : undefined;
  const [localConsultations, setLocalConsultations] = useState<HeadConsultation[] | null>(null);

  // Directly fetch consultations for this request to ensure consulted heads can ALWAYS agree/disagree
  useEffect(() => {
    if (!id) return;
    let isCancelled = false;
    supabase
      .from('head_consultations')
      .select('*, head:profiles!head_id(id, full_name, designation, photo_path)')
      .eq('request_id', id)
      .order('created_at', { ascending: true })
      .then(({ data, error }) => {
        if (isCancelled) return;
        if (!error && data) {
          setLocalConsultations(data as HeadConsultation[]);
        } else if (error) {
          supabase
            .from('head_consultations')
            .select('*')
            .eq('request_id', id)
            .order('created_at', { ascending: true })
            .then(({ data: d2 }) => {
              if (!isCancelled && d2) setLocalConsultations(d2 as HeadConsultation[]);
            });
        }
      });
    return () => {
      isCancelled = true;
    };
  }, [id]);
  const isDisbursement = role === 'disbursement';
  const isStockMonitorUser = isDisbursement && user?.disbursement_type === 'stock_transfer_monitor';
  const isEntryOnly = isDisbursement && !isStockMonitorUser && (user?.disbursement_type === 'entry_only' || !user?.disbursement_type);
  const isPaymentOnly = isDisbursement && user?.disbursement_type === 'payment_only';
  const reqTypeEarly = request ? typeOf(request) : 'general';
  const isPaymentNeededEarly = isDisbursementAssociated(reqTypeEarly);

  const dir = useDirectory();
  const entryLock = useEntryLock(
    request?.id,
    isEntryOnly && request?.status === 'approved' && isPaymentNeededEarly
  );
  const [previewSignedDoc, setPreviewSignedDoc] = useState<{ path: string; name: string; approvalNo?: string | null } | null>(null);
  const [isEditBankModalOpen, setIsEditBankModalOpen] = useState<boolean>(false);
  const [isEditExhibitionShopOpen, setIsEditExhibitionShopOpen] = useState<boolean>(false);
  const [sendingWaDoc, setSendingWaDoc] = useState(false);

  const handleDeleteRequestPermanently = async () => {
    if (!request) return;
    const reqNo = request.request_no || 'this draft';
    const conf = confirm(
      `Are you sure you want to PERMANENTLY DELETE ${reqNo}?\n\nThis will completely erase the request from all departments, including disbursement, clerk queues, and reports. This action cannot be undone.`
    );
    if (!conf) return;

    setBusy(true);
    const res = await deleteSpecificRequest(request.id);
    setBusy(false);
    if (res.success) {
      navigate('/admin', {
        state: { notice: `Request ${reqNo} has been permanently deleted.` },
      });
    } else {
      setBanner({ text: res.error || 'Failed to delete request.', ok: false });
    }
  };

  // The department Head may forward / return on the Regional Head's behalf only when that
  // Regional Head has been deactivated (the server enforces the same rule).
  const [regionalHeadInactive, setRegionalHeadInactive] = useState(false);
  const waitingRegionalId =
    role === 'head' && request?.status === 'pending_regional_review' ? request.regional_head_id ?? null : null;
  useEffect(() => {
    if (!waitingRegionalId) {
      setRegionalHeadInactive(false);
      return;
    }
    let alive = true;
    supabase
      .from('profiles')
      .select('is_active')
      .eq('id', waitingRegionalId)
      .maybeSingle()
      .then(({ data }) => {
        if (alive) setRegionalHeadInactive(!data?.is_active);
      });
    return () => {
      alive = false;
    };
  }, [waitingRegionalId]);

  if (!request && isLoading) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-16 flex justify-center text-slate-400">
        <Loader2 className="w-6 h-6 animate-spin" />
      </div>
    );
  }

  if (!request) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-16 text-center">
        <h2 className="text-lg font-bold text-slate-800">Request Not Found</h2>
        <p className="text-xs text-slate-500 mt-1">
          The request does not exist, was deleted, or you do not have access to it.
        </p>
        <button
          type="button"
          onClick={() => navigate('/')}
          className="mt-4 px-4 py-2 bg-indigo-600 text-white rounded-xl text-xs font-semibold"
        >
          Return to Portal
        </button>
      </div>
    );
  }

  const isOwner = user?.id === request.requester_id;

  // Inter-department consultations & strict role isolation:
  const consultations = localConsultations || request.consultations || [];
  const myConsultation = consultations.find((c) => c.head_id === user?.id);

  // A consulted head is ANY head assigned in consultations OR from another department
  const isConsultedHead = role === 'head' && (Boolean(myConsultation) || user?.department_id !== request.department_id);

  // Strict Owning Head:
  // Must be role === 'head', NOT a consulted head, and MUST belong to the request's department or match owner_head_id!
  // For Agreement & Statutory Payment (which do not require Admin approval), the Department Head may approve their own request.
  const canSelfApproveAsHead =
    request.request_type === 'agreement' || request.request_type === 'statutory_payment';
  const isOwningHead =
    role === 'head' &&
    (!isOwner || canSelfApproveAsHead) &&
    !myConsultation &&
    ((Boolean(request.owner_head_id) && user?.id === request.owner_head_id) ||
      (Boolean(user?.department_id) && user?.department_id === request.department_id));

  // Mandatory designated head consultation check:
  // ONLY applies to owning department head approving/forwarding their OWN staff requests.
  // It NEVER applies to:
  // 1) A consulted head agreeing or disagreeing (they need no mandate or permission)
  // 2) Any request initiated by another Department Head (requester_role === 'head' or requester is another head)
  // 3) Petty cash requests
  const designatedConsultation = user?.mandatory_consultation_head_id
    ? consultations.find((c) => c.head_id === user.mandatory_consultation_head_id)
    : null;
  const isCrossHeadRequest = Boolean(
    request.requester_role === 'head' ||
    (request.requester_id && request.requester_id !== user?.id && request.owner_head_id === user?.id)
  );
  const isMandatoryHeadBlocked = Boolean(
    role === 'head' &&
    isOwningHead &&
    !myConsultation &&
    !isConsultedHead &&
    !isCrossHeadRequest &&
    request?.request_type !== 'petty_cash' &&
    request?.requester_role !== 'head' &&
    user?.mandatory_head_consultation &&
    user?.mandatory_consultation_head_id &&
    designatedConsultation?.status !== 'agreed'
  );
  const designatedHeadName =
    user?.mandatory_consultation_head_name ||
    designatedConsultation?.head_name ||
    'designated department head';

  let mandatoryBlockReason = '';
  if (isMandatoryHeadBlocked) {
    if (!designatedConsultation) {
      mandatoryBlockReason = `Approval & Forwarding blocked: Mandatory consultation with ${designatedHeadName} is required before you can approve or forward.`;
    } else if (designatedConsultation.status === 'pending') {
      mandatoryBlockReason = `Approval & Forwarding blocked: Awaiting agreed response from designated Head (${designatedHeadName}).`;
    } else if (designatedConsultation.status === 'disagreed') {
      mandatoryBlockReason = `Approval & Forwarding blocked: Designated Head (${designatedHeadName}) disagreed with this request.`;
    }
  }

  // If any consultation is pending or disagreed, forwarding to Admin and Approval are blocked!
  const pendingConsultations = consultations.filter((c) => c.status === 'pending');
  const disagreedConsultations = consultations.filter((c) => c.status === 'disagreed');
  const hasPendingConsultations = pendingConsultations.length > 0;
  const hasDisagreedConsultations = disagreedConsultations.length > 0;
  const isInterDeptBlocked = hasPendingConsultations || hasDisagreedConsultations;

  let interDeptBlockReason = '';
  if (hasPendingConsultations && hasDisagreedConsultations) {
    interDeptBlockReason = `Approval & Forwarding blocked: Awaiting review response from ${pendingConsultations.map((c) => c.head_name).join(', ')}, and disagreed by ${disagreedConsultations.map((c) => c.head_name).join(', ')}.`;
  } else if (hasPendingConsultations) {
    interDeptBlockReason = `Approval & Forwarding blocked: Awaiting review response from ${pendingConsultations.map((c) => c.head_name).join(', ')}.`;
  } else if (hasDisagreedConsultations) {
    interDeptBlockReason = `Approval & Forwarding blocked: One or more consulted department heads (${disagreedConsultations.map((c) => c.head_name).join(', ')}) disagreed with this request.`;
  }

  const isConsultationBlocked = isInterDeptBlocked || isMandatoryHeadBlocked;
  const consultationBlockReason = isMandatoryHeadBlocked ? mandatoryBlockReason : interDeptBlockReason;

  const isFinalized = ['approved', 'rejected', 'paid', 'withdrawn', 'cancelled'].includes(request.status);
  const canRequestConsultation =
    (isOwningHead || role === 'admin') &&
    request.status !== 'draft' &&
    !isFinalized;

  const rType = typeOf(request);
  const isPaymentNeeded = isDisbursementAssociated(rType);
  const isHead =
    role === 'head' ||
    role === 'regional_head' ||
    (Boolean(request.owner_head_id) && user?.id === request.owner_head_id) ||
    isOwningHead;
  const canHeadAddDocs = Boolean((isHead || role === 'admin') && !isFinalized);
  const canDeleteDocsOnReturned = Boolean(
    (request.status === 'returned' || request.status === 'draft') &&
    (isOwner || role === 'admin' || isHead || role === 'clerk')
  );
  const canManageEntryAccount =
    isPaymentNeeded &&
    (role === 'admin' || role === 'clerk' || isHead) &&
    request.status !== 'draft' &&
    request.status !== 'cancelled' &&
    request.status !== 'rejected' &&
    request.status !== 'withdrawn';
  const canAddDisbursementEntry = isEntryOnly || role === 'admin';
  const canDisbursePayment = isPaymentOnly || role === 'admin';
  const isApprovedTransfer = rType === 'stock_transfer' && request.status === 'approved';
  const canCompleteTransfer = isApprovedTransfer && !request.transfer_completed_at && (role === 'admin' || isStockMonitorUser);

  const isFirstPaymentReleased = Boolean(
    Number(request.paid_amount || 0) > 0 ||
    (request.payments && request.payments.length > 0) ||
    request.status === 'paid' ||
    (request.disbursement_entries || []).some((e) => Number(e.paid_amount || 0) > 0)
  );

  const isAuthorizedForBankDetails = Boolean(
    role === 'admin' ||
    role === 'head' ||
    role === 'clerk' ||
    role === 'regional_head' ||
    isEntryOnly ||
    (isOwner && (request.status === 'draft' || request.status === 'returned'))
  );

  const canEditBankDetails = isPaymentNeeded && !isFirstPaymentReleased && isAuthorizedForBankDetails;
  const signedPacket = (request.signed_files || []).find((s) => s.is_packet) || (request.signed_files || [])[0];

  const isEntryReadyForPayment = (ent: DisbursementEntry) => {
    return ent.status === 'approved' || ent.status === 'pending';
  };

  const entries: DisbursementEntry[] = (request.disbursement_entries || []).filter((e) => {
    if (e.status === 'cancelled') return false;
    if (isPaymentOnly) {
      return isEntryAssociatedWithPaymentUser(user, e, request, dir.users);
    }
    return true;
  });
  // Entries the cashier can pay right now (approved by the Entry Approver)
  const pendingEntries = entries.filter((e) => e.status === 'pending' || e.status === 'approved');
  const totalEntered = entriesTotal(entries);
  const remainingUnentered = entryAvailable(request);
  const nextEntryNo = entries.reduce((m, e) => Math.max(m, e.entry_no || 0), 0) + 1;

  const firstPendingEntry = pendingEntries[0] || null;

  const isHighValue = rType === 'general' && request.amount > threshold;
  const isAsset = rType === 'asset' || rType === 'asset_below_20k';
  // Asset buying: the owning Head (or Admin when it reached Admin directly) selects the best quotation.
  const quoteSelectorRole: 'head' | 'admin' | null = !isAsset ? null
    : isOwningHead && (request.status === 'pending_head_review' || request.status === 'pending_head_approval') ? 'head'
    : role === 'admin' && request.status === 'pending_admin_approval' && !request.selected_quote_id ? 'admin'
    : null;
  const canSelectQuote = !!quoteSelectorRole && !isConsultationBlocked;
  const needsQuote = isAsset && !request.selected_quote_id;
  const approveBlocked = isConsultationBlocked || needsQuote;
  const approveBlockReason = isConsultationBlocked ? consultationBlockReason
    : needsQuote ? 'Select the best quotation first' : undefined;
  const amountLabel =
    rType === 'discount' ? 'Discount Value'
      : rType === 'stock_transfer' ? 'Total MRP Value'
      : rType === 'exhibition' ? 'Total Sponsorship (incl. GST)'
      : rType === 'statutory_payment' ? 'Statutory Payment Amount'
      : rType === 'agreement' ? 'Agreement Type'
      : rType === 'audit_report' ? 'Audit Report Type'
      : rType === 'non_cash' ? 'Payable Amount'
      : isAsset ? (request.selected_quote_id ? 'Selected Quotation Amount' : 'Indicative Amount (Head selects final)')
      : 'Total Requested Amount';
  const voiceNotes = (request.files || []).filter((f) => {
    if (f.kind !== 'voice_note') return false;
    // Regional heads only see requester voice notes or their own voice notes (NOT clerk, admin, head)
    if (role === 'regional_head') {
      return !f.added_by || f.added_by === user?.id;
    }
    // Clerks, heads, and admins can view all voice notes
    if (role === 'admin' || role === 'head' || role === 'clerk') return true;
    // Requester only sees their own audio notes
    return !f.added_by || f.added_by === user?.id || f.added_by === request.requester_id;
  });
  // Disbursement only ever sees the stamped output, never the originals (storage policy agrees).
  const showOriginals = role !== 'disbursement';
  const canEditReturned =
    isOwner ||
    role === 'admin' ||
    (role === 'clerk' && request.department_id === user?.department_id) ||
    ((role === 'head' || role === 'regional_head') &&
      (request.department_id === user?.department_id || request.owner_head_id === user?.id));
  const editable =
    (request.status === 'draft' && isOwner) ||
    (request.status === 'returned' && canEditReturned);
  const canEditExhibitionShop =
    rType === 'exhibition' &&
    request.status !== 'rejected' &&
    request.status !== 'withdrawn' &&
    request.status !== 'cancelled' &&
    (role === 'admin' ||
      role === 'head' ||
      role === 'clerk' ||
      role === 'regional_head' ||
      (isOwner && (request.status === 'draft' || request.status === 'returned')));
  const pay = paymentSummary(request);
  const payments = (request.payments || []).filter((p) => {
    if (!isPaymentOnly) return true;
    if (p.paid_by === user?.id) return true;
    if (p.is_adjustment) return true;
    const mode = (p.payment_mode || '').toLowerCase();
    const isCash = mode === 'cash';
    const isBank = mode === 'bank' || mode === 'neft' || mode === 'rtgs' || mode === 'cheque' || mode === 'upi';
    const dealerType = (user?.payment_dealer_type || 'both').toLowerCase();
    if (dealerType === 'cash' && isBank) return false;
    if (dealerType === 'bank' && isCash) return false;
    return true;
  });
  const clarifications = request.disbursement_clarifications || [];
  const latestClarification = clarifications[0];
  const isPendingDisbursementClarification =
    request.status === 'approved' &&
    latestClarification?.status === 'pending_head';
  // Admin, associated Head, or (when zero disbursement has happened) Requester / Regional Head can cancel an approved request.
  const canCancelApproval = canUserCancelApprovedRequest(request, user);
  const canWithdrawPending = canRequesterWithdrawPendingRequest(request, user);
  const originalDocs = (request.files || []).filter((f) => f.kind === 'document' && !f.clarification_id);
  // Regional Head: forward to clerk or return (never approve / reject).
  const canRegionalAct =
    request.status === 'pending_regional_review' &&
    !isOwner &&
    ((role === 'regional_head' && request.regional_head_id === user?.id) ||
      (role === 'head' && user?.department_id === request.department_id && regionalHeadInactive));
  // Clerk: only the clerk(s) of the request's work category route / return it.
  const canClerkAct = role === 'clerk' && isMyRoutingRequest(request, user);

  const canDecideWaitlist =
    request.is_waitlist &&
    !request.waitlist_approved_at &&
    request.status !== 'rejected' &&
    request.status !== 'withdrawn' &&
    (role === 'admin' || (role === 'head' && user?.can_view_exhibition_waitlist));

  const latestReturnAction = (request.actions || [])
    .filter((a) => a.action === 'returned')
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())[0];

  const copyApprovalNo = (no: string) => {
    navigator.clipboard.writeText(no);
    setCopiedNo(true);
    setTimeout(() => setCopiedNo(false), 2000);
  };

  /** Turns a context result into a thrown error so the open modal can show it. */
  const orThrow = async (p: Promise<{ success: boolean; error?: string }>, okText?: string) => {
    const res = await p;
    if (!res.success) throw new Error(res.error || 'Action failed');
    if (okText) setBanner({ ok: true, text: okText });
  };

  const runInline = async (fn: () => Promise<{ success: boolean; error?: string }>, okText: string) => {
    if (actionLockRef.current) return false;
    actionLockRef.current = true;
    setBusy(true);
    setBanner(null);
    try {
      const res = await fn();
      setBanner(res.success ? { ok: true, text: okText } : { ok: false, text: res.error || 'Action failed' });
      return res.success;
    } finally {
      setBusy(false);
      actionLockRef.current = false;
    }
  };

  const handleWithdrawRequest = async () => {
    if (confirm('Are you sure you want to cancel / withdraw this request?')) {
      await runInline(() => withdrawRequest(request.id), 'Request cancelled / withdrawn.');
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-1 sm:px-4 py-4 sm:py-8 has-action-bar">
      {/* Top Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="w-10 h-10 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-slate-500 hover:text-slate-900 transition-colors shrink-0 shadow-xs"
            aria-label="Go back"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-mono text-xs font-bold px-2.5 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200">
                {request.request_no || 'UNSUBMITTED DRAFT'}
              </span>
              <TypeBadge type={rType} />
              {request.approval_no && (
                <button
                  type="button"
                  onClick={() => copyApprovalNo(request.approval_no!)}
                  className="font-mono text-xs font-bold px-2.5 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-300 flex items-center gap-1 hover:bg-emerald-100 transition-colors"
                  title="Click to copy approval number"
                >
                  <FileCheck className="w-3.5 h-3.5 text-emerald-600" />
                  <span>{request.approval_no}</span>
                  {copiedNo ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3 text-emerald-600" />}
                </button>
              )}
              {request.route && (
                <span
                  className={`text-xs font-bold px-2 py-0.5 rounded-md ${
                    request.route === 'A'
                      ? 'bg-blue-50 text-blue-700 border border-blue-200'
                      : 'bg-purple-50 text-purple-700 border border-purple-200'
                  }`}
                >
                  Route {request.route}
                </span>
              )}
              {request.owner_head_name && (
                <span
                  id="detail-owner-head-badge"
                  className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 shadow-2xs"
                  title="Request Owner Head"
                >
                  <UserCheck className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Head: {request.owner_head_name}</span>
                </span>
              )}
              {request.is_waitlist && (
                <span
                  id="detail-waitlist-badge"
                  className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-md bg-rose-100 text-rose-800 border border-rose-200 shadow-2xs"
                  title="Special Waiting List Exhibition"
                >
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                  <span>Special Waiting List</span>
                </span>
              )}
              {request.region_name && (
                <span
                  id="detail-region-badge"
                  className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-md bg-slate-100 text-slate-800 border border-slate-200 shadow-2xs"
                  title="Region"
                >
                  <MapPin className="w-3.5 h-3.5 text-slate-500" />
                  <span>{request.region_name}</span>
                </span>
              )}
            </div>
            <h1 className="text-lg sm:text-2xl font-extrabold text-slate-900 font-display mt-1">
              {request.title}
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {canHeadChangeRoute(request, user, threshold) && (
            <button
              type="button"
              id="head-top-change-route-btn"
              onClick={() => setModalState('change_route')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-md shadow-indigo-200 transition-all shrink-0 cursor-pointer"
            >
              <ArrowLeftRight className="w-4 h-4" />
              <span>
                Change Route to {request.status === 'pending_head_approval' ? 'A' : 'B'}
              </span>
            </button>
          )}
          {canRequestConsultation && (
            <button
              type="button"
              id="request-other-head-header-btn"
              onClick={() => setModalState('consult')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs shadow-md shadow-purple-200 transition-all shrink-0 cursor-pointer"
            >
              <Users className="w-4 h-4" />
              <span>Request Other Head</span>
            </button>
          )}
          {canCancelApproval && (
            <button
              type="button"
              id="cancel-approval-header-btn"
              onClick={() => setModalState('cancel')}
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs shadow-md shadow-rose-200 transition-all shrink-0 cursor-pointer disabled:opacity-50"
              title="Cancel this approval and void its signed documents"
            >
              <Ban className="w-4 h-4" />
              <span>Cancel Approval</span>
            </button>
          )}
          {!canCancelApproval && canWithdrawPending && (
            <button
              type="button"
              id="withdraw-request-header-btn"
              onClick={handleWithdrawRequest}
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 font-bold text-xs shadow-xs transition-all shrink-0 cursor-pointer disabled:opacity-50"
              title="Cancel and withdraw this unapproved request"
            >
              <XCircle className="w-4 h-4 text-rose-600" />
              <span>Cancel / Withdraw</span>
            </button>
          )}
          {role === 'admin' && (
            <button
              type="button"
              id="admin-delete-request-header-btn"
              onClick={handleDeleteRequestPermanently}
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 font-bold text-xs shadow-xs transition-all shrink-0 cursor-pointer disabled:opacity-50"
              title="Permanently delete this request completely from the database and all dashboards"
            >
              <Trash2 className="w-4 h-4 text-rose-600" />
              <span>Delete Request</span>
            </button>
          )}
          {(isEntryOnly || role === 'admin') && !request.is_bill_missing && (
            <button
              type="button"
              id="entry-mark-bill-missing-btn"
              onClick={() => setShowBillMissingModal(true)}
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-300 text-rose-700 font-bold text-xs shadow-xs transition-all shrink-0 cursor-pointer disabled:opacity-50"
              title="Flag that the original bill is not attached"
            >
              <FileWarning className="w-4 h-4 text-rose-600" />
              <span>Bill Not Attached</span>
            </button>
          )}
          <StatusBadge status={request.status} requestType={rType} size="lg" showDescription />
          {request.status === 'approving' && (role === 'admin' || isOwningHead) && (
            <button
              type="button"
              id="reset-stuck-signing-btn"
              onClick={async () => {
                setBusy(true);
                try {
                  await supabase.rpc('recover_stuck_approval', { p_request_id: request.id });
                  await refreshRequests();
                  setBanner({ ok: true, text: 'Signing status reset. You can now approve again.' });
                } catch (e: any) {
                  setBanner({ ok: false, text: e?.message || 'Could not reset signing status' });
                } finally {
                  setBusy(false);
                }
              }}
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-100 hover:bg-amber-200 border border-amber-300 text-amber-900 font-bold text-xs shadow-xs transition-all cursor-pointer"
              title="Reset signing status if an earlier approval run failed or got interrupted"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset & Retry Approval</span>
            </button>
          )}
        </div>
      </div>

      {request.is_bill_missing && (
        <div className="mb-4">
          <BillMissingBanner request={request} />
        </div>
      )}

      {banner && (
        <div
          role="status"
          className={`mb-4 p-3.5 rounded-xl border text-xs flex items-center justify-between gap-3 flex-wrap ${
            banner.ok ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <span>{banner.text}</span>
          <div className="flex items-center gap-2 ml-auto">
            {banner.actionLabel && banner.onAction && (
              <button
                type="button"
                onClick={banner.onAction}
                className="px-3 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-[11px] transition-colors cursor-pointer"
              >
                {banner.actionLabel}
              </button>
            )}
            <button type="button" onClick={() => setBanner(null)} className="font-bold opacity-60 hover:opacity-100 px-1" aria-label="Dismiss">
              ×
            </button>
          </div>
        </div>
      )}

      {request.is_waitlist && (
        <div
          id="waitlist-banner"
          className="mb-4 p-4 sm:p-5 rounded-2xl bg-linear-to-r from-rose-50/90 via-red-50/60 to-white border-2 border-rose-300 shadow-xs flex items-start gap-3.5 animate-in fade-in"
        >
          <div className="w-10 h-10 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0 shadow-xs">
            <AlertTriangle className="w-5 h-5 text-white" />
          </div>
          <div className="text-xs space-y-2 min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <p className="text-sm font-extrabold text-rose-950 font-display">
                  Special Waiting List Exhibition
                </p>
                <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-rose-200/80 text-rose-900 border border-rose-300">
                  Low Chance of Approval
                </span>
              </div>
              {request.region_name && (
                <span className="text-[11px] font-semibold text-rose-800 bg-rose-100/70 border border-rose-200/80 px-2 py-0.5 rounded-md flex items-center gap-1">
                  <MapPin className="w-3 h-3 text-rose-500" />
                  Region: {request.region_name}
                </span>
              )}
            </div>

            <p className="text-rose-900 leading-relaxed font-medium">
              This exhibition request was submitted outside the standard daily quota (daily regional slots claimed by another Regional Head).
              {request.waitlist_approved_at ? (
                <span className="block mt-1 text-emerald-800 font-bold flex items-center gap-1">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 inline" />
                  Approved by Department Head on {formatISTDate(request.waitlist_approved_at)}.
                </span>
              ) : (
                <span className="block mt-1 text-rose-800 font-semibold">
                  Awaiting review and approval by an authorized Department Head before standard processing.
                </span>
              )}
            </p>

            {canDecideWaitlist && (
              <div className="pt-2 flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    runInline(async () => {
                      return await decideExhibitionWaitlist(request.id, 'approve', 'Special Waiting List Exhibition approved by Head');
                    }, 'Special Waiting List Exhibition approved!')
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs shadow-xs transition-colors cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Approve Special Waitlist</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    runInline(async () => {
                      return await decideExhibitionWaitlist(request.id, 'reject', 'Special Waiting List Exhibition rejected');
                    }, 'Special Waiting List Exhibition rejected.')
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-700 font-semibold text-xs border border-rose-200 transition-colors cursor-pointer"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>Reject Special Waitlist</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {request.status === 'cancelled' && (
        <div
          id="cancelled-banner"
          className="mb-4 p-4 rounded-2xl bg-gradient-to-r from-rose-50 to-white border border-rose-200 shadow-xs flex items-start gap-3"
        >
          <div className="w-9 h-9 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0 shadow-xs">
            <Ban className="w-5 h-5" />
          </div>
          <div className="text-xs space-y-1 min-w-0">
            <p className="text-sm font-extrabold text-rose-950 font-display">Approval cancelled</p>
            <p className="text-rose-800">
              Cancelled by <strong>{request.cancelled_by_name || 'Head'}</strong>
              {request.cancelled_at && <> on {formatISTDate(request.cancelled_at)}</>}. Signed documents for{' '}
              {request.approval_no || 'this approval'} are void.
              {isPaymentNeeded && pay.paid > 0 && (
                <> {formatINR(pay.paid)} was paid before cancellation; the balance {formatINR(pay.balance)} will not be paid.</>
              )}
            </p>
            {request.cancel_reason && (
              <p className="text-slate-700 bg-white/80 border border-rose-100 rounded-lg px-2.5 py-1.5 break-words">
                “{request.cancel_reason}”
              </p>
            )}
          </div>
        </div>
      )}

      {isApprovedTransfer && (
        <div
          id="transfer-status-banner"
          className={`mb-4 p-4 rounded-2xl border shadow-xs flex items-start gap-3 ${
            request.transfer_completed_at
              ? 'bg-gradient-to-r from-emerald-50 to-white border-emerald-200'
              : 'bg-gradient-to-r from-amber-50 to-white border-amber-200'
          }`}
        >
          <div className={`w-9 h-9 rounded-xl text-white flex items-center justify-center shrink-0 shadow-xs ${
            request.transfer_completed_at ? 'bg-emerald-600' : 'bg-amber-500'
          }`}>
            {request.transfer_completed_at ? <PackageCheck className="w-5 h-5" /> : <Truck className="w-5 h-5" />}
          </div>
          <div className="text-xs space-y-1 min-w-0 flex-1">
            {request.transfer_completed_at ? (
              <>
                <p className="text-sm font-extrabold text-emerald-950 font-display">Transfer completed</p>
                <p className="text-emerald-800">
                  Marked complete by <strong>{request.transfer_completed_by_name || 'Stock Transfer Monitor'}</strong> on{' '}
                  {formatISTDate(request.transfer_completed_at)}.
                </p>
                {request.transfer_completed_remarks && (
                  <p className="text-slate-700 bg-white/80 border border-emerald-100 rounded-lg px-2.5 py-1.5 break-words">
                    “{request.transfer_completed_remarks}”
                  </p>
                )}
              </>
            ) : (
              <>
                <p className="text-sm font-extrabold text-amber-950 font-display">Awaiting transfer</p>
                <p className="text-amber-800">
                  Approved — the stock has not yet been confirmed as received at{' '}
                  <strong>{request.details?.to_shop_name || 'the destination shop'}</strong>.
                </p>
              </>
            )}
          </div>
          {canCompleteTransfer && (
            <button
              type="button"
              id="mark-transfer-complete-banner-btn"
              onClick={() => setModalState('complete_transfer')}
              className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-md shadow-emerald-200 shrink-0 transition-all active:scale-95"
            >
              <PackageCheck className="w-4 h-4" /> Mark Complete
            </button>
          )}
        </div>
      )}

      {request.status === 'returned' && (
        <div
          id="returned-banner"
          className="mb-4 p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-amber-50/90 via-amber-50/60 to-white border-2 border-amber-300 shadow-sm flex items-start gap-3.5 animate-in fade-in"
        >
          <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-xs">
            <RotateCcw className="w-5 h-5" />
          </div>
          <div className="text-xs space-y-2 min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <p className="text-sm font-extrabold text-amber-950 font-display">
                Returned for Correction
              </p>
              {latestReturnAction?.created_at && (
                <span className="text-[11px] font-semibold text-amber-800 bg-amber-100/70 border border-amber-200/80 px-2 py-0.5 rounded-md">
                  {formatISTDate(latestReturnAction.created_at)}
                </span>
              )}
            </div>

            <p className="text-amber-900 leading-relaxed font-medium">
              Returned by{' '}
              <strong>{latestReturnAction?.actor_name || 'Reviewer'}</strong>
              {latestReturnAction?.actor_role ? ` (${ROLE_LABELS[latestReturnAction.actor_role] || latestReturnAction.actor_role})` : ''}.
              {canEditReturned
                ? ' Please review the return remarks below, click Edit to update details or attachments, then click Resubmit.'
                : ` Waiting for ${request.requester_name} to make corrections and resubmit.`}
            </p>

            {latestReturnAction?.remarks && (
              <div className="text-slate-800 bg-white border border-amber-200 rounded-xl p-3.5 font-medium text-xs break-words shadow-2xs leading-relaxed">
                <span className="font-bold text-amber-900 block mb-1">Reason / Instructions for correction:</span>
                “{latestReturnAction.remarks}”
              </div>
            )}

            {canEditReturned && (
              <div className="pt-1 flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  id="returned-edit-btn"
                  onClick={() => setModalState('edit')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold text-xs shadow-xs transition-colors cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Edit Request</span>
                </button>
                <button
                  type="button"
                  id="returned-resubmit-btn"
                  disabled={busy}
                  onClick={() => {
                    if ((role === 'head' || role === 'clerk') && isPaymentNeeded && !request.assigned_entry_user_id) {
                      setModalState('assign_entry_user');
                      return;
                    }
                    runInline(async () => {
                      const res = await submitRequest(request.id, request.assigned_entry_user_id);
                      return res;
                    }, 'Request resubmitted.');
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs shadow-xs transition-colors disabled:opacity-50"
                >
                  {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  <span>Resubmit</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {rType === 'exhibition' && <ExhibitionHistoryBanner request={request} />}

      {/* Main 2-Column Responsive Layout (Stacked on mobile, 2-column on desktop) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column (Details, Documents, Voice Note) - 7 cols on lg */}
        <div className="lg:col-span-7 space-y-6">
          {/* Key Amount & Summary Card */}
          <div className="bg-white rounded-2xl border border-slate-200/90 p-5 sm:p-6 shadow-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4 mb-4">
              <div>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  {amountLabel}
                </span>
                <div className="text-2xl sm:text-3xl font-extrabold text-slate-900 font-display mt-0.5">
                  {isNonCashRequestType(rType) ? 'Non-Cash (No Payment)' : formatINR(request.amount)}
                </div>
                {rType === 'non_cash' && (
                  <div className="text-xs text-slate-500 font-medium mt-1.5 flex items-center gap-2 flex-wrap">
                    <span className="text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                      Operational Approval · No Cash Involved
                    </span>
                    {Number(request.details?.associated_value || 0) > 0 && (
                      <span className="text-slate-700 font-bold bg-slate-100 px-2 py-0.5 rounded-md border border-slate-200">
                        Associated Value: {formatINR(Number(request.details?.associated_value))} (Not paid directly)
                      </span>
                    )}
                  </div>
                )}
                {rType === 'agreement' && (
                  <div className="text-xs text-slate-500 font-medium mt-1.5 flex items-center gap-2 flex-wrap">
                    <span className="text-violet-800 bg-violet-50 px-2 py-0.5 rounded-md border border-violet-200">
                      Agreement Review · Head Approval Only · No Disbursement Needed
                    </span>
                  </div>
                )}
                {rType === 'audit_report' && (
                  <div className="text-xs text-slate-500 font-medium mt-1.5 flex items-center gap-2 flex-wrap">
                    <span className="text-amber-900 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200">
                      Audit Report · Admin Approval Only · No Disbursement Needed
                    </span>
                  </div>
                )}
                {rType === 'exhibition' && (() => {
                  const exh = getExhibitionPerDayMetrics(request);
                  if (exh.perDayAmount <= 0) return null;
                  return (
                    <div className="text-xs font-medium mt-1.5 flex items-center gap-2 flex-wrap">
                      <span className="text-emerald-900 bg-emerald-50 px-2.5 py-0.5 rounded-md border border-emerald-200 font-mono font-bold">
                        Per Day: {formatINR(exh.totalAmount)} ÷ {exh.totalDays}{' '}
                        {exh.totalDays === 1 ? 'day' : 'days'} = {formatINR(exh.perDayAmount)} / day
                      </span>
                    </div>
                  );
                })()}
              </div>
              {isHighValue && (
                <div className="text-right">
                  <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200">
                    <ShieldAlert className="w-3.5 h-3.5 text-amber-600" />
                    <span>High Value (&gt; {formatINRWhole(threshold)})</span>
                  </span>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs">
              <div className="flex items-center gap-2.5">
                <UserAvatar
                  photoPath={request.requester?.photo_path ?? request.requester_photo_path ?? null}
                  name={request.requester_name}
                  size="sm"
                  previewable
                  className="shadow-xs shrink-0"
                />
                <div className="min-w-0">
                  <span className="text-slate-400 font-medium block">Requester</span>
                  <span className="font-bold text-slate-800 mt-0.5 block truncate">
                    {request.requester_name}
                  </span>
                  <span className="text-[11px] text-slate-500 capitalize truncate block">
                    {ROLE_LABELS[request.requester_role] || request.requester_role}
                  </span>
                </div>
              </div>
              <div>
                <span className="text-slate-400 font-medium block">Department</span>
                <span className="font-bold text-slate-800 mt-0.5 block flex items-center gap-1">
                  <Building2 className="w-3.5 h-3.5 text-slate-400" />
                  {request.department?.name || 'Department'}
                </span>
                <span className="text-[11px] text-slate-500">
                  Code: {request.department?.code || '—'}
                </span>
              </div>
              <div className="flex items-center gap-2.5">
                <UserAvatar
                  photoPath={request.owner_head?.photo_path ?? null}
                  name={request.owner_head_name || 'Department Head'}
                  size="sm"
                  previewable
                  className="shadow-xs shrink-0 ring-1 ring-indigo-200"
                />
                <div className="min-w-0">
                  <span className="text-slate-400 font-medium block">Request Owner Head</span>
                  <span className="font-bold text-indigo-900 mt-0.5 block truncate">
                    {request.owner_head_name || 'Unassigned'}
                  </span>
                  <span className="text-[11px] text-slate-500 truncate block">
                    {request.department?.code ? `${request.department.code} Head` : 'Department Head'}
                  </span>
                </div>
              </div>
              {request.shop_name && (
                <div className="col-span-2 flex items-center justify-between gap-2">
                  <div>
                    <span className="text-slate-400 font-medium block">Shop</span>
                    <span className="font-bold text-slate-800 mt-0.5 flex items-center gap-1.5">
                      <Store className="w-3.5 h-3.5 text-slate-400" />
                      <span
                        className={
                          rType === 'exhibition' && request.shop_name === 'Not Assigned'
                            ? 'px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 border border-amber-200 text-xs'
                            : ''
                        }
                      >
                        {request.shop_name}
                      </span>
                    </span>
                  </div>
                  {canEditExhibitionShop && (
                    <button
                      type="button"
                      id="summary-edit-exhibition-shop-btn"
                      onClick={() => setIsEditExhibitionShopOpen(true)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold transition-colors shrink-0 cursor-pointer ${
                        request.shop_name === 'Not Assigned'
                          ? 'bg-amber-600 hover:bg-amber-700 text-white shadow-2xs'
                          : 'bg-slate-100 hover:bg-indigo-50 text-indigo-700 border border-slate-200'
                      }`}
                    >
                      <Pencil className="w-3 h-3" />
                      <span>{request.shop_name === 'Not Assigned' ? 'Assign Shop' : 'Change'}</span>
                    </button>
                  )}
                </div>
              )}
              {request.regional_head_name && (
                <div>
                  <span className="text-slate-400 font-medium block">Regional Head</span>
                  <span className="font-bold text-cyan-900 mt-0.5 flex items-center gap-1">
                    <UserCheck className="w-3.5 h-3.5 text-cyan-600" />
                    {request.regional_head_name}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {request.regional_forwarded_at
                      ? `Forwarded ${formatISTDate(request.regional_forwarded_at, false)}`
                      : request.status === 'pending_regional_review'
                        ? 'Waiting to forward'
                        : 'Did not forward'}
                  </span>
                </div>
              )}
              {request.category_name && (
                <div>
                  <span className="text-slate-400 font-medium block">Work Category</span>
                  <span className="font-bold text-indigo-800 mt-0.5 block">{request.category_name}</span>
                </div>
              )}
              <div>
                <span className="text-slate-400 font-medium block">Submitted Date</span>
                <span className="font-semibold text-slate-700 mt-0.5 block">
                  {formatISTDate(request.submitted_at || request.created_at)}
                </span>
              </div>
              <div>
                <span className="text-slate-400 font-medium block">Last Updated</span>
                <span className="font-semibold text-slate-700 mt-0.5 block">
                  {formatISTDate(request.updated_at)}
                </span>
              </div>
            </div>

            {request.notes && (
              <div className="mt-4 pt-4 border-t border-slate-100">
                <span className="text-xs font-bold text-slate-700 block mb-1">
                  Purpose / Notes
                </span>
                <p className="text-xs text-slate-600 leading-relaxed bg-slate-50 p-3 rounded-xl border border-slate-200/60">
                  {request.notes}
                </p>
              </div>
            )}
          </div>

          <RequestDetailsPanel
            request={request}
            onEditExhibitionShop={
              canEditExhibitionShop ? () => setIsEditExhibitionShopOpen(true) : undefined
            }
            onEditEntryAccount={
              canManageEntryAccount && entries.length === 0
                ? () => setModalState('assign_entry_user')
                : undefined
            }
          />

          {/* Disbursement & Bank Details Card (for all disbursement-associated requests) */}
          {isPaymentNeeded && (
            <div className="bg-white rounded-2xl border border-indigo-100 p-5 sm:p-6 shadow-xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-200/60 flex items-center justify-center shrink-0">
                    {request.disbursement_mode === 'bank' ? (
                      <Building2 className="w-5 h-5 text-indigo-600" />
                    ) : request.disbursement_mode === 'cash' ? (
                      <Banknote className="w-5 h-5 text-emerald-600" />
                    ) : (
                      <HelpCircle className="w-5 h-5 text-amber-600" />
                    )}
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 font-display flex items-center gap-2">
                      <span>Disbursement Details</span>
                      <span
                        className={`text-[10px] font-extrabold uppercase px-2.5 py-0.5 rounded-full border ${
                          request.disbursement_mode === 'bank'
                            ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                            : request.disbursement_mode === 'cash'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                      >
                        {request.disbursement_mode === 'bank'
                          ? 'Bank Transfer'
                          : request.disbursement_mode === 'cash'
                          ? 'Cash Payout'
                          : 'Not Decided Yet'}
                      </span>
                    </h3>
                    <p className="text-xs text-slate-500">
                      {request.disbursement_mode === 'bank'
                        ? 'Electronic bank transfer to verified account'
                        : request.disbursement_mode === 'cash'
                        ? 'Cash disbursement against payment voucher'
                        : 'Disbursement method has not been selected yet'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 self-start sm:self-auto">
                  {canEditBankDetails && (
                    <button
                      type="button"
                      onClick={() => setIsEditBankModalOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-xl transition-colors cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>
                        {!request.disbursement_mode
                          ? 'Decide / Assign Mode'
                          : request.disbursement_mode === 'bank' && !request.bank_account_no
                          ? 'Add / Verify Bank Details'
                          : 'Edit Disbursement Details'}
                      </span>
                    </button>
                  )}
                  {isFirstPaymentReleased && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 bg-slate-100 border border-slate-200 px-2.5 py-1 rounded-lg">
                      <Lock className="w-3 h-3 text-slate-400" />
                      <span>Locked (Payment Released)</span>
                    </span>
                  )}
                </div>
              </div>

              {request.disbursement_mode === 'bank' ? (
                <div className="space-y-3">
                  {request.enter_bank_details_later && !request.bank_account_no ? (
                    <div className="p-4 rounded-xl bg-amber-50/90 border border-amber-200 text-amber-900 space-y-2">
                      <div className="flex items-start gap-2.5">
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                        <div>
                          <p className="text-xs font-bold">
                            Notification: Only requests with bank account details entered will be automatically transferred.
                          </p>
                          <p className="text-[11px] text-amber-800 mt-1 leading-relaxed">
                            Bank details were marked to be entered later. An authorized regional head, clerk, head, admin, or entry officer can enter and verify the account number & IFSC code at any time before releasing the first payment.
                          </p>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                          <span className="text-[10px] uppercase font-bold text-slate-400 block">Account Holder</span>
                          <span className="font-bold text-slate-900 text-sm mt-0.5 block break-words">
                            {request.bank_account_holder_name || '—'}
                          </span>
                          {request.bank_verified && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded mt-1.5 border border-emerald-200">
                              <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                              <span>Verified (Penny-Less)</span>
                            </span>
                          )}
                        </div>

                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                          <span className="text-[10px] uppercase font-bold text-slate-400 block">Bank Name</span>
                          <span className="font-bold text-slate-800 text-xs mt-0.5 block break-words">
                            {request.bank_name || '—'}
                          </span>
                          {request.bank_branch && (
                            <span className="text-[11px] text-slate-500 block mt-0.5 truncate">
                              Branch: {request.bank_branch}
                            </span>
                          )}
                        </div>

                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                          <span className="text-[10px] uppercase font-bold text-slate-400 block">Account Number</span>
                          <span className="font-mono font-bold text-slate-900 text-xs mt-0.5 block select-all">
                            {request.bank_account_no || '—'}
                          </span>
                        </div>

                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                          <span className="text-[10px] uppercase font-bold text-slate-400 block">IFSC Code</span>
                          <span className="font-mono font-bold text-slate-900 text-xs mt-0.5 block select-all">
                            {request.bank_ifsc || '—'}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 p-2.5 rounded-xl bg-indigo-50/60 border border-indigo-100 text-indigo-900 text-xs">
                        <AlertTriangle className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                        <span>Notification: Only requests with bank account details entered will be automatically transferred.</span>
                      </div>
                    </>
                  )}
                </div>
              ) : request.disbursement_mode === 'cash' ? (
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Banknote className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>Designated for cash payout at disbursement desk.</span>
                  </div>
                  {canEditBankDetails && (
                    <span className="text-[11px] text-indigo-600 font-medium">
                      (Can be changed to Bank Transfer anytime before payment)
                    </span>
                  )}
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-amber-50/70 border border-amber-200 text-xs text-amber-900 flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <HelpCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold">Disbursement Mode: Not Decided Yet</p>
                      <p className="text-[11px] text-amber-800 mt-0.5 leading-relaxed">
                        Payout method has not been selected yet. Authorized staff (Regional Head, Clerk, Head, Admin, or Entry Officer) can assign Cash or Bank Transfer anytime before releasing the payment.
                      </p>
                    </div>
                  </div>
                  {canEditBankDetails && (
                    <button
                      type="button"
                      onClick={() => setIsEditBankModalOpen(true)}
                      className="px-3 py-1.5 text-xs font-bold text-amber-900 bg-white hover:bg-amber-100/60 border border-amber-300 rounded-lg shrink-0 transition-colors cursor-pointer"
                    >
                      Assign Mode
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {isAsset && showOriginals && (
            <QuotationsPanel
              request={request}
              canSelect={canSelectQuote}
              selectorRole={quoteSelectorRole}
              threshold={threshold}
              onSelect={async (fileId, remarks) => {
                const res = await selectQuote(request.id, fileId, remarks);
                if (res.success) {
                  setBanner({
                    ok: true,
                    text: res.status === 'pending_admin_approval' && quoteSelectorRole === 'head'
                      ? 'Quotation selected. Above the limit, so it has been sent to Admin for approval.'
                      : 'Quotation selected. You can now approve & sign.',
                  });
                }
                return res;
              }}
            />
          )}

          {/* Inter-Department Head Consultations Section */}
          {consultations && consultations.length > 0 ? (
            <HeadConsultationsSection
              consultations={consultations}
              requestId={request.id}
              canRequestMore={canRequestConsultation}
              requestStatus={request.status}
              onRequestMore={() => setModalState('consult')}
              ownerHeadName={request.owner_head_name ?? undefined}
            />
          ) : (
            canRequestConsultation && (
              <div className="bg-white rounded-2xl border border-purple-200/90 p-4 sm:p-5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-purple-50 text-purple-600 border border-purple-200 flex items-center justify-center shrink-0">
                    <Users className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-slate-900 font-display">
                      Need Other Department Head's Approval / Review?
                    </h4>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Send a request to other department heads to review this document and indicate Agree or Disagree.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  id="request-other-head-card-btn"
                  onClick={() => setModalState('consult')}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs shadow-md shadow-purple-200 transition-all self-start sm:self-auto shrink-0 cursor-pointer"
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>Request Other Head</span>
                </button>
              </div>
            )
          )}

          {/* Voice Notes (if present) */}
          {showOriginals && voiceNotes.map((vn) => <VoiceNoteItem key={vn.id} file={vn} />)}

          {/* Quick Voice Note Recorder for Drafted / Returned Request */}
          {editable && showOriginals && (
            <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 shadow-xs space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <Mic className="w-4 h-4 text-indigo-600" />
                  <span>Spoken Explanation <span className="text-slate-400 font-normal text-xs">(optional voice note for draft)</span></span>
                </span>
                {voiceNotes.length > 0 && (
                  <span className="text-[11px] text-slate-500 font-medium">
                    {voiceNotes.length} voice note(s) attached
                  </span>
                )}
              </div>
              <VoiceRecorder
                onRecordingComplete={async (recorded) => {
                  const rawType = (recorded.blob.type || '').split(';')[0];
                  const mime = rawType.startsWith('audio/') ? rawType : 'audio/webm';
                  const vf: RequestFile = {
                    id: `voice-${Date.now()}`,
                    request_id: request.id,
                    kind: 'voice_note',
                    storage_path: `mock/${request.id}/${recorded.name}`,
                    original_name: recorded.name,
                    mime_type: mime,
                    size_bytes: recorded.blob.size,
                    page_count: null,
                    duration_sec: recorded.duration,
                    sha256: null,
                    created_at: new Date().toISOString(),
                    public_url: URL.createObjectURL(recorded.blob),
                    blob: recorded.blob,
                  };
                  setBusy(true);
                  const res = await addFiles(request.id, [vf]);
                  setBusy(false);
                  if (res.success) {
                    setBanner({ ok: true, text: 'Voice note attached to draft successfully.' });
                  } else {
                    setBanner({ ok: false, text: res.error || 'Failed to attach voice note' });
                  }
                }}
              />
            </div>
          )}

          {/* Document Viewer (PDF, Photos, or Office Documents) */}
          {showOriginals && (originalDocs.length > 0 || canHeadAddDocs) && (
            <DocumentViewer
              key={originalDocs.map((f) => f.id).join(',')}
              files={originalDocs}
              requestId={request.id}
              canAddDocs={canHeadAddDocs}
              canDeleteDocs={canDeleteDocsOnReturned}
              allowExtendedDocs={isSpecialRequestType(rType)}
              request={request}
              canApprove={(isOwningHead && request.status === 'pending_head_approval') || (role === 'admin' && request.status === 'pending_admin_approval')}
              approveDisabledReason={approveBlocked ? approveBlockReason : undefined}
              onApprove={() => setModalState('approve')}
            />
          )}

          {editable && rType === 'general' && !(request.files || []).some((f) => f.kind === 'document') && (
            <div className="p-4 rounded-2xl border border-dashed border-amber-300 bg-amber-50 text-xs text-amber-900">
              No document attached yet. Use <strong>Edit</strong> to attach at least one invoice or bill before submitting.
            </div>
          )}

          {/* Disbursement Clarification Section */}
          <DisbursementClarificationSection request={request} isOwningHead={isOwningHead || role === 'admin'} />

          {/* Signed Approval Packet Card (when approved or paid) */}
          {(request.status === 'approved' || request.status === 'paid' || request.status === 'cancelled') && (
            <div className={request.status === 'cancelled' ? 'relative opacity-60 grayscale pointer-events-auto' : undefined}>
              {request.status === 'cancelled' && (
                <span className="absolute top-3 right-3 z-10 text-[10px] font-extrabold uppercase tracking-widest px-2 py-0.5 rounded-md bg-rose-600 text-white rotate-3 shadow">
                  Void
                </span>
              )}
              <SignedDocuments
                request={request}
                isPaymentNeeded={isPaymentNeeded}
                canManageEntry={canManageEntryAccount}
                entriesCount={entries.length}
                onAssignEntry={() => setModalState('assign_entry_user')}
              />
            </div>
          )}

          {/* Disbursement Entry Officer Assignment Card (Available on all payment-needed requests before any entry is entered) */}
          {isPaymentNeeded && (request.status !== 'draft' || role === 'head') && request.status !== 'cancelled' && (
            <div className="bg-white rounded-2xl border border-indigo-200 p-4 sm:p-5 shadow-xs text-xs space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-100 flex items-center justify-center shrink-0">
                    <UserCheck className="w-4 h-4 text-indigo-600" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-[10px] text-slate-500 uppercase font-bold tracking-wider">
                        Disbursement Entry Account {request.status === 'approved' ? '(Post-Approval Assignment)' : '(Pre-assignment)'}
                      </p>
                      {entries.length > 0 && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                          Locked · {entries.length} {entries.length === 1 ? 'entry' : 'entries'} created
                        </span>
                      )}
                    </div>
                    <p className="text-xs font-bold text-slate-900 truncate mt-0.5">
                      {request.assigned_entry_user_name ? (
                        <span className="text-indigo-950 font-extrabold">{request.assigned_entry_user_name}</span>
                      ) : (
                        <span className="text-amber-700 font-semibold italic">Not assigned yet (selected by Head or Clerk)</span>
                      )}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
                  {entries.length === 0 ? (
                    canManageEntryAccount && (
                      <button
                        type="button"
                        id="assign-entry-user-card-btn"
                        onClick={() => setModalState('assign_entry_user')}
                        className="px-3.5 py-1.5 text-xs font-bold rounded-lg border border-indigo-300 bg-indigo-600 hover:bg-indigo-700 text-white transition-colors cursor-pointer shadow-2xs"
                      >
                        {request.assigned_entry_user_id ? 'Change Entry Officer' : 'Assign Entry Officer'}
                      </button>
                    )
                  ) : (
                    <span className="text-[10px] font-bold px-2.5 py-1 rounded-md bg-slate-100 text-slate-600 border border-slate-200">
                      Entry Entered (Locked)
                    </span>
                  )}
                </div>
              </div>
            </div>
          )}

          {isPaymentNeeded && (request.status === 'approved' || request.status === 'paid' || (request.status === 'cancelled' && (pay.paid > 0 || entries.length > 0))) && (
            <div className="bg-white rounded-2xl border border-teal-200 p-4 sm:p-5 shadow-xs text-xs space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-teal-800 text-sm">
                  <Banknote className="w-4 h-4" /> Payments &amp; Disbursement Entries
                </div>
                <span
                  className={`text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full border ${
                    pay.paid === 0
                      ? 'bg-amber-50 text-amber-700 border-amber-200'
                      : pay.balance > 0
                      ? 'bg-sky-50 text-sky-700 border-sky-200'
                      : 'bg-teal-50 text-teal-700 border-teal-200'
                  }`}
                >
                  {pay.paid === 0 ? 'Awaiting Payment' : pay.balance > 0 ? 'Partially paid' : 'Paid in full'}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5 text-center min-w-0">
                  <p className="text-[10px] text-slate-500 uppercase">Approved</p>
                  <p className="font-bold text-slate-800 truncate">{formatINR(request.amount)}</p>
                </div>
                <div className="rounded-xl bg-teal-50 border border-teal-200 p-2.5 text-center min-w-0">
                  <p className="text-[10px] text-teal-600 uppercase">Paid</p>
                  <p className="font-bold text-teal-800 truncate">{formatINR(pay.paid)}</p>
                </div>
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-2.5 text-center min-w-0">
                  <p className="text-[10px] text-amber-600 uppercase">Balance</p>
                  <p className="font-bold text-amber-800 truncate">{formatINR(pay.balance)}</p>
                </div>
              </div>

              {/* Assigned Entry Account Status & Re-assign */}
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-100 flex items-center justify-center shrink-0">
                    <UserCheck className="w-4 h-4 text-indigo-600" />
                  </div>
                  <div>
                    <p className="text-[10px] text-slate-500 uppercase font-bold tracking-wider">
                      Assigned Disbursement Entry Account
                    </p>
                    <p className="text-xs font-bold text-slate-900 truncate">
                      {request.assigned_entry_user_name ? (
                        <span className="text-indigo-950 font-extrabold">{request.assigned_entry_user_name}</span>
                      ) : (
                        <span className="text-amber-700 font-semibold italic">Not assigned yet</span>
                      )}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
                  {entries.length === 0 ? (
                    canManageEntryAccount && (
                      <button
                        type="button"
                        onClick={() => setModalState('assign_entry_user')}
                        className="px-2.5 py-1 text-xs font-bold rounded-lg border border-indigo-300 bg-white text-indigo-700 hover:bg-indigo-50 shadow-2xs transition-colors cursor-pointer"
                      >
                        {request.assigned_entry_user_id ? 'Change Entry Officer' : 'Assign Entry Officer'}
                      </button>
                    )
                  ) : (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-200 text-slate-700 border border-slate-300">
                      Locked ({entries.length} {entries.length === 1 ? 'entry' : 'entries'} created)
                    </span>
                  )}
                </div>
              </div>

              {/* Disbursement Entries List if applicable */}
              {(request.status === 'approved' || request.status === 'paid' || entries.length > 0) && (
                <div className="space-y-3 pt-3 border-t border-slate-100">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <FileCheck className="w-4 h-4 text-sky-600" />
                      <span className="font-bold text-slate-800 text-xs">
                        Disbursement Entries ({entries.length})
                      </span>
                      {entries.length > 0 && (
                        <span className="text-[11px] text-slate-500 font-mono">
                          · {formatINR(totalEntered)} entered of {formatINR(request.amount)}
                        </span>
                      )}
                      {isEntryOnly && entryLock.isLockedByMe && (
                        <span className="text-[10px] text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full font-bold flex items-center gap-1">
                          <Lock className="w-3 h-3 text-emerald-600" />
                          <span>Session Active (This Computer)</span>
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      {signedPacket && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewSignedDoc({
                                path: signedPacket.storage_path,
                                name: signedPacket.file_name || `${request.approval_no}_packet.pdf`,
                                approvalNo: request.approval_no,
                              })
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-xs font-bold transition-colors cursor-pointer shadow-2xs"
                          >
                            <Eye className="w-3.5 h-3.5 text-emerald-700" />
                            <span>Preview Approved Doc</span>
                          </button>

                          <button
                            type="button"
                            disabled={sendingWaDoc}
                            onClick={async () => {
                              if (!signedPacket.storage_path) return;
                              setSendingWaDoc(true);
                              try {
                                const [dlRes, signedRes] = await Promise.all([
                                  supabase.storage
                                    .from('signed-documents')
                                    .download(signedPacket.storage_path),
                                  supabase.storage
                                    .from('signed-documents')
                                    .createSignedUrl(signedPacket.storage_path, 60 * 60 * 24 * 7),
                                ]);

                                const stampedBlob = !dlRes.error ? dlRes.data : null;
                                const url = signedRes.data?.signedUrl || '';
                                if (!stampedBlob && !url) {
                                  throw new Error('Could not load stamped approval document');
                                }

                                const res = await sendApprovalWhatsAppNotification(
                                  request,
                                  url,
                                  undefined,
                                  undefined,
                                  undefined,
                                  stampedBlob
                                );
                                if (res.success) {
                                  setBanner({ ok: true, text: `✅ Approved document and message sent to WhatsApp!` });
                                } else {
                                  const errDetail = res.results.map((r) => r.error).filter(Boolean).join(', ');
                                  setBanner({ ok: false, text: `WhatsApp delivery failed: ${errDetail || 'No WhatsApp number found for staff.'}` });
                                }
                              } catch (e: unknown) {
                                setBanner({ ok: false, text: `WhatsApp delivery error: ${errMsg(e)}` });
                              } finally {
                                setSendingWaDoc(false);
                              }
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-400 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors cursor-pointer shadow-2xs disabled:opacity-50"
                            title="Send official approved document packet to WhatsApp"
                          >
                            {sendingWaDoc ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <MessageSquare className="w-3.5 h-3.5" />}
                            <span>Send to WhatsApp</span>
                          </button>
                        </>
                      )}

                      {canAddDisbursementEntry && request.status === 'approved' && remainingUnentered > 0 && !isPendingDisbursementClarification && (
                        <button
                          type="button"
                          disabled={entryLock.isLockedByOther}
                          onClick={() => setModalState('add_disb_entry')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-sky-300 bg-sky-50 text-sky-800 text-xs font-bold hover:bg-sky-100 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer shadow-2xs"
                          title={entryLock.isLockedByOther ? 'Currently open on another computer' : undefined}
                        >
                          <PlusCircle className="w-3.5 h-3.5 text-sky-600" />
                          <span>+ Add Entry #{nextEntryNo}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Concurrent session lock banner if locked by another computer */}
                  {entryLock.isLockedByOther && (
                    <div className="p-3.5 rounded-xl bg-amber-50 border-2 border-amber-300 text-amber-950 space-y-1.5">
                      <div className="flex items-center gap-2 font-bold text-xs text-amber-900">
                        <Lock className="w-4 h-4 text-amber-600" />
                        <span>This request is currently open on another computer</span>
                      </div>
                      <p className="text-[11px] text-amber-900/90 leading-relaxed">
                        Another session ({entryLock.lockedByName || 'Staff Member'} on {entryLock.clientLabel || 'another computer'}) is currently entering or viewing this request. To prevent conflicting duplicate entries, adding entries is paused on this screen.
                        <strong> As soon as the other computer closes this request, this page will unlock.</strong>
                      </p>
                      <div className="flex items-center gap-2 pt-0.5">
                        <span className="text-[10px] text-amber-800 bg-amber-100/90 px-2 py-0.5 rounded-md font-medium flex items-center gap-1">
                          <Loader2 className="w-3 h-3 animate-spin" />
                          Auto-checking for session release…
                        </span>
                        <button
                          type="button"
                          onClick={() => entryLock.refreshLock()}
                          className="px-2 py-0.5 text-[10px] font-bold rounded-md bg-amber-200 hover:bg-amber-300 text-amber-950 transition-colors cursor-pointer"
                        >
                          Retry Now
                        </button>
                      </div>
                    </div>
                  )}

                  {entries.length === 0 ? (
                    <div className="text-xs text-slate-600 bg-slate-50 border border-dashed border-slate-200 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 text-slate-400 shrink-0" />
                        <span>
                          {canAddDisbursementEntry
                            ? 'No payment entries created yet. Review the approved document and click "+ Add Entry #1" to record the first entry with TDS indication.'
                            : 'Awaiting payment entries from an Entry Only account before disbursement can proceed.'}
                        </span>
                      </div>
                      {canAddDisbursementEntry && request.status === 'approved' && !isPendingDisbursementClarification && (
                        <button
                          type="button"
                          disabled={entryLock.isLockedByOther}
                          onClick={() => setModalState('add_disb_entry')}
                          className="shrink-0 self-start sm:self-auto px-3 py-1.5 rounded-lg bg-sky-600 text-white font-bold text-xs hover:bg-sky-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                          title={entryLock.isLockedByOther ? 'Currently open on another computer' : undefined}
                        >
                          + Add Entry #1
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {entries.map((ent) => {
                        const isPendingApproval = ent.status === 'pending_approval' || ent.status === 'pending';
                        const isRejected = ent.status === 'rejected';
                        const isOnHold = ent.status === 'on_hold';
                        const isEntryPaid = (ent.status === 'paid' || (Number(ent.amount) > 0 && Number(ent.paid_amount || 0) >= Number(ent.amount))) && !isOnHold;
                        const isReadyForPay = isEntryReadyForPayment(ent) && !isOnHold && !isEntryPaid;
                        const isCash = ent.entry_type === 'cash';

                        return (
                          <div
                            key={ent.id}
                            className={`p-3 rounded-xl border flex flex-col gap-2 text-xs transition-colors ${
                              isRejected
                                ? 'bg-rose-50/50 border-rose-200'
                                : isOnHold
                                ? 'bg-amber-50/70 border-amber-300 ring-1 ring-amber-200'
                                : isPendingApproval
                                ? 'bg-amber-50/40 border-amber-200'
                                : isReadyForPay
                                ? 'bg-sky-50/40 border-sky-200'
                                : 'bg-slate-50/70 border-slate-200'
                            }`}
                          >
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                              <div className="flex items-center gap-2 flex-wrap min-w-0">
                                <span className="font-mono font-extrabold text-sky-900 bg-sky-100/90 px-2 py-0.5 rounded-md text-[11px]">
                                  Entry #{ent.entry_no}
                                </span>
                                {Number(ent.amount || 0) === 0 && Number(ent.adjustment_amount || 0) > 0 ? (
                                  <span className="font-extrabold text-violet-900 font-mono text-xs">
                                    {formatINR(Number(ent.adjustment_amount))} (Old Advance)
                                  </span>
                                ) : (
                                  <span className="font-extrabold text-slate-900 font-mono text-xs">
                                    {formatINR(ent.amount)}
                                  </span>
                                )}

                                {/* Cash vs Bank vs Old Advance Badge */}
                                {ent.entry_type === 'old_balance' || (Number(ent.amount || 0) === 0 && Number(ent.adjustment_amount || 0) > 0) ? (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-violet-100 text-violet-800 border border-violet-300">
                                    <RotateCcw className="w-3 h-3 text-violet-700" /> Old Advance
                                  </span>
                                ) : isCash ? (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300">
                                    <Banknote className="w-3 h-3 text-emerald-700" /> Cash
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 border border-blue-300">
                                    <Building2 className="w-3 h-3 text-blue-700" /> Bank
                                  </span>
                                )}

                                <span
                                  className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full border ${
                                    ent.tds_cut
                                      ? 'bg-amber-100 text-amber-900 border-amber-300'
                                      : 'bg-slate-200 text-slate-700 border-slate-300'
                                  }`}
                                >
                                  {ent.tds_cut
                                    ? Number(ent.tds_amount || 0) > 0
                                      ? `TDS Cut · ${formatINR(Number(ent.tds_amount))}`
                                      : 'TDS Cut'
                                    : 'TDS Not Cut'}
                                </span>

                                {Number(ent.paid_amount || 0) > 0 && (
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200">
                                    Paid {formatINR(Number(ent.paid_amount))} of {formatINR(Number(ent.amount))}
                                  </span>
                                )}

                                {/* Approver / Review Status Badge */}
                                {isOnHold && (
                                  <span className="text-[10px] font-extrabold uppercase px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-950 border border-amber-300 flex items-center gap-1 shadow-2xs">
                                    <PauseCircle className="w-3 h-3 text-amber-600" />
                                    <span>On Hold by Verifier</span>
                                  </span>
                                )}
                                {isPendingApproval && !isOnHold && (
                                  entryHasBalanceAwaitingApproval(ent) ? (
                                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-violet-100 text-violet-900 border border-violet-300">
                                      Balance {formatINR(entryOutstanding(ent))} Awaiting Verification
                                    </span>
                                  ) : (
                                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300">
                                      Awaiting Approver
                                    </span>
                                  )
                                )}
                                {ent.status === 'approved' && !isOnHold && (
                                  <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-sky-100 text-sky-900 border border-sky-300">
                                    {entryPayable(ent) < entryOutstanding(ent)
                                      ? `Partially Approved · ${formatINR(entryPayable(ent))}`
                                      : 'Approved for Payment'}
                                  </span>
                                )}
                                {isRejected && (
                                  <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-rose-100 text-rose-900 border border-rose-300">
                                    Rejected
                                  </span>
                                )}
                                {isEntryPaid && (
                                  <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-1">
                                    <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                    <span>Paid</span>
                                  </span>
                                )}

                                {(ent.created_by_person_name || ent.paid_by_person_name) && (
                                  <span className="text-[10px] text-slate-500">
                                    {ent.created_by_person_name ? `Entry by ${ent.created_by_person_name}` : ''}
                                    {ent.created_by_person_name && ent.paid_by_person_name ? ' · ' : ''}
                                    {ent.paid_by_person_name ? `Paid by ${ent.paid_by_person_name}` : ''}
                                  </span>
                                )}

                                {ent.notes && (
                                  <span className="text-[11px] text-slate-500 italic truncate max-w-xs">
                                    · {ent.notes}
                                  </span>
                                )}
                                {Number(ent.adjustment_amount || 0) > 0 && (
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-violet-50 text-violet-800 border border-violet-200">
                                    + Old balance / advance adjusted {formatINR(Number(ent.adjustment_amount))}
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
                                {isOnHold ? (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 border border-amber-300 shadow-2xs">
                                    <PauseCircle className="w-3.5 h-3.5 text-amber-600" />
                                    <span>Placed on Hold</span>
                                  </span>
                                ) : isPendingApproval ? (
                                  <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
                                    Awaiting Approver
                                  </span>
                                ) : isRejected ? (
                                  (isEntryOnly || role === 'admin') ? (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEntryToEdit(ent);
                                        setModalState('edit_rejected_entry');
                                      }}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs cursor-pointer shadow-2xs"
                                    >
                                      <Pencil className="w-3 h-3" />
                                      <span>Edit &amp; Resubmit</span>
                                    </button>
                                  ) : (
                                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200">
                                      Correction Needed
                                    </span>
                                  )
                                ) : isReadyForPay ? (
                                  (() => {
                                    const payCheck = isPaymentUserAllowedForEntry(user, ent, request, dir.users);
                                    const canPayThis = canDisbursePayment && payCheck.allowed && !isPendingDisbursementClarification && request.status === 'approved';
                                    return canPayThis ? (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setSelectedEntry(ent);
                                          setModalState('pay');
                                        }}
                                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-white font-bold text-xs shadow-xs transition-all cursor-pointer active:scale-95 ${
                                          isCash ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-teal-600 hover:bg-teal-700'
                                        }`}
                                      >
                                        <Banknote className="w-3.5 h-3.5" />
                                        <span>{isCash ? 'Settle Cash Entry' : 'Pay Entry'} #{ent.entry_no} ({formatINR(entryPayable(ent))})</span>
                                      </button>
                                    ) : (
                                      <span
                                        className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 max-w-[200px] truncate"
                                        title={payCheck.reason}
                                      >
                                        {isPendingDisbursementClarification
                                          ? 'On Hold'
                                          : isPaymentOnly && !payCheck.allowed
                                          ? payCheck.reason || 'Routed to linked cashier'
                                          : isEntryOnly
                                          ? 'Ready for Payment'
                                          : 'Pending Payment'}
                                      </span>
                                    );
                                  })()
                                ) : isEntryPaid ? (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                                    <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                    <span>{Number(ent.amount) === 0 && Number(ent.adjustment_amount || 0) > 0 ? 'Adjusted' : 'Paid'}</span>
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                                    <span>Pending</span>
                                  </span>
                                )}
                                {(isEntryOnly || role === 'admin') &&
                                  request.status === 'approved' &&
                                  !isEntryPaid &&
                                  Number(ent.paid_amount || 0) <= 0 &&
                                  ent.status !== 'cancelled' && (
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={async () => {
                                        const reason = window.prompt(
                                          `Cancel Entry #${ent.entry_no} (${formatINR(Number(ent.amount || 0))})?\nOptional reason:`
                                        );
                                        if (reason === null) return;
                                        await runInline(
                                          () => cancelDisbursementEntry(ent.id, reason),
                                          `Disbursement Entry #${ent.entry_no} cancelled.`
                                        );
                                      }}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-[11px] transition-colors cursor-pointer disabled:opacity-50"
                                      title="Cancel and remove this unpaid disbursement entry"
                                    >
                                      <Ban className="w-3 h-3" />
                                      <span>Cancel Entry</span>
                                    </button>
                                  )}
                              </div>
                            </div>

                            {/* Rejection Banner for Entry Officer */}
                            {isRejected && (
                              <div className="pt-2 border-t border-rose-200/70 flex items-center justify-between gap-2 flex-wrap text-rose-900">
                                <div className="flex items-center gap-1.5">
                                  <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                                  <span><strong>Approver Rejection:</strong> {ent.rejection_reason || 'Correction requested by approver'}{ent.created_by_person_name ? ` · Only ${ent.created_by_person_name} can resubmit (passkey)` : ''}</span>
                                </div>
                                {(isEntryOnly || role === 'admin') && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEntryToEdit(ent);
                                      setModalState('edit_rejected_entry');
                                    }}
                                    className="font-bold underline hover:text-rose-700 cursor-pointer"
                                  >
                                    Click here to edit and resubmit &rarr;
                                  </button>
                                )}
                              </div>
                            )}

                            {/* Hold Banner for on_hold entries */}
                            {isOnHold && (
                              <div className="pt-2 border-t border-amber-200/80 flex items-center justify-between gap-2 flex-wrap text-amber-950 bg-amber-50/70 p-2.5 rounded-lg mt-1">
                                <div className="flex items-center gap-1.5">
                                  <PauseCircle className="w-4 h-4 text-amber-600 shrink-0" />
                                  <span>
                                    <strong>Verifier Hold:</strong> {ent.hold_reason || 'Placed on hold by verifier'}
                                    {ent.held_by_name ? ` · By ${ent.held_by_name}` : ''}
                                    {ent.held_at ? ` on ${formatISTDate(ent.held_at, false)}` : ''}
                                  </span>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {payments.length > 0 ? (
                <div className="space-y-1 pt-2 border-t border-slate-100">
                  <span className="font-bold text-slate-700 text-xs block mb-1">
                    Settled Payments ({payments.length})
                  </span>
                  <ul className="divide-y divide-slate-100 border border-slate-100 rounded-xl">
                    {payments.map((p, i) => (
                      <li key={p.id || i} className="p-2.5 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-800">
                            #{i + 1} · {formatISTDate(p.payment_date, false)}
                            {p.is_adjustment && (
                              <span className={`ml-1.5 text-[10px] font-bold uppercase px-1.5 py-0.5 rounded-md border ${p.payment_mode === 'TDS' ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-violet-50 text-violet-800 border-violet-200'}`}>
                                {p.payment_mode === 'TDS' ? 'TDS' : 'Adjustment'}
                              </span>
                            )}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">
                            {[
                              p.is_adjustment ? (p.payment_mode === 'TDS' ? 'TDS deducted from balance' : 'Old balance / advance adjustment') : p.payment_mode,
                              p.payment_ref,
                              p.paid_by_person_name ? `${p.paid_by_person_name} (${p.paid_by_name || 'Payment desk'})` : p.paid_by_name,
                            ].filter(Boolean).join(' · ') || '—'}
                          </p>
                          {p.remarks && <p className="text-[11px] text-slate-500 italic break-words">{p.remarks}</p>}
                          {p.document_storage_path && (
                            <button
                              type="button"
                              onClick={() => downloadStoredFile('request-files', p.document_storage_path!, p.document_name || 'payment_document')}
                              className="inline-flex items-center gap-1 mt-1 text-[11px] font-bold text-teal-700 hover:text-teal-950 bg-teal-50 hover:bg-teal-100 border border-teal-200 px-2 py-0.5 rounded-md cursor-pointer transition-colors shadow-2xs"
                              title={`Download ${p.document_name || 'payment document'}`}
                            >
                              <Paperclip className="w-3 h-3 text-teal-600" />
                              <span>{p.document_name || 'Payment Document'}</span>
                            </button>
                          )}
                        </div>
                        <span className={`font-bold shrink-0 ${p.payment_mode === 'TDS' ? 'text-amber-700' : p.is_adjustment ? 'text-violet-700' : 'text-teal-700'}`}>{formatINR(p.amount)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                (request.status === 'paid' || request.paid_at) && (
                  <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                    <div>
                      <span className="text-slate-400 block">Paid on</span>
                      <span className="font-semibold text-slate-800">{formatISTDate(request.paid_at)}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Mode / Ref</span>
                      <span className="font-semibold text-slate-800 break-all">
                        {[request.payment_mode, request.payment_ref].filter(Boolean).join(' · ') || '—'}
                      </span>
                    </div>
                  </div>
                )
              )}
            </div>
          )}
        </div>

        {/* Right Column (Timeline & Actions) - 5 cols on lg */}
        <div className="lg:col-span-5 space-y-6">
          {/* Requested Person Profile Card (Side panel on desktop, stacked on mobile) */}
          <RequesterProfileCard request={request} />

          {/* Workflow Timeline Card */}
          <div className="bg-white rounded-2xl border border-slate-200/90 p-5 sm:p-6 shadow-xs">
            <h3 className="text-sm font-bold text-slate-900 font-display mb-4 pb-2 border-b border-slate-100 flex items-center justify-between">
              <span>Workflow Audit Trail</span>
              <span className="text-[11px] text-slate-400 font-normal">
                {request.actions?.length || 0} steps
              </span>
            </h3>

            <RequestTimeline actions={request.actions || []} />
          </div>
        </div>
      </div>

      {/* Sticky Bottom Action Bar with Role-based workflow controls */}
      <div className="action-bar">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-3 flex-wrap">
          <div className="text-xs text-slate-500 hidden sm:block">
            Signed in as: <strong className="text-slate-800">{user?.full_name}</strong> ({role ? ROLE_LABELS[role] ?? role : ''})
          </div>

          <div className="action-bar-buttons flex items-center gap-2 flex-wrap w-full sm:w-auto justify-end">
            {/* Universal Request Other Head button for Owning Head & Admin (Only 1 button in bottom bar) */}
            {canRequestConsultation && (
              <button
                type="button"
                id="request-other-head-bar-btn"
                onClick={() => setModalState('consult')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-purple-200 text-purple-700 bg-purple-50 hover:bg-purple-100 font-bold text-xs transition-colors cursor-pointer"
              >
                <Users className="w-3.5 h-3.5 text-purple-600" />
                <span>Request Other Head</span>
              </button>
            )}

            {/* Warning when inter-department consultation blocks Forwarding or Approval */}
            {isConsultationBlocked && (isOwningHead || role === 'admin') && (
              <div
                role="status"
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-semibold max-w-lg shadow-2xs"
              >
                <div className="flex items-center gap-1.5">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>{consultationBlockReason}</span>
                </div>
                {isMandatoryHeadBlocked && !designatedConsultation && user?.mandatory_consultation_head_id && (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const res = await requestHeadConsultations(
                          request.id,
                          [user.mandatory_consultation_head_id!],
                          'Mandatory department head consultation before approval/forwarding'
                        );
                        if (res.success) {
                          setBanner({ ok: true, text: `Consultation request sent to ${designatedHeadName}.` });
                        } else {
                          setBanner({ ok: false, text: res.error || 'Failed to request consultation' });
                        }
                      } catch (err: unknown) {
                        setBanner({ ok: false, text: errMsg(err) });
                      }
                    }}
                    className="shrink-0 px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-[11px] transition-colors cursor-pointer"
                  >
                    Request Now
                  </button>
                )}
              </div>
            )}

            {/* Consulted Head Actions: Agree, Disagree, and Revise Decision directly in bottom bar */}
            {isConsultedHead && myConsultation && (
              myConsultation.status === 'pending' ? (
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-bold text-purple-950 bg-purple-50 border border-purple-200 px-3 py-2 rounded-xl flex items-center gap-1.5 shadow-2xs">
                    <Clock className="w-3.5 h-3.5 text-purple-600 animate-pulse" />
                    <span>Your Review Decision:</span>
                  </span>

                  <button
                    type="button"
                    id="bar-consult-disagree-btn"
                    onClick={() => {
                      setConsultInitialStatus('disagreed');
                      setModalState('consult_respond');
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-rose-300 text-rose-700 bg-white hover:bg-rose-50 font-bold text-xs shadow-xs transition-all cursor-pointer"
                  >
                    <ThumbsDown className="w-3.5 h-3.5 text-rose-600" />
                    <span>Disagree</span>
                  </button>

                  <button
                    type="button"
                    id="bar-consult-agree-btn"
                    onClick={() => {
                      setConsultInitialStatus('agreed');
                      setModalState('consult_respond');
                    }}
                    className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-md shadow-emerald-200 transition-all cursor-pointer"
                  >
                    <ThumbsUp className="w-3.5 h-3.5" />
                    <span>Agree</span>
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2 flex-wrap">
                  <div
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border shadow-2xs ${
                      myConsultation.status === 'agreed'
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                        : 'bg-rose-50 text-rose-800 border-rose-300'
                    }`}
                  >
                    {myConsultation.status === 'agreed' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <XCircle className="w-4 h-4 text-rose-600 shrink-0" />
                    )}
                    <span>You {myConsultation.status.toUpperCase()}</span>
                    {myConsultation.response_remarks && (
                      <span className="text-[11px] font-normal text-slate-600 max-w-[140px] truncate">
                        — "{myConsultation.response_remarks}"
                      </span>
                    )}
                  </div>

                  {!isFinalized && (
                    <button
                      type="button"
                      id="bar-revise-consult-btn"
                      onClick={() => {
                        setConsultInitialStatus(
                          myConsultation.status === 'agreed' ? 'disagreed' : 'agreed'
                        );
                        setModalState('consult_respond');
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs shadow-md shadow-purple-200 transition-all cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>
                        Revise Decision (Switch to {myConsultation.status === 'agreed' ? 'Disagree' : 'Agree'})
                      </span>
                    </button>
                  )}
                </div>
              )
            )}

            {/* Read-only notice if head from another department is viewing without being consulted */}
            {isConsultedHead && !myConsultation && (
              <div className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 border border-slate-200 text-slate-600 text-xs font-semibold">
                <Users className="w-4 h-4 text-slate-500 shrink-0" />
                <span>
                  Reviewer Mode · Request belongs to {request.department?.name || 'other department'}
                </span>
              </div>
            )}

            {/* Requester Actions on Draft or Returned */}
            {editable && (
              <button
                type="button"
                id="edit-request"
                onClick={() => setModalState('edit')}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 font-semibold text-xs hover:bg-slate-50"
              >
                <Pencil className="w-3.5 h-3.5 text-slate-400" />
                <span>Edit</span>
              </button>
            )}

            {isOwner && request.status === 'draft' && !request.request_no && (
              <button
                type="button"
                id="delete-draft"
                disabled={busy}
                onClick={async () => {
                  if (!confirm('Delete this draft and its attachments? This cannot be undone.')) return;
                  setBusy(true);
                  const res = await deleteDraft(request.id);
                  setBusy(false);
                  if (res.success) navigate('/my', { replace: true });
                  else setBanner({ ok: false, text: res.error || 'Could not delete draft' });
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-rose-200 text-rose-700 bg-rose-50 font-semibold text-xs hover:bg-rose-100 disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete</span>
              </button>
            )}

            {editable && (
              <button
                type="button"
                id="submit-request"
                disabled={busy}
                onClick={() => {
                  if ((role === 'head' || role === 'clerk') && isPaymentNeeded && !request.assigned_entry_user_id) {
                    setModalState('assign_entry_user');
                    return;
                  }
                  runInline(async () => {
                    const res = await submitRequest(request.id, request.assigned_entry_user_id);
                    return res;
                  }, request.status === 'returned' ? 'Request resubmitted.' : 'Request submitted.');
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-indigo-600 text-white font-semibold text-xs shadow-md hover:bg-indigo-700 disabled:opacity-50"
              >
                {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                <span>{request.status === 'returned' ? 'Resubmit' : 'Submit Request'}</span>
              </button>
            )}

            {canWithdrawPending && (
              <button
                type="button"
                id="withdraw-request"
                disabled={busy}
                onClick={handleWithdrawRequest}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 font-semibold text-xs hover:bg-rose-100 disabled:opacity-50 cursor-pointer"
              >
                <XCircle className="w-3.5 h-3.5 text-rose-600" />
                <span>Cancel / Withdraw</span>
              </button>
            )}

            {/* Regional Head Actions: forward to clerk or return (no approve / reject) */}
            {canRegionalAct && (
              <>
                <button
                  type="button"
                  id="regional-return"
                  onClick={() => setModalState('return')}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-amber-200 text-amber-800 bg-amber-50 font-semibold text-xs hover:bg-amber-100"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Return for Correction</span>
                </button>

                <button
                  type="button"
                  id="regional-forward"
                  onClick={() => setModalState('regional_forward')}
                  className={`inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-white font-semibold text-xs shadow-md ${
                    rType === 'petty_cash'
                      ? 'bg-teal-600 hover:bg-teal-700'
                      : 'bg-cyan-600 hover:bg-cyan-700'
                  }`}
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>
                    {rType === 'petty_cash'
                      ? 'Forward to Petty Cash Head'
                      : role === 'head'
                      ? 'Forward to Clerk (Regional Head inactive)'
                      : 'Forward to Clerk'}
                  </span>
                </button>
              </>
            )}

            {request.status === 'pending_regional_review' && !canRegionalAct && !isOwner && request.regional_head_name && (
              <span className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-cyan-50 border border-cyan-200 text-cyan-800 font-semibold text-xs">
                <Clock className="w-3.5 h-3.5" />
                <span>Waiting for Regional Head {request.regional_head_name}</span>
              </span>
            )}

            {role === 'clerk' && request.status === 'submitted' && !canClerkAct && (
              <span className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-600 font-semibold text-xs">
                <Clock className="w-3.5 h-3.5" />
                <span>With the {request.category_name || 'assigned'} clerk</span>
              </span>
            )}

            {/* Clerk Actions */}
            {canClerkAct && (
              <>
                <button
                  type="button"
                  onClick={() => setModalState('return')}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-amber-200 text-amber-800 bg-amber-50 font-semibold text-xs hover:bg-amber-100"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Return for Correction</span>
                </button>

                <button
                  type="button"
                  onClick={() => setModalState('route')}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-indigo-600 text-white font-semibold text-xs shadow-md hover:bg-indigo-700"
                >
                  <CornerDownRight className="w-3.5 h-3.5" />
                  <span>Route Request…</span>
                </button>
              </>
            )}

            {/* Head Actions (Route A review) - ONLY for the original owning department head */}
            {isOwningHead && request.status === 'pending_head_review' && (
              <>
                <button
                  type="button"
                  onClick={() => setModalState('reject')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-rose-200 text-rose-700 bg-rose-50 font-semibold text-xs hover:bg-rose-100 cursor-pointer"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>Reject</span>
                </button>

                <button
                  type="button"
                  onClick={() => setModalState('return')}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-amber-200 text-amber-800 bg-amber-50 font-semibold text-xs hover:bg-amber-100 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Return for Correction</span>
                </button>

                {canHeadChangeRouteToB(request, user, threshold) && (
                  <button
                    type="button"
                    id="head-change-route-to-b-btn"
                    onClick={() => setModalState('change_route')}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-purple-200 text-purple-700 bg-purple-50 hover:bg-purple-100 font-semibold text-xs transition-colors cursor-pointer"
                    title="Move this request to To Approve (Route B) for direct Head approval"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5" />
                    <span>Change Route to B</span>
                  </button>
                )}

                {isAsset && !request.selected_quote_id ? (
                  <span className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-teal-50 border border-teal-200 text-teal-800 font-semibold text-xs">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Select the best quotation above</span>
                  </span>
                ) : (
                <button
                  type="button"
                  disabled={isConsultationBlocked}
                  onClick={() => setModalState('forward')}
                  title={isConsultationBlocked ? consultationBlockReason : undefined}
                  className={`inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl font-semibold text-xs shadow-md transition-all ${
                    isConsultationBlocked
                      ? 'bg-slate-200 text-slate-400 border border-slate-300 cursor-not-allowed shadow-none'
                      : 'bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer shadow-indigo-200'
                  }`}
                >
                  <CornerDownRight className="w-3.5 h-3.5" />
                  <span>Forward to Admin…</span>
                </button>
                )}
              </>
            )}

            {/* Head Actions (Route B approval) - ONLY for the original owning department head (Audit Report is Admin-only) */}
            {isOwningHead && rType !== 'audit_report' && (request.status === 'pending_head_approval' || (request.status === 'approving' && (!request.approving_started_at || Date.now() - new Date(request.approving_started_at).getTime() > 60000))) && (
              <>
                <button
                  type="button"
                  onClick={() => setModalState('return')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 text-slate-700 font-semibold text-xs hover:bg-slate-50 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Return</span>
                </button>

                <button
                  type="button"
                  onClick={() => setModalState('reject')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-rose-200 text-rose-700 bg-rose-50 font-semibold text-xs hover:bg-rose-100 cursor-pointer"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>Reject</span>
                </button>

                {canHeadChangeRouteToA(request, user) && (
                  <button
                    type="button"
                    id="head-change-route-to-a-btn"
                    onClick={() => setModalState('change_route')}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-indigo-200 text-indigo-700 bg-indigo-50 hover:bg-indigo-100 font-semibold text-xs shadow-2xs transition-all cursor-pointer"
                    title="Move this request to To Review (Route A) so it can be reviewed and forwarded to Admin"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5" />
                    <span>Change Route to A</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={approveBlocked}
                  onClick={() => setModalState('approve')}
                  title={approveBlockReason}
                  className={`inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl font-semibold text-xs shadow-md transition-all ${
                    approveBlocked
                      ? 'bg-slate-200 text-slate-400 border border-slate-300 cursor-not-allowed shadow-none'
                      : 'bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer shadow-emerald-200'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Approve & Sign</span>
                </button>
              </>
            )}

            {/* Admin Actions */}
            {role === 'admin' && (request.status === 'pending_admin_approval' || (request.status === 'approving' && (!request.approving_started_at || Date.now() - new Date(request.approving_started_at).getTime() > 60000))) && (
              <>
                <button
                  type="button"
                  onClick={() => setModalState('return')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 text-slate-700 font-semibold text-xs hover:bg-slate-50 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Return</span>
                </button>

                <button
                  type="button"
                  onClick={() => setModalState('reject')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-rose-200 text-rose-700 bg-rose-50 font-semibold text-xs hover:bg-rose-100 cursor-pointer"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>Reject</span>
                </button>

                <button
                  type="button"
                  disabled={approveBlocked}
                  onClick={() => setModalState('approve')}
                  title={approveBlockReason}
                  className={`inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl font-semibold text-xs shadow-md transition-all ${
                    approveBlocked
                      ? 'bg-slate-200 text-slate-400 border border-slate-300 cursor-not-allowed shadow-none'
                      : 'bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer shadow-emerald-200'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Approve & Digital Sign</span>
                </button>
              </>
            )}

            {/* Admin or Owning Head Cancel/Reject on pending unapproved stages not covered above */}
            {((role === 'admin' &&
              (request.status === 'submitted' ||
                request.status === 'pending_regional_review' ||
                request.status === 'pending_head_review' ||
                request.status === 'pending_head_approval')) ||
              (isOwningHead && !isOwner && request.status === 'pending_admin_approval')) && (
              <button
                type="button"
                id="reject-pending-request-btn"
                onClick={() => setModalState('reject')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-rose-200 text-rose-700 bg-rose-50 font-semibold text-xs hover:bg-rose-100 cursor-pointer"
              >
                <XCircle className="w-3.5 h-3.5" />
                <span>Cancel / Reject Request</span>
              </button>
            )}

            {/* Admin Delete Action (Available on any status) */}
            {role === 'admin' && (
              <button
                type="button"
                id="admin-delete-request-action-bar-btn"
                onClick={handleDeleteRequestPermanently}
                disabled={busy}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-rose-200 text-rose-700 bg-rose-50 hover:bg-rose-100 font-semibold text-xs transition-colors cursor-pointer disabled:opacity-50"
                title="Permanently delete this request completely from the system"
              >
                <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                <span>Delete Request</span>
              </button>
            )}

            {/* Owning Head / Admin Action when Disbursement requested clarification */}
            {(isOwningHead || role === 'admin') && request.status === 'approved' && isPendingDisbursementClarification && (
              <button
                type="button"
                id="head-respond-disb-bar-btn"
                onClick={() => setModalState('disb_respond')}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-semibold text-xs shadow-md shadow-teal-200 transition-all cursor-pointer"
              >
                <CornerDownRight className="w-3.5 h-3.5" />
                <span>Send Clarification to Disbursement</span>
              </button>
            )}

            {/* Owner Head: cancel an approved request any time before it is fully paid */}
            {canCancelApproval && (
              <button
                type="button"
                id="cancel-approval-btn"
                onClick={() => setModalState('cancel')}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-rose-200 text-rose-700 bg-rose-50 hover:bg-rose-100 font-semibold text-xs transition-colors cursor-pointer"
              >
                <Ban className="w-3.5 h-3.5" />
                <span>Cancel Approval</span>
              </button>
            )}

            {/* Entry Account Assignment / Change for Head, Clerk, or Admin (locked once any entry is entered) */}
            {canManageEntryAccount && entries.length === 0 && (
              <button
                type="button"
                id="assign-entry-officer-action-bar-btn"
                onClick={() => setModalState('assign_entry_user')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-indigo-200 text-indigo-700 bg-indigo-50 hover:bg-indigo-100 font-semibold text-xs transition-colors cursor-pointer"
                title={request.assigned_entry_user_id ? `Assigned to ${request.assigned_entry_user_name}. Click to change.` : 'Assign Entry Only Account'}
              >
                <UserCheck className="w-3.5 h-3.5 text-indigo-600" />
                <span>{request.assigned_entry_user_id ? 'Change Entry Officer' : 'Assign Entry Officer'}</span>
              </button>
            )}

            {/* Stock Transfer Monitor / Admin: confirm the stock reached the destination shop */}
            {canCompleteTransfer && (
              <button
                type="button"
                id="mark-transfer-complete-btn"
                onClick={() => setModalState('complete_transfer')}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs shadow-md shadow-emerald-200 transition-all active:scale-95 cursor-pointer"
              >
                <PackageCheck className="w-4 h-4" />
                <span>Mark Transfer Complete</span>
              </button>
            )}

            {/* Disbursement Action */}
            {role === 'disbursement' && !isStockMonitorUser && request.status === 'approved' && isPaymentNeeded && (
              <>
                <button
                  type="button"
                  id="disb-ask-head-bar-btn"
                  onClick={() => setModalState('disb_clarify')}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-amber-300 text-amber-900 bg-amber-50 hover:bg-amber-100 font-semibold text-xs transition-colors cursor-pointer"
                >
                  <HelpCircle className="w-4 h-4 text-amber-600" />
                  <span>Ask Head for Clarification</span>
                </button>

                {isEntryOnly ? (
                  remainingUnentered > 0 ? (
                    <button
                      type="button"
                      disabled={isPendingDisbursementClarification}
                      onClick={() => setModalState('add_disb_entry')}
                      title={isPendingDisbursementClarification ? 'Entry creation is on hold pending Head clarification' : undefined}
                      className={`inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl font-semibold text-xs shadow-md transition-all ${
                        isPendingDisbursementClarification
                          ? 'bg-slate-200 text-slate-400 border border-slate-300 cursor-not-allowed shadow-none'
                          : 'bg-sky-600 hover:bg-sky-700 text-white cursor-pointer shadow-sky-200 active:scale-95'
                      }`}
                    >
                      <PlusCircle className="w-4 h-4" />
                      <span>+ Add Entry #{nextEntryNo}</span>
                    </button>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold text-sky-800 bg-sky-50 border border-sky-200">
                      <Check className="w-4 h-4 text-sky-600" />
                      <span>All Entries Added · Ready for Payment</span>
                    </span>
                  )
                ) : isPaymentOnly ? (
                  firstPendingEntry ? (
                    <button
                      type="button"
                      disabled={isPendingDisbursementClarification}
                      onClick={() => {
                        setSelectedEntry(firstPendingEntry);
                        setModalState('pay');
                      }}
                      title={isPendingDisbursementClarification ? 'Payment is on hold pending Head clarification' : undefined}
                      className={`inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl font-semibold text-xs shadow-md transition-all ${
                        isPendingDisbursementClarification
                          ? 'bg-slate-200 text-slate-400 border border-slate-300 cursor-not-allowed shadow-none'
                          : 'bg-teal-600 hover:bg-teal-700 text-white cursor-pointer shadow-teal-200 active:scale-95'
                      }`}
                    >
                      <Banknote className="w-4 h-4" />
                      <span>
                        {isPendingDisbursementClarification
                          ? 'Payment on Hold'
                          : `Pay Entry #${firstPendingEntry.entry_no} (${formatINR(entryPayable(firstPendingEntry))})`}
                      </span>
                    </button>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-500 bg-slate-100 border border-slate-200">
                      <Clock className="w-4 h-4 text-slate-400" />
                      <span>Awaiting Entry from Entry-Only Account</span>
                    </span>
                  )
                ) : firstPendingEntry ? (
                  <button
                    type="button"
                    disabled={isPendingDisbursementClarification}
                    onClick={() => {
                      setSelectedEntry(firstPendingEntry);
                      setModalState('pay');
                    }}
                    title={isPendingDisbursementClarification ? 'Payment is on hold pending Head clarification' : undefined}
                    className={`inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl font-semibold text-xs shadow-md transition-all ${
                      isPendingDisbursementClarification
                        ? 'bg-slate-200 text-slate-400 border border-slate-300 cursor-not-allowed shadow-none'
                        : 'bg-teal-600 hover:bg-teal-700 text-white cursor-pointer shadow-teal-200'
                    }`}
                  >
                    <Banknote className="w-4 h-4" />
                    <span>
                      {isPendingDisbursementClarification
                        ? 'Payment on Hold'
                        : `Pay Entry #${firstPendingEntry.entry_no} (${formatINR(entryPayable(firstPendingEntry))})`}
                    </span>
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-500 bg-slate-100 border border-slate-200">
                    <Clock className="w-4 h-4 text-slate-400" />
                    <span>Awaiting Entry from Entry-Only Account</span>
                  </span>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Workflow Modals */}
      {modalState === 'consult' && (
        <ConsultHeadsModal
          isOpen={true}
          onClose={() => setModalState(null)}
          request={request}
          onSuccess={() => setBanner({ ok: true, text: 'Consultation request sent to department heads.' })}
        />
      )}

      {modalState === 'consult_respond' && myConsultation && (
        <RespondConsultationModal
          isOpen={true}
          onClose={() => {
            setModalState(null);
            setConsultInitialStatus(null);
          }}
          request={request}
          consultation={myConsultation}
          initialStatus={consultInitialStatus}
          onSuccess={() => {
            setBanner({ ok: true, text: 'Your consultation decision has been saved.' });
            if (id) {
              supabase
                .from('head_consultations')
                .select('*, head:profiles!head_id(id, full_name, designation, photo_path)')
                .eq('request_id', id)
                .order('created_at', { ascending: true })
                .then(({ data }) => {
                  if (data) setLocalConsultations(data as HeadConsultation[]);
                });
            }
          }}
        />
      )}

      {modalState === 'disb_clarify' && (
        <DisbursementClarificationModal
          isOpen={true}
          onClose={() => setModalState(null)}
          request={request}
          onSuccess={() => setBanner({ ok: true, text: 'Clarification query sent to Request Owner Head.' })}
        />
      )}

      {modalState === 'disb_respond' && latestClarification && (
        <RespondClarificationModal
          isOpen={true}
          onClose={() => setModalState(null)}
          request={request}
          clarification={latestClarification}
          onSuccess={(warning) =>
            setBanner(
              warning
                ? { ok: false, text: warning }
                : { ok: true, text: 'Clarification response sent back to Disbursement.' }
            )
          }
        />
      )}

      {modalState === 'cancel' && (
        <CancelApprovalModal
          isOpen={true}
          onClose={() => setModalState(null)}
          request={request}
          onCancel={(reason, v) => orThrow(cancelApprovedRequest(request.id, reason, v), 'Approval cancelled.')}
        />
      )}

      {modalState === 'edit' && (
        <EditDraftModal isOpen={true} onClose={() => setModalState(null)} request={request} />
      )}

      {isEditBankModalOpen && (
        <EditBankDetailsModal
          isOpen={true}
          onClose={() => setIsEditBankModalOpen(false)}
          request={request}
        />
      )}

      {isEditExhibitionShopOpen && (
        <EditExhibitionShopModal
          isOpen={true}
          onClose={() => setIsEditExhibitionShopOpen(false)}
          request={request}
          onSaved={(shopName) =>
            setBanner({ ok: true, text: `Conducting shop updated to "${shopName}".` })
          }
        />
      )}

      {modalState === 'route' && (
        <RouteModal
          isOpen={true}
          onClose={() => setModalState(null)}
          request={request}
          onRoute={(rt, rm, v, entryUserId) =>
            orThrow(routeRequest(request.id, rt, rm, v, entryUserId), `Routed via Route ${rt}.`)
          }
        />
      )}

      {modalState === 'change_route' && (
        <ChangeRouteModal
          isOpen={true}
          onClose={() => setModalState(null)}
          request={request}
          onChangeRoute={async (newRoute, rm, v) => {
            const res = await headChangeRoute(request.id, newRoute, rm, v);
            if (!res.success) throw new Error(res.error || 'Failed to change route');
            if (newRoute === 'A') {
              setBanner({
                ok: true,
                text: 'Route changed to Route A. This request is now in your To Review (Route A) tab — you can click "Forward to Admin…" below or open To Review.',
                actionLabel: 'Open To Review Tab →',
                onAction: () => navigate('/head/review'),
              });
            } else {
              setBanner({
                ok: true,
                text: 'Route changed to Route B. This request is now in your To Approve (Route B) tab — you can click "Approve & Sign" below or open To Approve.',
                actionLabel: 'Open To Approve Tab →',
                onAction: () => navigate('/head'),
              });
            }
          }}
        />
      )}

      {modalState === 'approve' && (
        <ApproveModal
          isOpen={true}
          onClose={() => setModalState(null)}
          request={request}
          onApprove={async (v) => {
            return await approveRequest(request.id, v);
          }}
        />
      )}

      {modalState === 'return' && (
        <ReturnModal
          isOpen={true}
          onClose={() => setModalState(null)}
          request={request}
          onReturn={(rm, v) => orThrow(returnRequest(request.id, rm, v), 'Returned to the requester for correction.')}
        />
      )}

      {modalState === 'reject' && (
        <RejectModal
          isOpen={true}
          onClose={() => setModalState(null)}
          request={request}
          onReject={(rs, v) => orThrow(rejectRequest(request.id, rs, v), 'Request rejected.')}
        />
      )}

      {modalState === 'forward' && (
        <ForwardModal
          isOpen={true}
          onClose={() => setModalState(null)}
          request={request}
          onForward={(rm, v) => orThrow(forwardRequest(request.id, rm, v), 'Forwarded to Admin.')}
        />
      )}

      {modalState === 'regional_forward' && (
        <RegionalForwardModal
          isOpen={true}
          onClose={() => setModalState(null)}
          request={request}
          onForward={(rm, v, sel) =>
            orThrow(
              regionalForwardRequest(
                request.id,
                rm,
                v,
                sel?.targetHeadId ?? null,
                sel?.categoryId ?? null,
                sel?.assignedEntryUserId ?? null
              ),
              rType === 'petty_cash'
                ? sel?.targetHeadName
                  ? `Forwarded directly to ${sel.targetHeadName} (skipping clerk).`
                  : 'Forwarded directly to Petty Cash Dealing Head (skipping clerk).'
                : sel?.headChanged && sel?.targetHeadName
                ? `Forwarded to clerk under ${sel.targetHeadName}.`
                : 'Forwarded to the clerk.'
            )
          }
        />
      )}

      {modalState === 'add_disb_entry' && request && (
        <AddDisbursementEntryModal
          isOpen={true}
          onClose={() => setModalState(null)}
          request={request}
          onAddEntry={async (amount, tdsCut, notes, adjustment, entryType, extra) => {
            const res = await addDisbursementEntry(request.id, amount, tdsCut, notes, adjustment, entryType, extra);
            if (!res.success) throw new Error(res.error || 'Failed to add entry');
            const adjText = adjustment > 0 ? ` · Old balance adjusted ${formatINR(adjustment)}` : '';
            const typeText = entryType === 'cash' ? ' (Cash Entry)' : ' (Bank Entry)';
            const tdsText = tdsCut ? `TDS Cut ${formatINR(extra.tdsAmount)}` : 'TDS Not Cut';
            setBanner({
              ok: true,
              text:
                amount <= 0 || res.fully_paid
                  ? `Request closed and marked as Paid through Old Balance / Old Advance adjustment (${formatINR(adjustment || amount)}).`
                  : `Disbursement entry created: ${formatINR(amount)} to pay${typeText} (${tdsText})${adjText}. Sent for Entry Approver review.`,
            });
          }}
        />
      )}

      {modalState === 'assign_entry_user' && request && (
        <AssignEntryAccountModal
          isOpen={true}
          onClose={() => setModalState(null)}
          request={request}
        />
      )}

      {modalState === 'edit_rejected_entry' && request && entryToEdit && (
        <EditDisbursementEntryModal
          isOpen={true}
          onClose={() => {
            setModalState(null);
            setEntryToEdit(null);
          }}
          request={request}
          entry={entryToEdit}
          onResubmit={async (entryId, amount, entryType, tdsCut, notes, adjustment, extra) => {
            const res = await editRejectedDisbursementEntry(
              entryId,
              amount,
              entryType,
              tdsCut,
              notes,
              adjustment,
              extra
            );
            if (!res.success) throw new Error(res.error || 'Failed to update entry');
            setBanner({
              ok: true,
              text: `Entry #${entryToEdit.entry_no} resubmitted for approver review.`,
            });
          }}
        />
      )}

      {modalState === 'pay' && request && (
        <MarkPaidModal
          isOpen={true}
          onClose={() => {
            setModalState(null);
            setSelectedEntry(null);
          }}
          request={request}
          entry={selectedEntry}
          onMarkPaid={async (dt) => {
            const res = await markAsPaid(request.id, {
              ...dt,
              entry_id: selectedEntry ? selectedEntry.id : dt.entry_id,
            });
            if (!res.success) throw new Error(res.error || 'Action failed');
            const paidEnt = selectedEntry;
            setSelectedEntry(null);
            const balanceLeft = paidEnt
              ? Math.max(0, Math.round((Number(paidEnt.amount) - Number(paidEnt.paid_amount || 0) - (dt.amount || 0)) * 100) / 100)
              : 0;
            setBanner({
              ok: true,
              text: paidEnt
                ? `Entry #${paidEnt.entry_no} paid successfully (${formatINR(dt.amount || 0)}).${balanceLeft > 0 ? ` Balance ${formatINR(balanceLeft)} sent back to the Entry Approver for verification.` : ''}`
                : res.fully_paid
                ? 'Paid in full.'
                : 'Partial payment recorded. Balance is still pending.',
            });
          }}
        />
      )}
      {modalState === 'complete_transfer' && request && (
        <CompleteTransferModal
          isOpen
          request={request}
          onClose={() => setModalState(null)}
          onConfirm={async (remarks) => {
            const res = await markTransferComplete(request.id, remarks);
            if (res.success) setBanner({ ok: true, text: 'Stock transfer marked as completed.' });
            return res;
          }}
        />
      )}

      {/* Signed Document Preview Modal */}
      <SignedDocPreviewModal
        isOpen={Boolean(previewSignedDoc)}
        onClose={() => setPreviewSignedDoc(null)}
        storagePath={previewSignedDoc?.path || null}
        fileName={previewSignedDoc?.name || 'signed_approval.pdf'}
        approvalNo={previewSignedDoc?.approvalNo || request?.approval_no}
      />

      {/* Mark Bill Missing Modal (Entry Account / Admin) */}
      {request && (
        <MarkBillMissingModal
          isOpen={showBillMissingModal}
          onClose={() => setShowBillMissingModal(false)}
          request={request}
        />
      )}
    </div>
  );
};
