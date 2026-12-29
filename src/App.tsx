import { useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth, googleProvider, testConnection } from './firebase';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PersonalInterviewView } from './components/PersonalInterviewView';
import { GroupDiscussionView } from './components/GroupDiscussionView';
import { QuestionBankView } from './components/QuestionBankView';
import { HistoryView } from './components/HistoryView';
import { EvaluationReportView } from './components/EvaluationReportView';
import { useVoiceEngine } from './hooks/useVoiceEngine';
import {
  ensureUserProfile,
  loadAskedQuestions,
  loadSessions,
  loadSessionTurns,
  deleteAskedQuestion,
  clearAllAskedQuestions,
  deleteSessionRecord,
} from './services/storage';
import type {
  AskedQuestionRecord,
  EvaluationReport,
  InterviewTrack,
  NavView,
  RoundType,
  SessionRecord,
  TranscriptEntry,
} from './types';

interface ActiveReportState {
  roundType: RoundType;
  track: string;
  topic: string;
  interviewerName: string;
  wordCount: number;
  fillerCount: number;
  evaluation: EvaluationReport;
  transcript: TranscriptEntry[];
}

function FrontRoomApp() {
  const [nav, setNav] = useState<NavView>('studio');
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [askedQuestions, setAskedQuestions] = useState<AskedQuestionRecord[]>([]);
  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [activeReport, setActiveReport] = useState<ActiveReportState | null>(null);

  const voice = useVoiceEngine();

  // Startup connection check & Auth state listener
  useEffect(() => {
    void testConnection();
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        try {
          await ensureUserProfile(nextUser.uid, nextUser.displayName || 'Candidate');
          const [qs, sess] = await Promise.all([
            loadAskedQuestions(nextUser.uid),
            loadSessions(nextUser.uid),
          ]);
          setAskedQuestions(qs);
          setSessions(sess);
        } catch (err) {
          console.error('Failed loading user records:', err);
        }
      } else {
        const [qs, sess] = await Promise.all([
          loadAskedQuestions(null),
          loadSessions(null),
        ]);
        setAskedQuestions(qs);
        setSessions(sess);
      }
    });
    return unsub;
  }, []);

  const handleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in could not be completed.';
      if (!msg.includes('popup-closed-by-user')) {
        setAuthError(msg);
      }
    }
  };

  const handleSignOut = async () => {
    voice.stopSpeaking();
    await signOut(auth);
    setActiveReport(null);
  };

  const handleNavigate = (next: NavView) => {
    voice.stopSpeaking();
    setActiveReport(null);
    setNav(next);
  };

  const handleQuestionAdded = (rec: AskedQuestionRecord) => {
    setAskedQuestions((prev) => {
      if (prev.some((q) => q.normalizedKey === rec.normalizedKey)) return prev;
      return [rec, ...prev];
    });
  };

  const handleSessionCompleted = (
    sessionId: string,
    evaluation: EvaluationReport,
    transcript: TranscriptEntry[],
    meta: {
      roundType: RoundType;
      track: InterviewTrack;
      interviewerId: string;
      interviewerName: string;
      topic: string;
      wordCount: number;
      fillerCount: number;
    }
  ) => {
    const newSession: SessionRecord = {
      id: sessionId,
      roundType: meta.roundType,
      track: meta.track,
      interviewerId: meta.interviewerId,
      interviewerName: meta.interviewerName,
      topic: meta.topic,
      status: 'completed',
      questionCount: transcript.filter((t) => t.speakerRole === 'interviewer').length,
      wordCount: meta.wordCount,
      fillerCount: meta.fillerCount,
      readinessLabel: evaluation.readinessLabel,
      overallScore: evaluation.overallScore,
      summary: evaluation.summary,
      strengths: evaluation.strengths,
      improvements: evaluation.improvements,
      rubricScores: evaluation.rubricScores,
      turnFeedback: evaluation.turnFeedback,
      transcript,
      createdAtMs: Date.now(),
    };
    setSessions((prev) => [newSession, ...prev.filter((s) => s.id !== sessionId)]);
    setActiveReport({
      roundType: meta.roundType,
      track: meta.track,
      topic: meta.topic,
      interviewerName: meta.interviewerName,
      wordCount: meta.wordCount,
      fillerCount: meta.fillerCount,
      evaluation,
      transcript,
    });
  };

  const handleOpenPastSession = async (session: SessionRecord) => {
    let transcript = session.transcript;
    if (transcript.length === 0 && user) {
      transcript = await loadSessionTurns(user.uid, session.id).catch(() => []);
    }
    setActiveReport({
      roundType: session.roundType,
      track: session.track,
      topic: session.topic,
      interviewerName: session.interviewerName,
      wordCount: session.wordCount,
      fillerCount: session.fillerCount,
      evaluation: {
        readinessLabel:
          (session.readinessLabel as EvaluationReport['readinessLabel']) || 'Developing',
        overallScore: session.overallScore,
        summary: session.summary,
        rubricScores: session.rubricScores,
        strengths: session.strengths,
        improvements: session.improvements,
        turnFeedback: session.turnFeedback,
      },
      transcript,
    });
  };

  const handleDeleteQuestion = async (id: string) => {
    setAskedQuestions((prev) => prev.filter((q) => q.id !== id));
    await deleteAskedQuestion(user?.uid || null, id).catch(() => undefined);
  };

  const handleClearArchive = async () => {
    const snapshot = [...askedQuestions];
    setAskedQuestions([]);
    await clearAllAskedQuestions(user?.uid || null, snapshot).catch(() => undefined);
  };

  const handleDeleteSession = async (sessionId: string) => {
    setSessions((prev) => prev.filter((s) => s.id !== sessionId));
    await deleteSessionRecord(user?.uid || null, sessionId).catch(() => undefined);
  };

  const navItems: { id: NavView; label: string }[] = [
    { id: 'studio', label: 'Studio' },
    { id: 'gd', label: 'Group Discussion' },
    { id: 'bank', label: 'Question Bank' },
    { id: 'history', label: 'History' },
  ];

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-[#0F172A] flex flex-col">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-[#E4E7EC]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => handleNavigate('studio')}
            className="font-display text-lg font-bold tracking-tight text-[#0F172A] whitespace-nowrap shrink-0"
          >
            FrontRoom
          </button>

          <nav className="hidden md:flex items-center gap-6">
            {navItems.map((item) => {
              const active = !activeReport && nav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavigate(item.id)}
                  className={`text-sm font-medium transition-colors whitespace-nowrap shrink-0 py-1 border-b-2 ${
                    active
                      ? 'text-[#0F172A] border-[#1D4ED8]'
                      : 'text-[#64748B] border-transparent hover:text-[#0F172A]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center shrink-0">
            {authReady && user ? (
              <button
                type="button"
                onClick={handleSignOut}
                className="px-4 py-2 text-xs font-semibold text-[#0F172A] bg-[#F1F3F6] hover:bg-[#E4E7EC] rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Sign Out
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSignIn}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#0F172A] hover:bg-[#1E293B] rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Sign In
              </button>
            )}
          </div>
        </div>

        {/* Compact mobile nav bar */}
        <div className="md:hidden border-t border-[#E4E7EC] px-4 flex items-center gap-4 overflow-x-auto">
          {navItems.map((item) => {
            const active = !activeReport && nav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`py-2.5 text-xs font-medium whitespace-nowrap shrink-0 border-b-2 ${
                  active
                    ? 'text-[#0F172A] border-[#1D4ED8]'
                    : 'text-[#64748B] border-transparent'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </header>

      {authError && (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 w-full">
          <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-2.5">
            {authError}
          </p>
        </div>
      )}

      {authReady && !user && !activeReport && (nav === 'studio' || nav === 'gd') && (
        <div className="bg-[#EFF4FF] border-b border-[#DBEAFE]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#1E3A8A]">
            <span>
              Your non-repeating question history is saved in this browser. Sign in with Google to sync past interviews across devices.
            </span>
            <button
              type="button"
              onClick={handleSignIn}
              className="font-semibold underline hover:text-[#1D4ED8] whitespace-nowrap shrink-0"
            >
              Sign in to sync
            </button>
          </div>
        </div>
      )}

      <main className="flex-1">
        {activeReport ? (
          <EvaluationReportView
            roundType={activeReport.roundType}
            track={activeReport.track}
            topic={activeReport.topic}
            interviewerName={activeReport.interviewerName}
            wordCount={activeReport.wordCount}
            fillerCount={activeReport.fillerCount}
            evaluation={activeReport.evaluation}
            transcript={activeReport.transcript}
            onBack={() => setActiveReport(null)}
            onStartAnother={() => {
              const target = activeReport.roundType === 'gd' ? 'gd' : 'studio';
              setActiveReport(null);
              setNav(target);
            }}
          />
        ) : nav === 'studio' ? (
          <PersonalInterviewView
            uid={user?.uid || null}
            askedQuestions={askedQuestions}
            onQuestionAdded={handleQuestionAdded}
            onSessionCompleted={handleSessionCompleted}
            voice={voice}
          />
        ) : nav === 'gd' ? (
          <GroupDiscussionView
            uid={user?.uid || null}
            askedQuestions={askedQuestions}
            onQuestionAdded={handleQuestionAdded}
            onSessionCompleted={handleSessionCompleted}
            voice={voice}
          />
        ) : nav === 'bank' ? (
          <QuestionBankView
            records={askedQuestions}
            onDeleteOne={handleDeleteQuestion}
            onClearAll={handleClearArchive}
            isSignedIn={Boolean(user)}
          />
        ) : (
          <HistoryView
            sessions={sessions}
            onOpenSession={handleOpenPastSession}
            onDeleteSession={handleDeleteSession}
          />
        )}
      </main>

      <footer className="border-t border-[#E4E7EC] bg-white mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 flex flex-wrap items-center justify-between gap-4 text-xs text-[#64748B]">
          <span>FrontRoom · Face-to-Face Interview &amp; TCS NQT Group Discussion Studio</span>
          <span>
            {user ? `Signed in as ${user.displayName || 'Candidate'}` : 'Local session mode'}
          </span>
        </div>
      </footer>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <FrontRoomApp />
    </ErrorBoundary>
  );
}
