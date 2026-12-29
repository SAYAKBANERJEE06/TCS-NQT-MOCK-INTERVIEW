import { ArrowLeft, CheckCircle2, AlertCircle, RotateCcw } from 'lucide-react';
import type { EvaluationReport, RoundType, TranscriptEntry } from '../types';

interface EvaluationReportViewProps {
  roundType: RoundType;
  track: string;
  topic: string;
  interviewerName: string;
  wordCount: number;
  fillerCount: number;
  evaluation: EvaluationReport;
  transcript: TranscriptEntry[];
  onBack: () => void;
  onStartAnother: () => void;
}

export function EvaluationReportView({
  roundType,
  track,
  topic,
  interviewerName,
  wordCount,
  fillerCount,
  evaluation,
  transcript,
  onBack,
  onStartAnother,
}: EvaluationReportViewProps) {
  const readinessTone =
    evaluation.readinessLabel === 'Strong' || evaluation.readinessLabel === 'Job Ready'
      ? 'text-emerald-700'
      : evaluation.readinessLabel === 'Developing'
        ? 'text-amber-700'
        : 'text-red-700';

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-6 mb-8 border-b border-[#E4E7EC]">
        <div>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#64748B] hover:text-[#0F172A] mb-3 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to {roundType === 'gd' ? 'Group Discussion' : 'Studio'}</span>
          </button>
          <p className="text-xs text-[#64748B] mb-1">
            {roundType === 'gd' ? 'TCS NQT Group Discussion Report' : 'Personal Interview Report'}
            <span aria-hidden="true" className="mx-2">·</span>
            <span>{track}</span>
            <span aria-hidden="true" className="mx-2">·</span>
            <span>{interviewerName}</span>
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A]">
            {topic || `${track} Evaluation`}
          </h1>
        </div>

        <button
          type="button"
          onClick={onStartAnother}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <RotateCcw className="w-4 h-4" />
          <span>Start Fresh Round</span>
        </button>
      </div>

      {/* Top KPI Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-8">
        <div className="bg-white border border-[#E4E7EC] rounded-xl p-5">
          <div className="text-xs text-[#64748B] mb-1">Overall Score</div>
          <div className="font-mono text-2xl font-bold text-[#0F172A] tabular-nums">
            {evaluation.overallScore.toFixed(1)}
            <span className="text-sm font-normal text-[#64748B]"> / 10</span>
          </div>
        </div>
        <div className="bg-white border border-[#E4E7EC] rounded-xl p-5">
          <div className="text-xs text-[#64748B] mb-1">Readiness</div>
          <div className={`text-xl font-bold ${readinessTone}`}>
            {evaluation.readinessLabel}
          </div>
        </div>
        <div className="bg-white border border-[#E4E7EC] rounded-xl p-5">
          <div className="text-xs text-[#64748B] mb-1">Words Spoken</div>
          <div className="font-mono text-2xl font-bold text-[#0F172A] tabular-nums">
            {wordCount}
          </div>
        </div>
        <div className="bg-white border border-[#E4E7EC] rounded-xl p-5">
          <div className="text-xs text-[#64748B] mb-1">Filler Words</div>
          <div className="font-mono text-2xl font-bold text-[#0F172A] tabular-nums">
            {fillerCount}
          </div>
        </div>
      </div>

      {/* Executive Summary */}
      <div className="bg-white border border-[#E4E7EC] rounded-xl p-6 mb-8">
        <h2 className="text-base font-semibold text-[#0F172A] mb-2">Panel Summary</h2>
        <p className="text-[15px] text-[#334155] leading-relaxed">{evaluation.summary}</p>
      </div>

      {/* Rubric Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mb-8">
        <div className="lg:col-span-7 bg-white border border-[#E4E7EC] rounded-xl p-6">
          <h2 className="text-base font-semibold text-[#0F172A] mb-5">Rubric Breakdown</h2>
          <div className="space-y-5">
            {evaluation.rubricScores.map((r, i) => {
              const pct = Math.max(0, Math.min(100, (r.score / 10) * 100));
              const barColor =
                r.score >= 7.5
                  ? 'bg-emerald-600'
                  : r.score >= 5.5
                    ? 'bg-[#1D4ED8]'
                    : 'bg-amber-600';
              return (
                <div key={i}>
                  <div className="flex items-center justify-between text-sm mb-1.5">
                    <span className="font-medium text-[#0F172A]">{r.dimension}</span>
                    <span className="font-mono text-xs font-semibold text-[#0F172A] tabular-nums">
                      {r.score.toFixed(1)} / 10
                    </span>
                  </div>
                  <div className="h-2 w-full bg-[#F1F3F6] rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-[width] duration-300 ${barColor}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <p className="text-xs text-[#64748B] mt-1.5 leading-relaxed">{r.rationale}</p>
                </div>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white border border-[#E4E7EC] rounded-xl p-6">
            <h3 className="text-sm font-semibold text-[#0F172A] flex items-center gap-2 mb-3">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span>What worked well</span>
            </h3>
            <ul className="space-y-2.5 text-sm text-[#334155] leading-relaxed">
              {evaluation.strengths.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ul>
          </div>

          <div className="bg-white border border-[#E4E7EC] rounded-xl p-6">
            <h3 className="text-sm font-semibold text-[#0F172A] flex items-center gap-2 mb-3">
              <AlertCircle className="w-4 h-4 text-amber-600" />
              <span>Focus next time</span>
            </h3>
            <ul className="space-y-2.5 text-sm text-[#334155] leading-relaxed">
              {evaluation.improvements.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      {/* Turn-by-turn Feedback & Model Answers */}
      {evaluation.turnFeedback.length > 0 && (
        <div className="bg-white border border-[#E4E7EC] rounded-xl p-6 mb-8">
          <h2 className="text-base font-semibold text-[#0F172A] mb-5">
            Question-by-Question Feedback &amp; Model Answers
          </h2>
          <div className="divide-y divide-[#E4E7EC]">
            {evaluation.turnFeedback.map((item, idx) => (
              <div key={idx} className="py-5 first:pt-0 last:pb-0 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[#0F172A] max-w-2xl">
                    {idx + 1}. {item.questionOrContext}
                  </h3>
                  <span className="font-mono text-xs font-semibold text-[#0F172A] tabular-nums shrink-0">
                    {item.score.toFixed(1)} / 10
                  </span>
                </div>
                <p className="text-xs text-[#64748B]">
                  <span className="font-medium text-[#475569]">Your response:</span>{' '}
                  {item.candidateSummary}
                </p>
                <p className="text-sm text-[#334155] leading-relaxed">{item.feedback}</p>
                <div className="bg-[#F7F8FA] rounded-lg p-3.5 text-sm text-[#0F172A] leading-relaxed">
                  <span className="block text-xs font-semibold text-[#1D4ED8] mb-1">
                    Strong Model Answer
                  </span>
                  {item.modelAnswer}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Full Transcript Reference */}
      {transcript.length > 0 && (
        <div className="bg-white border border-[#E4E7EC] rounded-xl p-6">
          <h2 className="text-base font-semibold text-[#0F172A] mb-4">Full Transcript</h2>
          <div className="space-y-4">
            {transcript.map((t) => (
              <div key={t.id} className="text-sm">
                <span
                  className={`font-semibold mr-2 ${
                    t.speakerRole === 'candidate' ? 'text-[#1D4ED8]' : 'text-[#0F172A]'
                  }`}
                >
                  {t.speakerName}:
                </span>
                <span className="text-[#334155] leading-relaxed">{t.text}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
