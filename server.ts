import dotenv from 'dotenv';
dotenv.config();

import express from 'express';
import type { Request, Response } from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Shared Gemini client for text reasoning & structured outputs
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// Dedicated v1beta client for TTS (gemini-3.8-flash-lite-tts) and Audio Transcription (gemini-3.5-transcribe)
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'if', 'in', 'on', 'at', 'to', 'for', 'of', 'with',
  'by', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'do', 'does',
  'did', 'will', 'would', 'shall', 'should', 'can', 'could', 'may', 'might', 'what', 'how',
  'why', 'when', 'where', 'which', 'who', 'whom', 'your', 'you', 'me', 'my', 'i', 'tell',
  'explain', 'describe', 'give', 'about', 'from', 'that', 'this', 'these', 'those', 'it',
  'its', 'they', 'them', 'their', 'we', 'our', 'us', 'as', 'into', 'like', 'some', 'any',
]);

function normalizeText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenSet(raw: string): Set<string> {
  const words = normalizeText(raw)
    .split(' ')
    .filter((w) => w.length > 2 && !STOP_WORDS.has(w));
  return new Set(words);
}

function jaccardSimilarity(a: string, b: string): number {
  const setA = tokenSet(a);
  const setB = tokenSet(b);
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const w of setA) {
    if (setB.has(w)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function findNearDuplicate(candidate: string, existing: string[], threshold = 0.62): string | null {
  const normCandidate = normalizeText(candidate);
  for (const item of existing) {
    const normItem = normalizeText(item);
    if (!normItem) continue;
    if (normCandidate === normItem) return item;
    if (jaccardSimilarity(candidate, item) >= threshold) return item;
  }
  return null;
}

function requireApiKey(res: Response): boolean {
  if (!process.env.GEMINI_API_KEY) {
    res.status(503).json({
      error: 'Gemini API key is not configured on the server. Please check Settings > Secrets.',
    });
    return false;
  }
  return true;
}

function extractErrorMessage(err: unknown): string {
  if (err && typeof err === 'object') {
    const e = err as { message?: string; status?: number };
    const msg = e.message || String(err);
    if (msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID')) {
      return 'Invalid or unauthorized Gemini API key. Please check Settings > Secrets.';
    }
    if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
      return 'Gemini API quota reached. Please wait a moment and try again.';
    }
    return msg;
  }
  return String(err);
}

const PERSONA_VOICES: Record<string, { voice: 'Charon' | 'Kore' | 'Puck' | 'Zephyr' | 'Fenrir'; style: string }> = {
  arjun: {
    voice: 'Charon',
    style: 'Composed, warm, authoritative senior Indian male engineering director conducting a realistic technical interview. Clear, natural conversational pace.',
  },
  meera: {
    voice: 'Kore',
    style: 'Encouraging, articulate, calm senior Indian female HR director conducting a personal interview. Professional yet approachable tone.',
  },
  rohan: {
    voice: 'Puck',
    style: 'Confident, energetic young male engineering graduate making a persuasive point in a campus placement group discussion.',
  },
  priya: {
    voice: 'Zephyr',
    style: 'Sharp, articulate young female candidate speaking clearly with practical data-driven reasoning in a group discussion.',
  },
  kabir: {
    voice: 'Fenrir',
    style: 'Analytical, measured young male candidate politely raising counterpoints and trade-offs in a formal group discussion.',
  },
  ananya: {
    voice: 'Kore',
    style: 'Poised, diplomatic young female candidate synthesizing different viewpoints warmly in a group discussion.',
  },
  moderator: {
    voice: 'Charon',
    style: 'Neutral, crisp corporate placement evaluator moderating a TCS NQT group discussion.',
  },
};

const app = express();
app.use(express.json({ limit: '15mb' }));

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true, hasApiKey: Boolean(process.env.GEMINI_API_KEY) });
});

/**
 * Generates the next non-repeating personal interview question or contextual follow-up.
 */
app.post('/api/interview/next', async (req: Request, res: Response) => {
  if (!requireApiKey(res)) return;

  try {
    const {
      track = 'TCS NQT Digital',
      interviewerId = 'arjun',
      interviewerName = 'Arjun Mehta',
      roleFocus = '',
      questionNumber = 1,
      totalQuestions = 5,
      history = [],
      excludedQuestions = [],
    } = req.body as {
      track?: string;
      interviewerId?: string;
      interviewerName?: string;
      roleFocus?: string;
      questionNumber?: number;
      totalQuestions?: number;
      history?: Array<{ role: string; text: string }>;
      excludedQuestions?: string[];
    };

    const sessionAsked = history.filter((h) => h.role === 'interviewer').map((h) => h.text);
    const allExcluded = Array.from(new Set([...excludedQuestions, ...sessionAsked]))
      .filter((q) => typeof q === 'string' && q.trim().length > 0)
      .slice(-180);

    const lastCandidate = [...history].reverse().find((h) => h.role === 'candidate');
    const isFirstQuestion = history.length === 0 || questionNumber <= 1;

    const systemInstruction = `You are ${interviewerName}, a real, attentive human ${
      interviewerId === 'meera'
        ? 'HR & Managerial Interview Director'
        : 'Senior Technical Lead & Engineering Interviewer'
    } conducting a face-to-face ${track} personal interview.

RULES:
1. Speak naturally like a real human interviewer sitting directly across from the candidate—warm, sharp, concise, NO markdown bullets, NO robotic phrasing, NO preamble like "Sure!" or "Here is your question:".
2. Keep the spoken message between 1 to 3 natural sentences (max ~55 words) so it sounds effortless when spoken aloud as audio.
3. NEVER repeat, paraphrase, or ask a closely similar question to ANY question in the Excluded Questions list below. Choose fresh angles, distinct core topics (DSA, DBMS, OOPs, OS, CN, Software Engineering, System Design, Cloud, Scenario-based Behavioral, Ethics, Project Architecture, Conflict Resolution, Career Goals).
4. ${
      isFirstQuestion
        ? 'This is the opening question. Greet the candidate briefly by welcoming them to the interview room and ask one fresh opening question (avoid asking the cliché generic "Tell me about yourself" if it appears in the excluded list).'
        : 'Start with a brief, genuine 1-sentence human acknowledgment/reaction to what the candidate just said (mentioning a specific detail from their answer if present, without revealing a rubric score), then transition cleanly into the next fresh question OR a crisp contextual follow-up.'
    }
5. Make sure the "questionText" field holds ONLY the standalone core question (without the greeting or acknowledgment), so it can be cleanly stored in the candidate's non-repeat question bank.
6. Set "spokenMessage" to the full natural line you will speak aloud (acknowledgment + question).
7. Track alignment:
   - TCS NQT Ninja: CS fundamentals, OOP basics, basic SQL/DBMS, logic, communication, willingness to learn.
   - TCS NQT Digital: Intermediate DSA, SQL joins/normalization, OS/CN concepts, REST APIs, real project trade-offs, situational leadership.
   - TCS NQT Prime: System design, scalability, complex algorithms/complexity, concurrency, cloud/AI architecture, deep debugging, stakeholder trade-offs.
   - General HR & Behavioral: STAR-method stories, teamwork, pressure handling, TCS values/ethics, strengths/weaknesses, relocation, long-term growth.`;

    const buildPrompt = (extraWarning = '') => {
      const historyBlock = history
        .slice(-10)
        .map((h) => `${h.role === 'interviewer' ? interviewerName : 'Candidate'}: ${h.text}`)
        .join('\n');

      const excludeBlock =
        allExcluded.length > 0
          ? allExcluded.map((q, i) => `${i + 1}. ${q}`).join('\n')
          : '(None yet — this is the candidate’s first interview.)';

      return `Interview Track: ${track}
Focus Skills / Role: ${roleFocus || 'Standard campus placement syllabus'}
Progress: Question ${questionNumber} of ${totalQuestions}
Candidate's Last Answer: ${lastCandidate ? lastCandidate.text : '(No answer yet — starting interview)'}

Recent Conversation:
${historyBlock || '(Opening turn)'}

Excluded Questions (NEVER repeat or closely paraphrase any of these):
${excludeBlock}
${extraWarning ? `\nSTRICT RETRY NOTICE: ${extraWarning}` : ''}

Return strictly valid JSON matching the schema.`;
    };

    const schema = {
      type: 'object',
      properties: {
        spokenMessage: {
          type: 'string',
          description: 'Natural 1-3 sentence message spoken aloud by the interviewer, including brief reaction to prior answer + next question.',
        },
        questionText: {
          type: 'string',
          description: 'Standalone core question only, without greeting or acknowledgment, for storing in the non-repeat archive.',
        },
        category: {
          type: 'string',
          description: 'Short category like "DBMS", "OOPs", "DSA", "System Design", "Behavioral", "Projects", "Operating Systems", "Networking", "HR & Ethics".',
        },
        isFollowUp: {
          type: 'boolean',
          description: 'True if directly probing deeper into the candidate’s last answer.',
        },
        briefTip: {
          type: 'string',
          description: 'A quiet 1-line hint about what strong interviewers listen for in this question (max 14 words).',
        },
      },
      required: ['spokenMessage', 'questionText', 'category', 'isFollowUp', 'briefTip'],
    };

    const callModel = async (extraWarning = '') => {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction: systemInstruction,
        input: buildPrompt(extraWarning),
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema,
        },
        store: false,
      });

      const raw = interaction.output_text?.trim();
      if (!raw) throw new Error('Model returned an empty response.');
      return JSON.parse(raw) as {
        spokenMessage: string;
        questionText: string;
        category: string;
        isFollowUp: boolean;
        briefTip: string;
      };
    };

    let result = await callModel();
    const dup = findNearDuplicate(result.questionText, allExcluded);
    if (dup) {
      result = await callModel(
        `Your previous draft ("${result.questionText}") was too similar to excluded question "${dup}". Pick a completely different subject area and phrasing.`
      );
    }

    res.json(result);
  } catch (err) {
    console.error('Error in /api/interview/next:', err);
    res.status(500).json({ error: extractErrorMessage(err) });
  }
});

/**
 * Generates a fresh, non-repeating TCS NQT-style Group Discussion topic.
 */
app.post('/api/gd/topic', async (req: Request, res: Response) => {
  if (!requireApiKey(res)) return;

  try {
    const {
      track = 'TCS NQT Digital',
      excludedTopics = [],
    } = req.body as { track?: string; excludedTopics?: string[] };

    const allExcluded = excludedTopics
      .filter((t) => typeof t === 'string' && t.trim().length > 0)
      .slice(-150);

    const schema = {
      type: 'object',
      properties: {
        topic: {
          type: 'string',
          description: 'Crisp, debatable TCS NQT-style GD topic title (6-14 words).',
        },
        category: {
          type: 'string',
          description: 'Theme such as "Technology & Ethics", "Economy & Work", "Society & Education", "Sustainability", "Abstract Case", or "Corporate Culture".',
        },
        contextBrief: {
          type: 'string',
          description: 'Two concise sentences setting real-world context for the 60-second prep stage.',
        },
        angles: {
          type: 'array',
          items: { type: 'string' },
          description: 'Exactly 3 crisp viewpoints/dimensions candidates can explore (max 10 words each).',
        },
        moderatorOpening: {
          type: 'string',
          description: 'Natural 2-sentence opening line spoken by the moderator announcing the topic and inviting someone to open.',
        },
      },
      required: ['topic', 'category', 'contextBrief', 'angles', 'moderatorOpening'],
    };

    const callModel = async (extraWarning = '') => {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction:
          'You are a TCS NQT campus placement Group Discussion evaluator creating fresh, thought-provoking, balanced corporate GD topics relevant to Indian & global technology graduates. Avoid clichés already listed in Excluded Topics.',
        input: `Track: ${track}
Excluded Topics (NEVER repeat or closely paraphrase any of these):
${allExcluded.length > 0 ? allExcluded.map((t, i) => `${i + 1}. ${t}`).join('\n') : '(None yet)'}
${extraWarning ? `\nSTRICT RETRY NOTICE: ${extraWarning}` : ''}

Generate ONE brand-new, engaging, well-balanced GD topic matching the JSON schema.`,
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema,
        },
        store: false,
      });

      const raw = interaction.output_text?.trim();
      if (!raw) throw new Error('Model returned an empty response.');
      return JSON.parse(raw) as {
        topic: string;
        category: string;
        contextBrief: string;
        angles: string[];
        moderatorOpening: string;
      };
    };

    let result = await callModel();
    const dup = findNearDuplicate(result.topic, allExcluded, 0.58);
    if (dup) {
      result = await callModel(
        `Draft "${result.topic}" overlaps too closely with previously used topic "${dup}". Select a completely unrelated domain.`
      );
    }

    res.json(result);
  } catch (err) {
    console.error('Error in /api/gd/topic:', err);
    res.status(500).json({ error: extractErrorMessage(err) });
  }
});

/**
 * Generates the next realistic peer intervention in a TCS NQT Group Discussion.
 */
app.post('/api/gd/turn', async (req: Request, res: Response) => {
  if (!requireApiKey(res)) return;

  try {
    const {
      topic,
      phase = 'discussion',
      lastSpeakerId = '',
      transcript = [],
      candidateName = 'Candidate',
      candidatePointsCount = 0,
      targetSpeakerId = '',
    } = req.body as {
      topic: string;
      phase?: 'opening' | 'discussion' | 'conclusion';
      lastSpeakerId?: string;
      transcript?: Array<{ speakerId: string; speakerName: string; role: string; text: string }>;
      candidateName?: string;
      candidatePointsCount?: number;
      targetSpeakerId?: string;
    };

    const panelRoster = [
      { id: 'rohan', name: 'Rohan Deshmukh', stance: 'Assertive innovator who champions bold adoption, speed, and real-world tech momentum.' },
      { id: 'priya', name: 'Priya Iyer', stance: 'Pragmatic economist who grounds arguments in ROI, employability, and India-specific infrastructure.' },
      { id: 'kabir', name: 'Kabir Sharma', stance: 'Analytical skeptic who politely flags risks, ethics, hidden costs, and unintended consequences.' },
      { id: 'ananya', name: 'Ananya Sen', stance: 'Balanced synthesizer who connects peers’ arguments, acknowledges good points, and builds consensus.' },
    ];

    const available = targetSpeakerId
      ? panelRoster.filter((p) => p.id === targetSpeakerId)
      : panelRoster.filter((p) => p.id !== lastSpeakerId);

    const chosen = available[Math.floor(Math.random() * available.length)] || panelRoster[0];

    const schema = {
      type: 'object',
      properties: {
        speakerId: { type: 'string', description: `Must be "${chosen.id}".` },
        speakerName: { type: 'string', description: `Must be "${chosen.name}".` },
        stanceLabel: { type: 'string', description: 'Short 2-word tag like "Builds On", "Counters", "Adds Data", "Synthesizes", "Opens Topic".' },
        text: {
          type: 'string',
          description: 'Natural 2-3 sentence spoken contribution (35-65 words max) suitable for live TTS audio in a group discussion.',
        },
        inviteCandidate: {
          type: 'boolean',
          description: 'True if the speaker naturally leaves space or glances toward the candidate to weigh in.',
        },
      },
      required: ['speakerId', 'speakerName', 'stanceLabel', 'text', 'inviteCandidate'],
    };

    const transcriptText =
      transcript.length > 0
        ? transcript
            .slice(-10)
            .map((t) => `${t.speakerName} (${t.role === 'candidate' ? 'Candidate / You' : 'Peer'}): ${t.text}`)
            .join('\n')
        : '(No points spoken yet — this opens the group discussion.)';

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: `You are ${chosen.name} participating in a live TCS NQT campus placement Group Discussion.
Persona: ${chosen.stance}

RULES:
- Speak naturally as a polite, sharp young graduate candidate (NO markdown, NO bullet lists, NO "Rohan:" prefix).
- Keep your turn crisp: 2-3 spoken sentences (about 35-60 words).
- If the human candidate (${candidateName}) spoke recently, directly reference, build on, or respectfully counter ONE specific idea they raised!
- Never repeat arguments already made in the transcript; move the debate forward.
- Phase guidance:
  * "opening": Define the scope clearly and put forward an engaging opening angle.
  * "discussion": React specifically to peers or ${candidateName}, introduce fresh evidence/examples/trade-offs.
  * "conclusion": Help pull threads together into a balanced takeaway without dismissing dissenting views.`,
      input: `GD Topic: "${topic}"
Current Phase: ${phase}
Candidate has spoken ${candidatePointsCount} time(s).
Recent Discussion:
${transcriptText}

Now deliver ${chosen.name}'s next spoken turn strictly matching the JSON schema.`,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema,
      },
      store: false,
    });

    const raw = interaction.output_text?.trim();
    if (!raw) throw new Error('Model returned an empty response.');
    const parsed = JSON.parse(raw) as {
      speakerId: string;
      speakerName: string;
      stanceLabel: string;
      text: string;
      inviteCandidate: boolean;
    };

    res.json({
      ...parsed,
      speakerId: chosen.id,
      speakerName: chosen.name,
    });
  } catch (err) {
    console.error('Error in /api/gd/turn:', err);
    res.status(500).json({ error: extractErrorMessage(err) });
  }
});

/**
 * Generates comprehensive post-session evaluation & model answers for Personal Interview or GD.
 */
app.post('/api/evaluate', async (req: Request, res: Response) => {
  if (!requireApiKey(res)) return;

  try {
    const {
      roundType = 'personal',
      track = 'TCS NQT Digital',
      topic = '',
      transcript = [],
      fillerCount = 0,
      wordCount = 0,
    } = req.body as {
      roundType?: 'personal' | 'gd';
      track?: string;
      topic?: string;
      transcript?: Array<{ speakerRole: string; speakerName: string; text: string; category?: string }>;
      fillerCount?: number;
      wordCount?: number;
    };

    const schema = {
      type: 'object',
      properties: {
        readinessLabel: {
          type: 'string',
          enum: ['Strong', 'Job Ready', 'Developing', 'Needs Work'],
        },
        overallScore: {
          type: 'number',
          description: 'Overall readiness score from 0 to 10 (1 decimal allowed).',
        },
        summary: {
          type: 'string',
          description: 'Crisp, honest 2-3 sentence executive debrief directly addressing the candidate.',
        },
        rubricScores: {
          type: 'array',
          description: 'Exactly 5 rubric dimensions scored out of 10 with short concrete rationale.',
          items: {
            type: 'object',
            properties: {
              dimension: { type: 'string' },
              score: { type: 'number' },
              rationale: { type: 'string' },
            },
            required: ['dimension', 'score', 'rationale'],
          },
        },
        strengths: {
          type: 'array',
          items: { type: 'string' },
          description: '2-4 specific strengths observed in the candidate’s actual words.',
        },
        improvements: {
          type: 'array',
          items: { type: 'string' },
          description: '2-4 specific, actionable improvements.',
        },
        turnFeedback: {
          type: 'array',
          description: 'Feedback and crisp model answer for each candidate response (matching order).',
          items: {
            type: 'object',
            properties: {
              questionOrContext: { type: 'string' },
              candidateSummary: { type: 'string' },
              score: { type: 'number' },
              feedback: { type: 'string' },
              modelAnswer: { type: 'string' },
            },
            required: ['questionOrContext', 'candidateSummary', 'score', 'feedback', 'modelAnswer'],
          },
        },
      },
      required: ['readinessLabel', 'overallScore', 'summary', 'rubricScores', 'strengths', 'improvements', 'turnFeedback'],
    };

    const fullTranscript = transcript
      .map((t, i) => `[${i + 1}] ${t.speakerName} (${t.speakerRole}): ${t.text}`)
      .join('\n');

    const rubricGuide =
      roundType === 'gd'
        ? 'Dimensions: Content Depth, Communication Clarity, Listening & Peer Engagement, Structure & Logic, Consensus & Initiative.'
        : 'Dimensions: Technical / Content Depth, Communication Clarity, Structure & Reasoning, Relevance & Conciseness, Composure & Confidence.';

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: `You are a fair, candid TCS NQT senior hiring panelist grading a candidate's ${
        roundType === 'gd' ? 'Group Discussion' : 'Personal Interview'
      }.
Grade strictly based on what the candidate ACTUALLY said—never inflate scores for empty or very brief answers, and never punish silence from peer panelists.
Provide realistic, actionable advice and crisp, natural model answers (2-4 sentences each) the candidate could actually speak aloud in a real interview.`,
      input: `Round Type: ${roundType === 'gd' ? 'TCS NQT Group Discussion' : 'Personal Interview'}
Track: ${track}
${topic ? `Topic: ${topic}\n` : ''}Metrics: ${wordCount} total words spoken, ${fillerCount} filler words detected ("um", "uh", "like", "basically", "actually", etc.).
${rubricGuide}

Full Transcript:
${fullTranscript || '(No turns recorded.)'}

Generate the evaluation report strictly matching the JSON schema.`,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema,
      },
      store: false,
    });

    const raw = interaction.output_text?.trim();
    if (!raw) throw new Error('Model returned an empty evaluation.');
    const evaluation = JSON.parse(raw);

    res.json(evaluation);
  } catch (err) {
    console.error('Error in /api/evaluate:', err);
    res.status(500).json({ error: extractErrorMessage(err) });
  }
});

/**
 * Generates natural spoken WAV audio for any human interviewer or GD panelist via Gemini TTS.
 */
app.post('/api/tts', async (req: Request, res: Response) => {
  if (!requireApiKey(res)) return;

  try {
    const { text, personaId = 'arjun' } = req.body as { text?: string; personaId?: string };
    const cleanText = typeof text === 'string' ? text.trim().slice(0, 1400) : '';
    if (!cleanText) {
      res.status(400).json({ error: 'Text is required for audio synthesis.' });
      return;
    }

    const profile = PERSONA_VOICES[personaId] || PERSONA_VOICES.arjun;

    const interaction = await audioAi.interactions.create({
      model: 'gemini-3.8-flash-lite-tts',
      input: [
        {
          type: 'text',
          text: cleanText,
          annotations: [
            {
              type: 'speech_metadata',
              style: profile.style,
            },
          ],
        },
      ],
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [
          {
            language: 'en-US',
            voice: profile.voice,
          },
        ],
      },
      store: false,
    });

    const audio = interaction.output_audio;
    if (!audio?.data) {
      res.status(502).json({ error: 'Speech service returned no audio data.' });
      return;
    }

    res.json({
      audioBase64: audio.data,
      mimeType: audio.mime_type || 'audio/wav',
      voice: profile.voice,
    });
  } catch (err) {
    console.error('Error in /api/tts:', err);
    res.status(500).json({ error: extractErrorMessage(err) });
  }
});

/**
 * Transcribes recorded candidate microphone audio using gemini-3.5-transcribe.
 */
app.post('/api/transcribe', async (req: Request, res: Response) => {
  if (!requireApiKey(res)) return;

  try {
    const { audioBase64, mimeType = 'audio/webm' } = req.body as {
      audioBase64?: string;
      mimeType?: string;
    };

    if (!audioBase64 || typeof audioBase64 !== 'string') {
      res.status(400).json({ error: 'Audio data is required for transcription.' });
      return;
    }

    // Normalize codec suffix (e.g. "audio/webm;codecs=opus" -> "audio/webm")
    const normalizedMime = mimeType.split(';')[0].trim() || 'audio/webm';

    const interaction = await audioAi.interactions.create({
      model: 'gemini-3.5-transcribe',
      input: [
        {
          type: 'audio',
          data: audioBase64,
          mime_type: normalizedMime,
        },
        {
          type: 'text',
          text: 'Transcribe this spoken interview response verbatim in English. Preserve technical terms, programming concepts, and filler words like um or uh if clearly spoken. Output only the transcript text.',
        },
      ],
      store: false,
    });

    const transcript = (interaction.output_text || '').trim();
    res.json({ transcript });
  } catch (err) {
    console.error('Error in /api/transcribe:', err);
    res.status(500).json({ error: extractErrorMessage(err) });
  }
});

async function startServer() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FrontRoom server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start FrontRoom server:', err);
  process.exit(1);
});
