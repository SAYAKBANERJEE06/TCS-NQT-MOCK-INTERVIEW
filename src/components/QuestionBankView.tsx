import { useMemo, useState } from 'react';
import { Search, Trash2, ShieldCheck } from 'lucide-react';
import type { AskedQuestionRecord } from '../types';

interface QuestionBankViewProps {
  records: AskedQuestionRecord[];
  onDeleteOne: (id: string) => void;
  onClearAll: () => void;
  isSignedIn: boolean;
}

export function QuestionBankView({
  records,
  onDeleteOne,
  onClearAll,
  isSignedIn,
}: QuestionBankViewProps) {
  const [filter, setFilter] = useState<'all' | 'personal' | 'gd'>('all');
  const [search, setSearch] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((item) => {
      if (filter !== 'all' && item.roundType !== filter) return false;
      if (!q) return true;
      return (
        item.text.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.track.toLowerCase().includes(q)
      );
    });
  }, [records, filter, search]);

  const personalCount = records.filter((r) => r.roundType === 'personal').length;
  const gdCount = records.filter((r) => r.roundType === 'gd').length;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-6 mb-6 border-b border-[#E4E7EC]">
        <div>
          <p className="text-xs text-[#64748B] mb-2">
            Non-Repeat Protection
            <span aria-hidden="true" className="mx-2">·</span>
            <span className="tabular-nums">{personalCount} Interview Questions</span>
            <span aria-hidden="true" className="mx-2">·</span>
            <span className="tabular-nums">{gdCount} GD Topics</span>
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A]">
            Archived Question Bank
          </h1>
          <p className="text-sm text-[#475569] mt-1.5 max-w-xl">
            Every question and GD topic below is automatically excluded from all your future rounds
            {isSignedIn ? ' across every device.' : ' in this browser. Sign in to sync across devices.'}
          </p>
        </div>

        {records.length > 0 && (
          <div>
            {!confirmClear ? (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#475569] hover:text-red-700 bg-white border border-[#E4E7EC] hover:border-red-200 rounded-lg transition-colors whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Reset Archive</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onClearAll();
                    setConfirmClear(false);
                  }}
                  className="px-3 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg whitespace-nowrap"
                >
                  Confirm Reset
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="px-3 py-2 text-xs font-medium text-[#475569] bg-white border border-[#E4E7EC] rounded-lg whitespace-nowrap"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Filters & Search */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div className="flex items-center gap-1 p-1 bg-[#F1F3F6] rounded-lg">
          {([
            { id: 'all', label: `All (${records.length})` },
            { id: 'personal', label: `Interviews (${personalCount})` },
            { id: 'gd', label: `Group Discussions (${gdCount})` },
          ] as const).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                filter === tab.id
                  ? 'bg-white text-[#0F172A] shadow-sm'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search topic or keyword..."
            className="w-full pl-9 pr-3 py-2 text-sm text-[#0F172A] bg-white border border-[#E4E7EC] rounded-lg placeholder:text-[#94A3B8]"
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white border border-[#E4E7EC] rounded-xl p-12 text-center">
          <ShieldCheck className="w-8 h-8 text-[#94A3B8] mx-auto mb-3" />
          <h2 className="text-base font-semibold text-[#0F172A]">
            {records.length === 0 ? 'No archived questions yet' : 'No matching records'}
          </h2>
          <p className="text-sm text-[#64748B] mt-1 max-w-sm mx-auto">
            {records.length === 0
              ? 'As soon as you start a personal interview or group discussion, every prompt is logged here so it will never repeat.'
              : 'Try adjusting your search or filter tabs.'}
          </p>
        </div>
      ) : (
        <div className="bg-white border border-[#E4E7EC] rounded-xl divide-y divide-[#E4E7EC]">
          {filtered.map((item) => (
            <div
              key={item.id}
              className="p-4 sm:px-5 flex items-start justify-between gap-4 hover:bg-[#F7F8FA]/60 transition-colors"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B] mb-1">
                  <span className="font-medium text-[#0F172A]">
                    {item.roundType === 'gd' ? 'Group Discussion Topic' : 'Interview Question'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{item.track}</span>
                  <span aria-hidden="true">·</span>
                  <span>{item.category}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {new Date(item.createdAtMs).toLocaleDateString()}
                  </span>
                </div>
                <p className="text-sm text-[#0F172A] leading-relaxed">{item.text}</p>
              </div>
              <button
                type="button"
                aria-label="Remove from non-repeat archive"
                onClick={() => onDeleteOne(item.id)}
                className="p-2 text-[#94A3B8] hover:text-red-600 rounded-md transition-colors shrink-0"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
