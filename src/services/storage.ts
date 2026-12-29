import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  limit,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  AskedQuestionRecord,
  EvaluationReport,
  InterviewTrack,
  RoundType,
  SessionRecord,
  TranscriptEntry,
} from '../types';
import { makeSafeId, normalizeQuestionKey } from '../types';

const LS_ASKED_KEY = 'frontroom_asked_questions_v1';
const LS_SESSIONS_KEY = 'frontroom_sessions_v1';

function readLocalJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeLocalJson(key: string, data: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors
  }
}

export async function ensureUserProfile(
  uid: string,
  displayName: string
): Promise<void> {
  const path = `users/${uid}`;
  try {
    const ref = doc(db, 'users', uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid,
        displayName: (displayName || 'Candidate').slice(0, 80),
        preferredTrack: 'TCS NQT Digital',
        preferredInterviewer: 'arjun',
        totalSessions: 0,
        totalQuestionsAsked: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function loadAskedQuestions(
  uid: string | null
): Promise<AskedQuestionRecord[]> {
  if (!uid) {
    return readLocalJson<AskedQuestionRecord[]>(LS_ASKED_KEY, []);
  }
  const path = `users/${uid}/askedQuestions`;
  try {
    const q = query(
      collection(db, 'users', uid, 'askedQuestions'),
      where('ownerId', '==', uid),
      limit(300)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          roundType: data.roundType as RoundType,
          track: String(data.track || ''),
          category: String(data.category || ''),
          text: String(data.text || ''),
          normalizedKey: String(data.normalizedKey || ''),
          sessionId: String(data.sessionId || ''),
          createdAtMs: Number(data.createdAtMs || Date.now()),
        };
      })
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function recordAskedQuestion(
  uid: string | null,
  params: {
    roundType: RoundType;
    track: string;
    category: string;
    text: string;
    sessionId: string;
  }
): Promise<AskedQuestionRecord> {
  const cleanText = params.text.trim().slice(0, 600);
  const record: AskedQuestionRecord = {
    id: makeSafeId(params.roundType === 'gd' ? 'topic' : 'q'),
    roundType: params.roundType,
    track: params.track.slice(0, 64),
    category: (params.category || 'General').slice(0, 64),
    text: cleanText,
    normalizedKey: normalizeQuestionKey(cleanText).slice(0, 200) || cleanText.slice(0, 60),
    sessionId: params.sessionId.replace(/[^a-zA-Z0-9_-]/g, ''),
    createdAtMs: Date.now(),
  };

  if (!uid) {
    const existing = readLocalJson<AskedQuestionRecord[]>(LS_ASKED_KEY, []);
    const next = [record, ...existing.filter((x) => x.normalizedKey !== record.normalizedKey)].slice(0, 400);
    writeLocalJson(LS_ASKED_KEY, next);
    return record;
  }

  const path = `users/${uid}/askedQuestions/${record.id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'askedQuestions', record.id), {
      id: record.id,
      ownerId: uid,
      roundType: record.roundType,
      track: record.track,
      category: record.category,
      text: record.text,
      normalizedKey: record.normalizedKey,
      sessionId: record.sessionId,
      createdAtMs: record.createdAtMs,
      createdAt: serverTimestamp(),
    });
    return record;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function loadSessions(uid: string | null): Promise<SessionRecord[]> {
  if (!uid) {
    return readLocalJson<SessionRecord[]>(LS_SESSIONS_KEY, []);
  }
  const path = `users/${uid}/sessions`;
  try {
    const q = query(
      collection(db, 'users', uid, 'sessions'),
      where('ownerId', '==', uid),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          roundType: data.roundType as RoundType,
          track: String(data.track || ''),
          interviewerId: String(data.interviewerId || 'arjun'),
          interviewerName: String(data.interviewerName || 'Arjun Mehta'),
          topic: String(data.topic || ''),
          status: (data.status === 'completed' ? 'completed' : 'active') as 'active' | 'completed',
          questionCount: Number(data.questionCount || 0),
          wordCount: Number(data.wordCount || 0),
          fillerCount: Number(data.fillerCount || 0),
          readinessLabel: String(data.readinessLabel || 'In Progress'),
          overallScore: Number(data.overallScore || 0),
          summary: String(data.summary || ''),
          strengths: Array.isArray(data.strengths) ? data.strengths.map(String) : [],
          improvements: Array.isArray(data.improvements) ? data.improvements.map(String) : [],
          rubricScores: Array.isArray(data.rubricScores)
            ? data.rubricScores.map((r: { dimension?: string; score?: number; rationale?: string }) => ({
                dimension: String(r?.dimension || ''),
                score: Number(r?.score || 0),
                rationale: String(r?.rationale || ''),
              }))
            : [],
          turnFeedback: [],
          transcript: [],
          createdAtMs: Number(data.createdAtMs || Date.now()),
        };
      })
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function loadSessionTurns(
  uid: string | null,
  sessionId: string
): Promise<TranscriptEntry[]> {
  if (!uid) {
    const sessions = readLocalJson<SessionRecord[]>(LS_SESSIONS_KEY, []);
    return sessions.find((s) => s.id === sessionId)?.transcript || [];
  }
  const path = `users/${uid}/sessions/${sessionId}/turns`;
  try {
    const q = query(
      collection(db, 'users', uid, 'sessions', sessionId, 'turns'),
      where('ownerId', '==', uid),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          speakerRole: data.speakerRole as TranscriptEntry['speakerRole'],
          speakerId: String(data.speakerId || ''),
          speakerName: String(data.speakerName || ''),
          text: String(data.text || ''),
          category: data.category ? String(data.category) : undefined,
          wordCount: Number(data.wordCount || 0),
          fillerCount: Number(data.fillerCount || 0),
          timestamp: '',
          _idx: Number(data.turnIndex || 0),
        };
      })
      .sort((a, b) => a._idx - b._idx)
      .map(({ _idx: _unused, ...rest }) => rest);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createActiveSession(
  uid: string | null,
  params: {
    id: string;
    roundType: RoundType;
    track: InterviewTrack;
    interviewerId: string;
    interviewerName: string;
    topic: string;
    questionCount: number;
  }
): Promise<void> {
  const createdAtMs = Date.now();
  if (!uid) {
    const localSession: SessionRecord = {
      id: params.id,
      roundType: params.roundType,
      track: params.track,
      interviewerId: params.interviewerId,
      interviewerName: params.interviewerName,
      topic: params.topic,
      status: 'active',
      questionCount: params.questionCount,
      wordCount: 0,
      fillerCount: 0,
      readinessLabel: 'In Progress',
      overallScore: 0,
      summary: '',
      strengths: [],
      improvements: [],
      rubricScores: [],
      turnFeedback: [],
      transcript: [],
      createdAtMs,
    };
    const existing = readLocalJson<SessionRecord[]>(LS_SESSIONS_KEY, []);
    writeLocalJson(LS_SESSIONS_KEY, [localSession, ...existing].slice(0, 40));
    return;
  }

  const path = `users/${uid}/sessions/${params.id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'sessions', params.id), {
      id: params.id,
      ownerId: uid,
      roundType: params.roundType,
      track: params.track.slice(0, 64),
      interviewerId: params.interviewerId.slice(0, 32),
      interviewerName: params.interviewerName.slice(0, 64),
      topic: params.topic.slice(0, 240),
      status: 'active',
      questionCount: params.questionCount,
      wordCount: 0,
      fillerCount: 0,
      readinessLabel: 'In Progress',
      overallScore: 0,
      summary: '',
      strengths: [],
      improvements: [],
      rubricScores: [],
      createdAtMs,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function finalizeSession(
  uid: string | null,
  params: {
    sessionId: string;
    wordCount: number;
    fillerCount: number;
    evaluation: EvaluationReport;
    transcript: TranscriptEntry[];
  }
): Promise<void> {
  const safeStrengths = params.evaluation.strengths.slice(0, 10).map((s) => s.slice(0, 240));
  const safeImprovements = params.evaluation.improvements.slice(0, 10).map((s) => s.slice(0, 240));
  const safeRubric = params.evaluation.rubricScores.slice(0, 6).map((r) => ({
    dimension: r.dimension.slice(0, 80),
    score: Number(r.score || 0),
    rationale: r.rationale.slice(0, 300),
  }));

  if (!uid) {
    const existing = readLocalJson<SessionRecord[]>(LS_SESSIONS_KEY, []);
    const updated = existing.map((s) =>
      s.id === params.sessionId
        ? {
            ...s,
            status: 'completed' as const,
            wordCount: params.wordCount,
            fillerCount: params.fillerCount,
            readinessLabel: params.evaluation.readinessLabel,
            overallScore: params.evaluation.overallScore,
            summary: params.evaluation.summary,
            strengths: safeStrengths,
            improvements: safeImprovements,
            rubricScores: safeRubric,
            turnFeedback: params.evaluation.turnFeedback,
            transcript: params.transcript,
          }
        : s
    );
    writeLocalJson(LS_SESSIONS_KEY, updated);
    return;
  }

  const path = `users/${uid}/sessions/${params.sessionId}`;
  try {
    const batch = writeBatch(db);
    const sessionRef = doc(db, 'users', uid, 'sessions', params.sessionId);
    batch.update(sessionRef, {
      status: 'completed',
      wordCount: Math.max(0, Math.round(params.wordCount)),
      fillerCount: Math.max(0, Math.round(params.fillerCount)),
      readinessLabel: params.evaluation.readinessLabel,
      overallScore: Number(Math.max(0, Math.min(10, params.evaluation.overallScore)).toFixed(1)),
      summary: params.evaluation.summary.slice(0, 1200),
      strengths: safeStrengths,
      improvements: safeImprovements,
      rubricScores: safeRubric,
      updatedAt: serverTimestamp(),
    });

    params.transcript.slice(0, 40).forEach((t, idx) => {
      const turnId = makeSafeId(`t${idx}`);
      const turnRef = doc(db, 'users', uid, 'sessions', params.sessionId, 'turns', turnId);
      batch.set(turnRef, {
        id: turnId,
        ownerId: uid,
        sessionId: params.sessionId,
        turnIndex: idx,
        speakerRole: t.speakerRole,
        speakerId: t.speakerId.slice(0, 32),
        speakerName: t.speakerName.slice(0, 80),
        text: t.text.slice(0, 4000),
        category: (t.category || '').slice(0, 64),
        wordCount: Math.max(0, Math.round(t.wordCount)),
        fillerCount: Math.max(0, Math.round(t.fillerCount)),
        createdAt: serverTimestamp(),
      });
    });

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteAskedQuestion(
  uid: string | null,
  questionId: string
): Promise<void> {
  if (!uid) {
    const existing = readLocalJson<AskedQuestionRecord[]>(LS_ASKED_KEY, []);
    writeLocalJson(
      LS_ASKED_KEY,
      existing.filter((x) => x.id !== questionId)
    );
    return;
  }
  const path = `users/${uid}/askedQuestions/${questionId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'askedQuestions', questionId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function clearAllAskedQuestions(
  uid: string | null,
  records: AskedQuestionRecord[]
): Promise<void> {
  if (!uid) {
    localStorage.removeItem(LS_ASKED_KEY);
    return;
  }
  const path = `users/${uid}/askedQuestions`;
  try {
    const chunkSize = 400;
    for (let i = 0; i < records.length; i += chunkSize) {
      const batch = writeBatch(db);
      records.slice(i, i + chunkSize).forEach((rec) => {
        batch.delete(doc(db, 'users', uid, 'askedQuestions', rec.id));
      });
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function deleteSessionRecord(
  uid: string | null,
  sessionId: string
): Promise<void> {
  if (!uid) {
    const existing = readLocalJson<SessionRecord[]>(LS_SESSIONS_KEY, []);
    writeLocalJson(
      LS_SESSIONS_KEY,
      existing.filter((s) => s.id !== sessionId)
    );
    return;
  }
  const path = `users/${uid}/sessions/${sessionId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'sessions', sessionId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function updatePreferredSettings(
  uid: string,
  track: InterviewTrack,
  interviewerId: 'arjun' | 'meera'
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      preferredTrack: track,
      preferredInterviewer: interviewerId,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    // Ignore if user doc not created yet
    console.warn('Could not update preferences:', err);
  }
}
