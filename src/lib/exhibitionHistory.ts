import { useEffect, useMemo, useState } from 'react';
import type { AppRole, RequestRecord } from '../types/database';
import { useAuth } from '../context/AuthContext';
import { useRequests } from '../context/RequestContext';
import { supabase } from './supabase';
import { getExhibitionShopName, typeOf } from './formatters';
import { getExhibitionPerDayMetrics } from '../components/requests/TypedRequestFields';

export type ExhibitionMatchKind =
  | 'event_name'
  | 'organiser_contact'
  | 'bank_account'
  | 'gstin';

export interface ExhibitionMatchReason {
  kind: ExhibitionMatchKind;
  label: string;
  detail: string;
}

export interface MatchedExhibitionHistoryItem {
  request: RequestRecord;
  eventName: string;
  shopName: string;
  reasons: ExhibitionMatchReason[];
  score: number;
  /** Previous event metrics */
  prevTotalAmount: number;
  prevTotalDays: number;
  prevPerDayAmount: number;
  /** Current request metrics */
  nowTotalAmount: number;
  nowTotalDays: number;
  nowPerDayAmount: number;
  /** Differences: positive = current is higher than previous; negative = current is lower */
  amountDiff: number;
  amountDiffPct: number | null;
  perDayDiff: number;
  perDayDiffPct: number | null;
}

export function canViewExhibitionHistory(role?: AppRole | null): boolean {
  return role === 'admin' || role === 'head' || role === 'regional_head';
}

// ───────────────────────── Normalization & Fuzzy Helpers ─────────────────────────

const STRUCTURAL_STOP_WORDS = new Set([
  'exhibition',
  'exhibitions',
  'exibition',
  'exhibhition',
  'exibhition',
  'event',
  'events',
  'sponsorship',
  'sponsor',
  'promotion',
  'promotional',
  'stall',
  'stalls',
  'approval',
  'request',
  'the',
  'and',
  'for',
  'with',
  'from',
  'into',
  'near',
  'opp',
  'of',
  'in',
  'at',
  'on',
  'to',
  'by',
]);

const GENERIC_INDUSTRY_WORDS = new Set([
  'gold',
  'diamond',
  'diamonds',
  'jewellery',
  'jewelry',
  'jewels',
  'jewel',
  'swa',
  'bridal',
  'wedding',
  'fashion',
  'lifestyle',
  'expo',
  'expos',
  'fair',
  'fairs',
  'fest',
  'festival',
  'show',
  'mela',
  'pavilion',
  'edition',
  'season',
  'annual',
  'grand',
  'mega',
  'special',
  'trade',
  'india',
  'indian',
  'jan',
  'feb',
  'mar',
  'apr',
  'may',
  'jun',
  'jul',
  'aug',
  'sep',
  'sept',
  'oct',
  'nov',
  'dec',
  'january',
  'february',
  'march',
  'april',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
]);

const ORGANISER_STOP_WORDS = new Set([
  'mr',
  'mrs',
  'ms',
  'dr',
  'shri',
  'smt',
  'team',
  'event',
  'events',
  'organiser',
  'organizer',
  'organisers',
  'organizers',
  'contact',
  'mob',
  'mobile',
  'ph',
  'phone',
  'tel',
  'no',
  'pvt',
  'ltd',
  'limited',
  'llp',
  'inc',
  'co',
  'company',
  'group',
  'associates',
  'media',
  'communications',
  'productions',
  'india',
  'the',
  'and',
]);

const INVALID_GST_VALUES = new Set([
  'NA',
  'N/A',
  'NIL',
  'NONE',
  'NO',
  'NULL',
  'UNREGISTERED',
  'NOTAPPLICABLE',
  'NOTPROVIDED',
  'PENDING',
  '0',
  '-',
]);

export function extractEventName(r: Pick<RequestRecord, 'title' | 'details'>): string {
  const fromDetails = typeof r.details?.event_name === 'string' ? r.details.event_name.trim() : '';
  if (fromDetails) return fromDetails;
  return (r.title || '').replace(/^exhibition\s*:\s*/i, '').trim();
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  if (Math.abs(a.length - b.length) > 4) return Math.abs(a.length - b.length);

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

function diceBigrams(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const counts = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i++) {
    const bg = a.slice(i, i + 2);
    counts.set(bg, (counts.get(bg) || 0) + 1);
  }
  let intersection = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const bg = b.slice(i, i + 2);
    const c = counts.get(bg) || 0;
    if (c > 0) {
      counts.set(bg, c - 1);
      intersection++;
    }
  }
  return (2 * intersection) / (a.length - 1 + (b.length - 1));
}

function wordsSpellMatch(w1: string, w2: string): boolean {
  if (w1 === w2) return true;
  const minLen = Math.min(w1.length, w2.length);
  const maxLen = Math.max(w1.length, w2.length);
  if (minLen < 3) return false;

  // Prefix / suffix stem match for words like utsav/utsavam, jewel/jewellery
  if (minLen >= 4 && (w1.startsWith(w2) || w2.startsWith(w1)) && minLen / maxLen >= 0.72) {
    return true;
  }

  const dist = levenshtein(w1, w2);
  if (maxLen <= 4) return dist === 0;
  if (maxLen <= 6) return dist <= 1;
  if (maxLen <= 10) return dist <= 2;
  return dist <= 3;
}

function tokenizeEventName(raw: string): { core: string[]; anchors: string[]; compact: string } {
  const cleaned = raw
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return { core: [], anchors: [], compact: '' };

  const allTokens = cleaned.split(' ').filter(Boolean);
  const core = allTokens.filter((t) => {
    if (t.length < 2) return false;
    if (STRUCTURAL_STOP_WORDS.has(t)) return false;
    if (/^20\d{2}$/.test(t)) return false; // standalone year e.g. 2025, 2026
    if (/^\d+(st|nd|rd|th)?$/.test(t)) return false; // edition numbers e.g. 1st, 2nd, 5
    return true;
  });

  const anchors = core.filter((t) => !GENERIC_INDUSTRY_WORDS.has(t));
  return {
    core,
    anchors,
    compact: core.join(' '),
  };
}

/**
 * Fuzzy event-name matcher ("if the event name match most spells and words like that").
 * Avoids false positives on generic industry words like "Gold & Diamond Exhibition" when city/brand differs.
 */
export function matchEventNames(nameA: string, nameB: string): { matched: boolean; similarityPct: number } {
  const a = tokenizeEventName(nameA);
  const b = tokenizeEventName(nameB);
  if (a.core.length === 0 || b.core.length === 0) {
    return { matched: false, similarityPct: 0 };
  }

  // Exact core match (e.g. "South Gold & Diamond Expo 2025" vs "South Gold & Diamond Expo 2026")
  if (a.compact === b.compact && a.compact.length >= 4) {
    return { matched: true, similarityPct: 100 };
  }

  // If both names have specific anchor words (city, brand, organizer, theme), at least one anchor must spell-match!
  if (a.anchors.length > 0 && b.anchors.length > 0) {
    let matchedAnchors = 0;
    const usedB = new Set<number>();
    for (const wa of a.anchors) {
      const idx = b.anchors.findIndex((wb, j) => !usedB.has(j) && wordsSpellMatch(wa, wb));
      if (idx !== -1) {
        usedB.add(idx);
        matchedAnchors++;
      }
    }
    if (matchedAnchors === 0) {
      return { matched: false, similarityPct: 0 };
    }
    // Single-anchor names (e.g. "Kochi Bridal Expo" vs "Kochi Wedding Show" where only "Kochi" is an anchor):
    // require either high overall core word overlap OR >= 2 anchors matched when multiple anchors exist.
    const minAnchors = Math.min(a.anchors.length, b.anchors.length);
    const anchorRecall = matchedAnchors / minAnchors;
    if (minAnchors >= 2 && anchorRecall < 0.5) {
      return { matched: false, similarityPct: 0 };
    }
  }

  // Count how many core tokens spell-match
  let matchedCore = 0;
  const usedCoreB = new Set<number>();
  for (const wa of a.core) {
    const idx = b.core.findIndex((wb, j) => !usedCoreB.has(j) && wordsSpellMatch(wa, wb));
    if (idx !== -1) {
      usedCoreB.add(idx);
      matchedCore++;
    }
  }

  const minCore = Math.min(a.core.length, b.core.length);
  const maxCore = Math.max(a.core.length, b.core.length);
  const recallShort = matchedCore / minCore;
  const recallLong = matchedCore / maxCore;
  const bigramSim = diceBigrams(a.compact, b.compact);

  // Single-word distinctive event name (e.g. "Kalyanotsavam 2025" vs "Kalyanotsavam 2026")
  if (minCore === 1 && maxCore === 1) {
    const singleOk = wordsSpellMatch(a.core[0], b.core[0]) && a.core[0].length >= 4;
    return {
      matched: singleOk,
      similarityPct: singleOk ? Math.max(85, Math.round(bigramSim * 100)) : 0,
    };
  }

  // Multi-word event names: require strong word spell-match AND/OR high character bigram similarity
  const wordMatchOk =
    matchedCore >= 2 &&
    recallShort >= 0.66 &&
    recallLong >= 0.5 &&
    // Guard against matching ONLY generic words when one side had an unmatched city/brand anchor
    !(
      (a.anchors.length > 0 && b.anchors.length === 0) ||
      (b.anchors.length > 0 && a.anchors.length === 0)
    );

  const charMatchOk =
    bigramSim >= 0.76 &&
    a.compact.length >= 6 &&
    b.compact.length >= 6 &&
    recallLong >= 0.5;

  if (wordMatchOk || charMatchOk) {
    const scorePct = Math.min(
      99,
      Math.round(Math.max(bigramSim * 100, ((recallShort * 0.6 + recallLong * 0.4) * 100)))
    );
    return { matched: true, similarityPct: Math.max(70, scorePct) };
  }

  return { matched: false, similarityPct: 0 };
}

function extractPhones(raw: string): string[] {
  const matches = raw.match(/(?:\+?\d[\d\s\-().]{7,16}\d)/g) || [];
  const out = new Set<string>();
  for (const m of matches) {
    let digits = m.replace(/\D/g, '');
    if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
    else if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
    if (digits.length >= 10 && !/^0+$/.test(digits)) {
      out.add(digits);
    }
  }
  return Array.from(out);
}

function extractEmails(raw: string): string[] {
  const matches = raw.toLowerCase().match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/g) || [];
  return Array.from(new Set(matches));
}

function extractOrganiserWords(raw: string): string[] {
  const withoutEmailsAndPhones = raw
    .toLowerCase()
    .replace(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/g, ' ')
    .replace(/\d+/g, ' ')
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!withoutEmailsAndPhones) return [];
  return withoutEmailsAndPhones
    .split(' ')
    .filter((w) => w.length >= 3 && !ORGANISER_STOP_WORDS.has(w));
}

export function matchOrganiserContact(
  rawA?: string | null,
  rawB?: string | null
): { matched: boolean; detail: string } {
  const a = (rawA || '').trim();
  const b = (rawB || '').trim();
  if (!a || !b || a === '-' || b === '-') return { matched: false, detail: '' };

  // 1. Phone number match
  const phonesA = extractPhones(a);
  const phonesB = new Set(extractPhones(b));
  for (const p of phonesA) {
    if (phonesB.has(p)) {
      return { matched: true, detail: `Phone ${p}` };
    }
  }

  // 2. Email match
  const emailsA = extractEmails(a);
  const emailsB = new Set(extractEmails(b));
  for (const em of emailsA) {
    if (emailsB.has(em)) {
      return { matched: true, detail: em };
    }
  }

  // 3. Organiser name / entity match
  const wordsA = extractOrganiserWords(a);
  const wordsB = extractOrganiserWords(b);
  if (wordsA.length > 0 && wordsB.length > 0) {
    if (wordsA.join(' ') === wordsB.join(' ') && wordsA.join(' ').length >= 4) {
      return { matched: true, detail: b };
    }
    let matchedWords = 0;
    const usedB = new Set<number>();
    for (const wa of wordsA) {
      const idx = wordsB.findIndex((wb, j) => !usedB.has(j) && wordsSpellMatch(wa, wb));
      if (idx !== -1) {
        usedB.add(idx);
        matchedWords++;
      }
    }
    const minLen = Math.min(wordsA.length, wordsB.length);
    const maxLen = Math.max(wordsA.length, wordsB.length);
    if (
      (minLen === 1 && maxLen === 1 && matchedWords === 1 && wordsA[0].length >= 5) ||
      (matchedWords >= 2 && matchedWords / minLen >= 0.75 && matchedWords / maxLen >= 0.6)
    ) {
      return { matched: true, detail: b };
    }
  }

  return { matched: false, detail: '' };
}

export function normalizeBankAccount(r: Pick<RequestRecord, 'bank_account_no' | 'details'>): string | null {
  const raw = String(r.bank_account_no || r.details?.bank_account_no || '').trim();
  if (!raw) return null;
  const cleaned = raw.replace(/[\s-]+/g, '').toUpperCase();
  if (cleaned.length < 6) return null;
  if (/^[0X*]+$/.test(cleaned)) return null;
  return cleaned;
}

export function normalizeGstin(gstin?: string | null): string | null {
  const raw = String(gstin || '').trim();
  if (!raw) return null;
  const cleaned = raw.replace(/[\s-]+/g, '').toUpperCase();
  if (INVALID_GST_VALUES.has(cleaned)) return null;
  if (cleaned.length < 10) return null;
  if (!/[A-Z]/.test(cleaned) || !/\d/.test(cleaned)) return null;
  return cleaned;
}

// ───────────────────────── Main History Matcher ─────────────────────────

/**
 * Finds all previously done / submitted Exhibition requests matching `target` by:
 * 1. Event name (fuzzy word & spelling match)
 * 2. Organiser contact (phone / email / organiser name)
 * 3. Disbursement bank account number (exact match)
 * 4. Organiser GSTIN (exact match)
 */
export function findMatchedExhibitionHistory(
  target: Pick<
    RequestRecord,
    'id' | 'title' | 'amount' | 'status' | 'submitted_at' | 'created_at' | 'bank_account_no' | 'details'
  >,
  pool: RequestRecord[]
): MatchedExhibitionHistoryItem[] {
  const targetName = extractEventName(target);
  const targetOrg = target.details?.organiser_contact ?? null;
  const targetBank = normalizeBankAccount(target);
  const targetGst = normalizeGstin(target.details?.organiser_gstin);
  const nowMetrics = getExhibitionPerDayMetrics(target);
  const targetTime = new Date(target.submitted_at || target.created_at || Date.now()).getTime();

  const matches: MatchedExhibitionHistoryItem[] = [];

  for (const cand of pool) {
    if (!cand || cand.id === target.id) continue;
    if (typeOf(cand) !== 'exhibition') continue;
    if (cand.status === 'draft' || cand.status === 'withdrawn') continue;

    const candTime = new Date(cand.submitted_at || cand.created_at || 0).getTime();
    const isPastOrApproved =
      cand.status === 'approved' ||
      cand.status === 'paid' ||
      candTime <= targetTime;

    if (!isPastOrApproved) continue;

    const reasons: ExhibitionMatchReason[] = [];
    let score = 0;

    // 1. Event Name fuzzy match
    const candName = extractEventName(cand);
    const nameMatch = matchEventNames(targetName, candName);
    if (nameMatch.matched) {
      reasons.push({
        kind: 'event_name',
        label: 'Event Name Match',
        detail: nameMatch.similarityPct === 100 ? 'Exact name' : `${nameMatch.similarityPct}% similar`,
      });
      score += nameMatch.similarityPct;
    }

    // 2. Organiser Contact match
    const orgMatch = matchOrganiserContact(targetOrg, cand.details?.organiser_contact);
    if (orgMatch.matched) {
      reasons.push({
        kind: 'organiser_contact',
        label: 'Organiser Contact Match',
        detail: orgMatch.detail,
      });
      score += 90;
    }

    // 3. Disbursement Bank Account Number exact match
    const candBank = normalizeBankAccount(cand);
    if (targetBank && candBank && targetBank === candBank) {
      reasons.push({
        kind: 'bank_account',
        label: 'Bank A/c Exact Match',
        detail: `A/c ${candBank}`,
      });
      score += 100;
    }

    // 4. GSTIN exact match
    const candGst = normalizeGstin(cand.details?.organiser_gstin);
    if (targetGst && candGst && targetGst === candGst) {
      reasons.push({
        kind: 'gstin',
        label: 'GST Exact Match',
        detail: candGst,
      });
      score += 100;
    }

    if (reasons.length === 0) continue;

    // Boost approved/paid records slightly in ranking
    if (cand.status === 'approved' || cand.status === 'paid') {
      score += 25;
    }

    const prevMetrics = getExhibitionPerDayMetrics(cand);
    const amountDiff = Math.round((nowMetrics.totalAmount - prevMetrics.totalAmount) * 100) / 100;
    const amountDiffPct =
      prevMetrics.totalAmount > 0
        ? Math.round(((nowMetrics.totalAmount - prevMetrics.totalAmount) / prevMetrics.totalAmount) * 1000) / 10
        : null;
    const perDayDiff = Math.round((nowMetrics.perDayAmount - prevMetrics.perDayAmount) * 100) / 100;
    const perDayDiffPct =
      prevMetrics.perDayAmount > 0
        ? Math.round(((nowMetrics.perDayAmount - prevMetrics.perDayAmount) / prevMetrics.perDayAmount) * 1000) / 10
        : null;

    matches.push({
      request: cand,
      eventName: candName || cand.title,
      shopName: getExhibitionShopName(cand),
      reasons,
      score,
      prevTotalAmount: prevMetrics.totalAmount,
      prevTotalDays: prevMetrics.totalDays,
      prevPerDayAmount: prevMetrics.perDayAmount,
      nowTotalAmount: nowMetrics.totalAmount,
      nowTotalDays: nowMetrics.totalDays,
      nowPerDayAmount: nowMetrics.perDayAmount,
      amountDiff,
      amountDiffPct,
      perDayDiff,
      perDayDiffPct,
    });
  }

  return matches.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const tA = new Date(a.request.decided_at || a.request.submitted_at || a.request.created_at).getTime();
    const tB = new Date(b.request.decided_at || b.request.submitted_at || b.request.created_at).getTime();
    return tB - tA;
  });
}

// ───────────────────────── Cached Historical Pool Hook ─────────────────────────

let cachedExtraExhibitions: RequestRecord[] | null = null;
let cachedAt = 0;
let inflightPromise: Promise<RequestRecord[]> | null = null;
const CACHE_TTL_MS = 2 * 60 * 1000;

async function fetchHistoricalExhibitions(): Promise<RequestRecord[]> {
  if (cachedExtraExhibitions && Date.now() - cachedAt < CACHE_TTL_MS) {
    return cachedExtraExhibitions;
  }
  if (inflightPromise) return inflightPromise;

  inflightPromise = (async () => {
    try {
      const { data, error } = await supabase
        .from('requests')
        .select(
          'id, request_no, approval_no, requester_id, requester_name, requester_role, department_id, title, notes, amount, status, route, submitted_at, decided_at, created_at, updated_at, request_type, shop_id, shop_name, region_id, region_name, is_waitlist, disbursement_mode, bank_account_no, bank_ifsc, bank_name, bank_account_holder_name, details'
        )
        .eq('request_type', 'exhibition')
        .neq('status', 'draft')
        .order('created_at', { ascending: false })
        .limit(2000);

      if (!error && Array.isArray(data)) {
        cachedExtraExhibitions = data as unknown as RequestRecord[];
        cachedAt = Date.now();
        return cachedExtraExhibitions;
      }
    } catch {
      // Ignore network error; context requests remain available
    } finally {
      inflightPromise = null;
    }
    return cachedExtraExhibitions ?? [];
  })();

  return inflightPromise;
}

/**
 * Returns matched previous Exhibition/Event history for `target` when the signed-in user
 * is a Department Head, Administrator, or Regional Head.
 */
export function useExhibitionHistoryMatches(
  target: RequestRecord | null | undefined
): MatchedExhibitionHistoryItem[] {
  const { role, isBackendConnected } = useAuth();
  const { requests } = useRequests();
  const [extraPool, setExtraPool] = useState<RequestRecord[]>(() => cachedExtraExhibitions ?? []);

  const enabled = Boolean(target && typeOf(target) === 'exhibition' && canViewExhibitionHistory(role));

  useEffect(() => {
    if (!enabled || !isBackendConnected) return;
    let cancelled = false;
    fetchHistoricalExhibitions().then((rows) => {
      if (!cancelled && rows.length > 0) {
        setExtraPool(rows);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [enabled, isBackendConnected]);

  return useMemo(() => {
    if (!enabled || !target) return [];
    const byId = new Map<string, RequestRecord>();
    for (const r of extraPool) {
      if (r?.id) byId.set(r.id, r);
    }
    // Context requests win because they carry live updates & relations
    for (const r of requests) {
      if (r?.id && typeOf(r) === 'exhibition') byId.set(r.id, r);
    }
    return findMatchedExhibitionHistory(target, Array.from(byId.values()));
  }, [enabled, target, requests, extraPool]);
}
