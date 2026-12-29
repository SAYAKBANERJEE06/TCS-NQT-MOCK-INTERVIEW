import { Trash2, ArrowUpRight, History } from 'lucide-react';
import type { SessionRecord } from '../types';

interface HistoryViewProps {
  sessions: SessionRecord[];
  onOpenSession: (session: SessionRecord) => void;
  onDeleteSession: (sessionId: string) => void;
}

export function HistoryView({
  sessions,
  onOpenSession,
  onDeleteSession,
}: HistoryViewProps) {
  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <div className="pb-6 mb-6 border-b border-[#E4E7EC]">
        <p className="text-xs text-[#64748B] mb-2">
          Past Sessions
          <span aria-hidden="true" className="mx-2">·</span>
          <span className="tabular-nums">{sessions.length} total rounds</span>
        </p>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A]">
          Interview &amp; GD History
        </h1>
        <p className="text-sm text-[#475569] mt-1.5">
          Revisit past transcripts, readiness scores, and coaching notes from previous sessions.
        </p>
      </div>

      {sessions.length === 0 ? (
        <div className="bg-white border border-[#E4E7EC] rounded-xl p-12 text-center">
          <History className="w-8 h-8 text-[#94A3B8] mx-auto mb-3" />
          <h2 className="text-base font-semibold text-[#0F172A]">No completed sessions yet</h2>
          <p className="text-sm text-[#64748B] mt-1 max-w-sm mx-auto">
            Complete a personal interview or group discussion round to view your rubric reports here.
          </p>
        </div>
      ) : (
        <div className="bg-white border border-[#E4E7EC] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E4E7EC] text-xs font-medium text-[#64748B] bg-[#F7F8FA]">
                  <th className="py-3 px-5">Round / Topic</th>
                  <th className="py-3 px-4">Track</th>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Readiness</th>
                  <th className="py-3 px-4 text-right">Score</th>
                  <th className="py-3 px-5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E7EC] text-sm">
                {sessions.map((s) => (
                  <tr key={s.id} className="hover:bg-[#F7F8FA]/60 transition-colors">
                    <td className="py-4 px-5 max-w-xs">
                      <div className="font-semibold text-[#0F172A] truncate">
                        {s.topic || `${s.track} Session`}
                      </div>
                      <div className="text-xs text-[#64748B] mt-0.5">
                        {s.roundType === 'gd' ? 'Group Discussion' : 'Personal Interview'}
                        <span aria-hidden="true" className="mx-1.5">·</span>
                        <span>{s.interviewerName}</span>
                      </div>
                    </td>
                    <td className="py-4 px-4 text-[#475569] whitespace-nowrap">{s.track}</td>
                    <td className="py-4 px-4 text-xs font-mono text-[#64748B] tabular-nums whitespace-nowrap">
                      {new Date(s.createdAtMs).toLocaleDateString()}
                    </td>
                    <td className="py-4 px-4 whitespace-nowrap text-xs font-medium text-[#0F172A]">
                      {s.readinessLabel}
                    </td>
                    <td className="py-4 px-4 text-right font-mono font-semibold text-[#0F172A] tabular-nums whitespace-nowrap">
                      {s.status === 'completed' ? `${s.overallScore.toFixed(1)} / 10` : '—'}
                    </td>
                    <td className="py-4 px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        {s.status === 'completed' && (
                          <button
                            type="button"
                            onClick={() => onOpenSession(s)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D4ED8] hover:text-[#1E40AF] whitespace-nowrap"
                          >
                            <span>View Report</span>
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label="Delete session"
                          onClick={() => onDeleteSession(s.id)}
                          className="p-1.5 text-[#94A3B8] hover:text-red-600 rounded transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
