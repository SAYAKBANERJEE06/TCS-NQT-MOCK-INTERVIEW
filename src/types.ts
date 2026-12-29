export type NavView = 'studio' | 'gd' | 'bank' | 'history';

export type RoundType = 'personal' | 'gd';

export type InterviewTrack =
  | 'TCS NQT Ninja'
  | 'TCS NQT Digital'
  | 'TCS NQT Prime'
  | 'General HR & Behavioral';

export interface HumanPersona {
  id: string;
  name: string;
  role: string;
  specialty: string;
  avatarUrl: string;
  voiceLabel: string;
  initials: string;
  stance?: string;
}

export const INTERVIEWERS: HumanPersona[] = [
  {
    id: 'arjun',
    name: 'Arjun Mehta',
    role: 'Senior Engineering Director',
    specialty: 'Technical, CS Fundamentals, Projects & System Design',
    avatarUrl: '/src/assets/images/interviewer_arjun_1798527020262.jpg',
    voiceLabel: 'Deep · Calm',
    initials: 'AM',
  },
  {
    id: 'meera',
    name: 'Meera Nair',
    role: 'HR & Talent Director',
    specialty: 'Behavioral, Managerial, Ethics & Culture Fit',
    avatarUrl: '/src/assets/images/interviewer_meera_1798527021329.jpg',
    voiceLabel: 'Warm · Clear',
    initials: 'MN',
  },
];

export const GD_PANELISTS: HumanPersona[] = [
  {
    id: 'rohan',
    name: 'Rohan Deshmukh',
    role: 'Peer Candidate',
    specialty: 'Growth & Innovation Angle',
    avatarUrl: '/src/assets/images/gd_panelist_rohan_1798527020674.jpg',
    voiceLabel: 'Assertive',
    initials: 'RD',
    stance: 'Pro-adoption & momentum',
  },
  {
    id: 'priya',
    name: 'Priya Iyer',
    role: 'Peer Candidate',
    specialty: 'Economics & Feasibility',
    avatarUrl: '/src/assets/images/gd_panelist_priya_1798527021708.jpg',
    voiceLabel: 'Crisp',
    initials: 'PI',
    stance: 'Data & ROI focused',
  },
  {
    id: 'kabir',
    name: 'Kabir Sharma',
    role: 'Peer Candidate',
    specialty: 'Risk & Critical Analysis',
    avatarUrl: '/src/assets/images/gd_panelist_kabir_1798527022303.jpg',
    voiceLabel: 'Measured',
    initials: 'KS',
    stance: 'Flags ethics & trade-offs',
  },
  {
    id: 'ananya',
    name: 'Ananya Sen',
    role: 'Peer Candidate',
    specialty: 'Consensus & Synthesis',
    avatarUrl: '/src/assets/images/gd_panelist_ananya_1798527022320.jpg',
    voiceLabel: 'Diplomatic',
    initials: 'AS',
    stance: 'Bridges competing views',
  },
];

export const TRACKS: { value: InterviewTrack; short: string; description: string }[] = [
  {
    value: 'TCS NQT Ninja',
    short: 'Ninja',
    description: 'CS basics, OOP, SQL fundamentals, aptitude logic & communication.',
  },
  {
    value: 'TCS NQT Digital',
    short: 'Digital',
    description: 'DSA, DBMS normalization, OS/CN, real projects & scenario questions.',
  },
  {
    value: 'TCS NQT Prime',
    short: 'Prime',
    description: 'System design, scalability, concurrency, architecture & deep trade-offs.',
  },
  {
    value: 'General HR & Behavioral',
    short: 'HR',
    description: 'STAR stories, teamwork, pressure handling, relocation & ethics.',
  },
];

export interface TranscriptEntry {
  id: string;
  speakerRole: 'interviewer' | 'panelist' | 'candidate' | 'moderator';
  speakerId: string;
  speakerName: string;
  text: string;
  questionText?: string;
  category?: string;
  stanceLabel?: string;
  briefTip?: string;
  wordCount: number;
  fillerCount: number;
  timestamp: string;
}

export interface RubricScore {
  dimension: string;
  score: number;
  rationale: string;
}

export interface TurnFeedback {
  questionOrContext: string;
  candidateSummary: string;
  score: number;
  feedback: string;
  modelAnswer: string;
}

export interface EvaluationReport {
  readinessLabel: 'Strong' | 'Job Ready' | 'Developing' | 'Needs Work';
  overallScore: number;
  summary: string;
  rubricScores: RubricScore[];
  strengths: string[];
  improvements: string[];
  turnFeedback: TurnFeedback[];
}

export interface AskedQuestionRecord {
  id: string;
  roundType: RoundType;
  track: string;
  category: string;
  text: string;
  normalizedKey: string;
  sessionId: string;
  createdAtMs: number;
}

export interface SessionRecord {
  id: string;
  roundType: RoundType;
  track: string;
  interviewerId: string;
  interviewerName: string;
  topic: string;
  status: 'active' | 'completed';
  questionCount: number;
  wordCount: number;
  fillerCount: number;
  readinessLabel: string;
  overallScore: number;
  summary: string;
  strengths: string[];
  improvements: string[];
  rubricScores: RubricScore[];
  turnFeedback: TurnFeedback[];
  transcript: TranscriptEntry[];
  createdAtMs: number;
}

export interface GdTopicBundle {
  topic: string;
  category: string;
  contextBrief: string;
  angles: string[];
  moderatorOpening: string;
}

export const FILLER_WORDS = [
  'um',
  'uh',
  'er',
  'ah',
  'hmm',
  'like',
  'basically',
  'actually',
  'literally',
  'you know',
  'i mean',
  'sort of',
  'kind of',
];

export function countWordsAndFillers(text: string): { wordCount: number; fillerCount: number } {
  const cleaned = text.trim();
  if (!cleaned) return { wordCount: 0, fillerCount: 0 };
  const words = cleaned.split(/\s+/).filter(Boolean);
  const lower = ` ${cleaned.toLowerCase().replace(/[^a-z0-9\s]/g, ' ')} `;
  let fillerCount = 0;
  for (const filler of FILLER_WORDS) {
    const regex = new RegExp(`\\b${filler}\\b`, 'g');
    const matches = lower.match(regex);
    if (matches) fillerCount += matches.length;
  }
  return { wordCount: words.length, fillerCount };
}

export function normalizeQuestionKey(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);
}

export function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}
