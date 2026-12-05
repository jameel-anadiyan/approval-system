import React, { useState, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { RequestRecord, isDisbursementAssociated, isNonCashRequestType } from '../../types/database';
import { formatINR, formatINRWhole, formatISTDate, typeOf } from '../../lib/formatters';
import { useRequests } from '../../context/RequestContext';
import { useAuth } from '../../context/AuthContext';
import { canHeadChangeRoute } from '../../lib/workflow';
import { StatusBadge, TypeBadge } from '../common/StatusBadge';
import { ChevronRight, Paperclip, Mic, ShieldAlert, Store, UserCheck, HelpCircle, Tag, Trash2, PackageCheck, Truck, Landmark, Banknote, AlertTriangle, ArrowLeftRight, Clock, Users, Eye } from 'lucide-react';
import { BillMissingBanner } from './BillMissingBanner';
import { ExhibitionHistoryCardTrigger } from './ExhibitionHistoryBanner';
import { ChangeRouteModal } from '../portals/ChangeRouteModal';
import { DocumentPreviewModal, type DocumentPreviewItem } from './DocumentPreviewModal';
import { getExhibitionPerDayMetrics } from './TypedRequestFields';

interface RequestCardProps {
  request: RequestRecord;
  showDepartment?: boolean;
  /** Bulk-approve mode: renders a checkbox instead of navigating on checkbox click. */
  selectable?: boolean;
  selected?: boolean;
  onToggleSelect?: (id: string) => void;
}

export const RequestCard: React.FC<RequestCardProps> = ({
  request,
  showDepartment = true,
  selectable = false,
  selected = false,
  onToggleSelect,
}) => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { threshold, deleteSpecificRequest, headChangeRoute } = useRequests();
  const [showChangeRouteModal, setShowChangeRouteModal] = useState(false);
  const [showDocPreview, setShowDocPreview] = useState(false);
  const cardScrollYRef = useRef<number | null>(null);
  const rType = typeOf(request);
  const isPettyCash = rType === 'petty_cash';
  const isHighValue = rType === 'general' && request.amount > threshold;
  const showHeadChangeRoute = canHeadChangeRoute(request, user, threshold);

  // Discount details pre-calculation for card display
  const isDiscount = rType === 'discount';
  const discDetails = request.details;
  const discBefore = Number(discDetails?.before_amount || 0);
  const discAfter = Number(discDetails?.after_amount || 0);
  const discValue = Number(
    discDetails?.discount_amount ??
      (discBefore > 0 && discAfter >= 0 ? discBefore - discAfter : request.amount)
  );
  const discPct =
    discDetails?.discount_pct !== undefined && discDetails?.discount_pct !== null && !isNaN(Number(discDetails.discount_pct))
      ? Number(discDetails.discount_pct)
      : discBefore > 0
      ? (discValue / discBefore) * 100
      : 0;

  // Collect documents & signed packets for instant preview on the card
  const documentFiles = useMemo(
    () => (request.files || []).filter((f) => f.kind === 'document'),
    [request.files]
  );
  const signedFiles = useMemo(
    () => request.signed_files || [],
    [request.signed_files]
  );

  const previewItems: DocumentPreviewItem[] = useMemo(() => {
    const items: DocumentPreviewItem[] = [];

    documentFiles.forEach((f) => {
      const lower = f.original_name.toLowerCase();
      const badge = f.mime_type?.includes('pdf') || lower.endsWith('.pdf')
        ? 'PDF'
        : lower.match(/\.(xls|xlsx|csv)$/i)
        ? 'Excel'
        : lower.match(/\.(doc|docx|rtf)$/i)
        ? 'Word'
        : 'Image';
      items.push({
        id: f.id,
        name: f.original_name,
        storagePath: f.storage_path,
        publicUrl: f.public_url,
        bucket: 'request-files',
        mimeType: f.mime_type,
        sizeBytes: f.size_bytes,
        pageCount: f.page_count,
        badge,
      });
    });

    signedFiles.forEach((s) => {
      items.push({
        id: s.id,
        name: s.file_name || 'Signed_Approval_Packet.pdf',
        storagePath: s.storage_path,
        bucket: 'signed-documents',
        mimeType: 'application/pdf',
        pageCount: s.page_count,
        badge: 'Signed Seal',
      });
    });

    return items;
  }, [documentFiles, signedFiles]);

  const isApprovalQueueStage = ['pending_head_approval', 'pending_head_review', 'pending_admin_approval'].includes(
    request.status
  );
  const pendingConsultations = (request.consultations || []).filter((c) => c.status === 'pending');
  const hasPendingConsultationInApproval = isApprovalQueueStage && pendingConsultations.length > 0;

  const _docCount =
    request.files?.filter((f) => f.kind === 'document' && f.original_name !== 'Petty_Cash_Form_Below_1000.pdf')
      .length || 0;
  const hasVoiceNote = request.files?.some((f) => f.kind === 'voice_note');
  const latestClarification = (request.disbursement_clarifications || [])[0];
  const isPendingClarification =
    request.status === 'approved' &&
    latestClarification?.status === 'pending_head';

  const handleDelete = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const reqNo = request.request_no || 'this draft';
    if (!confirm(`Are you sure you want to PERMANENTLY DELETE ${reqNo}?\n\nThis will completely remove it from all departments, including disbursement and clerk queues.`)) {
      return;
    }
    await deleteSpecificRequest(request.id);
  };

  const cardSurfaceClass = selected
    ? 'bg-white border-brand-500 ring-2 ring-brand-200'
    : hasPendingConsultationInApproval
    ? 'bg-amber-50/90 border-2 border-amber-400 hover:border-amber-500 ring-2 ring-amber-200/50'
    : isPettyCash
    ? 'bg-teal-50/55 border-2 border-teal-300 hover:border-teal-500'
    : 'bg-white border-slate-200/90 hover:border-brand-300';

  return (
    <div
      onClick={() => navigate(`/requests/${request.id}`)}
      className={`rounded-2xl border p-4 sm:p-5 hover:shadow-md transition-all cursor-pointer relative group flex flex-col justify-between gap-3 ${cardSurfaceClass}`}
    >
      {/* Top Header: Request No & Status Badge */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          {selectable && (
            <input
              type="checkbox"
              id={`select-${request.id}`}
              aria-label={`Select ${request.request_no || request.title}`}
              checked={selected}
              onClick={(e) => e.stopPropagation()}
              onChange={() => onToggleSelect?.(request.id)}
              className="w-4 h-4 rounded border-slate-300 accent-brand-600 cursor-pointer"
            />
          )}
          <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200">
            {request.request_no || 'DRAFT'}
          </span>
          <TypeBadge type={rType} />
          {request.route && (
            <span
              className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                request.route === 'A'
                  ? 'bg-blue-50 text-blue-700 border border-blue-200'
                  : 'bg-purple-50 text-purple-700 border border-purple-200'
              }`}
            >
              Route {request.route}
            </span>
          )}
          {isHighValue && (
            <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200">
              <ShieldAlert className="w-3 h-3 text-amber-600" />
              Above {formatINRWhole(threshold)}
            </span>
          )}
          {hasPendingConsultationInApproval && (
            <span className="inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-md bg-amber-200/90 text-amber-950 border border-amber-400">
              <Users className="w-3 h-3 text-amber-800" />
              Consultation Pending ({pendingConsultations.length})
            </span>
          )}
          {isPendingClarification && (
            <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300">
              <HelpCircle className="w-3 h-3 text-amber-600" />
              Clarification Needed
            </span>
          )}
          {request.category_name && (
            <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200">
              <Tag className="w-3 h-3" />
              {request.category_name}
            </span>
          )}
          {request.is_bill_missing && (
            <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-rose-100 text-rose-900 border border-rose-300 animate-pulse">
              <AlertTriangle className="w-3 h-3 text-rose-600" />
              {request.bill_missing_status === 'submitted' ? 'Bill Submitted' : 'Bill Missing'}
            </span>
          )}
          {isDisbursementAssociated(rType) && (
            <span
              className={`inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-md ${
                request.disbursement_mode === 'bank'
                  ? request.bank_account_no
                    ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                    : 'bg-amber-50 text-amber-800 border border-amber-200'
                  : request.disbursement_mode === 'cash'
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-slate-100 text-slate-600 border border-slate-200'
              }`}
            >
              {request.disbursement_mode === 'bank' ? (
                <>
                  <Landmark className="w-3 h-3 text-indigo-600" />
                  <span>{request.bank_account_no ? (request.bank_name ? `Bank: ${request.bank_name}` : 'Bank Transfer') : 'Bank (Details Later)'}</span>
                </>
              ) : request.disbursement_mode === 'cash' ? (
                <>
                  <Banknote className="w-3 h-3 text-emerald-600" />
                  <span>Cash</span>
                </>
              ) : (
                <>
                  <HelpCircle className="w-3 h-3 text-slate-400" />
                  <span>Not Decided Yet</span>
                </>
              )}
            </span>
          )}
          {rType === 'stock_transfer' && request.status === 'approved' && (
            request.transfer_completed_at ? (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200">
                <PackageCheck className="w-3 h-3" />
                Transfer Completed
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200">
                <Truck className="w-3 h-3" />
                Awaiting Transfer
              </span>
            )
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <StatusBadge status={request.status} requestType={rType} size="sm" />
          {user?.role === 'admin' && (
            <button
              type="button"
              id={`delete-card-${request.id}`}
              onClick={handleDelete}
              className="p-1 text-slate-300 hover:text-rose-600 hover:bg-rose-50 rounded-md transition-colors opacity-0 group-hover:opacity-100 focus:opacity-100 cursor-pointer"
              title="Permanently delete request"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Main Content: Title & Notes preview */}
      <div>
        <h3
          className={`text-sm sm:text-base transition-colors line-clamp-2 leading-snug ${
            isPettyCash
              ? 'font-extrabold text-teal-800 group-hover:text-teal-950'
              : 'font-semibold text-slate-900 group-hover:text-indigo-600'
          }`}
        >
          {request.title}
        </h3>
        {request.notes && (
          <p className="text-xs text-slate-500 line-clamp-1 mt-1 leading-relaxed">
            {request.notes}
          </p>
        )}
      </div>

      {/* Consultation Pending list in tile details */}
      {hasPendingConsultationInApproval && (
        <div className="p-2.5 rounded-xl bg-amber-100/80 border border-amber-300 space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-amber-950 uppercase tracking-wide">
            <Clock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
            <span>Consultation Pending ({pendingConsultations.length})</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {pendingConsultations.map((c) => {
              const hName = c.head_name || c.head?.full_name || 'Department Head';
              return (
                <span
                  key={c.id}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white/95 border border-amber-300 text-[11px] font-semibold text-amber-950 shadow-2xs"
                >
                  <UserCheck className="w-3 h-3 text-amber-700 shrink-0" />
                  <span>{hName}</span>
                  {c.department_name && (
                    <span className="text-[10px] font-normal text-amber-800">({c.department_name})</span>
                  )}
                </span>
              );
            })}
          </div>
        </div>
      )}

      {request.is_bill_missing && (
        <div onClick={(e) => e.stopPropagation()}>
          <BillMissingBanner request={request} compact />
        </div>
      )}

      {/* Exhibition Per-Day Metrics Strip on Card */}
      {rType === 'exhibition' && (() => {
        const exh = getExhibitionPerDayMetrics(request);
        if (exh.perDayAmount <= 0) return null;
        return (
          <div className="rounded-xl bg-indigo-50/80 border border-indigo-200/90 p-2 sm:p-2.5 my-0.5 grid grid-cols-3 gap-1.5 sm:gap-2 text-center shadow-2xs">
            <div className="min-w-0 bg-white/85 rounded-lg p-1 border border-indigo-100">
              <span className="text-[10px] uppercase font-bold text-slate-400 block truncate">Total Event</span>
              <span className="text-xs font-bold text-slate-800 truncate block">
                {formatINR(exh.totalAmount)}
              </span>
            </div>
            <div className="min-w-0 bg-white/85 rounded-lg p-1 border border-indigo-100">
              <span className="text-[10px] uppercase font-bold text-slate-400 block truncate">Duration</span>
              <span className="text-xs font-bold text-indigo-800 truncate block">
                {exh.totalDays} {exh.totalDays === 1 ? 'Day' : 'Days'}
              </span>
            </div>
            <div className="min-w-0 bg-emerald-50 rounded-lg p-1 border border-emerald-200">
              <span className="text-[10px] uppercase font-extrabold text-emerald-800 block truncate">Per Day</span>
              <span className="text-xs font-black text-emerald-900 truncate block font-mono">
                {formatINR(exh.perDayAmount)}
              </span>
            </div>
          </div>
        );
      })()}
      {rType === 'exhibition' && <ExhibitionHistoryCardTrigger request={request} />}

      {/* Discount Metrics Strip on Card: Before, After, Percentage, and Discount Value */}
      {isDiscount && (
        <div className="rounded-xl bg-amber-50/90 border border-amber-200/90 p-2 sm:p-2.5 my-0.5 grid grid-cols-4 gap-1.5 sm:gap-2 text-center shadow-2xs">
          <div className="min-w-0 bg-white/80 rounded-lg p-1 border border-amber-100">
            <span className="text-[10px] uppercase font-bold text-slate-400 block truncate">Before</span>
            <span className="text-xs font-bold text-slate-800 truncate block">
              {discBefore > 0 ? formatINR(discBefore) : '—'}
            </span>
          </div>
          <div className="min-w-0 bg-white/80 rounded-lg p-1 border border-amber-100">
            <span className="text-[10px] uppercase font-bold text-slate-400 block truncate">After</span>
            <span className="text-xs font-bold text-slate-800 truncate block">
              {discAfter > 0 ? formatINR(discAfter) : '—'}
            </span>
          </div>
          <div className="min-w-0 bg-amber-100/90 rounded-lg p-1 border border-amber-300">
            <span className="text-[10px] uppercase font-black text-amber-900 block truncate">Discount %</span>
            <span className="text-xs font-black text-amber-950 truncate block">
              {discPct > 0 ? `${discPct.toFixed(1)}%` : '—'}
            </span>
          </div>
          <div className="min-w-0 bg-emerald-50 rounded-lg p-1 border border-emerald-200">
            <span className="text-[10px] uppercase font-bold text-emerald-800 block truncate">Discount Value</span>
            <span className="text-xs font-black text-emerald-900 truncate block">
              {formatINR(discValue)}
            </span>
          </div>
        </div>
      )}

      {/* Footer: Amount & Metadata */}
      <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
        <div>
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            {isDiscount ? 'Discount Value' : rType === 'stock_transfer' ? 'Total MRP' : 'Amount'}
          </div>
          <div className="font-bold text-slate-900 text-base font-display flex items-center gap-1.5">
            {isNonCashRequestType(rType) ? (
              <span className="text-xs text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">Non-Cash</span>
            ) : isDiscount ? (
              <>
                <span>{formatINR(discValue)}</span>
                {discPct > 0 && (
                  <span className="text-[11px] font-black px-1.5 py-0.2 rounded-md bg-amber-100 text-amber-900 border border-amber-300">
                    {discPct.toFixed(1)}%
                  </span>
                )}
              </>
            ) : (
              formatINR(request.amount)
            )}
          </div>
        </div>

        <div className="text-right">
          <div className="font-medium text-slate-700">
            {request.requester_name}
            {showDepartment && request.department && (
              <span className="text-slate-400 font-normal"> • {request.department.code}</span>
            )}
          </div>
          {request.owner_head_name && (
            <div className="text-[11px] text-indigo-700 font-medium flex items-center justify-end gap-1 mt-0.5">
              <UserCheck className="w-3 h-3 text-indigo-500 shrink-0" />
              <span>Head: <strong className="font-semibold text-slate-800">{request.owner_head_name}</strong></span>
            </div>
          )}
          {request.regional_head_name && (
            <div className="text-[11px] text-cyan-800 font-medium flex items-center justify-end gap-1 mt-0.5">
              <UserCheck className="w-3 h-3 text-cyan-600 shrink-0" />
              <span>Regional: <strong className="font-semibold text-slate-800">{request.regional_head_name}</strong></span>
            </div>
          )}
          {request.shop_name && (
            <div className="text-[11px] text-slate-500 flex items-center justify-end gap-1">
              <Store className="w-3 h-3" />
              {request.shop_name}
            </div>
          )}
          <div className="text-[11px] text-slate-400">
            {formatISTDate(request.submitted_at || request.created_at, false)}
          </div>
        </div>
      </div>

      {/* Attachments indicators & Actions */}
      <div className="flex items-center justify-between text-slate-400 pt-1 text-[11px] gap-2 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          {previewItems.length > 0 ? (
            <button
              type="button"
              id={`card-preview-doc-${request.id}`}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                // Record the exact page scroll offset when opening preview from this card
                cardScrollYRef.current =
                  window.scrollY ??
                  document.documentElement.scrollTop ??
                  document.body.scrollTop ??
                  0;
                setShowDocPreview(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 hover:text-indigo-800 border border-indigo-200/90 font-bold text-xs transition-all shadow-2xs hover:shadow-xs active:scale-95 cursor-pointer"
              title="Preview attached documents, bills, or invoices"
            >
              <Eye className="w-3.5 h-3.5 text-indigo-600" />
              <span>Preview Doc</span>
              <span className="px-1.5 py-0.2 rounded-full bg-indigo-200/70 text-indigo-900 text-[10px] font-black">
                {previewItems.length}
              </span>
            </button>
          ) : (
            <span className="text-[11px] text-slate-400 flex items-center gap-1">
              <Paperclip className="w-3 h-3 text-slate-300" />
              <span>No docs</span>
            </span>
          )}
          {hasVoiceNote && (
            <span className="flex items-center gap-0.5 text-indigo-600 font-medium">
              <Mic className="w-3.5 h-3.5" />
              <span>Voice</span>
            </span>
          )}
          {request.approval_no && (
            <span className="font-mono text-emerald-700 font-semibold bg-emerald-50 px-1.5 py-0.5 rounded-sm">
              {request.approval_no}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {showHeadChangeRoute && (
            <button
              type="button"
              id={`card-change-route-${request.id}`}
              onClick={(e) => {
                e.stopPropagation();
                setShowChangeRouteModal(true);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-bold text-[11px] transition-colors cursor-pointer"
            >
              <ArrowLeftRight className="w-3 h-3 text-indigo-600" />
              <span>Change Route to {request.status === 'pending_head_approval' ? 'A' : 'B'}</span>
            </button>
          )}
          <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-indigo-500 group-hover:translate-x-0.5 transition-all" />
        </div>
      </div>

      {showChangeRouteModal && (
        <div onClick={(e) => e.stopPropagation()}>
          <ChangeRouteModal
            isOpen={true}
            onClose={() => setShowChangeRouteModal(false)}
            request={request}
            onChangeRoute={async (newRoute, rm, v) => {
              const res = await headChangeRoute(request.id, newRoute, rm, v);
              if (!res.success) throw new Error(res.error || 'Failed to change route');
            }}
          />
        </div>
      )}

      {showDocPreview && previewItems.length > 0 && (
        <div onClick={(e) => e.stopPropagation()}>
          <DocumentPreviewModal
            isOpen={showDocPreview}
            onClose={() => {
              const savedY = cardScrollYRef.current;
              setShowDocPreview(false);
              if (typeof savedY === 'number') {
                window.scrollTo({ top: savedY, behavior: 'instant' as ScrollBehavior });
                requestAnimationFrame(() => {
                  window.scrollTo({ top: savedY, behavior: 'instant' as ScrollBehavior });
                  const card = document.getElementById(`request-card-${request.id}`);
                  if (card && Math.abs((window.scrollY || 0) - savedY) > 80) {
                    card.scrollIntoView({ block: 'nearest', behavior: 'instant' as ScrollBehavior });
                  }
                });
                setTimeout(() => {
                  window.scrollTo({ top: savedY, behavior: 'instant' as ScrollBehavior });
                }, 50);
              }
            }}
            files={previewItems}
            title={`Request ${request.request_no || ''} · ${request.title}`}
            approvalNo={request.approval_no}
            request={request}
          />
        </div>
      )}
    </div>
  );
};
