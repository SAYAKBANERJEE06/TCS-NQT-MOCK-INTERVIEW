import { useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  RotateCcw,
  Send,
  Square,
  ArrowRight,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Keyboard,
} from 'lucide-react';
import {
  INTERVIEWERS,
  TRACKS,
  countWordsAndFillers,
  makeSafeId,
  type AskedQuestionRecord,
  type EvaluationReport,
  type HumanPersona,
  type InterviewTrack,
  type TranscriptEntry,
} from '../types';
import { AudioBars } from './AudioBars';
import { WebcamPip } from './WebcamPip';
import { createActiveSession, finalizeSession, recordAskedQuestion } from '../services/storage';
import type { useVoiceEngine } from '../hooks/useVoiceEngine';

interface PersonalInterviewViewProps {
  uid: string | null;
  askedQuestions: AskedQuestionRecord[];
  onQuestionAdded: (rec: AskedQuestionRecord) => void;
  onSessionCompleted: (sessionId: string, evaluation: EvaluationReport, transcript: TranscriptEntry[], meta: {
    roundType: 'personal';
    track: InterviewTrack;
    interviewerId: string;
    interviewerName: string;
    topic: string;
    wordCount: number;
    fillerCount: number;
  }) => void;
  voice: ReturnType<typeof useVoiceEngine>;
  onResetVoiceError?: () => void;
}

function PersonaAvatar({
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
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-slate-200 to-slate-300 text-slate-700 ${className}`}
      >
        <span className="font-display text-3xl font-bold tracking-tight">{persona.initials}</span>
        <span className="text-xs mt-1 text-slate-600">{persona.name}</span>
      </div>
    );
  }
  return (
    <img
      src={persona.avatarUrl}
      alt={`${persona.name}, ${persona.role}`}
      referrerPolicy="no-referrer"
      onError={() => setBroken(true)}
      className={className}
    />
  );
}

export function PersonalInterviewView({
  uid,
  askedQuestions,
  onQuestionAdded,
  onSessionCompleted,
  voice,
}: PersonalInterviewViewProps) {
  const [selectedInterviewerId, setSelectedInterviewerId] = useState<'arjun' | 'meera'>('arjun');
  const [track, setTrack] = useState<InterviewTrack>('TCS NQT Digital');
  const [totalQuestions, setTotalQuestions] = useState<number>(5);
  const [roleFocus, setRoleFocus] = useState('');

  const [stage, setStage] = useState<'lobby' | 'active' | 'evaluating'>('lobby');
  const [sessionId, setSessionId] = useState<string>('');
  const [questionNumber, setQuestionNumber] = useState<number>(0);
  const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
  const [currentMessage, setCurrentMessage] = useState<string>('');
  const [currentCategory, setCurrentCategory] = useState<string>('');
  const [currentTip, setCurrentTip] = useState<string>('');
  const [draftAnswer, setDraftAnswer] = useState<string>('');
  const [showTextBox, setShowTextBox] = useState<boolean>(false);
  const [isThinking, setIsThinking] = useState<boolean>(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [localExcluded, setLocalExcluded] = useState<string[]>([]);

  const transcriptEndRef = useRef<HTMLDivElement | null>(null);
  const interviewer = INTERVIEWERS.find((p) => p.id === selectedInterviewerId) || INTERVIEWERS[0];

  const personalAskedCount = askedQuestions.filter((q) => q.roundType === 'personal').length;

  useEffect(() => {
    if (stage !== 'active') return;
    const timer = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, [stage]);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [transcript]);

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const fetchNextQuestion = async (
    activeSessionId: string,
    nextNum: number,
    historyEntries: TranscriptEntry[],
    excludedList: string[]
  ) => {
    setIsThinking(true);
    setApiError(null);
    try {
      const res = await fetch('/api/interview/next', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          track,
          interviewerId: interviewer.id,
          interviewerName: interviewer.name,
          roleFocus: roleFocus.trim(),
          questionNumber: nextNum,
          totalQuestions,
          history: historyEntries.map((t) => ({ role: t.speakerRole, text: t.text })),
          excludedQuestions: excludedList,
        }),
      });
      const data = (await res.json()) as {
        spokenMessage?: string;
        questionText?: string;
        category?: string;
        isFollowUp?: boolean;
        briefTip?: string;
        error?: string;
      };
      if (!res.ok || !data.spokenMessage || !data.questionText) {
        throw new Error(data.error || 'Could not generate next interview question.');
      }

      const entry: TranscriptEntry = {
        id: makeSafeId('msg'),
        speakerRole: 'interviewer',
        speakerId: interviewer.id,
        speakerName: interviewer.name,
        text: data.spokenMessage,
        questionText: data.questionText,
        category: data.category || 'General',
        briefTip: data.briefTip || '',
        wordCount: countWordsAndFillers(data.spokenMessage).wordCount,
        fillerCount: 0,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };

      setTranscript((prev) => [...prev, entry]);
      setCurrentMessage(data.spokenMessage);
      setCurrentCategory(data.category || 'General');
      setCurrentTip(data.briefTip || '');
      setQuestionNumber(nextNum);
      setLocalExcluded((prev) => [...prev, data.questionText!]);

      // Persist standalone question immediately so it is never repeated in future interviews
      recordAskedQuestion(uid, {
        roundType: 'personal',
        track,
        category: data.category || 'General',
        text: data.questionText,
        sessionId: activeSessionId,
      })
        .then((rec) => onQuestionAdded(rec))
        .catch(() => undefined);

      setIsThinking(false);
      await voice.speak(data.spokenMessage, interviewer.id);
    } catch (err) {
      setIsThinking(false);
      setApiError(err instanceof Error ? err.message : 'Unable to reach interview service.');
    }
  };

  const handleStartInterview = async () => {
    voice.stopSpeaking();
    const newId = makeSafeId('pi');
    setSessionId(newId);
    setTranscript([]);
    setDraftAnswer('');
    setCurrentMessage('');
    setCurrentCategory('');
    setCurrentTip('');
    setElapsedSec(0);
    setLocalExcluded([]);
    setStage('active');

    await createActiveSession(uid, {
      id: newId,
      roundType: 'personal',
      track,
      interviewerId: interviewer.id,
      interviewerName: interviewer.name,
      topic: roleFocus.trim() ? `${track} · ${roleFocus.trim()}` : `${track} Personal Interview`,
      questionCount: totalQuestions,
    }).catch(() => undefined);

    const excluded = askedQuestions
      .filter((q) => q.roundType === 'personal')
      .map((q) => q.text);

    await fetchNextQuestion(newId, 1, [], excluded);
  };

  const handleFinishAndEvaluate = async (finalTranscript: TranscriptEntry[]) => {
    voice.stopSpeaking();
    if (voice.isListening) {
      await voice.stopListening();
    }
    setStage('evaluating');
    setApiError(null);

    const candidateEntries = finalTranscript.filter((t) => t.speakerRole === 'candidate');
    const totalWords = candidateEntries.reduce((sum, e) => sum + e.wordCount, 0);
    const totalFillers = candidateEntries.reduce((sum, e) => sum + e.fillerCount, 0);

    try {
      const res = await fetch('/api/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roundType: 'personal',
          track,
          topic: roleFocus.trim() || `${track} Personal Interview`,
          transcript: finalTranscript.map((t) => ({
            speakerRole: t.speakerRole,
            speakerName: t.speakerName,
            text: t.text,
            category: t.category,
          })),
          wordCount: totalWords,
          fillerCount: totalFillers,
        }),
      });
      const evaluation = (await res.json()) as EvaluationReport & { error?: string };
      if (!res.ok || !evaluation.readinessLabel) {
        throw new Error(evaluation.error || 'Could not generate evaluation report.');
      }

      await finalizeSession(uid, {
        sessionId,
        wordCount: totalWords,
        fillerCount: totalFillers,
        evaluation,
        transcript: finalTranscript,
      }).catch(() => undefined);

      onSessionCompleted(sessionId, evaluation, finalTranscript, {
        roundType: 'personal',
        track,
        interviewerId: interviewer.id,
        interviewerName: interviewer.name,
        topic: roleFocus.trim() ? `${track} · ${roleFocus.trim()}` : `${track} Personal Interview`,
        wordCount: totalWords,
        fillerCount: totalFillers,
      });
      setStage('lobby');
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Evaluation failed.');
      setStage('active');
    }
  };

  const handleToggleMic = async () => {
    if (voice.isListening) {
      const transcribed = await voice.stopListening();
      if (transcribed) {
        setDraftAnswer((prev) => {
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
      await voice.startListening((liveText) => {
        setDraftAnswer(liveText);
      });
    }
  };

  const handleSubmitAnswer = async () => {
    let text = draftAnswer.trim();
    if (voice.isListening) {
      const finalMic = await voice.stopListening();
      if (finalMic) text = finalMic;
    }
    if (!text) return;

    const { wordCount, fillerCount } = countWordsAndFillers(text);
    const candidateEntry: TranscriptEntry = {
      id: makeSafeId('cand'),
      speakerRole: 'candidate',
      speakerId: 'candidate',
      speakerName: 'You',
      text,
      wordCount,
      fillerCount,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const nextTranscript = [...transcript, candidateEntry];
    setTranscript(nextTranscript);
    setDraftAnswer('');

    if (questionNumber >= totalQuestions) {
      await handleFinishAndEvaluate(nextTranscript);
      return;
    }

    const combinedExcluded = [
      ...askedQuestions.filter((q) => q.roundType === 'personal').map((q) => q.text),
      ...localExcluded,
    ];
    await fetchNextQuestion(sessionId, questionNumber + 1, nextTranscript, combinedExcluded);
  };

  const handleVoicePreview = () => {
    const sample =
      interviewer.id === 'arjun'
        ? `Hello, I'm Arjun. Welcome to the interview room. Whenever you're ready, we'll walk through your ${track} round together.`
        : `Hi there, I'm Meera. It's nice to meet you today. Take a deep breath, and we'll begin whenever you feel comfortable.`;
    void voice.speak(sample, interviewer.id);
  };

  const statusLabel = voice.isLoadingAudio
    ? 'Preparing voice'
    : voice.isSpeaking
      ? 'Speaking'
      : isThinking
        ? 'Thinking'
        : voice.isTranscribing
          ? 'Transcribing'
          : voice.isListening
            ? 'Listening to you'
            : 'Your turn';

  if (stage === 'lobby') {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12">
        <div className="mb-8">
          <p className="text-xs font-medium text-[#64748B] mb-2">
            Personal Interview Studio
            <span aria-hidden="true" className="mx-2">·</span>
            Voice-Enabled
            <span aria-hidden="true" className="mx-2">·</span>
            <span className="tabular-nums">{personalAskedCount} unique questions archived</span>
          </p>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-[#0F172A] max-w-2xl">
            Sit face-to-face with your interviewer and speak naturally.
          </h1>
          <p className="text-[15px] text-[#475569] mt-3 max-w-2xl leading-relaxed">
            Every interview asks fresh questions drawn against your permanent history so you never repeat a question from a past round.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          {/* Left: Human Presence Stage Preview */}
          <div className="lg:col-span-7 flex flex-col">
            <div className="relative flex-1 min-h-[340px] lg:min-h-[430px] rounded-xl overflow-hidden bg-slate-900 border border-[#E4E7EC]">
              <PersonaAvatar
                persona={interviewer}
                className={`w-full h-full object-cover object-center ${
                  voice.isSpeaking && voice.speakingPersonaId === interviewer.id
                    ? 'interviewer-speaking'
                    : 'interviewer-idle'
                }`}
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />

              <div className="absolute bottom-0 inset-x-0 p-6 flex items-end justify-between gap-4">
                <div>
                  <p className="text-xs text-white/80 font-medium mb-1">
                    {interviewer.role}
                    <span aria-hidden="true" className="mx-1.5">·</span>
                    {interviewer.voiceLabel}
                  </p>
                  <h2 className="text-2xl font-bold text-white tracking-tight">
                    {interviewer.name}
                  </h2>
                  <p className="text-sm text-white/85 mt-1 max-w-md">
                    {interviewer.specialty}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleVoicePreview}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-white bg-white/15 hover:bg-white/25 backdrop-blur-md border border-white/25 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  {voice.isSpeaking && voice.speakingPersonaId === interviewer.id ? (
                    <>
                      <AudioBars level={voice.outputLevel} active tone="light" bars={4} />
                      <span>Speaking</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="w-4 h-4" />
                      <span>Preview Voice</span>
                    </>
                  )}
                </button>
              </div>
            </div>
            {voice.ttsError && (
              <div className="mt-3 flex items-center justify-between gap-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5">
                <span className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  {voice.ttsError}
                </span>
                <button
                  type="button"
                  onClick={voice.useBrowserVoiceForLast}
                  className="font-medium underline whitespace-nowrap shrink-0"
                >
                  Use Browser Voice
                </button>
              </div>
            )}
          </div>

          {/* Right: Clean Setup Panel */}
          <div className="lg:col-span-5 bg-white border border-[#E4E7EC] rounded-xl p-6 flex flex-col justify-between">
            <div className="space-y-6">
              <div>
                <label className="block text-sm font-semibold text-[#0F172A] mb-2.5">
                  Choose interviewer
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  {INTERVIEWERS.map((p) => {
                    const active = p.id === selectedInterviewerId;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setSelectedInterviewerId(p.id as 'arjun' | 'meera')}
                        className={`text-left px-3.5 py-3 rounded-lg border transition-colors ${
                          active
                            ? 'bg-[#EFF4FF] border-[#1D4ED8] text-[#0F172A]'
                            : 'bg-white border-[#E4E7EC] text-[#475569] hover:border-[#CBD5E1]'
                        }`}
                      >
                        <div className="text-sm font-semibold leading-tight">{p.name}</div>
                        <div className="text-xs text-[#64748B] mt-1 truncate">
                          {p.id === 'arjun' ? 'Technical Lead' : 'HR Director'}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#0F172A] mb-2.5">
                  Interview track
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {TRACKS.map((t) => {
                    const active = t.value === track;
                    return (
                      <button
                        key={t.value}
                        type="button"
                        onClick={() => setTrack(t.value)}
                        className={`text-left px-3 py-2.5 rounded-lg border transition-colors ${
                          active
                            ? 'bg-[#0F172A] border-[#0F172A] text-white'
                            : 'bg-white border-[#E4E7EC] text-[#0F172A] hover:border-[#CBD5E1]'
                        }`}
                      >
                        <div className="text-sm font-medium whitespace-nowrap">{t.short}</div>
                      </button>
                    );
                  })}
                </div>
                <p className="text-xs text-[#64748B] mt-2 leading-relaxed">
                  {TRACKS.find((t) => t.value === track)?.description}
                </p>
              </div>

              <div className="grid grid-cols-3 gap-4">
                <div className="col-span-2">
                  <label
                    htmlFor="roleFocus"
                    className="block text-sm font-semibold text-[#0F172A] mb-2"
                  >
                    Focus skills <span className="font-normal text-[#64748B]">(optional)</span>
                  </label>
                  <input
                    id="roleFocus"
                    type="text"
                    value={roleFocus}
                    onChange={(e) => setRoleFocus(e.target.value)}
                    placeholder="e.g. Java, SQL, React"
                    className="w-full px-3 py-2 text-sm text-[#0F172A] bg-[#F7F8FA] border border-[#E4E7EC] rounded-lg placeholder:text-[#94A3B8] focus:bg-white transition-colors"
                  />
                </div>
                <div>
                  <label
                    htmlFor="qCount"
                    className="block text-sm font-semibold text-[#0F172A] mb-2"
                  >
                    Questions
                  </label>
                  <select
                    id="qCount"
                    value={totalQuestions}
                    onChange={(e) => setTotalQuestions(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] bg-[#F7F8FA] border border-[#E4E7EC] rounded-lg tabular-nums focus:bg-white"
                  >
                    <option value={5}>5</option>
                    <option value={8}>8</option>
                    <option value={10}>10</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="pt-6 mt-6 border-t border-[#E4E7EC]">
              <button
                type="button"
                onClick={handleStartInterview}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap"
              >
                <span>Start Personal Interview</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <p className="text-xs text-[#64748B] text-center mt-3">
                Audio questions &amp; mic answers ready. You can also type anytime.
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
      {/* Compact Active Session Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 mb-6 border-b border-[#E4E7EC]">
        <div className="flex items-center gap-3 text-sm text-[#475569]">
          <span className="font-semibold text-[#0F172A]">{track}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono text-xs tabular-nums">
            Question {Math.min(questionNumber || 1, totalQuestions)} / {totalQuestions}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono text-xs tabular-nums">{formatTimer(elapsedSec)}</span>
        </div>

        <div className="flex items-center gap-2">
          <select
            aria-label="Playback speed"
            value={voice.speechRate}
            onChange={(e) => voice.setSpeechRate(Number(e.target.value))}
            className="px-2.5 py-1.5 text-xs font-mono tabular-nums text-[#0F172A] bg-white border border-[#E4E7EC] rounded-lg"
          >
            <option value={0.9}>0.9×</option>
            <option value={1}>1.0×</option>
            <option value={1.15}>1.15×</option>
          </select>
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
            onClick={() => handleFinishAndEvaluate(transcript)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-[#0F172A] hover:bg-[#1E293B] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>End &amp; Evaluate</span>
          </button>
        </div>
      </div>

      {apiError && (
        <div className="mb-5 flex items-center gap-2.5 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-3">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{apiError}</span>
        </div>
      )}

      {voice.ttsError && (
        <div className="mb-5 flex items-center justify-between gap-3 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-4 py-2.5">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {voice.ttsError}
          </span>
          <button
            type="button"
            onClick={voice.useBrowserVoiceForLast}
            className="text-xs font-semibold underline whitespace-nowrap shrink-0"
          >
            Use Browser Voice
          </button>
        </div>
      )}

      {stage === 'evaluating' ? (
        <div className="bg-white border border-[#E4E7EC] rounded-xl p-12 text-center">
          <Loader2 className="w-8 h-8 text-[#1D4ED8] animate-spin mx-auto mb-4" />
          <h2 className="text-xl font-bold text-[#0F172A]">Evaluating your interview</h2>
          <p className="text-sm text-[#475569] mt-2 max-w-md mx-auto">
            Scoring your technical depth, clarity, structure, and generating model answers for each response.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Human Stage + Microphone Deck */}
          <div className="lg:col-span-8 space-y-4">
            <div className="relative aspect-[16/9] rounded-xl overflow-hidden bg-slate-900 border border-[#E4E7EC]">
              <PersonaAvatar
                persona={interviewer}
                className={`w-full h-full object-cover object-center ${
                  voice.isSpeaking ? 'interviewer-speaking' : 'interviewer-idle'
                }`}
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-black/20" />

              {/* Top Overlay: Name + Real State */}
              <div className="absolute top-4 left-4 right-4 flex items-start justify-between gap-4">
                <div className="px-3 py-1.5 rounded-lg bg-black/55 backdrop-blur-sm border border-white/15 flex items-center gap-2.5 text-white">
                  <AudioBars
                    level={voice.isSpeaking ? voice.outputLevel : voice.isListening ? voice.micLevel : 0}
                    active={voice.isSpeaking || voice.isListening}
                    tone="light"
                    bars={4}
                  />
                  <span className="text-xs font-medium">{interviewer.name}</span>
                  <span aria-hidden="true" className="text-white/40">·</span>
                  <span className="text-xs text-white/85">{statusLabel}</span>
                </div>

                <WebcamPip />
              </div>

              {/* Bottom Subtitle Scrim */}
              <div className="absolute bottom-0 inset-x-0 p-5 sm:p-6">
                {currentCategory && (
                  <p className="text-xs font-medium text-white/75 mb-1.5">
                    {currentCategory}
                    {currentTip && (
                      <>
                        <span aria-hidden="true" className="mx-1.5">·</span>
                        <span className="italic">{currentTip}</span>
                      </>
                    )}
                  </p>
                )}
                <p className="text-base sm:text-lg font-medium text-white leading-snug max-w-3xl">
                  {isThinking ? (
                    <span className="inline-flex items-center gap-2 text-white/85">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Preparing your next unique question...
                    </span>
                  ) : (
                    currentMessage || 'Connecting you with your interviewer...'
                  )}
                </p>
              </div>
            </div>

            {/* Candidate Microphone Control Deck */}
            <div className="bg-white border border-[#E4E7EC] rounded-xl p-5">
              {voice.micError && (
                <div className="mb-4 flex items-center gap-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{voice.micError}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={isThinking || voice.isTranscribing}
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
                        <span>Stop Recording</span>
                      </>
                    ) : (
                      <>
                        <Mic className="w-4 h-4" />
                        <span>
                          {voice.micPermission === 'granted' ? 'Speak Answer' : 'Allow Mic & Answer'}
                        </span>
                      </>
                    )}
                  </button>

                  {voice.isListening && (
                    <div className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg">
                      <AudioBars level={voice.micLevel} active tone="emerald" bars={5} />
                      <span>Mic Live</span>
                    </div>
                  )}

                  {voice.isTranscribing && (
                    <div className="inline-flex items-center gap-2 text-xs font-medium text-[#475569]">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Refining transcript...</span>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void voice.replayLast()}
                    disabled={isThinking || !currentMessage}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#475569] hover:text-[#0F172A] bg-[#F7F8FA] border border-[#E4E7EC] rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Replay Audio</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowTextBox((s) => !s)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#475569] hover:text-[#0F172A] bg-[#F7F8FA] border border-[#E4E7EC] rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <Keyboard className="w-3.5 h-3.5" />
                    <span>{showTextBox ? 'Hide Text' : 'Type Answer'}</span>
                  </button>
                </div>
              </div>

              {(showTextBox || draftAnswer || voice.isListening) && (
                <div className="mt-4 pt-4 border-t border-[#E4E7EC]">
                  <div className="flex items-center justify-between mb-2">
                    <label htmlFor="pi-answer" className="text-xs font-medium text-[#475569]">
                      Your response transcript (edit anytime before sending)
                    </label>
                    <span className="text-xs font-mono text-[#64748B] tabular-nums">
                      {countWordsAndFillers(draftAnswer).wordCount} words
                    </span>
                  </div>
                  <textarea
                    id="pi-answer"
                    rows={3}
                    value={draftAnswer}
                    onChange={(e) => setDraftAnswer(e.target.value)}
                    placeholder={
                      voice.isListening
                        ? 'Listening... speak naturally into your microphone.'
                        : 'Click Speak Answer to record with your mic, or type your response here...'
                    }
                    className="w-full px-3.5 py-2.5 text-sm text-[#0F172A] bg-[#F7F8FA] border border-[#E4E7EC] rounded-lg placeholder:text-[#94A3B8] focus:bg-white resize-none"
                  />
                  <div className="mt-3 flex items-center justify-end gap-2.5">
                    {draftAnswer && !voice.isListening && (
                      <button
                        type="button"
                        onClick={() => setDraftAnswer('')}
                        className="px-3 py-2 text-xs font-medium text-[#64748B] hover:text-[#0F172A] whitespace-nowrap"
                      >
                        Clear
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={!draftAnswer.trim() || isThinking || voice.isTranscribing}
                      onClick={handleSubmitAnswer}
                      className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#0F172A] hover:bg-[#1E293B] disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>
                        {questionNumber >= totalQuestions ? 'Submit & View Report' : 'Submit Answer'}
                      </span>
                    </button>
                  </div>
                </div>
              )}

              {voice.micPermission === 'denied' && (
                <div className="mt-3 flex items-center gap-1.5 text-xs text-[#64748B]">
                  <MicOff className="w-3.5 h-3.5" />
                  <span>Mic is blocked in browser settings — you can still type full answers above.</span>
                </div>
              )}
            </div>
          </div>

          {/* Right: Clean Live Transcript */}
          <div className="lg:col-span-4 bg-white border border-[#E4E7EC] rounded-xl flex flex-col max-h-[600px]">
            <div className="px-5 py-3.5 border-b border-[#E4E7EC] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#0F172A]">Live Transcript</h3>
              <span className="text-xs font-mono text-[#64748B] tabular-nums">
                {transcript.length} turns
              </span>
            </div>
            <div className="flex-1 overflow-y-auto transcript-scroll p-5 space-y-5">
              {transcript.length === 0 ? (
                <p className="text-sm text-[#64748B]">
                  Your conversation with {interviewer.name} will appear here as you speak.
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
                      {item.category && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{item.category}</span>
                        </>
                      )}
                      {item.timestamp && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{item.timestamp}</span>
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
