'use client';

import { CheckCircle2, Clock, FileEdit, XCircle } from 'lucide-react';
import type { FixtureResultStatusInfo } from '@/lib/tournament/fixture-permissions';

interface FixtureResultStatusBadgeProps {
  status: FixtureResultStatusInfo;
  compact?: boolean;
  className?: string;
}

const BADGE_STYLES: Record<FixtureResultStatusInfo['state'], string> = {
  submitted: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  draft: 'bg-amber-50 text-amber-800 border-amber-300',
  cancelled: 'bg-rose-50 text-rose-700 border-rose-200',
  pending: 'bg-slate-100 text-slate-600 border-slate-200',
};

const BANNER_STYLES: Record<FixtureResultStatusInfo['state'], string> = {
  submitted: 'bg-emerald-50/80 border-emerald-200 text-emerald-900',
  draft: 'bg-amber-50 border-amber-300 text-amber-950',
  cancelled: 'bg-rose-50 border-rose-200 text-rose-900',
  pending: 'bg-slate-50 border-slate-200 text-slate-700',
};

function renderStatusIcon(state: FixtureResultStatusInfo['state'], sizeClass = 'w-3.5 h-3.5') {
  switch (state) {
    case 'submitted':
      return <CheckCircle2 className={`${sizeClass} text-emerald-600 shrink-0`} />;
    case 'draft':
      return <FileEdit className={`${sizeClass} text-amber-600 shrink-0`} />;
    case 'cancelled':
      return <XCircle className={`${sizeClass} text-rose-600 shrink-0`} />;
    default:
      return <Clock className={`${sizeClass} text-slate-500 shrink-0`} />;
  }
}

export function FixtureResultStatusBadge({
  status,
  compact = false,
  className = '',
}: FixtureResultStatusBadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border font-mono font-bold uppercase tracking-wider whitespace-nowrap ${
        compact ? 'px-2.5 py-1 text-[10px]' : 'px-3 py-1.5 text-[11px]'
      } ${BADGE_STYLES[status.state]} ${className}`}
      title={status.description}
    >
      {renderStatusIcon(status.state)}
      <span>{status.shortLabel}</span>
    </span>
  );
}

interface FixtureResultStatusBannerProps {
  status: FixtureResultStatusInfo;
  customDescription?: string;
  actionLabel?: string;
  onAction?: () => void;
  className?: string;
}

export function FixtureResultStatusBanner({
  status,
  customDescription,
  actionLabel,
  onAction,
  className = '',
}: FixtureResultStatusBannerProps) {
  return (
    <div
      className={`rounded-2xl border p-3.5 sm:p-4 font-mono flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${BANNER_STYLES[status.state]} ${className}`}
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <div className="mt-0.5">{renderStatusIcon(status.state, 'w-4 h-4')}</div>
        <div className="min-w-0">
          <div className="text-xs font-extrabold uppercase tracking-wider">{status.label}</div>
          <p className="text-[11px] sm:text-xs font-sans opacity-90 mt-0.5 leading-snug">
            {customDescription || status.description}
          </p>
        </div>
      </div>

      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-mono font-bold text-xs uppercase tracking-wider transition-all shrink-0 shadow-xs cursor-pointer"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
