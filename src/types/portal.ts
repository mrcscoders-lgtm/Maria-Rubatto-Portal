export type UserRole = 'admin' | 'teacher' | 'student';

export interface TeachingAssignment {
  grade: string;
  section: string;
}

export interface PortalUser {
  id: string;
  name: string;
  username: string;
  email?: string;
  role: UserRole;
  grade?: string;
  section?: string;
  teachingAssignments?: TeachingAssignment[];
}

export interface GradeRecord {
  id: string;
  subject: string;
  teacher: string;
  quarter1: number;
  quarter2: number;
  midterm: number;
  currentAverage: number;
  remarks: string;
}

export interface AttendanceRecord {
  id: string;
  date: string;
  status: 'Present' | 'Absent' | 'Excused' | 'Late';
  subject: string;
  note: string;
}

export interface ReportTermSummary {
  term: string;
  academicYear: string;
  gradeLevel: string;
  adviser: string;
  gpa: string;
  attendanceRate: string;
  conduct: string;
  classRank?: string;
  adviserNote: string;
}

export interface StudentRosterEntry {
  student: PortalUser;
  grades: GradeRecord[];
  attendance: AttendanceRecord[];
  average: number | null;
  attendanceRate: string;
  rank: number | null;
  classSize: number;
  conduct: string;
  adviserNote: string;
}

export interface WorksheetQuestion {
  id: string;
  prompt: string;
  options: string[];
  correctIndex?: number;
}

export interface WorksheetSubmissionSummary {
  studentId: string;
  studentName: string;
  grade: string;
  section: string;
  status: 'Pending' | 'Completed';
  score?: number;
  totalQuestions: number;
  timedOut?: boolean;
  submittedAt?: string;
}

export interface OnlineWorksheet {
  id: string;
  title: string;
  subject: string;
  dueDate: string;
  timeLimitMinutes: number;
  startedAt?: string;
  timedOut?: boolean;
  status: 'Pending' | 'Completed';
  score?: number;
  totalQuestions: number;
  questions: WorksheetQuestion[];
  targetClasses?: TeachingAssignment[];
  createdById?: string;
  createdByName?: string;
  createdAt?: string;
  submissions?: WorksheetSubmissionSummary[];
}

export type AnnouncementCategory = 'Notice' | 'Event' | 'Academic' | 'Urgent';

export interface SchoolAnnouncement {
  id: string;
  title: string;
  summary: string;
  category: AnnouncementCategory;
  eventDate?: string;
  publishedAt: string;
  authorName: string;
  authorId?: string;
  pinned?: boolean;
}

export type WeekdayName = 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday';

export interface TimetableSlot {
  id: string;
  dayOfWeek: WeekdayName;
  startTime: string;
  endTime: string;
  subject: string;
  teacherName: string;
  room: string;
  grade: string;
  section: string;
  createdById?: string;
}

export interface PortalMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderRole: UserRole;
  recipientId: string;
  recipientName: string;
  recipientRole: UserRole;
  subject: string;
  body: string;
  createdAt: string;
  readAt?: string;
}

export interface PortalAcademicData {
  grades: GradeRecord[];
  attendance: AttendanceRecord[];
  reportSummary: ReportTermSummary;
  worksheets: OnlineWorksheet[];
  announcements: SchoolAnnouncement[];
  timetable: TimetableSlot[];
  unreadMessagesCount?: number;
  roster?: StudentRosterEntry[];
}

export type MemberSection =
  | 'dashboard'
  | 'grades'
  | 'attendance'
  | 'report-card'
  | 'rank'
  | 'worksheets'
  | 'timetable'
  | 'messages'
  | 'profile';
