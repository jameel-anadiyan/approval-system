import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { RequestRecord } from '../../types/database';
import { formatINR, formatISTDate } from '../../lib/formatters';
import {
  useExhibitionHistoryMatches,
  type ExhibitionMatchKind,
  type MatchedExhibitionHistoryItem,
} from '../../lib/exhibitionHistory';
import { StatusBadge } from '../common/StatusBadge';
import { Modal } from '../common/Modal';
import {
  History,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Store,
  CalendarDays,
  Phone,
  Landmark,
  FileCheck2,
  Sparkles,
  TrendingUp,
  TrendingDown,
  Minus,
} from 'lucide-react';

const REASON_STYLE: Record<ExhibitionMatchKind, string> = {
  event_name: 'bg-violet-100 text-violet-900 border-violet-300',
  organiser_contact: 'bg-cyan-100 text-cyan-900 border-cyan-300',
  bank_account: 'bg-indigo-100 text-indigo-900 border-indigo-300',
  gstin: 'bg-amber-100 text-amber-950 border-amber-300',
};

const REASON_ICON: Record<ExhibitionMatchKind, React.ComponentType<{ className?: string }>> = {
  event_name: Sparkles,
  organiser_contact: Phone,
  bank_account: Landmark,
  gstin: FileCheck2,
};

function formatSignedDiff(diff: number, pct: number | null, suffix = ''): {
  label: string;
  subLabel: string;
  toneClass: string;
  Icon: React.ComponentType<{ className?: string }>;
} {
  if (Math.abs(diff) < 0.01) {
    return {
      label: `${formatINR(0)}${suffix}`,
      subLabel: 'Same as previous',
      toneClass: 'bg-slate-100 border-slate-200 text-slate-800',
      Icon: Minus,
    };
  }
  if (diff > 0) {
    const pctText = pct !== null ? ` (+${pct.toFixed(1)}% higher)` : ' (Higher than previous)';
    return {
      label: `+${formatINR(diff)}${suffix}`,
      subLabel: `Now is higher${pctText}`,
      toneClass: 'bg-rose-50 border-rose-200 text-rose-900',
      Icon: TrendingUp,
    };
  }
  const absDiff = Math.abs(diff);
  const pctText = pct !== null ? ` (${pct.toFixed(1)}% lower)` : ' (Lower than previous)';
  return {
    label: `-${formatINR(absDiff)}${suffix}`,
    subLabel: `Now is lower${pctText}`,
    toneClass: 'bg-emerald-50 border-emerald-200 text-emerald-900',
    Icon: TrendingDown,
  };
}

const MatchedEventsList: React.FC<{
  matches: MatchedExhibitionHistoryItem[];
  onNavigate?: () => void;
}> = ({ matches, onNavigate }) => {
  const navigate = useNavigate();

  return (
    <div className="space-y-3">
      {matches.map((m) => {
        const totalDiffMeta = formatSignedDiff(m.amountDiff, m.amountDiffPct);
        const perDayDiffMeta = formatSignedDiff(m.perDayDiff, m.perDayDiffPct, '/day');
        const prevDates =
          m.request.details?.event_dates ||
          formatISTDate(m.request.decided_at || m.request.submitted_at || m.request.created_at, false);

        return (
          <div
            key={m.request.id}
            className="rounded-2xl bg-white border border-amber-200/90 p-4 shadow-2xs space-y-3"
          >
            {/* Header Row: Previous Event Name, Status, Open Link */}
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200">
                    {m.request.approval_no || m.request.request_no || 'PREV-EVENT'}
                  </span>
                  <StatusBadge status={m.request.status} requestType="exhibition" size="sm" />
                </div>
                <h4 className="text-sm font-extrabold text-slate-900 font-display break-words">
                  {m.eventName}
                </h4>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
                  <span className="inline-flex items-center gap-1">
                    <Store className="w-3 h-3 text-slate-400" />
                    <strong className="text-slate-800">{m.shopName}</strong>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <CalendarDays className="w-3 h-3 text-slate-400" />
                    <span>{prevDates}</span>
                    <span className="font-bold text-indigo-700">
                      ({m.prevTotalDays} {m.prevTotalDays === 1 ? 'Day' : 'Days'})
                    </span>
                  </span>
                  {m.request.details?.organiser_contact && (
                    <span className="inline-flex items-center gap-1">
                      <Phone className="w-3 h-3 text-slate-400" />
                      <span>{m.request.details.organiser_contact}</span>
                    </span>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onNavigate?.();
                  navigate(`/requests/${m.request.id}`);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shrink-0 self-start transition-colors cursor-pointer"
              >
                <span>Open Previous</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Match Reason Pills */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mr-0.5">
                Matched By:
              </span>
              {m.reasons.map((reason, idx) => {
                const RIcon = REASON_ICON[reason.kind];
                return (
                  <span
                    key={`${reason.kind}-${idx}`}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-bold ${REASON_STYLE[reason.kind]}`}
                  >
                    <RIcon className="w-3 h-3 shrink-0" />
                    <span>{reason.label}:</span>
                    <span className="font-mono font-extrabold">{reason.detail}</span>
                  </span>
                );
              })}
            </div>

            {/* Amount & Per-Day Comparison Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
              {/* Total Amount Comparison Box */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2">
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                  Total Event Amount Comparison
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="bg-white rounded-lg p-2 border border-slate-200/80">
                    <span className="text-[10px] text-slate-400 font-bold block uppercase">
                      Previous ({m.prevTotalDays}d)
                    </span>
                    <span className="text-sm font-extrabold font-mono text-slate-800 block mt-0.5">
                      {formatINR(m.prevTotalAmount)}
                    </span>
                  </div>
                  <div className="bg-white rounded-lg p-2 border border-indigo-200/90">
                    <span className="text-[10px] text-indigo-600 font-bold block uppercase">
                      Now ({m.nowTotalDays}d)
                    </span>
                    <span className="text-sm font-extrabold font-mono text-indigo-950 block mt-0.5">
                      {formatINR(m.nowTotalAmount)}
                    </span>
                  </div>
                </div>
                <div
                  className={`rounded-lg border px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs ${totalDiffMeta.toneClass}`}
                >
                  <span className="font-semibold text-[11px]">{totalDiffMeta.subLabel}</span>
                  <span className="inline-flex items-center gap-1 font-mono font-black text-xs shrink-0">
                    <totalDiffMeta.Icon className="w-3.5 h-3.5" />
                    <span>{totalDiffMeta.label}</span>
                  </span>
                </div>
              </div>

              {/* Per-Day Amount Comparison Box */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2">
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                  Per-Day Amount Comparison
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="bg-white rounded-lg p-2 border border-slate-200/80">
                    <span className="text-[10px] text-slate-400 font-bold block uppercase">
                      Previous Per Day
                    </span>
                    <span className="text-sm font-extrabold font-mono text-slate-800 block mt-0.5">
                      {formatINR(m.prevPerDayAmount)}/d
                    </span>
                    <span className="text-[10px] text-slate-400 font-mono block truncate">
                      {formatINR(m.prevTotalAmount)} ÷ {m.prevTotalDays}d
                    </span>
                  </div>
                  <div className="bg-white rounded-lg p-2 border border-indigo-200/90">
                    <span className="text-[10px] text-indigo-600 font-bold block uppercase">
                      Now Per Day
                    </span>
                    <span className="text-sm font-extrabold font-mono text-indigo-950 block mt-0.5">
                      {formatINR(m.nowPerDayAmount)}/d
                    </span>
                    <span className="text-[10px] text-indigo-600/80 font-mono block truncate">
                      {formatINR(m.nowTotalAmount)} ÷ {m.nowTotalDays}d
                    </span>
                  </div>
                </div>
                <div
                  className={`rounded-lg border px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs ${perDayDiffMeta.toneClass}`}
                >
                  <span className="font-semibold text-[11px]">{perDayDiffMeta.subLabel}</span>
                  <span className="inline-flex items-center gap-1 font-mono font-black text-xs shrink-0">
                    <perDayDiffMeta.Icon className="w-3.5 h-3.5" />
                    <span>{perDayDiffMeta.label}</span>
                  </span>
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};

/**
 * Full prominent alert banner shown on RequestDetailPage when matching past Exhibition / Event
 * history exists (visible to Department Head, Admin, and Regional Head).
 */
export const ExhibitionHistoryBanner: React.FC<{ request: RequestRecord }> = ({ request }) => {
  const matches = useExhibitionHistoryMatches(request);
  const [expanded, setExpanded] = useState(false);

  if (matches.length === 0) return null;

  const uniqueKinds = Array.from(
    new Set(matches.flatMap((m) => m.reasons.map((r) => r.label)))
  );

  return (
    <div
      id="exhibition-history-banner"
      className="mb-4 rounded-2xl bg-linear-to-r from-amber-50 via-violet-50/60 to-amber-50/80 border-2 border-amber-300 p-4 sm:p-5 shadow-xs space-y-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-600 text-white flex items-center justify-center shrink-0 shadow-xs">
            <History className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-extrabold text-amber-950 font-display">
                Previously Done Event / Exhibition History Found
              </h3>
              <span className="px-2 py-0.5 rounded-full bg-amber-600 text-white text-[11px] font-black">
                {matches.length} {matches.length === 1 ? 'Match' : 'Matches'}
              </span>
            </div>
            <p className="text-xs text-amber-900/90 mt-0.5 font-medium">
              Matched with past exhibition records via{' '}
              <strong>{uniqueKinds.join(' · ')}</strong>. Click Show History to compare previous event amounts and per-day rates with now.
            </p>
          </div>
        </div>

        <button
          type="button"
          id="exhibition-show-history-btn"
          onClick={() => setExpanded((prev) => !prev)}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shadow-xs shrink-0 self-start sm:self-auto transition-colors cursor-pointer"
        >
          <History className="w-3.5 h-3.5" />
          <span>{expanded ? 'Hide History' : `Show History (${matches.length})`}</span>
          {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      </div>

      {expanded && <MatchedEventsList matches={matches} />}
    </div>
  );
};

/**
 * Compact indicator + "Show History" modal trigger for RequestCard & Waitlist cards
 * (visible only to Department Head, Admin, and Regional Head when matches exist).
 */
export const ExhibitionHistoryCardTrigger: React.FC<{ request: RequestRecord }> = ({ request }) => {
  const matches = useExhibitionHistoryMatches(request);
  const [openModal, setOpenModal] = useState(false);

  if (matches.length === 0) return null;

  return (
    <div onClick={(e) => e.stopPropagation()}>
      <div className="rounded-xl bg-amber-50/95 border border-amber-300 px-3 py-2 flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-950">
          <History className="w-3.5 h-3.5 text-amber-700 shrink-0" />
          <span>
            Previously Done Event History ({matches.length}{' '}
            {matches.length === 1 ? 'match' : 'matches'})
          </span>
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setOpenModal(true);
          }}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-extrabold shadow-2xs transition-colors cursor-pointer"
        >
          <History className="w-3 h-3" />
          <span>Show History</span>
        </button>
      </div>

      <Modal
        isOpen={openModal}
        onClose={() => setOpenModal(false)}
        title={`Previous Event History · ${request.details?.event_name || request.title}`}
        description={`${matches.length} matched previous exhibition/event request(s) found. Compare past event total and per-day amounts with the current request.`}
        maxWidth="2xl"
      >
        <div className="max-h-[70vh] overflow-y-auto pr-1">
          <MatchedEventsList matches={matches} onNavigate={() => setOpenModal(false)} />
        </div>
      </Modal>
    </div>
  );
};
