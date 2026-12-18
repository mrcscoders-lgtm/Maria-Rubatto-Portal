import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  FileCheck2,
  Printer,
  XCircle,
} from 'lucide-react';
import type {
  MemberSection,
  OnlineWorksheet,
  PortalAcademicData,
  PortalUser,
} from '../types/portal';
import { AnnouncementsWidget } from './AnnouncementsWidget';
import { BrandCrest } from './BrandCrest';
import { MessagesSection } from './MessagesSection';
import { TeacherWorkspace } from './TeacherWorkspace';
import { TimetableSection } from './TimetableSection';
import { parseJsonSafe } from '../utils/api';

interface MemberPortalProps {
  token: string;
  currentUser: PortalUser;
  activeSection: MemberSection;
  onSelectSection: (section: MemberSection) => void;
}

export function MemberPortal({
  token,
  currentUser,
  activeSection,
  onSelectSection,
}: MemberPortalProps) {
  const [academic, setAcademic] = useState<PortalAcademicData | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Interactive worksheet state
  const [activeWorksheet, setActiveWorksheet] = useState<OnlineWorksheet | null>(null);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [submittingWorksheet, setSubmittingWorksheet] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const answersRef = useRef<Record<string, number>>({});
  const autoSubmittedForIdRef = useRef<string | null>(null);

  // Profile password change state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

  const loadPortalData = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const response = await fetch('/api/portal-data', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await parseJsonSafe(response);
      if (!response.ok) {
        throw new Error(data.error || 'Unable to load portal records.');
      }
      setAcademic(data.academic);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to load portal records.'
      );
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadPortalData();
  }, [loadPortalData]);

  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  const submitWorksheetAnswers = useCallback(
    async (
      worksheetToSubmit: OnlineWorksheet,
      submittedAnswers: Record<string, number>,
      autoSubmitted = false
    ) => {
      setSubmittingWorksheet(true);
      setErrorMessage(null);
      try {
        const response = await fetch(`/api/worksheets/${worksheetToSubmit.id}/submit`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            answers: submittedAnswers,
            autoSubmitted,
          }),
        });
        const data = await parseJsonSafe(response);
        if (!response.ok) {
          throw new Error(data.error || 'Unable to submit worksheet.');
        }
        setActiveWorksheet(data.worksheet);
        setRemainingSeconds(null);
        await loadPortalData();
      } catch (err) {
        setErrorMessage(
          err instanceof Error ? err.message : 'Unable to submit worksheet.'
        );
      } finally {
        setSubmittingWorksheet(false);
      }
    },
    [loadPortalData, token]
  );

  async function openWorksheet(worksheet: OnlineWorksheet) {
    setAnswers({});
    answersRef.current = {};
    autoSubmittedForIdRef.current = null;
    setErrorMessage(null);

    if (worksheet.status === 'Pending') {
      try {
        const response = await fetch(`/api/worksheets/${worksheet.id}/start`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await parseJsonSafe(response);
        if (!response.ok) {
          throw new Error(data.error || 'Unable to start worksheet timer.');
        }
        if (typeof data.serverTime === 'number') {
          setServerOffsetMs(data.serverTime - Date.now());
        }
        setActiveWorksheet(data.worksheet);
        return;
      } catch (err) {
        setErrorMessage(
          err instanceof Error ? err.message : 'Unable to start worksheet timer.'
        );
      }
    }

    setActiveWorksheet(worksheet);
  }

  useEffect(() => {
    if (
      !activeWorksheet ||
      activeWorksheet.status !== 'Pending' ||
      !activeWorksheet.startedAt
    ) {
      setRemainingSeconds(null);
      return;
    }

    const limitMs = (activeWorksheet.timeLimitMinutes ?? 30) * 60 * 1000;
    const startedMs = Date.parse(activeWorksheet.startedAt);
    if (!Number.isFinite(startedMs)) {
      setRemainingSeconds(null);
      return;
    }
    const deadlineMs = startedMs + limitMs;

    const updateRemaining = () => {
      const nowMs = Date.now() + serverOffsetMs;
      const secs = Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000));
      setRemainingSeconds(secs);
      if (secs <= 0 && autoSubmittedForIdRef.current !== activeWorksheet.id) {
        autoSubmittedForIdRef.current = activeWorksheet.id;
        void submitWorksheetAnswers(activeWorksheet, answersRef.current, true);
      }
    };

    updateRemaining();
    const timerId = window.setInterval(updateRemaining, 1000);
    return () => window.clearInterval(timerId);
  }, [activeWorksheet, serverOffsetMs, submitWorksheetAnswers]);

  async function handleSubmitWorksheet(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeWorksheet) return;
    await submitWorksheetAnswers(activeWorksheet, answers, false);
  }

  async function handleChangePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);

    if (newPassword.length < 12) {
      setPasswordError('New password must be at least 12 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('New password and confirmation do not match.');
      return;
    }

    setChangingPassword(true);
    try {
      const response = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          currentPassword,
          newPassword,
        }),
      });
      const data = await parseJsonSafe(response);
      if (!response.ok) {
        throw new Error(data.error || 'Unable to change password.');
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordSuccess(data.message || 'Your password has been updated.');
    } catch (err) {
      setPasswordError(
        err instanceof Error ? err.message : 'Unable to change password.'
      );
    } finally {
      setChangingPassword(false);
    }
  }

  if (activeSection === 'profile') {
    return (
      <div>
        <div className="mb-5 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => onSelectSection('dashboard')}
            className="inline-flex items-center gap-2 px-3 py-2 rounded-[7px] bg-white border border-[#dce1e7] text-[#1d3557] text-[13px] font-bold cursor-pointer hover:bg-[#f7f8fa] whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Back to Dashboard</span>
          </button>
        </div>

        <div className="grid grid-cols-1 min-[851px]:grid-cols-2 gap-6 items-start">
          <section className="bg-white border border-[#e4e7eb] rounded-[10px] p-6">
            <h2 className="m-0 mb-1 font-serif-heritage text-[#152a46] text-[24px] font-medium">
              Account Information
            </h2>
            <p className="m-0 mb-5 text-[#7a8391] text-[13px]">
              Your school portal identity and class assignment.
            </p>

            <dl className="m-0 divide-y divide-[#edf0f3] text-[14px]">
              <div className="py-3 flex justify-between gap-4">
                <dt className="text-[#7a8391]">Full name</dt>
                <dd className="m-0 font-bold text-[#152a46] text-right">
                  {currentUser.name}
                </dd>
              </div>
              <div className="py-3 flex justify-between gap-4">
                <dt className="text-[#7a8391]">Username</dt>
                <dd className="m-0 font-medium text-[#243044] tabular-nums text-right">
                  {currentUser.username}
                </dd>
              </div>
              <div className="py-3 flex justify-between gap-4">
                <dt className="text-[#7a8391]">Email address</dt>
                <dd className="m-0 text-[#243044] text-right">
                  {currentUser.email || 'Not set'}
                </dd>
              </div>
              <div className="py-3 flex justify-between gap-4">
                <dt className="text-[#7a8391]">Role</dt>
                <dd className="m-0 capitalize font-medium text-[#243044] text-right">
                  {currentUser.role}
                </dd>
              </div>

              {currentUser.role === 'student' && (
                <>
                  <div className="py-3 flex justify-between gap-4">
                    <dt className="text-[#7a8391]">Grade</dt>
                    <dd className="m-0 font-bold text-[#152a46] text-right">
                      {currentUser.grade || 'Not assigned'}
                    </dd>
                  </div>
                  <div className="py-3 flex justify-between gap-4">
                    <dt className="text-[#7a8391]">Section</dt>
                    <dd className="m-0 font-bold text-[#152a46] text-right">
                      {currentUser.section || 'Not assigned'}
                    </dd>
                  </div>
                </>
              )}

              {currentUser.role === 'teacher' && (
                <div className="py-3 flex justify-between gap-4 items-start">
                  <dt className="text-[#7a8391] shrink-0">Classes taught</dt>
                  <dd className="m-0 text-[#152a46] font-medium text-right">
                    {currentUser.teachingAssignments &&
                    currentUser.teachingAssignments.length > 0 ? (
                      <ul className="m-0 p-0 list-none space-y-1">
                        {currentUser.teachingAssignments.map((item, idx) => (
                          <li key={idx}>
                            {item.grade} &middot; Section {item.section}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      'Not assigned'
                    )}
                  </dd>
                </div>
              )}
            </dl>
          </section>

          <form
            onSubmit={handleChangePassword}
            className="bg-white border border-[#e4e7eb] rounded-[10px] p-6"
          >
            <h2 className="m-0 mb-1 font-serif-heritage text-[#152a46] text-[24px] font-medium">
              Change Password
            </h2>
            <p className="m-0 mb-5 text-[#7a8391] text-[13px]">
              Use a strong password of at least 12 characters.
            </p>

            {passwordSuccess && (
              <div className="mb-4 flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-[13px] text-emerald-900">
                <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                <span>{passwordSuccess}</span>
              </div>
            )}

            {passwordError && (
              <div
                role="alert"
                className="mb-4 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-[13px] text-red-800"
              >
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                <span>{passwordError}</span>
              </div>
            )}

            <div className="mb-4">
              <label
                htmlFor="profileCurrentPassword"
                className="block mb-2 text-[#152a46] text-[13px] font-bold"
              >
                Current password
              </label>
              <div className="relative">
                <input
                  id="profileCurrentPassword"
                  type={showCurrentPassword ? 'text' : 'password'}
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  autoComplete="current-password"
                  required
                  className="w-full h-[50px] border border-[#dce1e7] rounded-lg pl-4 pr-[60px] bg-white text-[#243044] text-[15px] outline-none focus:border-[#a87b10] focus:shadow-[0_0_0_3px_rgba(214,173,50,0.12)]"
                />
                <button
                  type="button"
                  onClick={() => setShowCurrentPassword((prev) => !prev)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 border-0 bg-transparent text-[#1d3557] cursor-pointer text-[12px] font-bold px-1.5 py-1 whitespace-nowrap shrink-0"
                >
                  {showCurrentPassword ? 'Hide' : 'Show'}
                </button>
              </div>
            </div>

            <div className="mb-4">
              <label
                htmlFor="profileNewPassword"
                className="block mb-2 text-[#152a46] text-[13px] font-bold"
              >
                New password
              </label>
              <div className="relative">
                <input
                  id="profileNewPassword"
                  type={showNewPassword ? 'text' : 'password'}
                  minLength={12}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Minimum 12 characters"
                  autoComplete="new-password"
                  required
                  className="w-full h-[50px] border border-[#dce1e7] rounded-lg pl-4 pr-[60px] bg-white text-[#243044] text-[15px] placeholder:text-[#adb5c0] outline-none focus:border-[#a87b10] focus:shadow-[0_0_0_3px_rgba(214,173,50,0.12)]"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword((prev) => !prev)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 border-0 bg-transparent text-[#1d3557] cursor-pointer text-[12px] font-bold px-1.5 py-1 whitespace-nowrap shrink-0"
                >
                  {showNewPassword ? 'Hide' : 'Show'}
                </button>
              </div>
            </div>

            <div className="mb-6">
              <label
                htmlFor="profileConfirmPassword"
                className="block mb-2 text-[#152a46] text-[13px] font-bold"
              >
                Confirm new password
              </label>
              <input
                id="profileConfirmPassword"
                type={showNewPassword ? 'text' : 'password'}
                minLength={12}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                required
                className="w-full h-[50px] border border-[#dce1e7] rounded-lg px-4 bg-white text-[#243044] text-[15px] outline-none focus:border-[#a87b10] focus:shadow-[0_0_0_3px_rgba(214,173,50,0.12)]"
              />
            </div>

            <button
              type="submit"
              disabled={changingPassword}
              className="px-5 py-3 rounded-[7px] border-0 bg-[#d6ad32] hover:bg-[#c59d26] text-[#152a46] text-[14px] font-bold cursor-pointer disabled:opacity-70 transition-colors whitespace-nowrap shrink-0"
            >
              {changingPassword ? 'Updating password...' : 'Update password'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  if (activeSection === 'dashboard') {
    const isTeacherOrAdmin =
      currentUser.role === 'teacher' || currentUser.role === 'admin';
    const rosterCount = academic?.roster?.length ?? 0;
    const rankedCount =
      academic?.roster?.filter((entry) => entry.rank !== null).length ?? 0;

    const cards: {
      section: MemberSection;
      title: string;
      description: string;
      meta: string;
    }[] = isTeacherOrAdmin
      ? [
          {
            section: 'grades',
            title: 'Grades',
            description: 'Record and manage student subject grades.',
            meta: academic ? `${rosterCount} students` : 'Current term',
          },
          {
            section: 'attendance',
            title: 'Attendance',
            description: 'Take daily roll call and review attendance logs.',
            meta: academic ? `${rosterCount} students` : 'Daily log',
          },
          {
            section: 'rank',
            title: 'Class Rank',
            description:
              'View class rankings, averages, and conduct evaluations.',
            meta: academic ? `${rankedCount} ranked` : 'Standings',
          },
          {
            section: 'report-card',
            title: 'Report Card',
            description: 'Review student report cards and adviser remarks.',
            meta: academic ? academic.reportSummary.term : 'Term summary',
          },
          {
            section: 'worksheets',
            title: 'Online Worksheets',
            description: 'Create timed worksheets and review student submissions.',
            meta: academic
              ? `${academic.worksheets.length} worksheets`
              : 'Assignments',
          },
          {
            section: 'timetable',
            title: 'Class Timetable',
            description: 'View weekly Monday–Friday subject schedules set by the school administrator.',
            meta: academic
              ? `${academic.timetable?.length ?? 0} scheduled periods`
              : 'Weekly schedule',
          },
          {
            section: 'messages',
            title: 'Messages',
            description: 'Send and review direct feedback with students and staff.',
            meta:
              academic && (academic.unreadMessagesCount ?? 0) > 0
                ? `${academic.unreadMessagesCount} unread`
                : 'Direct inbox',
          },
        ]
      : [
          {
            section: 'grades',
            title: 'Grades',
            description: 'View current subject grades and assessments.',
            meta: academic ? `${academic.grades.length} subjects` : 'Current term',
          },
          {
            section: 'attendance',
            title: 'Attendance',
            description: 'Review attendance records and absences.',
            meta: academic
              ? `${academic.reportSummary.attendanceRate} rate`
              : 'Daily log',
          },
          {
            section: 'report-card',
            title: 'Report Card',
            description: 'Access term reports and academic progress.',
            meta: academic?.reportSummary.classRank
              ? `Rank ${academic.reportSummary.classRank}`
              : academic
                ? academic.reportSummary.term
                : 'Term summary',
          },
          {
            section: 'worksheets',
            title: 'Online Worksheets',
            description: 'Complete assigned online learning activities.',
            meta: academic
              ? `${academic.worksheets.filter((w) => w.status === 'Pending').length} pending`
              : 'Assignments',
          },
          {
            section: 'timetable',
            title: 'Class Timetable',
            description: 'Check weekly subject schedules, times, and classrooms.',
            meta: academic
              ? `${academic.timetable?.length ?? 0} weekly periods`
              : 'Weekly schedule',
          },
          {
            section: 'messages',
            title: 'Messages',
            description: 'Read teacher feedback and send course questions.',
            meta:
              academic && (academic.unreadMessagesCount ?? 0) > 0
                ? `${academic.unreadMessagesCount} unread`
                : 'Direct inbox',
          },
        ];

    return (
      <div className="space-y-6">
        {errorMessage && (
          <div
            role="alert"
            className="flex items-center gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-800"
          >
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
        )}

        <div className="grid grid-cols-1 min-[851px]:grid-cols-2 gap-4">
          {cards.map((card) => (
            <button
              key={card.section}
              type="button"
              onClick={() => onSelectSection(card.section)}
              className="text-left min-h-[130px] border border-[#e4e7eb] rounded-[10px] p-5 bg-white hover:border-[#d6ad32] transition-colors cursor-pointer flex flex-col justify-between"
            >
              <div>
                <h3 className="m-0 mb-2 text-[#152a46] text-[18px] font-bold">
                  {card.title}
                </h3>
                <p className="m-0 text-[#243044] text-[14px] leading-relaxed">
                  {card.description}
                </p>
              </div>
              <div className="mt-4 text-[12px] text-[#7a8391] tabular-nums">
                {card.meta}
              </div>
            </button>
          ))}
        </div>

        <AnnouncementsWidget
          token={token}
          currentUser={currentUser}
          announcements={academic?.announcements ?? []}
          loading={loading && !academic}
          onRefresh={loadPortalData}
        />
      </div>
    );
  }

  return (
    <div>
      <div className="no-print mb-5 flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={() => {
            setActiveWorksheet(null);
            onSelectSection('dashboard');
          }}
          className="inline-flex items-center gap-2 px-3 py-2 rounded-[7px] bg-white border border-[#dce1e7] text-[#1d3557] text-[13px] font-bold cursor-pointer hover:bg-[#f7f8fa] whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Back to Dashboard</span>
        </button>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="mb-4 flex items-center gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-800"
        >
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      {loading || !academic ? (
        <div className="bg-white border border-[#e4e7eb] rounded-[10px] p-8 text-center text-[#7a8391] text-[14px]">
          Loading portal records...
        </div>
      ) : activeSection === 'timetable' ? (
        <TimetableSection
          token={token}
          currentUser={currentUser}
          timetable={academic.timetable ?? []}
          roster={academic.roster}
          onRefresh={loadPortalData}
        />
      ) : activeSection === 'messages' ? (
        <MessagesSection
          token={token}
          currentUser={currentUser}
          onUnreadUpdated={loadPortalData}
        />
      ) : (currentUser.role === 'teacher' || currentUser.role === 'admin') &&
        (activeSection === 'grades' ||
          activeSection === 'attendance' ||
          activeSection === 'rank' ||
          activeSection === 'report-card' ||
          activeSection === 'worksheets') ? (
        <TeacherWorkspace
          token={token}
          currentUser={currentUser}
          section={activeSection}
          roster={academic.roster ?? []}
          worksheets={academic.worksheets}
          onRefresh={loadPortalData}
        />
      ) : (
        <>
          {activeSection === 'grades' && (
            <div className="overflow-x-auto bg-white border border-[#e4e7eb] rounded-[10px]">
              <table className="w-full border-collapse">
                <thead>
                  <tr>
                    <th className="p-[14px] text-left border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase">
                      Subject
                    </th>
                    <th className="p-[14px] text-left border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase">
                      Teacher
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
                  {academic.grades.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="p-8 text-center text-[#7a8391] text-[14px]"
                      >
                        No subject grades recorded yet by your teachers.
                      </td>
                    </tr>
                  ) : (
                    academic.grades.map((grade) => (
                      <tr key={grade.id} className="hover:bg-[#f7f8fa]/70">
                        <td className="p-[14px] border-b border-[#edf0f3] font-bold text-[#152a46]">
                          {grade.subject}
                        </td>
                        <td className="p-[14px] border-b border-[#edf0f3] text-[#243044]">
                          {grade.teacher}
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
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {activeSection === 'attendance' && (
            <div className="overflow-x-auto bg-white border border-[#e4e7eb] rounded-[10px]">
              <table className="w-full border-collapse">
                <thead>
                  <tr>
                    <th className="p-[14px] text-left border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase">
                      Date
                    </th>
                    <th className="p-[14px] text-left border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase">
                      Session
                    </th>
                    <th className="p-[14px] text-left border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase">
                      Status
                    </th>
                    <th className="p-[14px] text-left border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase">
                      Notes
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {academic.attendance.length === 0 ? (
                    <tr>
                      <td
                        colSpan={4}
                        className="p-8 text-center text-[#7a8391] text-[14px]"
                      >
                        No attendance records have been logged yet.
                      </td>
                    </tr>
                  ) : (
                    academic.attendance.map((entry) => (
                      <tr key={entry.id} className="hover:bg-[#f7f8fa]/70">
                        <td className="p-[14px] border-b border-[#edf0f3] tabular-nums font-medium text-[#152a46]">
                          {entry.date}
                        </td>
                        <td className="p-[14px] border-b border-[#edf0f3] text-[#243044]">
                          {entry.subject}
                        </td>
                        <td className="p-[14px] border-b border-[#edf0f3]">
                          <span className="inline-flex items-center gap-1.5 text-[13px] font-bold">
                            {entry.status === 'Present' && (
                              <>
                                <CheckCircle2 className="w-4 h-4 text-emerald-700" aria-hidden="true" />
                                <span className="text-emerald-800">Present</span>
                              </>
                            )}
                            {entry.status === 'Late' && (
                              <>
                                <Clock className="w-4 h-4 text-amber-700" aria-hidden="true" />
                                <span className="text-amber-800">Late</span>
                              </>
                            )}
                            {entry.status === 'Excused' && (
                              <>
                                <FileCheck2 className="w-4 h-4 text-[#1d3557]" aria-hidden="true" />
                                <span className="text-[#1d3557]">Excused</span>
                              </>
                            )}
                            {entry.status === 'Absent' && (
                              <>
                                <XCircle className="w-4 h-4 text-red-700" aria-hidden="true" />
                                <span className="text-red-800">Absent</span>
                              </>
                            )}
                          </span>
                        </td>
                        <td className="p-[14px] border-b border-[#edf0f3] text-[#7a8391] text-[13px]">
                          {entry.note || '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {activeSection === 'report-card' && (
            <div className="space-y-4">
              <div className="no-print bg-white border border-[#e4e7eb] rounded-[10px] p-4 flex flex-wrap items-center justify-between gap-4">
                <div className="text-[13px] text-[#7a8391]">
                  Print or save a copy of your official Maria Rubatto Catholic School report card.
                </div>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[7px] border-0 bg-[#d6ad32] hover:bg-[#c59d26] text-[#152a46] text-[13px] font-bold cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Printer className="w-4 h-4" aria-hidden="true" />
                  <span>Print report card</span>
                </button>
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
                      Term Average
                    </div>
                    <div className="font-serif-heritage text-[28px] text-[#152a46] font-medium">
                      {academic.reportSummary.gpa}
                    </div>
                  </div>
                </div>

                <div className="pb-5 mb-6 border-b border-[#edf0f3]">
                  <div className="text-[11px] uppercase text-[#7a8391] mb-1">
                    Student
                  </div>
                  <div className="font-serif-heritage text-[#152a46] text-[22px] font-medium">
                    {currentUser.name}
                  </div>
                  <div className="mt-1 text-[13px] text-[#7a8391]">
                    <span>{academic.reportSummary.academicYear}</span>
                    <span className="mx-2" aria-hidden="true">&middot;</span>
                    <span>{academic.reportSummary.term}</span>
                    <span className="mx-2" aria-hidden="true">&middot;</span>
                    <span>
                      {currentUser.role === 'student' &&
                      currentUser.grade &&
                      currentUser.section
                        ? `${currentUser.grade} · Section ${currentUser.section}`
                        : academic.reportSummary.gradeLevel}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 min-[851px]:grid-cols-4 gap-6 pb-6 mb-6 border-b border-[#edf0f3]">
                  <div>
                    <div className="text-[12px] uppercase text-[#7a8391] mb-1">
                      Class Rank
                    </div>
                    <div className="text-[15px] font-bold text-[#a87b10] tabular-nums">
                      {academic.reportSummary.classRank || 'Unranked'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[12px] uppercase text-[#7a8391] mb-1">
                      Homeroom Adviser
                    </div>
                    <div className="text-[15px] font-bold text-[#152a46]">
                      {academic.reportSummary.adviser}
                    </div>
                  </div>
                  <div>
                    <div className="text-[12px] uppercase text-[#7a8391] mb-1">
                      Attendance Rate
                    </div>
                    <div className="text-[15px] font-bold text-[#152a46] tabular-nums">
                      {academic.reportSummary.attendanceRate}
                    </div>
                  </div>
                  <div>
                    <div className="text-[12px] uppercase text-[#7a8391] mb-1">
                      Conduct Evaluation
                    </div>
                    <div className="text-[15px] font-bold text-[#152a46]">
                      {academic.reportSummary.conduct}
                    </div>
                  </div>
                </div>

                <div className="mb-6">
                  <div className="text-[12px] uppercase text-[#7a8391] mb-2">
                    Adviser Remarks
                  </div>
                  <p className="m-0 text-[14px] text-[#243044] leading-relaxed">
                    {academic.reportSummary.adviserNote}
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
                      {academic.grades.length === 0 ? (
                        <tr className="border-t border-[#edf0f3]">
                          <td
                            colSpan={6}
                            className="p-6 text-center text-[#7a8391] text-[13px]"
                          >
                            No subject grades recorded yet.
                          </td>
                        </tr>
                      ) : (
                        academic.grades.map((g) => (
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
                      <div className="font-bold text-[#152a46]">
                        {academic.reportSummary.adviser}
                      </div>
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

          {activeSection === 'worksheets' && !activeWorksheet && (
            academic.worksheets.length === 0 ? (
              <div className="bg-white border border-[#e4e7eb] rounded-[10px] p-8 text-center text-[#7a8391] text-[14px]">
                No online worksheets have been assigned to your class yet.
              </div>
            ) : (
              <div className="grid grid-cols-1 min-[851px]:grid-cols-2 gap-4">
                {academic.worksheets.map((ws) => (
                  <article
                    key={ws.id}
                    className="border border-[#e4e7eb] rounded-[10px] p-5 bg-white flex flex-col justify-between gap-4"
                  >
                    <div>
                      <div className="text-[12px] text-[#7a8391] mb-1.5 tabular-nums">
                        <span>{ws.subject}</span>
                        <span className="mx-1.5" aria-hidden="true">&middot;</span>
                        <span>Due {ws.dueDate}</span>
                        <span className="mx-1.5" aria-hidden="true">&middot;</span>
                        <span>{ws.totalQuestions} questions</span>
                        <span className="mx-1.5" aria-hidden="true">&middot;</span>
                        <span>{ws.timeLimitMinutes ?? 30} min limit</span>
                      </div>
                      <h3 className="m-0 mb-2 text-[#152a46] text-[17px] font-bold">
                        {ws.title}
                      </h3>
                      <div className="inline-flex items-center gap-1.5 text-[13px] font-bold">
                        {ws.status === 'Completed' ? (
                          <>
                            <CheckCircle2 className="w-4 h-4 text-emerald-700" aria-hidden="true" />
                            <span className="text-emerald-800 tabular-nums">
                              Completed ({ws.score ?? 0}/{ws.totalQuestions})
                            </span>
                          </>
                        ) : (
                          <>
                            <Clock className="w-4 h-4 text-[#a87b10]" aria-hidden="true" />
                            <span className="text-[#a87b10]">Pending submission</span>
                          </>
                        )}
                      </div>
                    </div>
                    <div>
                      <button
                        type="button"
                        onClick={() => openWorksheet(ws)}
                        className="px-4 py-2.5 rounded-[7px] border-0 bg-[#d6ad32] hover:bg-[#c59d26] text-[#152a46] text-[13px] font-bold cursor-pointer whitespace-nowrap shrink-0"
                      >
                        {ws.status === 'Completed' ? 'Review worksheet' : 'Open worksheet'}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )
          )}

          {activeSection === 'worksheets' && activeWorksheet && (
            <form
              onSubmit={handleSubmitWorksheet}
              className="bg-white border border-[#e4e7eb] rounded-[10px] p-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-4 pb-4 mb-6 border-b border-[#edf0f3]">
                <div>
                  <div className="text-[12px] text-[#7a8391] mb-1 tabular-nums">
                    {activeWorksheet.subject} &middot; Due {activeWorksheet.dueDate} &middot;{' '}
                    {activeWorksheet.timeLimitMinutes ?? 30} min limit
                  </div>
                  <h2 className="m-0 font-serif-heritage text-[#152a46] text-[24px] font-medium">
                    {activeWorksheet.title}
                  </h2>
                </div>
                <div className="flex items-center gap-3">
                  {activeWorksheet.status === 'Pending' && remainingSeconds !== null && (
                    <div
                      aria-live="polite"
                      className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-[7px] border text-[13px] font-bold tabular-nums whitespace-nowrap shrink-0 ${
                        remainingSeconds <= 300
                          ? 'border-amber-300 bg-amber-50 text-amber-900'
                          : 'border-[#dce1e7] bg-[#f7f5ef] text-[#152a46]'
                      }`}
                    >
                      <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>
                        {String(Math.floor(remainingSeconds / 60)).padStart(2, '0')}:
                        {String(remainingSeconds % 60).padStart(2, '0')}
                        {remainingSeconds <= 300 ? ' · Low time' : ' remaining'}
                      </span>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveWorksheet(null)}
                    className="px-3 py-2 rounded-[7px] bg-white border border-[#dce1e7] text-[#1d3557] text-[13px] font-bold cursor-pointer whitespace-nowrap shrink-0"
                  >
                    All worksheets
                  </button>
                </div>
              </div>

              {activeWorksheet.status === 'Completed' && (
                <div className="mb-6 flex items-center gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-[14px] text-emerald-900">
                  <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="tabular-nums">
                    Score recorded: <strong>{activeWorksheet.score ?? 0}</strong> out of{' '}
                    <strong>{activeWorksheet.totalQuestions}</strong>
                    {activeWorksheet.timedOut
                      ? ` (auto-submitted when the ${activeWorksheet.timeLimitMinutes ?? 30}-minute limit ended)`
                      : ''}
                  </span>
                </div>
              )}

              <div className="space-y-6">
                {activeWorksheet.questions.map((question, idx) => (
                  <fieldset
                    key={question.id}
                    className="border border-[#edf0f3] rounded-lg p-4 m-0"
                  >
                    <legend className="px-1 text-[14px] font-bold text-[#152a46]">
                      {idx + 1}. {question.prompt}
                    </legend>
                    <div className="mt-3 space-y-2">
                      {question.options.map((option, optIdx) => {
                        const isCompleted = activeWorksheet.status === 'Completed';
                        const isCorrectOption =
                          isCompleted && question.correctIndex === optIdx;
                        return (
                          <label
                            key={`${question.id}-${optIdx}`}
                            className={`flex items-center gap-2.5 text-[14px] py-1 ${
                              isCompleted ? 'cursor-default' : 'cursor-pointer'
                            } ${
                              isCorrectOption
                                ? 'font-bold text-emerald-800'
                                : 'text-[#243044]'
                            }`}
                          >
                            <input
                              type="radio"
                              name={question.id}
                              value={optIdx}
                              checked={answers[question.id] === optIdx}
                              disabled={isCompleted}
                              onChange={() =>
                                setAnswers((prev) => ({ ...prev, [question.id]: optIdx }))
                              }
                              required={!isCompleted}
                              className="w-4 h-4 accent-[#1d3557]"
                            />
                            <span>
                              {option}
                              {isCorrectOption ? ' (Correct answer)' : ''}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>
                ))}
              </div>

              {activeWorksheet.status === 'Pending' && (
                <div className="mt-6 flex justify-end gap-3">
                  <button
                    type="submit"
                    disabled={submittingWorksheet}
                    className="px-5 py-3 rounded-[7px] border-0 bg-[#d6ad32] hover:bg-[#c59d26] text-[#152a46] text-[14px] font-bold cursor-pointer disabled:opacity-70 whitespace-nowrap shrink-0"
                  >
                    {submittingWorksheet ? 'Submitting...' : 'Submit answers'}
                  </button>
                </div>
              )}
            </form>
          )}
        </>
      )}
    </div>
  );
}
