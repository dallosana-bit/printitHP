import { describeReason, reasonSeverity, type PrinterInfo } from './client';

export type Tone = 'success' | 'warning' | 'danger' | 'neutral';

export interface StatusSummary {
  tone: Tone;
  /** Short headline, e.g. "Ready" or "Out of paper". */
  text: string;
  /** Further notices beyond the headline. */
  details: string[];
}

/** Condenses the printer's state and notices into one line plus extras. */
export function summarize(
  info: PrinterInfo | null,
  reachability: 'checking' | 'online' | 'offline' | 'searching',
): StatusSummary {
  if (reachability === 'searching') {
    return { tone: 'neutral', text: 'Looking for the printer on Wi-Fi…', details: [] };
  }
  if (reachability === 'offline') {
    return { tone: 'danger', text: 'Not reachable', details: [] };
  }
  if (!info) return { tone: 'neutral', text: 'Checking…', details: [] };

  // "-report" reasons are informational on this printer and would be noise.
  const notices = info.stateReasons.filter((reason) => reasonSeverity(reason) !== 'info');
  const errors = notices.filter((reason) => reasonSeverity(reason) === 'error');
  const headlineReason = errors[0] ?? notices[0];
  const details = notices.filter((reason) => reason !== headlineReason).map(describeReason);

  if (info.state === 'stopped' || errors.length > 0) {
    return {
      tone: 'danger',
      text: headlineReason ? describeReason(headlineReason) : 'Stopped',
      details,
    };
  }
  if (!info.acceptingJobs) return { tone: 'danger', text: 'Not accepting jobs', details };
  if (headlineReason) {
    return { tone: 'warning', text: describeReason(headlineReason), details };
  }
  if (info.state === 'processing') return { tone: 'success', text: 'Printing', details };
  return { tone: 'success', text: 'Ready', details };
}
