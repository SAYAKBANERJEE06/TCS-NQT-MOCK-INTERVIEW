import { useEffect, useRef, useState } from 'react';
import {
  Mic,
  Square,
  Send,
  ArrowRight,
  Volume2,
  VolumeX,
  Users,
  Clock,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Keyboard,
  Play,
} from 'lucide-react';
import {
  GD_PANELISTS,
  TRACKS,
  countWordsAndFillers,
  makeSafeId,
  type AskedQuestionRecord,
  type EvaluationReport,
  type GdTopicBundle,
  type HumanPersona,
  type InterviewTrack,
  type TranscriptEntry,
} from '../types';
import { AudioBars } from './AudioBars';
import { WebcamPip } from './WebcamPip';
import { createActiveSession, finalizeSession, recordAskedQuestion } from '../services/storage';
import type { useVoiceEngine } from '../hooks/useVoiceEngine';

interface GroupDiscussionViewProps {
  uid: string | null;
  askedQuestions: AskedQuestionRecord[];
  onQuestionAdded: (rec: AskedQuestionRecord) => void;
  onSessionCompleted: (
    sessionId: string,
    evaluation: EvaluationReport,
    transcript: TranscriptEntry[],
    meta: {
      roundType: 'gd';
      track: InterviewTrack;
      interviewerId: string;
      interviewerName: string;
      topic: string;
      wordCount: number;
      fillerCount: number;
    }
  ) => void;
  voice: ReturnType<typeof useVoiceEngine>;
}

function PanelistPhoto({
  persona,
  className = '',
}: {
  persona: HumanPersona;
  className?: string;
}) {
  const [broken, setBroken] = useState(false);
  if (broken) {
    return (
      <div
        className={`flex items-center justify-center bg-slate-200 text-slate-700 font-display text-xl font-bold ${className}`}
      >
        {persona.initials}
      </div>
    );
  }
  return (
    <img
      src={persona.avatarUrl}
      alt={persona.name}
      referrerPolicy="no-referrer"
      onError={() => setBroken(true)}
      className={className}
    />
  );
}

export function GroupDiscussionView({
  uid,
  askedQuestions,
  onQuestionAdded,
  onSessionCompleted,
  voice,
}: GroupDiscussionViewProps) {
  const [track, setTrack] = useState<InterviewTrack>('TCS NQT Digital');
  const [stage, setStage] = useState<'lobby' | 'prep' | 'active' | 'evaluating'>('lobby');
  const [sessionId, setSessionId] = useState('');
  const [topicBundle, setTopicBundle] = useState<GdTopicBundle | null>(null);
  const [prepSeconds, setPrepSeconds] = useState(60);
  const [discussionSeconds, setDiscussionSeconds] = useState(0);
  const [prepNotes, setPrepNotes] = useState('');
  const [phase, setPhase] = useState<'opening' | 'discussion' | 'conclusion'>('opening');
  const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
  const [activeSpeakerId, setActiveSpeakerId] = useState<string | null>(null);
  const [draftPoint, setDraftPoint] = useState('');
  const [showTextBox, setShowTextBox] = useState(false);
  const [isLoadingTurn, setIsLoadingTurn] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);

  const transcriptEndRef = useRef<HTMLDivElement | null>(null);
  const usedTopicsCount = askedQuestions.filter((q) => q.roundType === 'gd').length;
  const candidateTurnsCount = transcript.filter((t) => t.speakerRole === 'candidate').length;

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [transcript]);

  useEffect(() => {
    if (stage !== 'prep') return;
    if (prepSeconds <= 0) return;
    const t = window.setInterval(() => setPrepSeconds((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearInterval(t);
  }, [stage, prepSeconds]);

  useEffect(() => {
    if (stage !== 'active') return;
    const t = window.setInterval(() => setDiscussionSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, [stage]);

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const handleGenerateTopic = async () => {
    voice.stopSpeaking();
    setApiError(null);
    setIsLoadingTurn(true);
    const newId = makeSafeId('gd');
    setSessionId(newId);
    setTranscript([]);
    setPrepNotes('');
    setDraftPoint('');
    setPrepSeconds(60);
    setDiscussionSeconds(0);
    setPhase('opening');

    try {
      const excludedTopics = askedQuestions
        .filter((q) => q.roundType === 'gd')
        .map((q) => q.text);

      const res = await fetch('/api/gd/topic', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ track, excludedTopics }),
      });
      const data = (await res.json()) as GdTopicBundle & { error?: string };
      if (!res.ok || !data.topic) {
        throw new Error(data.error || 'Could not generate a fresh GD topic.');
      }

      setTopicBundle(data);
      setStage('prep');
      setIsLoadingTurn(false);

      await createActiveSession(uid, {
        id: newId,
        roundType: 'gd',
        track,
        interviewerId: 'moderator',
        interviewerName: 'GD Panel',
        topic: data.topic,
        questionCount: 0,
      }).catch(() => undefined);

      // Save GD topic immediately to guarantee zero repeats across sessions
      recordAskedQuestion(uid, {
        roundType: 'gd',
        track,
        category: data.category || 'Group Discussion',
        text: data.topic,
        sessionId: newId,
      })
        .then((rec) => onQuestionAdded(rec))
        .catch(() => undefined);

      await voice.speak(data.moderatorOpening, 'moderator');
    } catch (err) {
      setIsLoadingTurn(false);
      setApiError(err instanceof Error ? err.message : 'Unable to fetch GD topic.');
    }
  };

  const triggerPeerTurn = async (
    currentTranscript: TranscriptEntry[],
    nextPhase: 'opening' | 'discussion' | 'conclusion',
    targetSpeakerId = ''
  ) => {
    if (!topicBundle) return;
    setIsLoadingTurn(true);
    setApiError(null);

    const lastSpeaker = currentTranscript[currentTranscript.length - 1]?.speakerId || '';
    const candidateCount = currentTranscript.filter((t) => t.speakerRole === 'candidate').length;

    try {
      const res = await fetch('/api/gd/turn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: topicBundle.topic,
          phase: nextPhase,
          lastSpeakerId: lastSpeaker,
          transcript: currentTranscript.map((t) => ({
            speakerId: t.speakerId,
            speakerName: t.speakerName,
            role: t.speakerRole,
            text: t.text,
          })),
          candidateName: 'You',
          candidatePointsCount: candidateCount,
          targetSpeakerId,
        }),
      });

      const data = (await res.json()) as {
        speakerId?: string;
        speakerName?: string;
        stanceLabel?: string;
        text?: string;
        error?: string;
      };
      if (!res.ok || !data.text || !data.speakerId) {
        throw new Error(data.error || 'Peer response failed.');
      }

      const entry: TranscriptEntry = {
        id: makeSafeId('gdturn'),
        speakerRole: 'panelist',
        speakerId: data.speakerId,
        speakerName: data.speakerName || 'Panelist',
        stanceLabel: data.stanceLabel || 'Contributes',
        text: data.text,
        wordCount: countWordsAndFillers(data.text).wordCount,
        fillerCount: 0,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };

      setTranscript((prev) => [...prev, entry]);
      setActiveSpeakerId(data.speakerId);
      setIsLoadingTurn(false);
      await voice.speak(data.text, data.speakerId);
      setActiveSpeakerId(null);
    } catch (err) {
      setIsLoadingTurn(false);
      setActiveSpeakerId(null);
      setApiError(err instanceof Error ? err.message : 'Unable to generate peer turn.');
    }
  };

  const handleBeginDiscussion = async () => {
    voice.stopSpeaking();
    setStage('active');
    setPhase('opening');
    if (transcript.length === 0) {
      await triggerPeerTurn([], 'opening', 'rohan');
    }
  };

  const handleToggleMic = async () => {
    if (voice.isListening) {
      const transcribed = await voice.stopListening();
      if (transcribed) {
        setDraftPoint((prev) => {
          const cleanPrev = prev.trim();
          if (!cleanPrev || transcribed.length >= cleanPrev.length * 0.7) {
            return transcribed;
          }
          return `${cleanPrev} ${transcribed}`.trim();
        });
      }
      setShowTextBox(true);
    } else {
      setShowTextBox(true);
      await voice.startListening((liveText) => setDraftPoint(liveText));
    }
  };

  const handleSubmitCandidatePoint = async () => {
    let text = draftPoint.trim();
    if (voice.isListening) {
      const finalMic = await voice.stopListening();
      if (finalMic) text = finalMic;
    }
    if (!text) return;

    const { wordCount, fillerCount } = countWordsAndFillers(text);
    const entry: TranscriptEntry = {
      id: makeSafeId('gdcand'),
      speakerRole: 'candidate',
      speakerId: 'candidate',
      speakerName: 'You',
      stanceLabel: phase === 'conclusion' ? 'Summary' : 'Your Point',
      text,
      wordCount,
      fillerCount,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const nextTranscript = [...transcript, entry];
    setTranscript(nextTranscript);
    setDraftPoint('');

    const nextPhase = nextTranscript.length >= 7 ? 'conclusion' : 'discussion';
    setPhase(nextPhase);
    await triggerPeerTurn(nextTranscript, nextPhase);
  };

  const handleEvaluateGD = async () => {
    voice.stopSpeaking();
    if (voice.isListening) {
      await voice.stopListening();
    }
    setStage('evaluating');
    setApiError(null);

    const candEntries = transcript.filter((t) => t.speakerRole === 'candidate');
    const wordCount = candEntries.reduce((s, e) => s + e.wordCount, 0);
    const fillerCount = candEntries.reduce((s, e) => s + e.fillerCount, 0);

    try {
      const res = await fetch('/api/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roundType: 'gd',
          track,
          topic: topicBundle?.topic || 'TCS NQT Group Discussion',
          transcript: transcript.map((t) => ({
            speakerRole: t.speakerRole,
            speakerName: t.speakerName,
            text: t.text,
          })),
          wordCount,
          fillerCount,
        }),
      });
      const evaluation = (await res.json()) as EvaluationReport & { error?: string };
      if (!res.ok || !evaluation.readinessLabel) {
        throw new Error(evaluation.error || 'Could not generate GD evaluation.');
      }

      await finalizeSession(uid, {
        sessionId,
        wordCount,
        fillerCount,
        evaluation,
        transcript,
      }).catch(() => undefined);

      onSessionCompleted(sessionId, evaluation, transcript, {
        roundType: 'gd',
        track,
        interviewerId: 'moderator',
        interviewerName: 'GD Panel',
        topic: topicBundle?.topic || 'Group Discussion',
        wordCount,
        fillerCount,
      });
      setStage('lobby');
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'GD evaluation failed.');
      setStage('active');
    }
  };

  if (stage === 'lobby') {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12">
        <div className="mb-8">
          <p className="text-xs font-medium text-[#64748B] mb-2">
            TCS NQT Group Discussion Round
            <span aria-hidden="true" className="mx-2">·</span>
            4 AI Peers with Distinct Voices
            <span aria-hidden="true" className="mx-2">·</span>
            <span className="tabular-nums">{usedTopicsCount} topics archived</span>
          </p>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-[#0F172A] max-w-2xl">
            Hold the table against four sharp peers.
          </h1>
          <p className="text-[15px] text-[#475569] mt-3 max-w-2xl leading-relaxed">
            Get a brand-new, never-repeated topic, 60 seconds to frame your points, and a live spoken debate where peers react directly to what you say.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <div className="lg:col-span-7 grid grid-cols-2 gap-4">
            {GD_PANELISTS.map((p) => (
              <div
                key={p.id}
                className="bg-white border border-[#E4E7EC] rounded-xl overflow-hidden flex flex-col"
              >
                <div className="aspect-[4/3] bg-slate-200 overflow-hidden">
                  <PanelistPhoto persona={p} className="w-full h-full object-cover object-top" />
                </div>
                <div className="p-4">
                  <div className="text-sm font-semibold text-[#0F172A]">{p.name}</div>
                  <div className="text-xs text-[#64748B] mt-0.5">{p.stance}</div>
                </div>
              </div>
            ))}
          </div>

          <div className="lg:col-span-5 bg-white border border-[#E4E7EC] rounded-xl p-6 flex flex-col justify-between">
            <div className="space-y-6">
              <div>
                <h2 className="text-lg font-semibold text-[#0F172A] mb-2">How this round works</h2>
                <ol className="space-y-3 text-sm text-[#475569]">
                  <li>
                    <span className="font-mono text-xs text-[#0F172A] font-medium mr-2">01.</span>
                    A fresh, non-repeating TCS NQT topic is announced with voice audio.
                  </li>
                  <li>
                    <span className="font-mono text-xs text-[#0F172A] font-medium mr-2">02.</span>
                    Use the 60-second prep timer and scratchpad to outline 2–3 points.
                  </li>
                  <li>
                    <span className="font-mono text-xs text-[#0F172A] font-medium mr-2">03.</span>
                    Listen to peers debate aloud, raise your hand with your mic anytime, and build toward consensus.
                  </li>
                  <li>
                    <span className="font-mono text-xs text-[#0F172A] font-medium mr-2">04.</span>
                    Receive a rubric report on content, clarity, peer engagement, and closing impact.
                  </li>
                </ol>
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#0F172A] mb-2.5">
                  Hiring track
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {TRACKS.slice(0, 3).map((t) => (
                    <button
                      key={t.value}
                      type="button"
                      onClick={() => setTrack(t.value)}
                      className={`px-3 py-2.5 rounded-lg border text-sm font-medium transition-colors whitespace-nowrap ${
                        track === t.value
                          ? 'bg-[#0F172A] border-[#0F172A] text-white'
                          : 'bg-white border-[#E4E7EC] text-[#0F172A] hover:border-[#CBD5E1]'
                      }`}
                    >
                      {t.short}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="pt-6 mt-6 border-t border-[#E4E7EC]">
              {apiError && (
                <div className="mb-3 flex items-center gap-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{apiError}</span>
                </div>
              )}
              <button
                type="button"
                disabled={isLoadingTurn}
                onClick={handleGenerateTopic}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
              >
                {isLoadingTurn ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Drawing Fresh Topic...</span>
                  </>
                ) : (
                  <>
                    <Users className="w-4 h-4" />
                    <span>Start Group Discussion</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (stage === 'prep' && topicBundle) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12">
        <div className="bg-white border border-[#E4E7EC] rounded-xl p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-5 mb-6 border-b border-[#E4E7EC]">
            <div className="text-xs font-medium text-[#64748B]">
              {topicBundle.category}
              <span aria-hidden="true" className="mx-2">·</span>
              <span>{track}</span>
              <span aria-hidden="true" className="mx-2">·</span>
              <span>Never previously asked</span>
            </div>
            <div className="inline-flex items-center gap-1.5 font-mono text-sm font-semibold text-[#0F172A] tabular-nums">
              <Clock className="w-4 h-4 text-[#1D4ED8]" />
              <span>{formatTimer(prepSeconds)}</span>
            </div>
          </div>

          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A] leading-tight">
            {topicBundle.topic}
          </h2>
          <p className="text-[15px] text-[#475569] mt-3 leading-relaxed">
            {topicBundle.contextBrief}
          </p>

          <div className="mt-6">
            <h3 className="text-xs font-semibold text-[#0F172A] mb-2.5">
              Angles to consider
            </h3>
            <ul className="space-y-1.5 text-sm text-[#475569]">
              {topicBundle.angles.map((angle, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="font-mono text-xs text-[#64748B] mt-0.5">0{i + 1}.</span>
                  <span>{angle}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="mt-6">
            <label htmlFor="gd-notes" className="block text-sm font-semibold text-[#0F172A] mb-2">
              Your prep notes <span className="font-normal text-[#64748B]">(stays visible during discussion)</span>
            </label>
            <textarea
              id="gd-notes"
              rows={3}
              value={prepNotes}
              onChange={(e) => setPrepNotes(e.target.value)}
              placeholder="Jot down 2-3 crisp facts, examples, or an opening structure..."
              className="w-full px-3.5 py-2.5 text-sm text-[#0F172A] bg-[#F7F8FA] border border-[#E4E7EC] rounded-lg placeholder:text-[#94A3B8] focus:bg-white resize-none"
            />
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => void voice.speak(topicBundle.moderatorOpening, 'moderator')}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[#475569] hover:text-[#0F172A] bg-[#F7F8FA] border border-[#E4E7EC] rounded-lg transition-colors whitespace-nowrap"
            >
              <Volume2 className="w-4 h-4" />
              <span>Replay Topic Audio</span>
            </button>
            <button
              type="button"
              onClick={handleBeginDiscussion}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>Join Discussion Table</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 mb-6 border-b border-[#E4E7EC]">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs text-[#64748B]">
            <span className="font-semibold text-[#0F172A] capitalize">{phase} Phase</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{formatTimer(discussionSeconds)}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{candidateTurnsCount} points spoken by you</span>
          </div>
          <h2 className="text-base sm:text-lg font-bold text-[#0F172A] truncate mt-0.5 max-w-2xl">
            {topicBundle?.topic}
          </h2>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => voice.setIsMuted(!voice.isMuted)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0F172A] bg-white border border-[#E4E7EC] hover:bg-[#F1F3F6] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {voice.isMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            <span>{voice.isMuted ? 'Muted' : 'Audio On'}</span>
          </button>
          <button
            type="button"
            disabled={stage === 'evaluating'}
            onClick={handleEvaluateGD}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-[#0F172A] hover:bg-[#1E293B] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>End &amp; Evaluate</span>
          </button>
        </div>
      </div>

      {apiError && (
        <div className="mb-5 flex items-center gap-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-3">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{apiError}</span>
        </div>
      )}

      {stage === 'evaluating' ? (
        <div className="bg-white border border-[#E4E7EC] rounded-xl p-12 text-center">
          <Loader2 className="w-8 h-8 text-[#1D4ED8] animate-spin mx-auto mb-4" />
          <h2 className="text-xl font-bold text-[#0F172A]">Scoring Group Discussion</h2>
          <p className="text-sm text-[#475569] mt-2 max-w-md mx-auto">
            Reviewing your content relevance, clarity, peer listening, and consensus building.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: 4-Peer Conference Table + Candidate Seat */}
          <div className="lg:col-span-8 space-y-4">
            <div className="grid grid-cols-2 gap-4">
              {GD_PANELISTS.map((p) => {
                const isTalking =
                  activeSpeakerId === p.id || voice.speakingPersonaId === p.id;
                const lastLine = [...transcript]
                  .reverse()
                  .find((t) => t.speakerId === p.id);

                return (
                  <div
                    key={p.id}
                    className={`relative aspect-[4/3] rounded-xl overflow-hidden bg-slate-900 border-2 transition-colors ${
                      isTalking ? 'border-[#1D4ED8]' : 'border-[#E4E7EC]'
                    }`}
                  >
                    <PanelistPhoto
                      persona={p}
                      className={`w-full h-full object-cover object-top ${
                        isTalking && voice.isSpeaking
                          ? 'interviewer-speaking'
                          : 'interviewer-idle'
                      }`}
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-transparent" />

                    <div className="absolute top-3 left-3 px-2.5 py-1 rounded-md bg-black/55 backdrop-blur-sm text-white flex items-center gap-2">
                      {isTalking && (
                        <AudioBars level={voice.outputLevel} active={voice.isSpeaking} tone="light" bars={3} />
                      )}
                      <span className="text-xs font-medium">{p.name.split(' ')[0]}</span>
                      {isTalking && <span className="text-[11px] text-white/80">Speaking</span>}
                    </div>

                    <div className="absolute bottom-3 left-3 right-3">
                      <p className="text-xs text-white/90 line-clamp-2 leading-snug">
                        {lastLine ? lastLine.text : p.stance}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Candidate Seat & Controls */}
            <div className="bg-white border border-[#E4E7EC] rounded-xl p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={isLoadingTurn || voice.isTranscribing}
                    onClick={handleToggleMic}
                    className={`inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
                      voice.isListening
                        ? 'bg-red-600 hover:bg-red-700 text-white'
                        : 'bg-[#1D4ED8] hover:bg-[#1E40AF] text-white'
                    }`}
                  >
                    {voice.isListening ? (
                      <>
                        <Square className="w-4 h-4 fill-current" />
                        <span>Stop &amp; Review</span>
                      </>
                    ) : (
                      <>
                        <Mic className="w-4 h-4" />
                        <span>
                          {voice.micPermission === 'granted' ? 'Raise Hand & Speak' : 'Allow Mic & Speak'}
                        </span>
                      </>
                    )}
                  </button>

                  {voice.isListening && (
                    <div className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg">
                      <AudioBars level={voice.micLevel} active tone="emerald" bars={4} />
                      <span>Mic Live</span>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={isLoadingTurn || voice.isListening}
                    onClick={() => triggerPeerTurn(transcript, phase)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium text-[#0F172A] bg-[#F7F8FA] hover:bg-[#EAECF0] border border-[#E4E7EC] rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    {isLoadingTurn ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <ArrowRight className="w-3.5 h-3.5" />
                    )}
                    <span>Next Peer Point</span>
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowTextBox((s) => !s)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#475569] bg-[#F7F8FA] border border-[#E4E7EC] rounded-lg whitespace-nowrap shrink-0"
                  >
                    <Keyboard className="w-3.5 h-3.5" />
                    <span>{showTextBox ? 'Hide Text' : 'Type Point'}</span>
                  </button>
                  <WebcamPip />
                </div>
              </div>

              {(showTextBox || draftPoint || voice.isListening) && (
                <div className="mt-4 pt-4 border-t border-[#E4E7EC]">
                  <textarea
                    rows={2}
                    value={draftPoint}
                    onChange={(e) => setDraftPoint(e.target.value)}
                    placeholder="Share a crisp point building on or respectfully countering a peer..."
                    className="w-full px-3.5 py-2.5 text-sm text-[#0F172A] bg-[#F7F8FA] border border-[#E4E7EC] rounded-lg placeholder:text-[#94A3B8] focus:bg-white resize-none"
                  />
                  <div className="mt-2.5 flex justify-end">
                    <button
                      type="button"
                      disabled={!draftPoint.trim() || isLoadingTurn || voice.isTranscribing}
                      onClick={handleSubmitCandidatePoint}
                      className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#0F172A] hover:bg-[#1E293B] disabled:opacity-40 rounded-lg whitespace-nowrap shrink-0"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Speak to Group</span>
                    </button>
                  </div>
                </div>
              )}

              {prepNotes && (
                <div className="mt-4 pt-3 border-t border-[#E4E7EC] text-xs text-[#64748B]">
                  <span className="font-semibold text-[#0F172A] mr-1.5">Your notes:</span>
                  {prepNotes}
                </div>
              )}
            </div>
          </div>

          {/* Right: Multi-Speaker Transcript */}
          <div className="lg:col-span-4 bg-white border border-[#E4E7EC] rounded-xl flex flex-col max-h-[640px]">
            <div className="px-5 py-3.5 border-b border-[#E4E7EC] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#0F172A]">Discussion Transcript</h3>
              <span className="text-xs font-mono text-[#64748B] tabular-nums">
                {transcript.length} turns
              </span>
            </div>
            <div className="flex-1 overflow-y-auto transcript-scroll p-5 space-y-5">
              {transcript.length === 0 ? (
                <p className="text-sm text-[#64748B]">
                  The group discussion transcript will appear here as peers and you contribute.
                </p>
              ) : (
                transcript.map((item) => (
                  <div key={item.id} className="space-y-1">
                    <div className="flex items-center gap-2 text-xs text-[#64748B]">
                      <span
                        className={`font-semibold ${
                          item.speakerRole === 'candidate' ? 'text-[#1D4ED8]' : 'text-[#0F172A]'
                        }`}
                      >
                        {item.speakerName}
                      </span>
                      {item.stanceLabel && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{item.stanceLabel}</span>
                        </>
                      )}
                    </div>
                    <p className="text-sm text-[#334155] leading-relaxed">{item.text}</p>
                  </div>
                ))
              )}
              <div ref={transcriptEndRef} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
