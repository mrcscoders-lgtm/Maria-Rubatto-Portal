import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  FileCheck2,
  Plus,
  Printer,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {
  AttendanceRecord,
  GradeRecord,
  OnlineWorksheet,
  PortalUser,
  StudentRosterEntry,
} from '../types/portal';
import { BrandCrest } from './BrandCrest';
import { parseJsonSafe } from '../utils/api';

interface TeacherWorkspaceProps {
  token: string;
  currentUser: PortalUser;
  section: 'grades' | 'attendance' | 'rank' | 'report-card' | 'worksheets';
  roster: StudentRosterEntry[];
  worksheets: OnlineWorksheet[];
  onRefresh: () => Promise<void>;
}

interface DraftQuestion {
  id: string;
  prompt: string;
  options: string[];
  correctIndex: number;
}

function getTodayDateString(offsetDays = 0): string {
  const now = new Date();
  now.setDate(now.getDate() + offsetDays);
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function createEmptyQuestion(): DraftQuestion {
  return {
    id: Math.random().toString(36).slice(2),
    prompt: '',
    options: ['', '', '', ''],
    correctIndex: 0,
  };
}

export function TeacherWorkspace({
  token,
  currentUser,
  section,
  roster,
  worksheets,
  onRefresh,
}: TeacherWorkspaceProps) {
  const [selectedClassKey, setSelectedClassKey] = useState<string>('all');
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Attendance roll call state
  const [attendanceDate, setAttendanceDate] = useState<string>(getTodayDateString);
  const [attendanceSubject, setAttendanceSubject] = useState<string>('Morning Homeroom');
  const [attendanceDrafts, setAttendanceDrafts] = useState<
    Record<string, { status: AttendanceRecord['status']; note: string }>
  >({});
  const [savingAttendance, setSavingAttendance] = useState(false);

  // Grade add / edit modal state
  const [gradeEntryMode, setGradeEntryMode] = useState<'single' | 'bulk'>('single');
  const [bulkSubject, setBulkSubject] = useState('Mathematics');
  const [bulkDrafts, setBulkDrafts] = useState<
    Record<string, { quarter1: string; quarter2: string; midterm: string; remarks: string }>
  >({});
  const [savingBulkGrades, setSavingBulkGrades] = useState(false);

  const [gradeModalStudentId, setGradeModalStudentId] = useState<string | null>(null);
  const [editingGradeId, setEditingGradeId] = useState<string | null>(null);
  const [subjectName, setSubjectName] = useState('');
  const [q1, setQ1] = useState('');
  const [q2, setQ2] = useState('');
  const [midterm, setMidterm] = useState('');
  const [remarks, setRemarks] = useState('');
  const [savingGrade, setSavingGrade] = useState(false);

  // Conduct / Adviser evaluation modal state
  const [evalEntry, setEvalEntry] = useState<StudentRosterEntry | null>(null);
  const [conduct, setConduct] = useState('Exemplary');
  const [adviserNote, setAdviserNote] = useState('');
  const [savingEval, setSavingEval] = useState(false);

  // Worksheet creator & review state
  const [creatingWorksheet, setCreatingWorksheet] = useState(false);
  const [wsTitle, setWsTitle] = useState('');
  const [wsSubject, setWsSubject] = useState('');
  const [wsDueDate, setWsDueDate] = useState(() => getTodayDateString(7));
  const [wsTimeLimit, setWsTimeLimit] = useState('30');
  const [wsTargetClassKey, setWsTargetClassKey] = useState('all');
  const [wsQuestions, setWsQuestions] = useState<DraftQuestion[]>(() => [
    createEmptyQuestion(),
  ]);
  const [savingWorksheet, setSavingWorksheet] = useState(false);
  const [expandedSubmissionWsId, setExpandedSubmissionWsId] = useState<string | null>(null);

  const classOptions = useMemo(() => {
    const seen = new Map<string, string>();
    if (currentUser.teachingAssignments) {
      for (const a of currentUser.teachingAssignments) {
        const key = `${a.grade.trim().toLowerCase()}::${a.section.trim().toLowerCase()}`;
        seen.set(key, `${a.grade.trim()} · Section ${a.section.trim()}`);
      }
    }
    for (const entry of roster) {
      const g = (entry.student.grade || '').trim();
      const s = (entry.student.section || '').trim();
      if (g || s) {
        const key = `${g.toLowerCase()}::${s.toLowerCase()}`;
        if (!seen.has(key)) {
          seen.set(key, `${g} · Section ${s}`);
        }
      }
    }
    return Array.from(seen.entries()).map(([key, label]) => ({ key, label }));
  }, [currentUser.teachingAssignments, roster]);

  const filteredRoster = useMemo(() => {
    if (selectedClassKey === 'all') return roster;
    return roster.filter((entry) => {
      const key = `${(entry.student.grade || '').trim().toLowerCase()}::${(
        entry.student.section || ''
      )
        .trim()
        .toLowerCase()}`;
      return key === selectedClassKey;
    });
  }, [roster, selectedClassKey]);

  useEffect(() => {
    if (filteredRoster.length === 0) {
      setSelectedStudentId('');
      return;
    }
    if (!filteredRoster.some((e) => e.student.id === selectedStudentId)) {
      setSelectedStudentId(filteredRoster[0].student.id);
    }
  }, [filteredRoster, selectedStudentId]);

  useEffect(() => {
    setAttendanceDrafts((prev) => {
      const next = { ...prev };
      for (const entry of filteredRoster) {
        if (!next[entry.student.id]) {
          next[entry.student.id] = { status: 'Present', note: '' };
        }
      }
      return next;
    });
  }, [filteredRoster]);

  const knownSubjects = useMemo(() => {
    const subjects = new Set<string>();
    for (const entry of roster) {
      for (const g of entry.grades) {
        if (g.subject.trim()) subjects.add(g.subject.trim());
      }
    }
    if (subjects.size === 0) {
      subjects.add('Mathematics');
      subjects.add('English Literature');
      subjects.add('Natural Sciences');
      subjects.add('Religious Studies');
    }
    return Array.from(subjects).sort((a, b) => a.localeCompare(b));
  }, [roster]);

  useEffect(() => {
    const targetSubject = bulkSubject.trim().toLowerCase();
    const next: Record<
      string,
      { quarter1: string; quarter2: string; midterm: string; remarks: string }
    > = {};
    for (const entry of filteredRoster) {
      const existing = targetSubject
        ? entry.grades.find((g) => g.subject.trim().toLowerCase() === targetSubject)
        : undefined;
      next[entry.student.id] = existing
        ? {
            quarter1: String(existing.quarter1),
            quarter2: String(existing.quarter2),
            midterm: String(existing.midterm),
            remarks: existing.remarks === 'Recorded' ? '' : existing.remarks,
          }
        : { quarter1: '', quarter2: '', midterm: '', remarks: '' };
    }
    setBulkDrafts(next);
  }, [bulkSubject, filteredRoster]);

  useEffect(() => {
    setStatusMessage(null);
    setErrorMessage(null);
    setCreatingWorksheet(false);
  }, [section]);

  const selectedEntry =
    filteredRoster.find((e) => e.student.id === selectedStudentId) ??
    filteredRoster[0] ??
    null;

  function openAddGrade(studentId: string) {
    setGradeModalStudentId(studentId);
    setEditingGradeId(null);
    setSubjectName('');
    setQ1('');
    setQ2('');
    setMidterm('');
    setRemarks('');
    setErrorMessage(null);
  }

  function openEditGrade(studentId: string, grade: GradeRecord) {
    setGradeModalStudentId(studentId);
    setEditingGradeId(grade.id);
    setSubjectName(grade.subject);
    setQ1(String(grade.quarter1));
    setQ2(String(grade.quarter2));
    setMidterm(String(grade.midterm));
    setRemarks(grade.remarks);
    setErrorMessage(null);
  }

  async function handleSaveGrade(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!gradeModalStudentId) return;

    setSavingGrade(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const response = await fetch('/api/teacher/grades', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          studentId: gradeModalStudentId,
          gradeId: editingGradeId || undefined,
          subject: subjectName.trim(),
          quarter1: Number(q1),
          quarter2: Number(q2),
          midterm: Number(midterm),
          remarks: remarks.trim(),
        }),
      });
      const data = await parseJsonSafe(response);
      if (!response.ok) {
        throw new Error(data.error || 'Failed to save grade.');
      }
      setGradeModalStudentId(null);
      setStatusMessage('Grade saved and class rankings updated.');
      await onRefresh();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to save grade.');
    } finally {
      setSavingGrade(false);
    }
  }

  async function handleSaveBulkGrades(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const subject = bulkSubject.trim();
    if (!subject) {
      setErrorMessage('Please enter a subject name before saving class grades.');
      return;
    }

    const entries: {
      studentId: string;
      quarter1: number;
      quarter2: number;
      midterm: number;
      remarks: string;
    }[] = [];

    for (const item of filteredRoster) {
      const draft = bulkDrafts[item.student.id];
      if (!draft) continue;
      const hasAnyScore =
        draft.quarter1.trim() !== '' ||
        draft.quarter2.trim() !== '' ||
        draft.midterm.trim() !== '';
      if (!hasAnyScore) continue;

      if (
        draft.quarter1.trim() === '' ||
        draft.quarter2.trim() === '' ||
        draft.midterm.trim() === ''
      ) {
        setErrorMessage(
          `Complete Q1, Q2, and Midterm scores for ${item.student.name} or leave all three blank to skip.`
        );
        return;
      }

      const quarter1 = Number(draft.quarter1);
      const quarter2 = Number(draft.quarter2);
      const mid = Number(draft.midterm);
      if (
        [quarter1, quarter2, mid].some(
          (n) => !Number.isFinite(n) || n < 0 || n > 100
        )
      ) {
        setErrorMessage(
          `Scores for ${item.student.name} must be numbers between 0 and 100.`
        );
        return;
      }

      entries.push({
        studentId: item.student.id,
        quarter1,
        quarter2,
        midterm: mid,
        remarks: draft.remarks.trim(),
      });
    }

    if (entries.length === 0) {
      setErrorMessage('Enter scores for at least one student before saving.');
      return;
    }

    setSavingBulkGrades(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const response = await fetch('/api/teacher/grades/bulk', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          subject,
          entries,
        }),
      });
      const data = await parseJsonSafe<{ updatedCount?: number; error?: string }>(
        response
      );
      if (!response.ok) {
        throw new Error(data.error || 'Failed to save class grades.');
      }
      setStatusMessage(
        `Saved ${subject} grades for ${data.updatedCount ?? entries.length} student${
          entries.length === 1 ? '' : 's'
        } and updated class rankings.`
      );
      await onRefresh();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to save class grades.'
      );
    } finally {
      setSavingBulkGrades(false);
    }
  }

  async function handleDeleteGrade(studentId: string, gradeId: string) {
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const response = await fetch(`/api/teacher/grades/${studentId}/${gradeId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await parseJsonSafe(response);
      if (!response.ok) {
        throw new Error(data.error || 'Failed to delete grade.');
      }
      setStatusMessage('Grade removed and rankings updated.');
      await onRefresh();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to delete grade.');
    }
  }

  async function handleSaveAttendance(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (filteredRoster.length === 0) return;

    setSavingAttendance(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const entries = filteredRoster.map((item) => {
        const draft = attendanceDrafts[item.student.id] ?? {
          status: 'Present' as const,
          note: '',
        };
        return {
          studentId: item.student.id,
          status: draft.status,
          note: draft.note.trim(),
        };
      });

      const response = await fetch('/api/teacher/attendance', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          date: attendanceDate,
          subject: attendanceSubject.trim(),
          entries,
        }),
      });
      const data = await parseJsonSafe(response);
      if (!response.ok) {
        throw new Error(data.error || 'Failed to save attendance.');
      }
      setStatusMessage(
        `Attendance saved for ${entries.length} student${entries.length === 1 ? '' : 's'} on ${attendanceDate}.`
      );
      await onRefresh();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to save attendance.'
      );
    } finally {
      setSavingAttendance(false);
    }
  }

  function openEvalModal(entry: StudentRosterEntry) {
    setEvalEntry(entry);
    setConduct(entry.conduct || 'Good');
    setAdviserNote(entry.adviserNote || '');
    setErrorMessage(null);
  }

  async function handleSaveEval(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!evalEntry) return;

    setSavingEval(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const response = await fetch(
        `/api/teacher/student-summary/${evalEntry.student.id}`,
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            conduct,
            adviserNote: adviserNote.trim(),
          }),
        }
      );
      const data = await parseJsonSafe(response);
      if (!response.ok) {
        throw new Error(data.error || 'Failed to update evaluation.');
      }
      setEvalEntry(null);
      setStatusMessage('Student evaluation updated.');
      await onRefresh();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to update evaluation.'
      );
    } finally {
      setSavingEval(false);
    }
  }

  function resetWorksheetForm() {
    setWsTitle('');
    setWsSubject('');
    setWsDueDate(getTodayDateString(7));
    setWsTimeLimit('30');
    setWsTargetClassKey(classOptions.length === 1 ? classOptions[0].key : 'all');
    setWsQuestions([createEmptyQuestion()]);
    setErrorMessage(null);
  }

  function openWorksheetCreator() {
    resetWorksheetForm();
    setStatusMessage(null);
    setCreatingWorksheet(true);
  }

  async function handlePublishWorksheet(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);

    let targetGrade = '';
    let targetSection = '';
    if (wsTargetClassKey !== 'all') {
      const matched = classOptions.find((c) => c.key === wsTargetClassKey);
      if (matched) {
        const parts = matched.label.split(' · Section ');
        targetGrade = (parts[0] || '').trim();
        targetSection = (parts[1] || '').trim();
      }
    }

    setSavingWorksheet(true);
    try {
      const response = await fetch('/api/teacher/worksheets', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title: wsTitle.trim(),
          subject: wsSubject.trim(),
          dueDate: wsDueDate,
          timeLimitMinutes: Number(wsTimeLimit),
          targetGrade: targetGrade || undefined,
          targetSection: targetSection || undefined,
          questions: wsQuestions.map((q) => ({
            prompt: q.prompt.trim(),
            options: q.options.map((opt) => opt.trim()),
            correctIndex: q.correctIndex,
          })),
        }),
      });
      const data = await parseJsonSafe(response);
      if (!response.ok) {
        throw new Error(data.error || 'Unable to publish worksheet.');
      }
      setCreatingWorksheet(false);
      resetWorksheetForm();
      setStatusMessage('Worksheet published to students.');
      await onRefresh();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to publish worksheet.'
      );
    } finally {
      setSavingWorksheet(false);
    }
  }

  async function handleDeleteWorksheet(worksheetId: string) {
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const response = await fetch(`/api/teacher/worksheets/${worksheetId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await parseJsonSafe(response);
      if (!response.ok) {
        throw new Error(data.error || 'Unable to delete worksheet.');
      }
      setStatusMessage('Worksheet deleted.');
      await onRefresh();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to delete worksheet.'
      );
    }
  }

  const visibleWorksheets = useMemo(() => {
    if (selectedClassKey === 'all') return worksheets;
    return worksheets.filter((ws) => {
      if (!ws.targetClasses || ws.targetClasses.length === 0) return true;
      return ws.targetClasses.some(
        (tc) =>
          `${tc.grade.trim().toLowerCase()}::${tc.section.trim().toLowerCase()}` ===
          selectedClassKey
      );
    });
  }, [selectedClassKey, worksheets]);

  if (roster.length === 0 && section !== 'worksheets') {
    return (
      <div className="bg-white border border-[#e4e7eb] rounded-[10px] p-8 text-center">
        <h2 className="m-0 mb-2 font-serif-heritage text-[#152a46] text-[22px] font-medium">
          No students assigned yet
        </h2>
        <p className="m-0 text-[#7a8391] text-[14px] max-w-[480px] mx-auto leading-relaxed">
          {currentUser.teachingAssignments && currentUser.teachingAssignments.length > 0
            ? `No student accounts have been added yet for ${currentUser.teachingAssignments
                .map((a) => `${a.grade} (${a.section})`)
                .join(', ')}. Ask the school administrator to add student accounts for your classes.`
            : 'Ask the school administrator to assign your grades and sections and add student accounts.'}
        </p>
      </div>
    );
  }

  return (
    <div>
      {statusMessage && (
        <div className="no-print mb-4 flex items-center gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-[13px] text-emerald-900">
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{statusMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="no-print mb-4 flex items-center gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-800"
        >
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      {classOptions.length > 1 && (
        <div className="no-print mb-5 flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-white border border-[#e4e7eb] rounded-lg">
            <button
              type="button"
              onClick={() => setSelectedClassKey('all')}
              className={`px-3 py-1.5 text-[13px] font-bold rounded-md border-0 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                selectedClassKey === 'all'
                  ? 'bg-[#152a46] text-white'
                  : 'bg-transparent text-[#7a8391] hover:text-[#152a46]'
              }`}
            >
              All assigned classes
            </button>
            {classOptions.map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setSelectedClassKey(opt.key)}
                className={`px-3 py-1.5 text-[13px] font-bold rounded-md border-0 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                  selectedClassKey === opt.key
                    ? 'bg-[#152a46] text-white'
                    : 'bg-transparent text-[#7a8391] hover:text-[#152a46]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* TEACHER GRADES VIEW */}
      {section === 'grades' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 p-1 bg-white border border-[#e4e7eb] rounded-lg">
              <button
                type="button"
                onClick={() => setGradeEntryMode('single')}
                className={`px-3.5 py-1.5 text-[13px] font-bold rounded-md border-0 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                  gradeEntryMode === 'single'
                    ? 'bg-[#152a46] text-white'
                    : 'bg-transparent text-[#7a8391] hover:text-[#152a46]'
                }`}
              >
                Single student
              </button>
              <button
                type="button"
                onClick={() => setGradeEntryMode('bulk')}
                className={`px-3.5 py-1.5 text-[13px] font-bold rounded-md border-0 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                  gradeEntryMode === 'bulk'
                    ? 'bg-[#152a46] text-white'
                    : 'bg-transparent text-[#7a8391] hover:text-[#152a46]'
                }`}
              >
                Class spreadsheet
              </button>
            </div>
            <div className="text-[12px] text-[#7a8391]">
              {gradeEntryMode === 'bulk'
                ? 'Enter Q1, Q2, and Midterm scores across your class in one pass.'
                : 'Inspect and update all subjects for an individual student.'}
            </div>
          </div>

          {gradeEntryMode === 'single' ? (
            <>
              <div className="bg-white border border-[#e4e7eb] rounded-[10px] p-4 flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-3">
                  <label
                    htmlFor="teacherGradeStudentSelect"
                    className="text-[13px] font-bold text-[#152a46]"
                  >
                    Student
                  </label>
                  <select
                    id="teacherGradeStudentSelect"
                    value={selectedEntry?.student.id || ''}
                    onChange={(e) => setSelectedStudentId(e.target.value)}
                    className="h-[44px] min-w-[240px] border border-[#dce1e7] rounded-lg px-3.5 bg-white text-[#243044] text-[14px] outline-none focus:border-[#a87b10]"
                  >
                    {filteredRoster.map((entry) => (
                      <option key={entry.student.id} value={entry.student.id}>
                        {entry.student.name} ({entry.student.grade} · {entry.student.section})
                      </option>
                    ))}
                  </select>
                  {selectedEntry && (
                    <span className="text-[13px] text-[#7a8391] tabular-nums">
                      Average:{' '}
                      <strong className="text-[#152a46]">
                        {selectedEntry.average !== null
                          ? `${selectedEntry.average.toFixed(1)}%`
                          : '—'}
                      </strong>
                      <span className="mx-2" aria-hidden="true">&middot;</span>
                      Rank:{' '}
                      <strong className="text-[#152a46]">
                        {selectedEntry.rank !== null
                          ? `#${selectedEntry.rank} of ${selectedEntry.classSize}`
                          : 'Unranked'}
                      </strong>
                    </span>
                  )}
                </div>

                {selectedEntry && (
                  <button
                    type="button"
                    onClick={() => openAddGrade(selectedEntry.student.id)}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-[7px] border-0 bg-[#d6ad32] hover:bg-[#c59d26] text-[#152a46] text-[13px] font-bold cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-4 h-4" aria-hidden="true" />
                    <span>Add subject grade</span>
                  </button>
                )}
              </div>

              {selectedEntry && (
                <div className="overflow-x-auto bg-white border border-[#e4e7eb] rounded-[10px]">
                  <table className="w-full border-collapse">
                    <thead>
                      <tr>
                        <th className="p-[14px] text-left border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase">
                          Subject
                        </th>
                        <th className="p-[14px] text-right border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase">
                          Q1
                        </th>
                        <th className="p-[14px] text-right border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase">
                          Q2
                        </th>
                        <th className="p-[14px] text-right border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase">
                          Midterm
                        </th>
                        <th className="p-[14px] text-right border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase">
                          Average
                        </th>
                        <th className="p-[14px] text-left border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase">
                          Remarks
                        </th>
                        <th className="p-[14px] text-left border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase">
                          Actions
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedEntry.grades.length === 0 ? (
                        <tr>
                          <td
                            colSpan={7}
                            className="p-8 text-center text-[#7a8391] text-[14px]"
                          >
                            No grades recorded for {selectedEntry.student.name} yet. Click{' '}
                            <strong>Add subject grade</strong> to enter scores.
                          </td>
                        </tr>
                      ) : (
                        selectedEntry.grades.map((grade) => (
                          <tr key={grade.id} className="hover:bg-[#f7f8fa]/70">
                            <td className="p-[14px] border-b border-[#edf0f3] font-bold text-[#152a46]">
                              {grade.subject}
                            </td>
                            <td className="p-[14px] border-b border-[#edf0f3] text-right tabular-nums">
                              {grade.quarter1}
                            </td>
                            <td className="p-[14px] border-b border-[#edf0f3] text-right tabular-nums">
                              {grade.quarter2}
                            </td>
                            <td className="p-[14px] border-b border-[#edf0f3] text-right tabular-nums">
                              {grade.midterm}
                            </td>
                            <td className="p-[14px] border-b border-[#edf0f3] text-right font-bold text-[#152a46] tabular-nums">
                              {grade.currentAverage.toFixed(1)}%
                            </td>
                            <td className="p-[14px] border-b border-[#edf0f3] text-[#7a8391] text-[13px]">
                              {grade.remarks}
                            </td>
                            <td className="p-[14px] border-b border-[#edf0f3]">
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => openEditGrade(selectedEntry.student.id, grade)}
                                  className="px-3 py-[7px] rounded-[7px] bg-white border border-[#dce1e7] text-[#1d3557] text-[13px] font-bold cursor-pointer whitespace-nowrap shrink-0"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleDeleteGrade(selectedEntry.student.id, grade.id)
                                  }
                                  aria-label={`Delete ${grade.subject} grade`}
                                  className="p-[7px] rounded-[7px] bg-white border border-[#dce1e7] text-[#7a8391] hover:text-red-700 hover:border-red-300 cursor-pointer shrink-0"
                                >
                                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          ) : (
            <form
              onSubmit={handleSaveBulkGrades}
              className="bg-white border border-[#e4e7eb] rounded-[10px] overflow-hidden"
            >
              <div className="p-4 border-b border-[#edf0f3] flex flex-wrap items-end justify-between gap-4">
                <div className="flex flex-wrap items-end gap-4">
                  <div>
                    <label
                      htmlFor="bulkGradeSubjectInput"
                      className="block mb-1.5 text-[12px] font-bold text-[#152a46]"
                    >
                      Subject
                    </label>
                    <input
                      id="bulkGradeSubjectInput"
                      type="text"
                      list="bulkSubjectSuggestions"
                      value={bulkSubject}
                      onChange={(e) => setBulkSubject(e.target.value)}
                      placeholder="e.g. Mathematics"
                      maxLength={80}
                      required
                      className="h-[44px] min-w-[240px] border border-[#dce1e7] rounded-lg px-3.5 bg-white text-[#243044] text-[14px] outline-none focus:border-[#a87b10]"
                    />
                    <datalist id="bulkSubjectSuggestions">
                      {knownSubjects.map((sub) => (
                        <option key={sub} value={sub} />
                      ))}
                    </datalist>
                  </div>
                  <div className="text-[12px] text-[#7a8391] pb-2.5">
                    Showing {filteredRoster.length} student
                    {filteredRoster.length === 1 ? '' : 's'} · Existing scores for this subject load automatically
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={savingBulkGrades || filteredRoster.length === 0}
                  className="px-4 py-2.5 rounded-[7px] border-0 bg-[#d6ad32] hover:bg-[#c59d26] text-[#152a46] text-[13px] font-bold cursor-pointer disabled:opacity-70 whitespace-nowrap shrink-0"
                >
                  {savingBulkGrades ? 'Saving grades...' : 'Save all grades'}
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse">
                  <thead>
                    <tr>
                      <th className="p-[14px] text-left border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase">
                        Student
                      </th>
                      <th className="p-[14px] text-left border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase">
                        Class
                      </th>
                      <th className="p-[14px] text-right border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase">
                        Q1
                      </th>
                      <th className="p-[14px] text-right border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase">
                        Q2
                      </th>
                      <th className="p-[14px] text-right border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase">
                        Midterm
                      </th>
                      <th className="p-[14px] text-right border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase">
                        Average
                      </th>
                      <th className="p-[14px] text-left border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase">
                        Remarks
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredRoster.map((entry) => {
                      const draft = bulkDrafts[entry.student.id] ?? {
                        quarter1: '',
                        quarter2: '',
                        midterm: '',
                        remarks: '',
                      };
                      const n1 = Number(draft.quarter1);
                      const n2 = Number(draft.quarter2);
                      const nMid = Number(draft.midterm);
                      const hasCompleteRow =
                        draft.quarter1.trim() !== '' &&
                        draft.quarter2.trim() !== '' &&
                        draft.midterm.trim() !== '' &&
                        Number.isFinite(n1) &&
                        Number.isFinite(n2) &&
                        Number.isFinite(nMid);
                      const liveAverage = hasCompleteRow
                        ? ((n1 + n2 + nMid) / 3).toFixed(1)
                        : null;

                      return (
                        <tr key={entry.student.id} className="hover:bg-[#f7f8fa]/70">
                          <td className="p-[12px] border-b border-[#edf0f3] font-bold text-[#152a46] whitespace-nowrap">
                            {entry.student.name}
                          </td>
                          <td className="p-[12px] border-b border-[#edf0f3] text-[13px] text-[#7a8391] whitespace-nowrap">
                            {entry.student.grade} &middot; {entry.student.section}
                          </td>
                          <td className="p-[12px] border-b border-[#edf0f3] text-right">
                            <input
                              type="number"
                              min={0}
                              max={100}
                              step="0.1"
                              aria-label={`Q1 score for ${entry.student.name}`}
                              value={draft.quarter1}
                              onChange={(e) =>
                                setBulkDrafts((prev) => ({
                                  ...prev,
                                  [entry.student.id]: {
                                    ...draft,
                                    quarter1: e.target.value,
                                  },
                                }))
                              }
                              placeholder="—"
                              className="w-[82px] h-[38px] border border-[#dce1e7] rounded-md px-2.5 text-right text-[13px] tabular-nums bg-white"
                            />
                          </td>
                          <td className="p-[12px] border-b border-[#edf0f3] text-right">
                            <input
                              type="number"
                              min={0}
                              max={100}
                              step="0.1"
                              aria-label={`Q2 score for ${entry.student.name}`}
                              value={draft.quarter2}
                              onChange={(e) =>
                                setBulkDrafts((prev) => ({
                                  ...prev,
                                  [entry.student.id]: {
                                    ...draft,
                                    quarter2: e.target.value,
                                  },
                                }))
                              }
                              placeholder="—"
                              className="w-[82px] h-[38px] border border-[#dce1e7] rounded-md px-2.5 text-right text-[13px] tabular-nums bg-white"
                            />
                          </td>
                          <td className="p-[12px] border-b border-[#edf0f3] text-right">
                            <input
                              type="number"
                              min={0}
                              max={100}
                              step="0.1"
                              aria-label={`Midterm score for ${entry.student.name}`}
                              value={draft.midterm}
                              onChange={(e) =>
                                setBulkDrafts((prev) => ({
                                  ...prev,
                                  [entry.student.id]: {
                                    ...draft,
                                    midterm: e.target.value,
                                  },
                                }))
                              }
                              placeholder="—"
                              className="w-[82px] h-[38px] border border-[#dce1e7] rounded-md px-2.5 text-right text-[13px] tabular-nums bg-white"
                            />
                          </td>
                          <td className="p-[12px] border-b border-[#edf0f3] text-right font-bold tabular-nums text-[#152a46]">
                            {liveAverage ? `${liveAverage}%` : '—'}
                          </td>
                          <td className="p-[12px] border-b border-[#edf0f3]">
                            <input
                              type="text"
                              aria-label={`Remarks for ${entry.student.name}`}
                              value={draft.remarks}
                              onChange={(e) =>
                                setBulkDrafts((prev) => ({
                                  ...prev,
                                  [entry.student.id]: {
                                    ...draft,
                                    remarks: e.target.value,
                                  },
                                }))
                              }
                              placeholder="Optional note"
                              maxLength={120}
                              className="w-full min-w-[150px] h-[38px] border border-[#dce1e7] rounded-md px-2.5 text-[13px] bg-white"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </form>
          )}
        </div>
      )}

      {/* TEACHER ATTENDANCE VIEW */}
      {section === 'attendance' && (
        <div className="space-y-6">
          <form
            onSubmit={handleSaveAttendance}
            className="bg-white border border-[#e4e7eb] rounded-[10px] overflow-hidden"
          >
            <div className="p-5 border-b border-[#edf0f3] flex flex-wrap items-end justify-between gap-4">
              <div className="flex flex-wrap items-end gap-4">
                <div>
                  <label
                    htmlFor="rollCallDate"
                    className="block mb-1.5 text-[12px] font-bold text-[#152a46]"
                  >
                    Date
                  </label>
                  <input
                    id="rollCallDate"
                    type="date"
                    value={attendanceDate}
                    onChange={(e) => setAttendanceDate(e.target.value)}
                    required
                    className="h-[44px] border border-[#dce1e7] rounded-lg px-3 bg-white text-[#243044] text-[14px] tabular-nums"
                  />
                </div>
                <div>
                  <label
                    htmlFor="rollCallSubject"
                    className="block mb-1.5 text-[12px] font-bold text-[#152a46]"
                  >
                    Subject / Session
                  </label>
                  <input
                    id="rollCallSubject"
                    type="text"
                    value={attendanceSubject}
                    onChange={(e) => setAttendanceSubject(e.target.value)}
                    placeholder="e.g. Morning Homeroom"
                    maxLength={80}
                    required
                    className="h-[44px] min-w-[220px] border border-[#dce1e7] rounded-lg px-3 bg-white text-[#243044] text-[14px]"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={savingAttendance || filteredRoster.length === 0}
                className="px-4 py-2.5 rounded-[7px] border-0 bg-[#d6ad32] hover:bg-[#c59d26] text-[#152a46] text-[14px] font-bold cursor-pointer disabled:opacity-70 whitespace-nowrap shrink-0"
              >
                {savingAttendance ? 'Saving...' : 'Save attendance'}
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse">
                <thead>
                  <tr>
                    <th className="p-[14px] text-left border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase">
                      Student
                    </th>
                    <th className="p-[14px] text-left border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase">
                      Class
                    </th>
                    <th className="p-[14px] text-left border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase">
                      Status
                    </th>
                    <th className="p-[14px] text-left border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase">
                      Note
                    </th>
                    <th className="p-[14px] text-right border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase">
                      Overall Rate
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRoster.map((entry) => {
                    const draft = attendanceDrafts[entry.student.id] ?? {
                      status: 'Present' as const,
                      note: '',
                    };
                    return (
                      <tr key={entry.student.id} className="hover:bg-[#f7f8fa]/70">
                        <td className="p-[14px] border-b border-[#edf0f3] font-bold text-[#152a46]">
                          {entry.student.name}
                        </td>
                        <td className="p-[14px] border-b border-[#edf0f3] text-[#7a8391] text-[13px] whitespace-nowrap">
                          {entry.student.grade} &middot; {entry.student.section}
                        </td>
                        <td className="p-[14px] border-b border-[#edf0f3]">
                          <div className="inline-flex items-center gap-1 p-1 bg-[#f7f8fa] border border-[#e4e7eb] rounded-lg">
                            {(['Present', 'Absent', 'Late', 'Excused'] as const).map(
                              (statusOption) => (
                                <button
                                  key={statusOption}
                                  type="button"
                                  onClick={() =>
                                    setAttendanceDrafts((prev) => ({
                                      ...prev,
                                      [entry.student.id]: {
                                        ...draft,
                                        status: statusOption,
                                      },
                                    }))
                                  }
                                  className={`px-2.5 py-1 text-[12px] font-bold rounded-md border-0 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                                    draft.status === statusOption
                                      ? statusOption === 'Absent'
                                        ? 'bg-red-600 text-white'
                                        : statusOption === 'Late'
                                        ? 'bg-amber-600 text-white'
                                        : 'bg-[#152a46] text-white'
                                      : 'bg-transparent text-[#7a8391] hover:text-[#152a46]'
                                  }`}
                                >
                                  {statusOption}
                                </button>
                              )
                            )}
                          </div>
                        </td>
                        <td className="p-[14px] border-b border-[#edf0f3]">
                          <input
                            type="text"
                            aria-label={`Attendance note for ${entry.student.name}`}
                            value={draft.note}
                            onChange={(e) =>
                              setAttendanceDrafts((prev) => ({
                                ...prev,
                                [entry.student.id]: {
                                  ...draft,
                                  note: e.target.value,
                                },
                              }))
                            }
                            placeholder="Optional note"
                            className="w-full min-w-[140px] h-[38px] border border-[#dce1e7] rounded-md px-2.5 text-[13px]"
                          />
                        </td>
                        <td className="p-[14px] border-b border-[#edf0f3] text-right font-bold tabular-nums text-[#152a46]">
                          {entry.attendanceRate}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </form>

          {/* Recent Attendance Log */}
          <div className="bg-white border border-[#e4e7eb] rounded-[10px] overflow-hidden">
            <div className="px-5 py-4 border-b border-[#edf0f3]">
              <h2 className="m-0 font-serif-heritage text-[#152a46] text-[20px] font-medium">
                Recorded Attendance Log
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse">
                <thead>
                  <tr>
                    <th className="p-[14px] text-left border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase">
                      Date
                    </th>
                    <th className="p-[14px] text-left border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase">
                      Student
                    </th>
                    <th className="p-[14px] text-left border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase">
                      Session
                    </th>
                    <th className="p-[14px] text-left border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase">
                      Status
                    </th>
                    <th className="p-[14px] text-left border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase">
                      Note
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRoster.flatMap((entry) =>
                    entry.attendance.slice(0, 5).map((att) => ({
                      att,
                      studentName: entry.student.name,
                    }))
                  ).length === 0 ? (
                    <tr>
                      <td
                        colSpan={5}
                        className="p-8 text-center text-[#7a8391] text-[14px]"
                      >
                        No attendance records saved yet. Use the roll call above to record attendance.
                      </td>
                    </tr>
                  ) : (
                    filteredRoster
                      .flatMap((entry) =>
                        entry.attendance.map((att) => ({
                          att,
                          studentName: entry.student.name,
                        }))
                      )
                      .sort((a, b) => b.att.date.localeCompare(a.att.date))
                      .slice(0, 25)
                      .map(({ att, studentName }) => (
                        <tr key={att.id} className="hover:bg-[#f7f8fa]/70">
                          <td className="p-[14px] border-b border-[#edf0f3] tabular-nums font-medium text-[#152a46]">
                            {att.date}
                          </td>
                          <td className="p-[14px] border-b border-[#edf0f3] font-medium text-[#243044]">
                            {studentName}
                          </td>
                          <td className="p-[14px] border-b border-[#edf0f3] text-[#243044]">
                            {att.subject}
                          </td>
                          <td className="p-[14px] border-b border-[#edf0f3]">
                            <span className="inline-flex items-center gap-1.5 text-[13px] font-bold">
                              {att.status === 'Present' && (
                                <>
                                  <CheckCircle2 className="w-4 h-4 text-emerald-700" aria-hidden="true" />
                                  <span className="text-emerald-800">Present</span>
                                </>
                              )}
                              {att.status === 'Late' && (
                                <>
                                  <Clock className="w-4 h-4 text-amber-700" aria-hidden="true" />
                                  <span className="text-amber-800">Late</span>
                                </>
                              )}
                              {att.status === 'Excused' && (
                                <>
                                  <FileCheck2 className="w-4 h-4 text-[#1d3557]" aria-hidden="true" />
                                  <span className="text-[#1d3557]">Excused</span>
                                </>
                              )}
                              {att.status === 'Absent' && (
                                <>
                                  <XCircle className="w-4 h-4 text-red-700" aria-hidden="true" />
                                  <span className="text-red-800">Absent</span>
                                </>
                              )}
                            </span>
                          </td>
                          <td className="p-[14px] border-b border-[#edf0f3] text-[#7a8391] text-[13px]">
                            {att.note || '—'}
                          </td>
                        </tr>
                      ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TEACHER CLASS RANK VIEW */}
      {section === 'rank' && (
        <div className="overflow-x-auto bg-white border border-[#e4e7eb] rounded-[10px]">
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th className="p-[14px] text-left border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase">
                  Rank
                </th>
                <th className="p-[14px] text-left border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase">
                  Student
                </th>
                <th className="p-[14px] text-left border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase">
                  Grade &amp; Section
                </th>
                <th className="p-[14px] text-right border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase">
                  Subjects
                </th>
                <th className="p-[14px] text-right border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase">
                  Average
                </th>
                <th className="p-[14px] text-right border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase">
                  Attendance
                </th>
                <th className="p-[14px] text-left border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase">
                  Conduct
                </th>
                <th className="p-[14px] text-left border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredRoster.map((entry) => (
                <tr key={entry.student.id} className="hover:bg-[#f7f8fa]/70">
                  <td className="p-[14px] border-b border-[#edf0f3] font-bold text-[#152a46] tabular-nums">
                    {entry.rank !== null ? `#${entry.rank}` : '—'}
                  </td>
                  <td className="p-[14px] border-b border-[#edf0f3] font-bold text-[#152a46]">
                    {entry.student.name}
                  </td>
                  <td className="p-[14px] border-b border-[#edf0f3] text-[#243044] text-[13px]">
                    {entry.student.grade} &middot; Section {entry.student.section}
                  </td>
                  <td className="p-[14px] border-b border-[#edf0f3] text-right tabular-nums text-[#243044]">
                    {entry.grades.length}
                  </td>
                  <td className="p-[14px] border-b border-[#edf0f3] text-right font-bold tabular-nums text-[#152a46]">
                    {entry.average !== null ? `${entry.average.toFixed(1)}%` : '—'}
                  </td>
                  <td className="p-[14px] border-b border-[#edf0f3] text-right tabular-nums text-[#243044]">
                    {entry.attendanceRate}
                  </td>
                  <td className="p-[14px] border-b border-[#edf0f3] text-[#243044]">
                    {entry.conduct}
                  </td>
                  <td className="p-[14px] border-b border-[#edf0f3]">
                    <button
                      type="button"
                      onClick={() => openEvalModal(entry)}
                      className="px-3 py-[7px] rounded-[7px] bg-white border border-[#dce1e7] text-[#1d3557] text-[13px] font-bold cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Evaluation
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* TEACHER REPORT CARD PREVIEW */}
      {section === 'report-card' && selectedEntry && (
        <div className="space-y-5">
          <div className="no-print bg-white border border-[#e4e7eb] rounded-[10px] p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <label
                htmlFor="teacherReportStudentSelect"
                className="text-[13px] font-bold text-[#152a46]"
              >
                Student Report Card
              </label>
              <select
                id="teacherReportStudentSelect"
                value={selectedEntry.student.id}
                onChange={(e) => setSelectedStudentId(e.target.value)}
                className="h-[44px] min-w-[240px] border border-[#dce1e7] rounded-lg px-3.5 bg-white text-[#243044] text-[14px] outline-none focus:border-[#a87b10]"
              >
                {filteredRoster.map((entry) => (
                  <option key={entry.student.id} value={entry.student.id}>
                    {entry.student.name} ({entry.student.grade} · {entry.student.section})
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => openEvalModal(selectedEntry)}
                className="px-3.5 py-2 rounded-[7px] bg-white border border-[#dce1e7] text-[#1d3557] text-[13px] font-bold cursor-pointer whitespace-nowrap shrink-0"
              >
                Update conduct &amp; remarks
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[7px] border-0 bg-[#d6ad32] hover:bg-[#c59d26] text-[#152a46] text-[13px] font-bold cursor-pointer whitespace-nowrap shrink-0"
              >
                <Printer className="w-4 h-4" aria-hidden="true" />
                <span>Print report card</span>
              </button>
            </div>
          </div>

          <div className="print-report-sheet bg-white border border-[#e4e7eb] rounded-[10px] p-6 sm:p-8">
            <div className="pb-5 mb-6 border-b-2 border-[#152a46] flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <BrandCrest sizeClassName="w-16 h-16" />
                <div>
                  <div className="text-[11px] uppercase tracking-[0.08em] font-bold text-[#a87b10]">
                    Maria Rubatto Catholic School
                  </div>
                  <h2 className="m-0 font-serif-heritage text-[#152a46] text-[24px] font-medium">
                    Official Academic Term Report
                  </h2>
                  <div className="text-[12px] text-[#7a8391]">
                    Faith, Knowledge, and Service
                  </div>
                </div>
              </div>
              <div className="text-right tabular-nums">
                <div className="text-[12px] uppercase text-[#7a8391] font-bold">
                  Term Average &middot; Class Rank
                </div>
                <div className="font-serif-heritage text-[26px] text-[#152a46] font-medium">
                  {selectedEntry.average !== null
                    ? `${selectedEntry.average.toFixed(1)}%`
                    : '—'}{' '}
                  <span className="text-[16px] text-[#a87b10]">
                    {selectedEntry.rank !== null
                      ? `(Rank #${selectedEntry.rank} of ${selectedEntry.classSize})`
                      : '(Unranked)'}
                  </span>
                </div>
              </div>
            </div>

            <div className="pb-5 mb-6 border-b border-[#edf0f3]">
              <div className="text-[11px] uppercase text-[#7a8391] mb-1">
                Student
              </div>
              <div className="font-serif-heritage text-[#152a46] text-[22px] font-medium">
                {selectedEntry.student.name}
              </div>
              <div className="mt-1 text-[13px] text-[#7a8391]">
                <span>{selectedEntry.student.grade} · Section {selectedEntry.student.section}</span>
                <span className="mx-2" aria-hidden="true">&middot;</span>
                <span>Adviser: {currentUser.name}</span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 pb-6 mb-6 border-b border-[#edf0f3]">
              <div>
                <div className="text-[12px] uppercase text-[#7a8391] mb-1">
                  Class Rank
                </div>
                <div className="text-[15px] font-bold text-[#152a46] tabular-nums">
                  {selectedEntry.rank !== null
                    ? `#${selectedEntry.rank} of ${selectedEntry.classSize}`
                    : 'Not ranked yet'}
                </div>
              </div>
              <div>
                <div className="text-[12px] uppercase text-[#7a8391] mb-1">
                  Attendance Rate
                </div>
                <div className="text-[15px] font-bold text-[#152a46] tabular-nums">
                  {selectedEntry.attendanceRate}
                </div>
              </div>
              <div>
                <div className="text-[12px] uppercase text-[#7a8391] mb-1">
                  Conduct
                </div>
                <div className="text-[15px] font-bold text-[#152a46]">
                  {selectedEntry.conduct}
                </div>
              </div>
            </div>

            <div className="mb-6">
              <div className="text-[12px] uppercase text-[#7a8391] mb-2">
                Adviser Remarks
              </div>
              <p className="m-0 text-[14px] text-[#243044] leading-relaxed">
                {selectedEntry.adviserNote}
              </p>
            </div>

            <div className="overflow-x-auto border border-[#edf0f3] rounded-lg">
              <table className="w-full border-collapse">
                <thead>
                  <tr className="bg-[#f7f8fa]">
                    <th className="p-3 text-left text-[#7a8391] text-[12px] uppercase">
                      Subject
                    </th>
                    <th className="p-3 text-right text-[#7a8391] text-[12px] uppercase">
                      Q1
                    </th>
                    <th className="p-3 text-right text-[#7a8391] text-[12px] uppercase">
                      Q2
                    </th>
                    <th className="p-3 text-right text-[#7a8391] text-[12px] uppercase">
                      Midterm
                    </th>
                    <th className="p-3 text-right text-[#7a8391] text-[12px] uppercase">
                      Average
                    </th>
                    <th className="p-3 text-left text-[#7a8391] text-[12px] uppercase">
                      Assessment Note
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {selectedEntry.grades.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-6 text-center text-[#7a8391] text-[13px]">
                        No subject grades recorded yet.
                      </td>
                    </tr>
                  ) : (
                    selectedEntry.grades.map((g) => (
                      <tr key={g.id} className="border-t border-[#edf0f3]">
                        <td className="p-3 font-medium text-[#152a46]">{g.subject}</td>
                        <td className="p-3 text-right tabular-nums text-[#243044]">
                          {g.quarter1}
                        </td>
                        <td className="p-3 text-right tabular-nums text-[#243044]">
                          {g.quarter2}
                        </td>
                        <td className="p-3 text-right tabular-nums text-[#243044]">
                          {g.midterm}
                        </td>
                        <td className="p-3 text-right font-bold tabular-nums text-[#152a46]">
                          {g.currentAverage.toFixed(1)}%
                        </td>
                        <td className="p-3 text-[#7a8391] text-[13px]">{g.remarks}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="mt-10 pt-6 border-t border-[#edf0f3] grid grid-cols-1 sm:grid-cols-3 gap-8">
              <div className="pt-8">
                <div className="border-t border-[#243044]/40 pt-2 text-[12px] text-[#7a8391]">
                  <div className="font-bold text-[#152a46]">{currentUser.name}</div>
                  <div>Homeroom Adviser</div>
                </div>
              </div>
              <div className="pt-8">
                <div className="border-t border-[#243044]/40 pt-2 text-[12px] text-[#7a8391]">
                  <div className="font-bold text-[#152a46]">School Principal</div>
                  <div>Maria Rubatto Catholic School</div>
                </div>
              </div>
              <div className="pt-8">
                <div className="border-t border-[#243044]/40 pt-2 text-[12px] text-[#7a8391]">
                  <div className="font-bold text-[#152a46]">Parent / Guardian</div>
                  <div>Signature &amp; Date</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TEACHER ONLINE WORKSHEETS VIEW */}
      {section === 'worksheets' && !creatingWorksheet && (
        <div className="space-y-5">
          <div className="bg-white border border-[#e4e7eb] rounded-[10px] p-4 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-[15px] font-bold text-[#152a46]">
                Class Worksheets ({visibleWorksheets.length})
              </div>
              <div className="text-[13px] text-[#7a8391]">
                Create timed multiple-choice worksheets and track student completion.
              </div>
            </div>
            <button
              type="button"
              onClick={openWorksheetCreator}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-[7px] border-0 bg-[#d6ad32] hover:bg-[#c59d26] text-[#152a46] text-[13px] font-bold cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Create worksheet</span>
            </button>
          </div>

          {visibleWorksheets.length === 0 ? (
            <div className="bg-white border border-[#e4e7eb] rounded-[10px] p-8 text-center text-[#7a8391] text-[14px]">
              No worksheets created for this class yet. Click <strong>Create worksheet</strong> to publish one.
            </div>
          ) : (
            <div className="space-y-4">
              {visibleWorksheets.map((ws) => {
                const submissions = ws.submissions ?? [];
                const completedCount = submissions.filter(
                  (s) => s.status === 'Completed'
                ).length;
                const isExpanded = expandedSubmissionWsId === ws.id;
                const canDelete =
                  currentUser.role === 'admin' || ws.createdById === currentUser.id;
                const targetLabel =
                  ws.targetClasses && ws.targetClasses.length > 0
                    ? ws.targetClasses
                        .map((tc) => `${tc.grade} · ${tc.section}`)
                        .join(', ')
                    : 'All classes';

                return (
                  <article
                    key={ws.id}
                    className="bg-white border border-[#e4e7eb] rounded-[10px] p-5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div>
                        <div className="text-[12px] text-[#7a8391] mb-1.5 tabular-nums">
                          <span>{ws.subject}</span>
                          <span className="mx-1.5" aria-hidden="true">&middot;</span>
                          <span>{targetLabel}</span>
                          <span className="mx-1.5" aria-hidden="true">&middot;</span>
                          <span>Due {ws.dueDate}</span>
                          <span className="mx-1.5" aria-hidden="true">&middot;</span>
                          <span>{ws.totalQuestions} questions</span>
                          <span className="mx-1.5" aria-hidden="true">&middot;</span>
                          <span>{ws.timeLimitMinutes ?? 30} min limit</span>
                        </div>
                        <h3 className="m-0 mb-1.5 text-[#152a46] text-[18px] font-bold">
                          {ws.title}
                        </h3>
                        <div className="text-[13px] text-[#243044] tabular-nums">
                          <strong>{completedCount}</strong> of{' '}
                          <strong>{submissions.length}</strong> assigned student
                          {submissions.length === 1 ? '' : 's'} completed
                          {ws.createdByName ? (
                            <span className="text-[#7a8391]">
                              {' '}
                              &middot; Created by {ws.createdByName}
                            </span>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedSubmissionWsId(isExpanded ? null : ws.id)
                          }
                          className="px-3.5 py-2 rounded-[7px] bg-white border border-[#dce1e7] text-[#1d3557] text-[13px] font-bold cursor-pointer whitespace-nowrap shrink-0"
                        >
                          {isExpanded ? 'Hide submissions' : 'View submissions'}
                        </button>
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => handleDeleteWorksheet(ws.id)}
                            aria-label={`Delete ${ws.title}`}
                            className="p-2 rounded-[7px] bg-white border border-[#dce1e7] text-[#7a8391] hover:text-red-700 hover:border-red-300 cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="mt-4 pt-4 border-t border-[#edf0f3] overflow-x-auto">
                        {submissions.length === 0 ? (
                          <p className="m-0 text-[13px] text-[#7a8391]">
                            No students are currently enrolled in the target class for this worksheet.
                          </p>
                        ) : (
                          <table className="w-full border-collapse">
                            <thead>
                              <tr>
                                <th className="p-2.5 text-left border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase">
                                  Student
                                </th>
                                <th className="p-2.5 text-left border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase">
                                  Class
                                </th>
                                <th className="p-2.5 text-left border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase">
                                  Status
                                </th>
                                <th className="p-2.5 text-right border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase">
                                  Score
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {submissions.map((sub) => (
                                <tr key={sub.studentId} className="hover:bg-[#f7f8fa]/70">
                                  <td className="p-2.5 border-b border-[#edf0f3] font-medium text-[#152a46]">
                                    {sub.studentName}
                                  </td>
                                  <td className="p-2.5 border-b border-[#edf0f3] text-[13px] text-[#7a8391]">
                                    {sub.grade} &middot; {sub.section}
                                  </td>
                                  <td className="p-2.5 border-b border-[#edf0f3] text-[13px] font-bold">
                                    {sub.status === 'Completed' ? (
                                      <span className="inline-flex items-center gap-1.5 text-emerald-800">
                                        <CheckCircle2 className="w-4 h-4 text-emerald-700" aria-hidden="true" />
                                        <span>
                                          Completed{sub.timedOut ? ' (Timed out)' : ''}
                                        </span>
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center gap-1.5 text-[#a87b10]">
                                        <Clock className="w-4 h-4" aria-hidden="true" />
                                        <span>Pending</span>
                                      </span>
                                    )}
                                  </td>
                                  <td className="p-2.5 border-b border-[#edf0f3] text-right font-bold tabular-nums text-[#152a46]">
                                    {sub.status === 'Completed'
                                      ? `${sub.score ?? 0}/${sub.totalQuestions}`
                                      : '—'}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {section === 'worksheets' && creatingWorksheet && (
        <form
          onSubmit={handlePublishWorksheet}
          className="bg-white border border-[#e4e7eb] rounded-[10px] p-6 space-y-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#edf0f3]">
            <div>
              <h2 className="m-0 mb-1 font-serif-heritage text-[#152a46] text-[24px] font-medium">
                Create Online Worksheet
              </h2>
              <p className="m-0 text-[13px] text-[#7a8391]">
                Build timed multiple-choice questions for your assigned classes.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setCreatingWorksheet(false)}
              className="px-3.5 py-2 rounded-[7px] bg-white border border-[#dce1e7] text-[#1d3557] text-[13px] font-bold cursor-pointer whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 min-[851px]:grid-cols-3 gap-4">
            <div className="sm:col-span-2 min-[851px]:col-span-2">
              <label
                htmlFor="wsTitleInput"
                className="block mb-1.5 text-[12px] font-bold text-[#152a46]"
              >
                Worksheet title
              </label>
              <input
                id="wsTitleInput"
                type="text"
                value={wsTitle}
                onChange={(e) => setWsTitle(e.target.value)}
                placeholder="e.g. Linear Functions Quiz 1"
                maxLength={120}
                required
                className="w-full h-[46px] border border-[#dce1e7] rounded-lg px-3.5 text-[14px]"
              />
            </div>

            <div>
              <label
                htmlFor="wsSubjectInput"
                className="block mb-1.5 text-[12px] font-bold text-[#152a46]"
              >
                Subject
              </label>
              <input
                id="wsSubjectInput"
                type="text"
                value={wsSubject}
                onChange={(e) => setWsSubject(e.target.value)}
                placeholder="e.g. Mathematics"
                maxLength={80}
                required
                className="w-full h-[46px] border border-[#dce1e7] rounded-lg px-3.5 text-[14px]"
              />
            </div>

            <div>
              <label
                htmlFor="wsTargetClassSelect"
                className="block mb-1.5 text-[12px] font-bold text-[#152a46]"
              >
                Assign to class
              </label>
              <select
                id="wsTargetClassSelect"
                value={wsTargetClassKey}
                onChange={(e) => setWsTargetClassKey(e.target.value)}
                className="w-full h-[46px] border border-[#dce1e7] rounded-lg px-3 bg-white text-[14px]"
              >
                <option value="all">
                  {currentUser.role === 'teacher'
                    ? 'All my assigned classes'
                    : 'All classes'}
                </option>
                {classOptions.map((opt) => (
                  <option key={opt.key} value={opt.key}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="wsDueDateInput"
                className="block mb-1.5 text-[12px] font-bold text-[#152a46]"
              >
                Due date
              </label>
              <input
                id="wsDueDateInput"
                type="date"
                value={wsDueDate}
                onChange={(e) => setWsDueDate(e.target.value)}
                required
                className="w-full h-[46px] border border-[#dce1e7] rounded-lg px-3 text-[14px] tabular-nums"
              />
            </div>

            <div>
              <label
                htmlFor="wsTimeLimitInput"
                className="block mb-1.5 text-[12px] font-bold text-[#152a46]"
              >
                Time limit (minutes)
              </label>
              <input
                id="wsTimeLimitInput"
                type="number"
                min={5}
                max={180}
                value={wsTimeLimit}
                onChange={(e) => setWsTimeLimit(e.target.value)}
                required
                className="w-full h-[46px] border border-[#dce1e7] rounded-lg px-3 text-[14px] tabular-nums"
              />
            </div>
          </div>

          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h3 className="m-0 text-[15px] font-bold text-[#152a46]">
                Questions ({wsQuestions.length})
              </h3>
              <span className="text-[12px] text-[#7a8391]">
                Select the radio button beside the correct answer for each question.
              </span>
            </div>

            {wsQuestions.map((q, qIdx) => (
              <fieldset
                key={q.id}
                className="border border-[#dce1e7] rounded-lg p-4 m-0 bg-[#f7f8fa]/40 space-y-3"
              >
                <div className="flex items-center justify-between gap-3">
                  <legend className="px-1 text-[13px] font-bold text-[#152a46]">
                    Question {qIdx + 1}
                  </legend>
                  {wsQuestions.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setWsQuestions((prev) =>
                          prev.filter((item) => item.id !== q.id)
                        )
                      }
                      className="text-[12px] font-bold text-red-700 bg-transparent border-0 cursor-pointer hover:underline"
                    >
                      Remove question
                    </button>
                  )}
                </div>

                <input
                  type="text"
                  aria-label={`Question ${qIdx + 1} prompt`}
                  value={q.prompt}
                  onChange={(e) =>
                    setWsQuestions((prev) =>
                      prev.map((item) =>
                        item.id === q.id
                          ? { ...item, prompt: e.target.value }
                          : item
                      )
                    )
                  }
                  placeholder="Enter the question prompt..."
                  maxLength={400}
                  required
                  className="w-full h-[44px] border border-[#dce1e7] rounded-lg px-3.5 bg-white text-[14px]"
                />

                <div className="space-y-2">
                  {q.options.map((opt, optIdx) => (
                    <div key={optIdx} className="flex items-center gap-2.5">
                      <input
                        type="radio"
                        name={`correct-${q.id}`}
                        aria-label={`Mark option ${optIdx + 1} as correct for question ${qIdx + 1}`}
                        checked={q.correctIndex === optIdx}
                        onChange={() =>
                          setWsQuestions((prev) =>
                            prev.map((item) =>
                              item.id === q.id
                                ? { ...item, correctIndex: optIdx }
                                : item
                            )
                          )
                        }
                        className="w-4 h-4 accent-[#1d3557] shrink-0"
                      />
                      <input
                        type="text"
                        aria-label={`Question ${qIdx + 1} option ${optIdx + 1}`}
                        value={opt}
                        onChange={(e) =>
                          setWsQuestions((prev) =>
                            prev.map((item) => {
                              if (item.id !== q.id) return item;
                              const nextOptions = [...item.options];
                              nextOptions[optIdx] = e.target.value;
                              return { ...item, options: nextOptions };
                            })
                          )
                        }
                        placeholder={`Choice ${optIdx + 1}`}
                        maxLength={200}
                        required
                        className="flex-1 h-[40px] border border-[#dce1e7] rounded-lg px-3 bg-white text-[14px]"
                      />
                      {q.options.length > 2 && (
                        <button
                          type="button"
                          aria-label={`Remove option ${optIdx + 1}`}
                          onClick={() =>
                            setWsQuestions((prev) =>
                              prev.map((item) => {
                                if (item.id !== q.id) return item;
                                const nextOptions = item.options.filter(
                                  (_, idx) => idx !== optIdx
                                );
                                const nextCorrect =
                                  item.correctIndex >= nextOptions.length
                                    ? 0
                                    : item.correctIndex > optIdx
                                      ? item.correctIndex - 1
                                      : item.correctIndex;
                                return {
                                  ...item,
                                  options: nextOptions,
                                  correctIndex: nextCorrect,
                                };
                              })
                            )
                          }
                          className="p-2 rounded-md bg-white border border-[#dce1e7] text-[#7a8391] hover:text-red-700 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                {q.options.length < 6 && (
                  <button
                    type="button"
                    onClick={() =>
                      setWsQuestions((prev) =>
                        prev.map((item) =>
                          item.id === q.id
                            ? { ...item, options: [...item.options, ''] }
                            : item
                        )
                      )
                    }
                    className="inline-flex items-center gap-1 text-[12px] font-bold text-[#1d3557] bg-transparent border-0 cursor-pointer hover:underline"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Add choice</span>
                  </button>
                )}
              </fieldset>
            ))}

            {wsQuestions.length < 30 && (
              <button
                type="button"
                onClick={() =>
                  setWsQuestions((prev) => [...prev, createEmptyQuestion()])
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[7px] bg-white border border-[#dce1e7] text-[#1d3557] text-[13px] font-bold cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Add another question</span>
              </button>
            )}
          </div>

          <div className="pt-4 border-t border-[#edf0f3] flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setCreatingWorksheet(false)}
              className="px-4 py-2.5 rounded-[7px] bg-white border border-[#dce1e7] text-[#1d3557] text-[14px] font-bold cursor-pointer whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingWorksheet}
              className="px-5 py-2.5 rounded-[7px] border-0 bg-[#d6ad32] hover:bg-[#c59d26] text-[#152a46] text-[14px] font-bold cursor-pointer disabled:opacity-70 whitespace-nowrap shrink-0"
            >
              {savingWorksheet ? 'Publishing...' : 'Publish worksheet'}
            </button>
          </div>
        </form>
      )}

      {/* Add / Edit Grade Modal */}
      {gradeModalStudentId && (
        <div
          className="fixed inset-0 z-20 grid place-items-center p-5 bg-[#152a46]/55"
          role="dialog"
          aria-modal="true"
          aria-labelledby="teacherGradeModalTitle"
        >
          <form
            onSubmit={handleSaveGrade}
            className="w-[min(460px,100%)] rounded-[12px] p-6 bg-white shadow-xl"
          >
            <h2
              id="teacherGradeModalTitle"
              className="mt-0 mb-4 font-serif-heritage text-[#152a46] text-[22px] font-medium"
            >
              {editingGradeId ? 'Update Subject Grade' : 'Record Subject Grade'}
            </h2>
            <div className="mb-4">
              <label
                htmlFor="gradeSubjectInput"
                className="block mb-1.5 text-[12px] font-bold text-[#152a46]"
              >
                Subject
              </label>
              <input
                id="gradeSubjectInput"
                type="text"
                value={subjectName}
                onChange={(e) => setSubjectName(e.target.value)}
                placeholder="e.g. Mathematics"
                required
                className="w-full h-[46px] border border-[#dce1e7] rounded-lg px-3 text-[14px]"
              />
            </div>
            <div className="grid grid-cols-3 gap-3 mb-4">
              <div>
                <label className="block mb-1.5 text-[12px] font-bold text-[#152a46]">
                  Q1
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.1"
                  value={q1}
                  onChange={(e) => setQ1(e.target.value)}
                  required
                  className="w-full h-[46px] border border-[#dce1e7] rounded-lg px-3 text-[14px] tabular-nums"
                />
              </div>
              <div>
                <label className="block mb-1.5 text-[12px] font-bold text-[#152a46]">
                  Q2
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.1"
                  value={q2}
                  onChange={(e) => setQ2(e.target.value)}
                  required
                  className="w-full h-[46px] border border-[#dce1e7] rounded-lg px-3 text-[14px] tabular-nums"
                />
              </div>
              <div>
                <label className="block mb-1.5 text-[12px] font-bold text-[#152a46]">
                  Midterm
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.1"
                  value={midterm}
                  onChange={(e) => setMidterm(e.target.value)}
                  required
                  className="w-full h-[46px] border border-[#dce1e7] rounded-lg px-3 text-[14px] tabular-nums"
                />
              </div>
            </div>
            <div className="mb-6">
              <label className="block mb-1.5 text-[12px] font-bold text-[#152a46]">
                Remarks
              </label>
              <input
                type="text"
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="Optional teacher note"
                className="w-full h-[46px] border border-[#dce1e7] rounded-lg px-3 text-[14px]"
              />
            </div>
            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setGradeModalStudentId(null)}
                className="px-4 py-2.5 rounded-[7px] bg-white border border-[#dce1e7] text-[#1d3557] text-[14px] font-bold cursor-pointer whitespace-nowrap shrink-0"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingGrade}
                className="px-4 py-2.5 rounded-[7px] border-0 bg-[#d6ad32] hover:bg-[#c59d26] text-[#152a46] text-[14px] font-bold cursor-pointer whitespace-nowrap shrink-0"
              >
                {savingGrade ? 'Saving...' : 'Save grade'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Conduct & Adviser Remarks Modal */}
      {evalEntry && (
        <div
          className="fixed inset-0 z-20 grid place-items-center p-5 bg-[#152a46]/55"
          role="dialog"
          aria-modal="true"
          aria-labelledby="evalModalTitle"
        >
          <form
            onSubmit={handleSaveEval}
            className="w-[min(460px,100%)] rounded-[12px] p-6 bg-white shadow-xl"
          >
            <h2
              id="evalModalTitle"
              className="mt-0 mb-4 font-serif-heritage text-[#152a46] text-[22px] font-medium"
            >
              Student Evaluation &middot; {evalEntry.student.name}
            </h2>
            <div className="mb-4">
              <label
                htmlFor="conductSelect"
                className="block mb-1.5 text-[12px] font-bold text-[#152a46]"
              >
                Conduct
              </label>
              <select
                id="conductSelect"
                value={conduct}
                onChange={(e) => setConduct(e.target.value)}
                className="w-full h-[46px] border border-[#dce1e7] rounded-lg px-3 bg-white text-[14px]"
              >
                <option value="Exemplary">Exemplary</option>
                <option value="Very Good">Very Good</option>
                <option value="Good">Good</option>
                <option value="Satisfactory">Satisfactory</option>
                <option value="Needs Improvement">Needs Improvement</option>
              </select>
            </div>
            <div className="mb-6">
              <label
                htmlFor="adviserNoteInput"
                className="block mb-1.5 text-[12px] font-bold text-[#152a46]"
              >
                Adviser Remarks
              </label>
              <textarea
                id="adviserNoteInput"
                rows={3}
                value={adviserNote}
                onChange={(e) => setAdviserNote(e.target.value)}
                maxLength={280}
                className="w-full border border-[#dce1e7] rounded-lg p-3 text-[14px]"
              />
            </div>
            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setEvalEntry(null)}
                className="px-4 py-2.5 rounded-[7px] bg-white border border-[#dce1e7] text-[#1d3557] text-[14px] font-bold cursor-pointer whitespace-nowrap shrink-0"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEval}
                className="px-4 py-2.5 rounded-[7px] border-0 bg-[#d6ad32] hover:bg-[#c59d26] text-[#152a46] text-[14px] font-bold cursor-pointer whitespace-nowrap shrink-0"
              >
                {savingEval ? 'Saving...' : 'Save evaluation'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
