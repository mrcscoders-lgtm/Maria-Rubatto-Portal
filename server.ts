import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import nodemailer from 'nodemailer';
import { Pool } from 'pg';
import type {
  AttendanceRecord,
  GradeRecord,
  OnlineWorksheet,
  PortalAcademicData,
  PortalUser,
  StudentRosterEntry,
  TeachingAssignment,
  UserRole,
  WorksheetQuestion,
  WorksheetSubmissionSummary,
} from './src/types/portal';

dotenv.config();

const __dirname =
  typeof import.meta?.url === 'string' && import.meta.url.length > 0
    ? path.dirname(fileURLToPath(import.meta.url))
    : process.cwd();

const PORT = Number(process.env.PORT) || 3000;
const IS_VERCEL = Boolean(
  process.env.VERCEL || process.env.VERCEL_ENV || process.env.AWS_LAMBDA_FUNCTION_NAME
);
const DATA_DIR = IS_VERCEL ? '/tmp/mrcs-data' : path.resolve(__dirname, 'data');
const STORE_PATH = path.resolve(DATA_DIR, 'store.json');

function getValidDatabaseUrl(): string {
  const candidates = [process.env.DATABASE_URL, process.env.POSTGRES_URL];
  for (const raw of candidates) {
    const trimmed = (raw || '').trim();
    if (!trimmed || !/^postgres(?:ql)?:\/\//i.test(trimmed)) {
      continue;
    }
    try {
      const parsed = new URL(trimmed);
      if (
        !parsed.hostname ||
        parsed.hostname === 'base' ||
        parsed.hostname === '___DUMMY___' ||
        !parsed.pathname ||
        parsed.pathname === '/'
      ) {
        continue;
      }
      return trimmed;
    } catch {
      continue;
    }
  }
  return '';
}

const DATABASE_URL = getValidDatabaseUrl();
const USERNAME_PATTERN = /^[A-Za-z0-9._-]{3,32}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VALID_ROLES: ReadonlySet<UserRole> = new Set(['admin', 'teacher', 'student']);
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const RESET_CODE_TTL_MS = 10 * 60 * 1000;
const RESET_COOLDOWN_MS = 30 * 1000;
const MAX_RESET_ATTEMPTS = 5;

const ENV_SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
    ? process.env.SESSION_SECRET.trim()
    : '';

interface StoredUser {
  id: string;
  name: string;
  username: string;
  email?: string;
  role: UserRole;
  grade?: string;
  section?: string;
  teachingAssignments?: TeachingAssignment[];
  passwordHash: string;
  createdAt: string;
}

interface PendingResetCode {
  codeHash: string;
  expiresAt: number;
  attempts: number;
  lastSentAt: number;
}

interface WorksheetAttempt {
  status: 'Pending' | 'Completed';
  startedAt?: string;
  score?: number;
  timedOut?: boolean;
  submittedAt?: string;
}

interface StudentAcademicRecord {
  grades: GradeRecord[];
  attendance: AttendanceRecord[];
  conduct: string;
  adviserNote: string;
  worksheetSubmissions?: Record<string, WorksheetAttempt>;
}

interface StoreData {
  users: StoredUser[];
  academic: PortalAcademicData;
  studentRecords: Record<string, StudentAcademicRecord>;
  pendingResetCodes: Record<string, PendingResetCode>;
  revokedTokens: Record<string, number>;
  sessionSecret?: string;
}

interface SessionPayload {
  userId: string;
  jti: string;
  exp: number;
}

interface AuthenticatedRequest extends Request {
  authUser?: PortalUser;
  authTokenJti?: string;
}

let pgPool: Pool | null = null;
let pgSchemaReady = false;

function getPgPool(): Pool | null {
  if (!DATABASE_URL) return null;
  if (!pgPool) {
    const isLocal =
      DATABASE_URL.includes('localhost') || DATABASE_URL.includes('127.0.0.1');
    pgPool = new Pool({
      connectionString: DATABASE_URL,
      max: 5,
      ssl: isLocal ? undefined : { rejectUnauthorized: false },
    });
  }
  return pgPool;
}

async function ensurePgTable(pool: Pool): Promise<void> {
  if (pgSchemaReady) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS mrcs_portal_store (
      id TEXT PRIMARY KEY,
      data JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  pgSchemaReady = true;
}

function asyncHandler(
  fn: (req: AuthenticatedRequest, res: Response, next: NextFunction) => Promise<void>
) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function createDefaultAcademicData(): PortalAcademicData {
  return {
    grades: [
      {
        id: 'grd-1',
        subject: 'Mathematics',
        teacher: 'Sr. Elena Tesfaye',
        quarter1: 91,
        quarter2: 94,
        midterm: 92,
        currentAverage: 92.3,
        remarks: 'Strong analytical progress',
      },
      {
        id: 'grd-2',
        subject: 'English Literature',
        teacher: 'Mr. Daniel Bekele',
        quarter1: 88,
        quarter2: 90,
        midterm: 89,
        currentAverage: 89.0,
        remarks: 'Well-structured essays',
      },
      {
        id: 'grd-3',
        subject: 'Biology & Life Sciences',
        teacher: 'Ms. Selamawit Girma',
        quarter1: 93,
        quarter2: 95,
        midterm: 94,
        currentAverage: 94.0,
        remarks: 'Exemplary lab reports',
      },
      {
        id: 'grd-4',
        subject: 'Civic & Ethical Education',
        teacher: 'Mr. Yohannes Alemu',
        quarter1: 96,
        quarter2: 95,
        midterm: 97,
        currentAverage: 96.0,
        remarks: 'Consistent leadership in class',
      },
      {
        id: 'grd-5',
        subject: 'Physics',
        teacher: 'Mr. Dawit Tadesse',
        quarter1: 85,
        quarter2: 88,
        midterm: 87,
        currentAverage: 86.7,
        remarks: 'Steady improvement in problem sets',
      },
    ],
    attendance: [
      {
        id: 'att-1',
        date: '2026-12-11',
        status: 'Present',
        subject: 'Morning Assembly & Homeroom',
        note: 'On time',
      },
      {
        id: 'att-2',
        date: '2026-12-10',
        status: 'Present',
        subject: 'Mathematics & Sciences',
        note: 'Full attendance',
      },
      {
        id: 'att-3',
        date: '2026-12-09',
        status: 'Late',
        subject: 'First Period English',
        note: 'Arrived 7 minutes after bell',
      },
      {
        id: 'att-4',
        date: '2026-12-08',
        status: 'Present',
        subject: 'Full School Day',
        note: 'On time',
      },
      {
        id: 'att-5',
        date: '2026-12-04',
        status: 'Excused',
        subject: 'Afternoon Lab',
        note: 'Medical appointment with parent note',
      },
    ],
    reportSummary: {
      term: 'First Semester · Term 2',
      academicYear: '2026 – 2027',
      gradeLevel: 'Grade 10 · Section A',
      adviser: 'Sr. Elena Tesfaye',
      gpa: '91.6%',
      attendanceRate: '96.5%',
      conduct: 'Exemplary',
      adviserNote:
        'Demonstrates diligent study habits, respectful collaboration with peers, and steady commitment to holistic human formation.',
    },
    worksheets: [
      {
        id: 'ws-1',
        title: 'Quadratic Equations & Factoring Practice',
        subject: 'Mathematics',
        dueDate: '2026-12-18',
        timeLimitMinutes: 30,
        status: 'Pending',
        totalQuestions: 3,
        questions: [
          {
            id: 'q-1',
            prompt: 'What are the roots of x² - 5x + 6 = 0?',
            options: ['x = 1 and x = 6', 'x = 2 and x = 3', 'x = -2 and x = -3', 'x = 5 and x = 1'],
            correctIndex: 1,
          },
          {
            id: 'q-2',
            prompt: 'Which value is the discriminant of 2x² + 4x + 2 = 0?',
            options: ['0', '8', '16', '-16'],
            correctIndex: 0,
          },
          {
            id: 'q-3',
            prompt: 'The vertex of y = (x - 3)² + 4 lies at which point?',
            options: ['(-3, 4)', '(3, -4)', '(3, 4)', '(4, 3)'],
            correctIndex: 2,
          },
        ],
      },
      {
        id: 'ws-2',
        title: 'Cellular Respiration & ATP Synthesis',
        subject: 'Biology & Life Sciences',
        dueDate: '2026-12-20',
        timeLimitMinutes: 30,
        status: 'Pending',
        totalQuestions: 2,
        questions: [
          {
            id: 'q-4',
            prompt: 'Which organelle is the primary site of aerobic ATP synthesis in eukaryotic cells?',
            options: ['Golgi apparatus', 'Mitochondrion', 'Ribosome', 'Lysosome'],
            correctIndex: 1,
          },
          {
            id: 'q-5',
            prompt: 'What is the initial stage of glucose breakdown that occurs in the cytosol?',
            options: ['Glycolysis', 'Citric acid cycle', 'Oxidative phosphorylation', 'Calvin cycle'],
            correctIndex: 0,
          },
        ],
      },
      {
        id: 'ws-3',
        title: 'Foundations of Civic Responsibility',
        subject: 'Civic & Ethical Education',
        dueDate: '2026-12-05',
        timeLimitMinutes: 30,
        status: 'Completed',
        score: 2,
        totalQuestions: 2,
        questions: [
          {
            id: 'q-6',
            prompt: 'Which principle emphasizes service to the common good alongside personal rights?',
            options: ['Civic solidarity', 'Unchecked individualism', 'Fiscal isolation', 'Arbitrary rule'],
            correctIndex: 0,
          },
          {
            id: 'q-7',
            prompt: 'Respectful dialogue in a school community primarily builds what outcome?',
            options: ['Exclusion', 'Mutual trust and fairness', 'Uniformity without thought', 'Conflict avoidance only'],
            correctIndex: 1,
          },
        ],
      },
    ],
  };
}

function normalizeStoreData(parsed: Partial<StoreData>): StoreData {
  const academic = parsed.academic ?? createDefaultAcademicData();
  academic.worksheets = (academic.worksheets ?? []).map((ws) => ({
    ...ws,
    timeLimitMinutes:
      typeof ws.timeLimitMinutes === 'number' && ws.timeLimitMinutes > 0
        ? ws.timeLimitMinutes
        : 30,
  }));
  const now = Date.now();
  const rawCodes =
    parsed.pendingResetCodes && typeof parsed.pendingResetCodes === 'object'
      ? parsed.pendingResetCodes
      : {};
  const pendingResetCodes: Record<string, PendingResetCode> = {};
  for (const [k, v] of Object.entries(rawCodes)) {
    if (v && typeof v.expiresAt === 'number' && v.expiresAt > now) {
      pendingResetCodes[k] = v;
    }
  }
  const rawRevoked =
    parsed.revokedTokens && typeof parsed.revokedTokens === 'object'
      ? parsed.revokedTokens
      : {};
  const revokedTokens: Record<string, number> = {};
  for (const [k, exp] of Object.entries(rawRevoked)) {
    if (typeof exp === 'number' && exp > now) {
      revokedTokens[k] = exp;
    }
  }
  return {
    users: Array.isArray(parsed.users) ? parsed.users : [],
    academic,
    studentRecords:
      parsed.studentRecords && typeof parsed.studentRecords === 'object'
        ? parsed.studentRecords
        : {},
    pendingResetCodes,
    revokedTokens,
    sessionSecret:
      typeof parsed.sessionSecret === 'string' && parsed.sessionSecret.length >= 32
        ? parsed.sessionSecret
        : undefined,
  };
}

function createInitialStore(): StoreData {
  return {
    users: [],
    academic: createDefaultAcademicData(),
    studentRecords: {},
    pendingResetCodes: {},
    revokedTokens: {},
    sessionSecret: ENV_SESSION_SECRET ? undefined : crypto.randomBytes(32).toString('hex'),
  };
}

function getSigningSecret(store: StoreData): string {
  if (ENV_SESSION_SECRET) {
    return ENV_SESSION_SECRET;
  }
  if (!store.sessionSecret || store.sessionSecret.length < 32) {
    store.sessionSecret = crypto.randomBytes(32).toString('hex');
  }
  return store.sessionSecret;
}

async function ensureStore(): Promise<StoreData> {
  const pool = getPgPool();
  if (pool) {
    await ensurePgTable(pool);
    const result = await pool.query<{ data: Partial<StoreData> }>(
      'SELECT data FROM mrcs_portal_store WHERE id = $1',
      ['main']
    );
    if (result.rows.length === 0) {
      const initial = createInitialStore();
      await pool.query(
        'INSERT INTO mrcs_portal_store (id, data) VALUES ($1, $2::jsonb) ON CONFLICT (id) DO NOTHING',
        ['main', JSON.stringify(initial)]
      );
      return initial;
    }
    const normalized = normalizeStoreData(result.rows[0].data ?? {});
    if (!ENV_SESSION_SECRET && !normalized.sessionSecret) {
      normalized.sessionSecret = crypto.randomBytes(32).toString('hex');
      await saveStore(normalized);
    }
    return normalized;
  }

  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(STORE_PATH)) {
    const initial = createInitialStore();
    fs.writeFileSync(STORE_PATH, JSON.stringify(initial, null, 2), 'utf8');
    return initial;
  }
  const raw = fs.readFileSync(STORE_PATH, 'utf8');
  const parsed = JSON.parse(raw) as Partial<StoreData>;
  const normalized = normalizeStoreData(parsed);
  if (!ENV_SESSION_SECRET && !normalized.sessionSecret) {
    normalized.sessionSecret = crypto.randomBytes(32).toString('hex');
    await saveStore(normalized);
  }
  return normalized;
}

function getOrCreateStudentRecord(
  store: StoreData,
  studentId: string
): StudentAcademicRecord {
  if (!store.studentRecords[studentId]) {
    store.studentRecords[studentId] = {
      grades: [],
      attendance: [],
      conduct: 'Good',
      adviserNote: 'No adviser remarks recorded yet.',
      worksheetSubmissions: {},
    };
  }
  if (!store.studentRecords[studentId].worksheetSubmissions) {
    store.studentRecords[studentId].worksheetSubmissions = {};
  }
  return store.studentRecords[studentId];
}

function calculateAverage(grades: GradeRecord[]): number | null {
  if (grades.length === 0) return null;
  const total = grades.reduce((sum, g) => sum + g.currentAverage, 0);
  return Math.round((total / grades.length) * 10) / 10;
}

function calculateAttendanceRate(attendance: AttendanceRecord[]): string {
  if (attendance.length === 0) return '—';
  const attended = attendance.filter(
    (entry) => entry.status === 'Present' || entry.status === 'Late' || entry.status === 'Excused'
  ).length;
  return `${((attended / attendance.length) * 100).toFixed(1)}%`;
}

function normalizeClassKey(grade?: string, section?: string): string {
  return `${(grade || '').trim().toLowerCase()}::${(section || '').trim().toLowerCase()}`;
}

function teacherCanAccessStudent(teacher: PortalUser, student: StoredUser): boolean {
  if (teacher.role === 'admin') return true;
  if (teacher.role !== 'teacher' || student.role !== 'student') return false;
  const assignments = teacher.teachingAssignments ?? [];
  if (assignments.length === 0) return false;
  const studentKey = normalizeClassKey(student.grade, student.section);
  return assignments.some(
    (a) => normalizeClassKey(a.grade, a.section) === studentKey
  );
}

function studentCanAccessWorksheet(
  student: Pick<PortalUser, 'role' | 'grade' | 'section'>,
  ws: OnlineWorksheet
): boolean {
  if (student.role !== 'student') return false;
  if (!ws.targetClasses || ws.targetClasses.length === 0) return true;
  const studentKey = normalizeClassKey(student.grade, student.section);
  return ws.targetClasses.some(
    (tc) => normalizeClassKey(tc.grade, tc.section) === studentKey
  );
}

function teacherCanViewWorksheet(teacher: PortalUser, ws: OnlineWorksheet): boolean {
  if (teacher.role === 'admin') return true;
  if (teacher.role !== 'teacher') return false;
  if (ws.createdById && ws.createdById === teacher.id) return true;
  if (!ws.targetClasses || ws.targetClasses.length === 0) return true;
  const assignments = teacher.teachingAssignments ?? [];
  return ws.targetClasses.some((tc) =>
    assignments.some(
      (a) => normalizeClassKey(a.grade, a.section) === normalizeClassKey(tc.grade, tc.section)
    )
  );
}

function hydrateWorksheetForStudent(
  ws: OnlineWorksheet,
  rec?: StudentAcademicRecord
): OnlineWorksheet {
  const attempt = rec?.worksheetSubmissions?.[ws.id];
  const status: 'Pending' | 'Completed' = attempt?.status ?? 'Pending';
  return {
    ...ws,
    status,
    startedAt: attempt?.startedAt,
    score: attempt?.score,
    timedOut: attempt?.timedOut,
    questions: ws.questions.map((q) =>
      status === 'Completed'
        ? q
        : {
            id: q.id,
            prompt: q.prompt,
            options: q.options,
          }
    ),
  };
}

function hydrateWorksheetForTeacher(
  ws: OnlineWorksheet,
  store: StoreData,
  assignedStudents: StoredUser[]
): OnlineWorksheet {
  const submissions: WorksheetSubmissionSummary[] = assignedStudents
    .filter((s) => studentCanAccessWorksheet(s, ws))
    .map((s) => {
      const attempt = store.studentRecords[s.id]?.worksheetSubmissions?.[ws.id];
      return {
        studentId: s.id,
        studentName: s.name,
        grade: s.grade || '',
        section: s.section || '',
        status: attempt?.status ?? 'Pending',
        score: attempt?.score,
        totalQuestions: ws.totalQuestions,
        timedOut: attempt?.timedOut,
        submittedAt: attempt?.submittedAt,
      };
    });

  return {
    ...ws,
    submissions,
  };
}

function buildRankedRoster(
  store: StoreData,
  targetStudents: StoredUser[]
): StudentRosterEntry[] {
  const allStudents = store.users.filter((u) => u.role === 'student');
  const classGroups = new Map<string, { id: string; avg: number | null }[]>();

  for (const s of allStudents) {
    const key = normalizeClassKey(s.grade, s.section);
    const rec = store.studentRecords[s.id];
    const avg = calculateAverage(rec?.grades ?? []);
    const group = classGroups.get(key) ?? [];
    group.push({ id: s.id, avg });
    classGroups.set(key, group);
  }

  const rankMap = new Map<string, { rank: number | null; classSize: number }>();
  for (const group of classGroups.values()) {
    const classSize = group.length;
    const withGrades = group
      .filter((item): item is { id: string; avg: number } => item.avg !== null)
      .sort((a, b) => b.avg - a.avg);

    let currentRank = 0;
    let prevAvg: number | null = null;
    withGrades.forEach((item, index) => {
      if (prevAvg === null || item.avg < prevAvg) {
        currentRank = index + 1;
        prevAvg = item.avg;
      }
      rankMap.set(item.id, { rank: currentRank, classSize });
    });

    for (const item of group) {
      if (item.avg === null) {
        rankMap.set(item.id, { rank: null, classSize });
      }
    }
  }

  return targetStudents
    .map((student) => {
      const rec = store.studentRecords[student.id];
      const grades = rec?.grades ?? [];
      const attendance = rec?.attendance ?? [];
      const avg = calculateAverage(grades);
      const rankInfo = rankMap.get(student.id) ?? { rank: null, classSize: 1 };

      return {
        student: sanitizeUser(student),
        grades,
        attendance,
        average: avg,
        attendanceRate: calculateAttendanceRate(attendance),
        rank: rankInfo.rank,
        classSize: rankInfo.classSize,
        conduct: rec?.conduct ?? 'Good',
        adviserNote: rec?.adviserNote ?? 'No adviser remarks recorded yet.',
      };
    })
    .sort((a, b) => {
      if (a.rank !== null && b.rank !== null) return a.rank - b.rank;
      if (a.rank !== null) return -1;
      if (b.rank !== null) return 1;
      return a.student.name.localeCompare(b.student.name);
    });
}

async function saveStore(store: StoreData): Promise<void> {
  const now = Date.now();
  for (const [k, v] of Object.entries(store.pendingResetCodes)) {
    if (!v || v.expiresAt <= now) {
      delete store.pendingResetCodes[k];
    }
  }
  for (const [k, exp] of Object.entries(store.revokedTokens)) {
    if (typeof exp !== 'number' || exp <= now) {
      delete store.revokedTokens[k];
    }
  }

  const pool = getPgPool();
  if (pool) {
    await ensurePgTable(pool);
    await pool.query(
      `INSERT INTO mrcs_portal_store (id, data, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
      ['main', JSON.stringify(store)]
    );
    return;
  }

  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function constantTimeStringMatch(a: string, b: string): boolean {
  const digestA = crypto.createHash('sha256').update(a).digest();
  const digestB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

function sanitizeUser(user: StoredUser): PortalUser {
  return {
    id: user.id,
    name: user.name,
    username: user.username,
    email: user.email,
    role: user.role,
    grade: user.grade,
    section: user.section,
    teachingAssignments: user.teachingAssignments,
  };
}

function parseTeachingAssignments(raw: unknown): TeachingAssignment[] | null {
  if (!Array.isArray(raw)) return null;
  const cleaned: TeachingAssignment[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') return null;
    const grade =
      typeof (item as { grade?: unknown }).grade === 'string'
        ? (item as { grade: string }).grade.trim()
        : '';
    const section =
      typeof (item as { section?: unknown }).section === 'string'
        ? (item as { section: string }).section.trim()
        : '';
    if (!grade || !section || grade.length > 40 || section.length > 40) {
      return null;
    }
    cleaned.push({ grade, section });
  }
  return cleaned.length > 0 && cleaned.length <= 20 ? cleaned : null;
}

function getSmtpConfig(): { user: string; pass: string } | null {
  const user = (process.env.SMTP_USER || '').trim();
  const pass = (process.env.SMTP_PASS || '').trim();
  if (!user || !pass) return null;
  return { user, pass };
}

function hashResetCode(userId: string, code: string, secret: string): string {
  return crypto
    .createHmac('sha256', secret)
    .update(`reset:${userId}:${code}`)
    .digest('hex');
}

function findUserByIdentifier(store: StoreData, identifier: string): StoredUser | undefined {
  const normalized = identifier.trim().toLowerCase();
  if (!normalized) return undefined;
  return store.users.find(
    (u) =>
      u.username.toLowerCase() === normalized ||
      (typeof u.email === 'string' && u.email.toLowerCase() === normalized)
  );
}

function getEnvAdminPassword(): string {
  return (process.env.MRCS_ADMIN_PASSWORD || '').trim();
}

function getNeedsAdminSetup(store: StoreData): boolean {
  if (getEnvAdminPassword().length > 0) {
    return false;
  }
  return !store.users.some((u) => u.role === 'admin');
}

function signSessionToken(userId: string, secret: string): string {
  const payload: SessionPayload = {
    userId,
    jti: crypto.randomUUID(),
    exp: Date.now() + SESSION_TTL_MS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', secret)
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${signature}`;
}

function verifySessionToken(token: string, secret: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, signature] = parts;
  if (!encodedPayload || !signature) return null;

  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(encodedPayload)
    .digest('base64url');

  const sigBuf = Buffer.from(signature, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const payload = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8')
    ) as SessionPayload;
    if (!payload.userId || !payload.jti || typeof payload.exp !== 'number') {
      return null;
    }
    if (Date.now() > payload.exp) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

function resolveUserById(store: StoreData, userId: string): PortalUser | null {
  if (userId === 'env-admin' && getEnvAdminPassword().length > 0) {
    return {
      id: 'env-admin',
      name: 'School Administrator',
      username: 'admin',
      role: 'admin',
    };
  }
  const found = store.users.find((u) => u.id === userId);
  return found ? sanitizeUser(found) : null;
}

function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice(7).trim();
  return token.length > 0 ? token : null;
}

const requireAuth = asyncHandler(
  async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const store = await ensureStore();
    const payload = verifySessionToken(token, getSigningSecret(store));
    if (!payload) {
      res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
      return;
    }
    if (store.revokedTokens[payload.jti]) {
      res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
      return;
    }
    const user = resolveUserById(store, payload.userId);
    if (!user) {
      res.status(401).json({ error: 'Account no longer exists.' });
      return;
    }
    req.authUser = user;
    req.authTokenJti = payload.jti;
    next();
  }
);

function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.authUser || req.authUser.role !== 'admin') {
    res.status(403).json({ error: 'Administrator access is required.' });
    return;
  }
  next();
}

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '100kb' }));

// Session status
app.get(
  '/api/session',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const store = await ensureStore();
    const adminManagedBySecret = getEnvAdminPassword().length > 0;
    const needsAdminSetup = getNeedsAdminSetup(store);
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Not signed in.', needsAdminSetup, adminManagedBySecret });
      return;
    }
    const payload = verifySessionToken(token, getSigningSecret(store));
    if (!payload || store.revokedTokens[payload.jti]) {
      res.status(401).json({ error: 'Session expired.', needsAdminSetup, adminManagedBySecret });
      return;
    }
    const user = resolveUserById(store, payload.userId);
    if (!user) {
      res.status(401).json({ error: 'Account not found.', needsAdminSetup, adminManagedBySecret });
      return;
    }
    res.json({ user, needsAdminSetup, adminManagedBySecret });
  })
);

// One-time first-run administrator setup
app.post(
  '/api/bootstrap',
  asyncHandler(async (req: Request, res: Response) => {
    const store = await ensureStore();
    if (!getNeedsAdminSetup(store)) {
      res.status(409).json({
        error: 'Administrator account is already configured. Please sign in.',
      });
      return;
    }

  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const emailRaw = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (name.length < 2 || name.length > 80) {
    res.status(400).json({ error: 'Please enter an administrator name (2–80 characters).' });
    return;
  }
  if (!USERNAME_PATTERN.test(username)) {
    res.status(400).json({
      error: 'Username must be 3–32 characters using letters, numbers, dots, underscores, or hyphens.',
    });
    return;
  }
  if (emailRaw && !EMAIL_PATTERN.test(emailRaw)) {
    res.status(400).json({ error: 'Please enter a valid recovery email address.' });
    return;
  }
  if (password.length < 12) {
    res.status(400).json({ error: 'Password must be at least 12 characters.' });
    return;
  }
  if (store.users.some((u) => u.username.toLowerCase() === username.toLowerCase())) {
    res.status(409).json({ error: 'That username is already in use.' });
    return;
  }

  const adminUser: StoredUser = {
    id: crypto.randomUUID(),
    name,
    username,
    email: emailRaw || undefined,
    role: 'admin',
    passwordHash: hashPassword(password),
    createdAt: new Date().toISOString(),
  };

  store.users.push(adminUser);
  await saveStore(store);

  const token = signSessionToken(adminUser.id, getSigningSecret(store));
  res.status(201).json({
    token,
    user: sanitizeUser(adminUser),
  });
  })
);

// Forgot password: send 6-digit verification code via Gmail SMTP
app.post(
  '/api/auth/forgot-password',
  asyncHandler(async (req: Request, res: Response) => {
    const smtp = getSmtpConfig();
    if (!smtp) {
      res.status(503).json({
        error:
          'Email delivery is not configured yet. Add SMTP_USER and SMTP_PASS in Settings -> Secrets to send verification codes from your Gmail account.',
      });
      return;
    }

    const identifier =
      typeof req.body?.identifier === 'string' ? req.body.identifier.trim() : '';
    if (!identifier) {
      res.status(400).json({ error: 'Please enter your username, school ID, or email address.' });
      return;
    }

    const store = await ensureStore();
    const user = findUserByIdentifier(store, identifier);

    if (user && user.email && EMAIL_PATTERN.test(user.email)) {
      const existing = store.pendingResetCodes[user.id];
      if (existing && Date.now() - existing.lastSentAt < RESET_COOLDOWN_MS) {
        res.status(429).json({
          error: 'A verification code was recently sent. Please wait 30 seconds before requesting another.',
        });
        return;
      }

      const code = crypto.randomInt(100000, 1000000).toString();
      store.pendingResetCodes[user.id] = {
        codeHash: hashResetCode(user.id, code, getSigningSecret(store)),
        expiresAt: Date.now() + RESET_CODE_TTL_MS,
        attempts: 0,
        lastSentAt: Date.now(),
      };
      await saveStore(store);

      try {
        const transporter = nodemailer.createTransport({
          service: 'gmail',
          auth: {
            user: smtp.user,
            pass: smtp.pass,
          },
        });

        await transporter.sendMail({
          from: `MRCS Portal <${smtp.user}>`,
          to: user.email,
          replyTo: smtp.user,
          subject: 'MRCS Portal - Password Reset Verification Code',
          text: [
            `Hello ${user.name},`,
            '',
            `Your MRCS Portal verification code is: ${code}`,
            '',
            'This code expires in 10 minutes. If you did not request a password reset, you can ignore this email.',
            '',
            'Maria Rubatto Catholic School Portal',
          ].join('\n'),
          html: `
            <div style="font-family: 'Trebuchet MS', Arial, sans-serif; color: #243044; max-width: 480px; margin: 0 auto; padding: 24px; border: 1px solid #e4e7eb; border-radius: 10px;">
              <h2 style="margin: 0 0 12px; color: #152a46; font-family: Georgia, serif;">MRCS Portal Verification Code</h2>
              <p style="margin: 0 0 16px; line-height: 1.6;">Hello ${user.name.replace(/[<>&"']/g, '')},</p>
              <p style="margin: 0 0 16px; line-height: 1.6;">Use the 6-digit verification code below to reset your portal password:</p>
              <div style="font-size: 28px; font-weight: 700; letter-spacing: 6px; color: #152a46; background: #f7f5ef; border: 1px solid #d6ad32; border-radius: 8px; padding: 14px 20px; text-align: center; margin-bottom: 16px;">${code}</div>
              <p style="margin: 0; font-size: 13px; color: #7a8391;">This code expires in 10 minutes. If you did not request this reset, you can safely ignore this message.</p>
            </div>
          `,
        });
      } catch (err) {
        delete store.pendingResetCodes[user.id];
        await saveStore(store);
        console.error('Failed to send verification email:', err);
        res.status(502).json({
          error:
            'Unable to send the verification email. Verify that SMTP_USER and SMTP_PASS (Gmail App Password) are valid in Settings -> Secrets.',
        });
        return;
      }
    }

    res.json({
      ok: true,
      message:
        'If an account with a registered email matches your entry, a 6-digit verification code has been sent.',
    });
  })
);

// Verify 6-digit code and set a new password
app.post(
  '/api/auth/reset-password',
  asyncHandler(async (req: Request, res: Response) => {
    const identifier =
      typeof req.body?.identifier === 'string' ? req.body.identifier.trim() : '';
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (!identifier) {
      res.status(400).json({ error: 'Username, school ID, or email is required.' });
      return;
    }
    if (!/^\d{6}$/.test(code)) {
      res.status(400).json({ error: 'Please enter the 6-digit verification code.' });
      return;
    }
    if (newPassword.length < 12) {
      res.status(400).json({ error: 'New password must be at least 12 characters.' });
      return;
    }

    const store = await ensureStore();
    const user = findUserByIdentifier(store, identifier);
    if (!user) {
      res.status(400).json({ error: 'Verification code is invalid or expired.' });
      return;
    }

    const entry = store.pendingResetCodes[user.id];
    if (!entry || Date.now() > entry.expiresAt || entry.attempts >= MAX_RESET_ATTEMPTS) {
      delete store.pendingResetCodes[user.id];
      await saveStore(store);
      res.status(400).json({
        error: 'Verification code is invalid or expired. Please request a new code.',
      });
      return;
    }

    const submittedHash = hashResetCode(user.id, code, getSigningSecret(store));
    const a = Buffer.from(submittedHash, 'hex');
    const b = Buffer.from(entry.codeHash, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      entry.attempts += 1;
      if (entry.attempts >= MAX_RESET_ATTEMPTS) {
        delete store.pendingResetCodes[user.id];
      }
      await saveStore(store);
      res.status(400).json({ error: 'Invalid verification code.' });
      return;
    }

    delete store.pendingResetCodes[user.id];

    if (user.username.toLowerCase() === 'admin' && getEnvAdminPassword().length > 0) {
      await saveStore(store);
      res.status(400).json({
        error:
          'Your admin password is currently overridden by MRCS_ADMIN_PASSWORD in Settings -> Secrets. Update or remove that secret there.',
      });
      return;
    }

    user.passwordHash = hashPassword(newPassword);
    await saveStore(store);

    res.json({
      ok: true,
      message: 'Password updated successfully. You can now sign in with your new password.',
    });
  })
);

// Login
app.post(
  '/api/login',
  asyncHandler(async (req: Request, res: Response) => {
    const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!username || !password) {
      res.status(400).json({ error: 'Username and password are required.' });
      return;
    }

    const store = await ensureStore();
    const envAdminPass = getEnvAdminPassword();

    // Configured env admin password overrides any claimed fallback admin hash for 'admin'
    if (envAdminPass.length > 0 && username.toLowerCase() === 'admin') {
      if (!constantTimeStringMatch(password, envAdminPass)) {
        res.status(401).json({ error: 'Invalid username or password.' });
        return;
      }
      const existingAdmin = store.users.find((u) => u.username.toLowerCase() === 'admin');
      const user: PortalUser = existingAdmin
        ? sanitizeUser(existingAdmin)
        : {
            id: 'env-admin',
            name: 'School Administrator',
            username: 'admin',
            role: 'admin',
          };
      const token = signSessionToken(user.id, getSigningSecret(store));
      res.json({ token, user });
      return;
    }

    const matchedUser = store.users.find(
      (u) => u.username.toLowerCase() === username.toLowerCase()
    );

    if (!matchedUser || !verifyPassword(password, matchedUser.passwordHash)) {
      res.status(401).json({ error: 'Invalid username or password.' });
      return;
    }

    const token = signSessionToken(matchedUser.id, getSigningSecret(store));
    res.json({
      token,
      user: sanitizeUser(matchedUser),
    });
  })
);

// Logout
app.post(
  '/api/logout',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const token = extractBearerToken(req);
    if (token) {
      const store = await ensureStore();
      const payload = verifySessionToken(token, getSigningSecret(store));
      if (payload) {
        store.revokedTokens[payload.jti] = payload.exp;
        await saveStore(store);
      }
    }
    res.json({ ok: true });
  })
);

// Admin: List accounts
app.get(
  '/api/users',
  requireAuth,
  requireAdmin,
  asyncHandler(async (_req: AuthenticatedRequest, res: Response) => {
    const store = await ensureStore();
    const users = store.users.map(sanitizeUser);
    if (
      getEnvAdminPassword().length > 0 &&
      !users.some((u) => u.username.toLowerCase() === 'admin')
    ) {
      users.unshift({
        id: 'env-admin',
        name: 'School Administrator',
        username: 'admin',
        role: 'admin',
      });
    }
    res.json({ users });
  })
);

// Admin: Create account
app.post(
  '/api/users',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const role = req.body?.role as UserRole;
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const grade = typeof req.body?.grade === 'string' ? req.body.grade.trim() : '';
  const section = typeof req.body?.section === 'string' ? req.body.section.trim() : '';

  if (name.length < 2 || name.length > 80) {
    res.status(400).json({ error: 'Full name must be between 2 and 80 characters.' });
    return;
  }
  if (!USERNAME_PATTERN.test(username)) {
    res.status(400).json({
      error: 'Use 3–32 letters, numbers, dots, underscores, or hyphens for the username.',
    });
    return;
  }
  if (email && !EMAIL_PATTERN.test(email)) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }
  if (!VALID_ROLES.has(role)) {
    res.status(400).json({ error: 'Role must be student, teacher, or admin.' });
    return;
  }
  if (password.length < 12) {
    res.status(400).json({ error: 'Password must be at least 12 characters.' });
    return;
  }

  let teachingAssignments: TeachingAssignment[] | undefined;
  if (role === 'student') {
    if (!grade || grade.length > 40 || !section || section.length > 40) {
      res.status(400).json({ error: 'Student grade and section are required.' });
      return;
    }
  } else if (role === 'teacher') {
    const parsed = parseTeachingAssignments(req.body?.teachingAssignments);
    if (!parsed) {
      res.status(400).json({
        error: 'Please enter at least one grade and section taught by this teacher.',
      });
      return;
    }
    teachingAssignments = parsed;
  }

  const store = await ensureStore();
  if (
    store.users.some((u) => u.username.toLowerCase() === username.toLowerCase()) ||
    (getEnvAdminPassword().length > 0 && username.toLowerCase() === 'admin')
  ) {
    res.status(409).json({ error: 'An account with this username already exists.' });
    return;
  }
  if (email && store.users.some((u) => u.email?.toLowerCase() === email)) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  const created: StoredUser = {
    id: crypto.randomUUID(),
    name,
    username,
    email: email || undefined,
    role,
    grade: role === 'student' ? grade : undefined,
    section: role === 'student' ? section : undefined,
    teachingAssignments: role === 'teacher' ? teachingAssignments : undefined,
    passwordHash: hashPassword(password),
    createdAt: new Date().toISOString(),
  };

  store.users.push(created);
  await saveStore(store);

  res.status(201).json({ user: sanitizeUser(created) });
  })
);

// Admin: Update account
app.put(
  '/api/users/:id',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const id = req.params.id;
    if (id === 'env-admin') {
      res.status(400).json({
        error: 'The environment-configured administrator account is managed via environment secrets.',
      });
      return;
    }

    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const role = req.body?.role as UserRole;
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const grade = typeof req.body?.grade === 'string' ? req.body.grade.trim() : '';
    const section = typeof req.body?.section === 'string' ? req.body.section.trim() : '';

    if (name.length < 2 || name.length > 80) {
      res.status(400).json({ error: 'Full name must be between 2 and 80 characters.' });
      return;
    }
    if (!USERNAME_PATTERN.test(username)) {
      res.status(400).json({
        error: 'Use 3–32 letters, numbers, dots, underscores, or hyphens for the username.',
      });
      return;
    }
    if (email && !EMAIL_PATTERN.test(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (!VALID_ROLES.has(role)) {
      res.status(400).json({ error: 'Role must be student, teacher, or admin.' });
      return;
    }
    if (password.length > 0 && password.length < 12) {
      res.status(400).json({ error: 'New password must be at least 12 characters.' });
      return;
    }

    let teachingAssignments: TeachingAssignment[] | undefined;
    if (role === 'student') {
      if (!grade || grade.length > 40 || !section || section.length > 40) {
        res.status(400).json({ error: 'Student grade and section are required.' });
        return;
      }
    } else if (role === 'teacher') {
      const parsed = parseTeachingAssignments(req.body?.teachingAssignments);
      if (!parsed) {
        res.status(400).json({
          error: 'Please enter at least one grade and section taught by this teacher.',
        });
        return;
      }
      teachingAssignments = parsed;
    }

    const store = await ensureStore();
    const targetIndex = store.users.findIndex((u) => u.id === id);
    if (targetIndex === -1) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }

    const duplicate = store.users.some(
      (u) => u.id !== id && u.username.toLowerCase() === username.toLowerCase()
    );
    if (duplicate) {
      res.status(409).json({ error: 'Another account already uses that username.' });
      return;
    }
    if (email && store.users.some((u) => u.id !== id && u.email?.toLowerCase() === email)) {
      res.status(409).json({ error: 'Another account already uses that email address.' });
      return;
    }

    const current = store.users[targetIndex];
    if (current.role === 'admin' && role !== 'admin') {
      const otherAdminExists =
        getEnvAdminPassword().length > 0 ||
        store.users.some((u) => u.id !== id && u.role === 'admin');
      if (!otherAdminExists) {
        res.status(400).json({
          error: 'At least one administrator account must remain.',
        });
        return;
      }
    }

    const updated: StoredUser = {
      ...current,
      name,
      username,
      email: email || undefined,
      role,
      grade: role === 'student' ? grade : undefined,
      section: role === 'student' ? section : undefined,
      teachingAssignments: role === 'teacher' ? teachingAssignments : undefined,
      passwordHash: password.length > 0 ? hashPassword(password) : current.passwordHash,
    };

    store.users[targetIndex] = updated;
    await saveStore(store);

    res.json({ user: sanitizeUser(updated) });
  })
);

// Authenticated user: change own password from Profile Settings
app.post(
  '/api/auth/change-password',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const authUser = req.authUser;
    if (!authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (authUser.id === 'env-admin') {
      res.status(400).json({
        error:
          'Environment-configured administrator passwords are managed via MRCS_ADMIN_PASSWORD in Settings -> Secrets.',
      });
      return;
    }

    const currentPassword =
      typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword =
      typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (!currentPassword) {
      res.status(400).json({ error: 'Current password is required.' });
      return;
    }
    if (newPassword.length < 12) {
      res.status(400).json({ error: 'New password must be at least 12 characters.' });
      return;
    }
    if (currentPassword === newPassword) {
      res.status(400).json({
        error: 'New password must be different from your current password.',
      });
      return;
    }

    const store = await ensureStore();
    const user = store.users.find((u) => u.id === authUser.id);
    if (!user) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    if (!verifyPassword(currentPassword, user.passwordHash)) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }

    user.passwordHash = hashPassword(newPassword);
    await saveStore(store);

    res.json({
      ok: true,
      message: 'Your password has been updated.',
    });
  })
);

// Admin: Delete account
app.delete(
  '/api/users/:id',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const id = req.params.id;
    if (id === 'env-admin') {
      res.status(400).json({
        error: 'The environment-configured administrator account cannot be deleted here.',
      });
      return;
    }
    if (req.authUser?.id === id) {
      res.status(400).json({ error: 'You cannot delete your own active account.' });
      return;
    }

    const store = await ensureStore();
    const target = store.users.find((u) => u.id === id);
    if (!target) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }

    if (target.role === 'admin') {
      const otherAdminExists =
        getEnvAdminPassword().length > 0 ||
        store.users.some((u) => u.id !== id && u.role === 'admin');
      if (!otherAdminExists) {
        res.status(400).json({
          error: 'At least one administrator account must remain.',
        });
        return;
      }
    }

    store.users = store.users.filter((u) => u.id !== id);
    await saveStore(store);

    res.json({ ok: true });
  })
);

// Authenticated academic portal data
app.get(
  '/api/portal-data',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const store = await ensureStore();
    const authUser = req.authUser!;

  if (authUser.role === 'teacher' || authUser.role === 'admin') {
    const allStudents = store.users.filter((u) => u.role === 'student');
    const assignedStudents =
      authUser.role === 'admin'
        ? allStudents
        : allStudents.filter((student) => teacherCanAccessStudent(authUser, student));
    const roster = buildRankedRoster(store, assignedStudents);
    const worksheets = store.academic.worksheets
      .filter((ws) => teacherCanViewWorksheet(authUser, ws))
      .map((ws) => hydrateWorksheetForTeacher(ws, store, assignedStudents));

    res.json({
      academic: {
        ...store.academic,
        worksheets,
        roster,
      },
    });
    return;
  }

  // Student view: strictly own records and own rank position in their Grade & Section
  const storedStudent = store.users.find((u) => u.id === authUser.id);
  const rec = store.studentRecords[authUser.id];
  const grades = rec ? rec.grades : [];
  const attendance = rec ? rec.attendance : [];
  const avg = calculateAverage(grades);
  const attendanceRate = calculateAttendanceRate(attendance);
  const worksheets = store.academic.worksheets
    .filter((ws) => studentCanAccessWorksheet(authUser, ws))
    .map((ws) => hydrateWorksheetForStudent(ws, rec));

  let classRank = 'Not ranked yet';
  if (storedStudent) {
    const [entry] = buildRankedRoster(store, [storedStudent]);
    if (entry && entry.rank !== null) {
      classRank = `${entry.rank} of ${entry.classSize}`;
    } else if (entry) {
      classRank = `Unranked (${entry.classSize} in class)`;
    }
  }

  const assignedTeachers = storedStudent
    ? store.users
        .filter((u) => u.role === 'teacher' && teacherCanAccessStudent(sanitizeUser(u), storedStudent))
        .map((u) => u.name)
    : [];

  res.json({
    academic: {
      grades,
      attendance,
      worksheets,
      reportSummary: {
        ...store.academic.reportSummary,
        gradeLevel:
          authUser.grade && authUser.section
            ? `${authUser.grade} · Section ${authUser.section}`
            : store.academic.reportSummary.gradeLevel,
        adviser: assignedTeachers[0] || store.academic.reportSummary.adviser,
        gpa: avg !== null ? `${avg.toFixed(1)}%` : '—',
        attendanceRate,
        conduct: rec?.conduct ?? 'Good',
        classRank,
        adviserNote: rec?.adviserNote ?? 'No adviser remarks recorded yet.',
      },
    },
    });
  })
);

// Teacher or Admin: record attendance for students
app.post(
  '/api/teacher/attendance',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const authUser = req.authUser;
    if (!authUser || (authUser.role !== 'teacher' && authUser.role !== 'admin')) {
      res.status(403).json({ error: 'Only teachers or administrators can record attendance.' });
      return;
    }

    const date = typeof req.body?.date === 'string' ? req.body.date.trim() : '';
    const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : '';
    const entries = Array.isArray(req.body?.entries) ? req.body.entries : [];

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      res.status(400).json({ error: 'Please select a valid date (YYYY-MM-DD).' });
      return;
    }
    if (!subject || subject.length > 80) {
      res.status(400).json({ error: 'Subject or session name is required (max 80 chars).' });
      return;
    }
    if (entries.length === 0) {
      res.status(400).json({ error: 'At least one student attendance entry is required.' });
      return;
    }

    const validStatuses = new Set(['Present', 'Absent', 'Late', 'Excused']);
    const store = await ensureStore();

    for (const item of entries) {
      if (!item || typeof item !== 'object') {
        res.status(400).json({ error: 'Invalid attendance entry.' });
        return;
      }
      const studentId = typeof item.studentId === 'string' ? item.studentId : '';
      const status = typeof item.status === 'string' ? item.status : '';
      const note = typeof item.note === 'string' ? item.note.trim().slice(0, 120) : '';

      if (!validStatuses.has(status)) {
        res.status(400).json({ error: 'Attendance status must be Present, Absent, Late, or Excused.' });
        return;
      }

      const student = store.users.find((u) => u.id === studentId && u.role === 'student');
      if (!student) {
        res.status(404).json({ error: 'Student account not found.' });
        return;
      }
      if (!teacherCanAccessStudent(authUser, student)) {
        res.status(403).json({
          error: `You are not assigned to ${student.grade ?? ''} ${student.section ?? ''}.`,
        });
        return;
      }

      const rec = getOrCreateStudentRecord(store, student.id);
      const existingIdx = rec.attendance.findIndex(
        (a) => a.date === date && a.subject.toLowerCase() === subject.toLowerCase()
      );
      const newEntry: AttendanceRecord = {
        id: existingIdx >= 0 ? rec.attendance[existingIdx].id : crypto.randomUUID(),
        date,
        subject,
        status: status as AttendanceRecord['status'],
        note: note || (status === 'Present' ? 'On time' : ''),
      };

      if (existingIdx >= 0) {
        rec.attendance[existingIdx] = newEntry;
      } else {
        rec.attendance.unshift(newEntry);
      }
    }

    await saveStore(store);
    res.json({ ok: true });
  })
);

// Teacher or Admin: create or update a student's subject grade
app.post(
  '/api/teacher/grades',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const authUser = req.authUser;
    if (!authUser || (authUser.role !== 'teacher' && authUser.role !== 'admin')) {
      res.status(403).json({ error: 'Only teachers or administrators can record grades.' });
      return;
    }

    const studentId = typeof req.body?.studentId === 'string' ? req.body.studentId : '';
    const gradeId = typeof req.body?.gradeId === 'string' ? req.body.gradeId : '';
    const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : '';
    const quarter1 = Number(req.body?.quarter1);
    const quarter2 = Number(req.body?.quarter2);
    const midterm = Number(req.body?.midterm);
    const remarks = typeof req.body?.remarks === 'string' ? req.body.remarks.trim().slice(0, 120) : '';

    if (!subject || subject.length > 80) {
      res.status(400).json({ error: 'Subject name is required (max 80 characters).' });
      return;
    }
    if (
      [quarter1, quarter2, midterm].some(
        (n) => !Number.isFinite(n) || n < 0 || n > 100
      )
    ) {
      res.status(400).json({ error: 'Scores must be valid numbers between 0 and 100.' });
      return;
    }

    const store = await ensureStore();
    const student = store.users.find((u) => u.id === studentId && u.role === 'student');
    if (!student) {
      res.status(404).json({ error: 'Student account not found.' });
      return;
    }
    if (!teacherCanAccessStudent(authUser, student)) {
      res.status(403).json({
        error: `You are not assigned to ${student.grade ?? ''} ${student.section ?? ''}.`,
      });
      return;
    }

    const rec = getOrCreateStudentRecord(store, student.id);
    const q1 = Math.round(quarter1 * 10) / 10;
    const q2 = Math.round(quarter2 * 10) / 10;
    const mid = Math.round(midterm * 10) / 10;
    const avg = Math.round(((q1 + q2 + mid) / 3) * 10) / 10;

    const existingIdx = gradeId
      ? rec.grades.findIndex((g) => g.id === gradeId)
      : rec.grades.findIndex((g) => g.subject.toLowerCase() === subject.toLowerCase());

    const gradeRecord: GradeRecord = {
      id: existingIdx >= 0 ? rec.grades[existingIdx].id : crypto.randomUUID(),
      subject,
      teacher: authUser.name,
      quarter1: q1,
      quarter2: q2,
      midterm: mid,
      currentAverage: avg,
      remarks: remarks || 'Recorded',
    };

    if (existingIdx >= 0) {
      rec.grades[existingIdx] = gradeRecord;
    } else {
      rec.grades.push(gradeRecord);
    }

    await saveStore(store);
    res.json({ grade: gradeRecord });
  })
);

// Teacher or Admin: delete a subject grade entry
app.delete(
  '/api/teacher/grades/:studentId/:gradeId',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const authUser = req.authUser;
    if (!authUser || (authUser.role !== 'teacher' && authUser.role !== 'admin')) {
      res.status(403).json({ error: 'Only teachers or administrators can update grades.' });
      return;
    }

    const store = await ensureStore();
    const student = store.users.find(
      (u) => u.id === req.params.studentId && u.role === 'student'
    );
    if (!student) {
      res.status(404).json({ error: 'Student account not found.' });
      return;
    }
    if (!teacherCanAccessStudent(authUser, student)) {
      res.status(403).json({ error: 'You are not assigned to this student class.' });
      return;
    }

    const rec = getOrCreateStudentRecord(store, student.id);
    rec.grades = rec.grades.filter((g) => g.id !== req.params.gradeId);
    await saveStore(store);
    res.json({ ok: true });
  })
);

// Teacher or Admin: update student conduct and adviser remarks
app.put(
  '/api/teacher/student-summary/:studentId',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const authUser = req.authUser;
    if (!authUser || (authUser.role !== 'teacher' && authUser.role !== 'admin')) {
      res.status(403).json({ error: 'Only teachers or administrators can update student evaluations.' });
      return;
    }

    const conduct = typeof req.body?.conduct === 'string' ? req.body.conduct.trim().slice(0, 40) : '';
    const adviserNote =
      typeof req.body?.adviserNote === 'string' ? req.body.adviserNote.trim().slice(0, 280) : '';

    if (!conduct) {
      res.status(400).json({ error: 'Conduct rating is required.' });
      return;
    }

    const store = await ensureStore();
    const student = store.users.find(
      (u) => u.id === req.params.studentId && u.role === 'student'
    );
    if (!student) {
      res.status(404).json({ error: 'Student account not found.' });
      return;
    }
    if (!teacherCanAccessStudent(authUser, student)) {
      res.status(403).json({ error: 'You are not assigned to this student class.' });
      return;
    }

    const rec = getOrCreateStudentRecord(store, student.id);
    rec.conduct = conduct;
    if (adviserNote) {
      rec.adviserNote = adviserNote;
    }
    await saveStore(store);

    res.json({ ok: true });
  })
);

// Teacher or Admin: create a new online worksheet
app.post(
  '/api/teacher/worksheets',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const authUser = req.authUser;
    if (!authUser || (authUser.role !== 'teacher' && authUser.role !== 'admin')) {
      res.status(403).json({ error: 'Only teachers or administrators can create worksheets.' });
      return;
    }

    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : '';
    const dueDate = typeof req.body?.dueDate === 'string' ? req.body.dueDate.trim() : '';
    const rawTimeLimit = req.body?.timeLimitMinutes;
    const timeLimitMinutes =
      rawTimeLimit === undefined || rawTimeLimit === null || rawTimeLimit === ''
        ? 30
        : Number(rawTimeLimit);
    const targetGrade =
      typeof req.body?.targetGrade === 'string' ? req.body.targetGrade.trim() : '';
    const targetSection =
      typeof req.body?.targetSection === 'string' ? req.body.targetSection.trim() : '';
    const rawQuestions = Array.isArray(req.body?.questions) ? req.body.questions : [];

    if (title.length < 2 || title.length > 120) {
      res.status(400).json({ error: 'Worksheet title must be between 2 and 120 characters.' });
      return;
    }
    if (subject.length < 2 || subject.length > 80) {
      res.status(400).json({ error: 'Subject name must be between 2 and 80 characters.' });
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
      res.status(400).json({ error: 'Please select a valid due date (YYYY-MM-DD).' });
      return;
    }
    if (!Number.isInteger(timeLimitMinutes) || timeLimitMinutes < 5 || timeLimitMinutes > 180) {
      res.status(400).json({ error: 'Time limit must be a whole number between 5 and 180 minutes.' });
      return;
    }
    if (rawQuestions.length < 1 || rawQuestions.length > 30) {
      res.status(400).json({ error: 'Worksheets must have between 1 and 30 questions.' });
      return;
    }

    let targetClasses: TeachingAssignment[] = [];
    if (targetGrade || targetSection) {
      if (!targetGrade || !targetSection || targetGrade.length > 40 || targetSection.length > 40) {
        res.status(400).json({ error: 'Please provide both grade and section for the target class.' });
        return;
      }
      if (authUser.role === 'teacher') {
        const assignments = authUser.teachingAssignments ?? [];
        const allowed = assignments.some(
          (a) =>
            normalizeClassKey(a.grade, a.section) ===
            normalizeClassKey(targetGrade, targetSection)
        );
        if (!allowed) {
          res.status(403).json({
            error: `You are not assigned to ${targetGrade} · Section ${targetSection}.`,
          });
          return;
        }
      }
      targetClasses = [{ grade: targetGrade, section: targetSection }];
    } else if (authUser.role === 'teacher') {
      const assignments = authUser.teachingAssignments ?? [];
      if (assignments.length === 0) {
        res.status(400).json({
          error: 'Ask an administrator to assign your grades and sections before creating worksheets.',
        });
        return;
      }
      targetClasses = assignments;
    }

    const parsedQuestions: WorksheetQuestion[] = [];
    for (let i = 0; i < rawQuestions.length; i += 1) {
      const q = rawQuestions[i];
      if (!q || typeof q !== 'object') {
        res.status(400).json({ error: `Question ${i + 1} is invalid.` });
        return;
      }
      const prompt = typeof q.prompt === 'string' ? q.prompt.trim() : '';
      const rawOptions = Array.isArray(q.options) ? q.options : [];
      const correctIndex = Number(q.correctIndex);

      if (prompt.length < 2 || prompt.length > 400) {
        res.status(400).json({
          error: `Question ${i + 1} prompt must be between 2 and 400 characters.`,
        });
        return;
      }

      const options = rawOptions
        .map((opt: unknown) => (typeof opt === 'string' ? opt.trim() : ''))
        .filter((opt: string) => opt.length > 0);

      if (options.length !== rawOptions.length || options.length < 2 || options.length > 6) {
        res.status(400).json({
          error: `Question ${i + 1} must have 2 to 6 non-empty answer choices.`,
        });
        return;
      }
      if (options.some((opt: string) => opt.length > 200)) {
        res.status(400).json({
          error: `Answer choices in Question ${i + 1} cannot exceed 200 characters.`,
        });
        return;
      }
      if (
        !Number.isInteger(correctIndex) ||
        correctIndex < 0 ||
        correctIndex >= options.length
      ) {
        res.status(400).json({
          error: `Please choose the correct answer for Question ${i + 1}.`,
        });
        return;
      }

      parsedQuestions.push({
        id: crypto.randomUUID(),
        prompt,
        options,
        correctIndex,
      });
    }

    const store = await ensureStore();
    const worksheet: OnlineWorksheet = {
      id: crypto.randomUUID(),
      title,
      subject,
      dueDate,
      timeLimitMinutes,
      status: 'Pending',
      totalQuestions: parsedQuestions.length,
      questions: parsedQuestions,
      targetClasses,
      createdById: authUser.id,
      createdByName: authUser.name,
      createdAt: new Date().toISOString(),
    };

    store.academic.worksheets.unshift(worksheet);
    await saveStore(store);

    res.status(201).json({ worksheet });
  })
);

// Teacher or Admin: delete a worksheet
app.delete(
  '/api/teacher/worksheets/:id',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const authUser = req.authUser;
    if (!authUser || (authUser.role !== 'teacher' && authUser.role !== 'admin')) {
      res.status(403).json({ error: 'Only teachers or administrators can delete worksheets.' });
      return;
    }

    const worksheetId = req.params.id;
    const store = await ensureStore();
    const worksheet = store.academic.worksheets.find((w) => w.id === worksheetId);
    if (!worksheet) {
      res.status(404).json({ error: 'Worksheet not found.' });
      return;
    }

    if (authUser.role === 'teacher' && worksheet.createdById !== authUser.id) {
      res.status(403).json({ error: 'You can only delete worksheets that you created.' });
      return;
    }

    store.academic.worksheets = store.academic.worksheets.filter(
      (w) => w.id !== worksheetId
    );
    for (const rec of Object.values(store.studentRecords)) {
      if (rec.worksheetSubmissions && rec.worksheetSubmissions[worksheetId]) {
        delete rec.worksheetSubmissions[worksheetId];
      }
    }
    await saveStore(store);

    res.json({ ok: true });
  })
);

// Start or resume timed online worksheet (per-student attempt)
app.post(
  '/api/worksheets/:id/start',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const authUser = req.authUser!;
    if (authUser.role !== 'student') {
      res.status(403).json({ error: 'Sign in with a student account to take worksheets.' });
      return;
    }

    const worksheetId = req.params.id;
    const store = await ensureStore();
    const worksheet = store.academic.worksheets.find((w) => w.id === worksheetId);
    if (!worksheet) {
      res.status(404).json({ error: 'Worksheet not found.' });
      return;
    }
    if (!studentCanAccessWorksheet(authUser, worksheet)) {
      res.status(403).json({ error: 'This worksheet is not assigned to your class.' });
      return;
    }

    const rec = getOrCreateStudentRecord(store, authUser.id);
    const submissions = rec.worksheetSubmissions!;
    const existing = submissions[worksheetId];

    if (!existing) {
      submissions[worksheetId] = {
        status: 'Pending',
        startedAt: new Date().toISOString(),
      };
      await saveStore(store);
    } else if (existing.status === 'Pending' && !existing.startedAt) {
      existing.startedAt = new Date().toISOString();
      await saveStore(store);
    }

    res.json({
      worksheet: hydrateWorksheetForStudent(worksheet, rec),
      serverTime: Date.now(),
    });
  })
);

// Submit online worksheet (per-student attempt)
app.post(
  '/api/worksheets/:id/submit',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const authUser = req.authUser!;
    if (authUser.role !== 'student') {
      res.status(403).json({ error: 'Sign in with a student account to submit worksheets.' });
      return;
    }

    const worksheetId = req.params.id;
    const answers = req.body?.answers as Record<string, number> | undefined;
    const autoSubmitted = Boolean(req.body?.autoSubmitted);
    if (!answers || typeof answers !== 'object') {
      res.status(400).json({ error: 'Worksheet answers are required.' });
      return;
    }

    const store = await ensureStore();
    const worksheet = store.academic.worksheets.find((w) => w.id === worksheetId);
    if (!worksheet) {
      res.status(404).json({ error: 'Worksheet not found.' });
      return;
    }
    if (!studentCanAccessWorksheet(authUser, worksheet)) {
      res.status(403).json({ error: 'This worksheet is not assigned to your class.' });
      return;
    }

    const rec = getOrCreateStudentRecord(store, authUser.id);
    const submissions = rec.worksheetSubmissions!;
    const existing = submissions[worksheetId];
    if (existing?.status === 'Completed') {
      res.status(400).json({ error: 'You have already submitted this worksheet.' });
      return;
    }

    const limitMs = (worksheet.timeLimitMinutes ?? 30) * 60 * 1000;
    const startedMs = existing?.startedAt ? Date.parse(existing.startedAt) : NaN;
    const isPastDeadline = Number.isFinite(startedMs) && Date.now() > startedMs + limitMs + 15_000;

    let score = 0;
    for (const q of worksheet.questions) {
      if (typeof q.correctIndex === 'number' && answers[q.id] === q.correctIndex) {
        score += 1;
      }
    }

    submissions[worksheetId] = {
      status: 'Completed',
      startedAt: existing?.startedAt,
      score,
      timedOut: autoSubmitted || isPastDeadline,
      submittedAt: new Date().toISOString(),
    };
    await saveStore(store);

    res.json({ worksheet: hydrateWorksheetForStudent(worksheet, rec) });
  })
);

// Teacher or Admin: update a subject grade
app.put(
  '/api/grades/:id',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    if (!req.authUser || (req.authUser.role !== 'teacher' && req.authUser.role !== 'admin')) {
      res.status(403).json({ error: 'Only teachers or administrators can update grades.' });
      return;
    }

    const gradeId = req.params.id;
    const quarter1 = Number(req.body?.quarter1);
    const quarter2 = Number(req.body?.quarter2);
    const midterm = Number(req.body?.midterm);
    const remarks = typeof req.body?.remarks === 'string' ? req.body.remarks.trim() : '';

    if (
      [quarter1, quarter2, midterm].some(
        (n) => !Number.isFinite(n) || n < 0 || n > 100
      )
    ) {
      res.status(400).json({ error: 'Scores must be valid numbers between 0 and 100.' });
      return;
    }

    const store = await ensureStore();
    const record = store.academic.grades.find((g) => g.id === gradeId);
    if (!record) {
      res.status(404).json({ error: 'Grade record not found.' });
      return;
    }

    record.quarter1 = Math.round(quarter1 * 10) / 10;
    record.quarter2 = Math.round(quarter2 * 10) / 10;
    record.midterm = Math.round(midterm * 10) / 10;
    record.currentAverage =
      Math.round(((record.quarter1 + record.quarter2 + record.midterm) / 3) * 10) / 10;
    if (remarks) {
      record.remarks = remarks.slice(0, 120);
    }

    const totalAvg =
      store.academic.grades.reduce((acc, g) => acc + g.currentAverage, 0) /
      Math.max(store.academic.grades.length, 1);
    store.academic.reportSummary.gpa = `${totalAvg.toFixed(1)}%`;

    await saveStore(store);
    res.json({ grade: record, reportSummary: store.academic.reportSummary });
  })
);

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error('Unhandled API error:', err);
  if (!res.headersSent) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    const isDbError =
      code === 'ENOTFOUND' ||
      code === 'ECONNREFUSED' ||
      code === 'ETIMEDOUT' ||
      code === '28P01' ||
      code === '3D000';
    res.status(500).json({
      error: isDbError
        ? 'Database connection failed. Please check DATABASE_URL in environment variables.'
        : 'Internal server error.',
    });
  }
});

async function startServer() {
  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const vitePkg = 'vite';
    const { createServer: createViteServer } = await import(/* @vite-ignore */ vitePkg);
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MRCS Portal server running on http://0.0.0.0:${PORT}`);
  });
}

if (!IS_VERCEL) {
  startServer().catch((err) => {
    console.error('Failed to start MRCS Portal server:', err);
    process.exit(1);
  });
}

export default app;
