import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  Clock,
  Plus,
  Trash2,
} from 'lucide-react';
import type {
  PortalUser,
  StudentRosterEntry,
  TeachingAssignment,
  TimetableSlot,
  WeekdayName,
} from '../types/portal';
import { parseJsonSafe } from '../utils/api';

interface TimetableSectionProps {
  token: string;
  currentUser: PortalUser;
  timetable: TimetableSlot[];
  roster?: StudentRosterEntry[];
  teachers?: PortalUser[];
  knownClasses?: TeachingAssignment[];
  onRefresh: () => Promise<void>;
}

const WEEKDAYS: WeekdayName[] = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
];

export function TimetableSection({
  token,
  currentUser,
  timetable,
  roster = [],
  teachers = [],
  knownClasses = [],
  onRefresh,
}: TimetableSectionProps) {
  const canEdit = currentUser.role === 'admin';

  const classOptions = useMemo(() => {
    const map = new Map<string, { grade: string; section: string; label: string }>();
    for (const c of knownClasses) {
      const grade = c.grade.trim();
      const section = c.section.trim();
      if (!grade || !section) continue;
      const key = `${grade.toLowerCase()}::${section.toLowerCase()}`;
      if (!map.has(key)) {
        map.set(key, { grade, section, label: `${grade} · Section ${section}` });
      }
    }
    if (currentUser.teachingAssignments) {
      for (const a of currentUser.teachingAssignments) {
        const grade = a.grade.trim();
        const section = a.section.trim();
        if (!grade || !section) continue;
        const key = `${grade.toLowerCase()}::${section.toLowerCase()}`;
        if (!map.has(key)) {
          map.set(key, { grade, section, label: `${grade} · Section ${section}` });
        }
      }
    }
    for (const entry of roster) {
      const grade = (entry.student.grade || '').trim();
      const section = (entry.student.section || '').trim();
      if (!grade || !section) continue;
      const key = `${grade.toLowerCase()}::${section.toLowerCase()}`;
      if (!map.has(key)) {
        map.set(key, { grade, section, label: `${grade} · Section ${section}` });
      }
    }
    for (const slot of timetable) {
      const grade = slot.grade.trim();
      const section = slot.section.trim();
      if (!grade || !section) continue;
      const key = `${grade.toLowerCase()}::${section.toLowerCase()}`;
      if (!map.has(key)) {
        map.set(key, { grade, section, label: `${grade} · Section ${section}` });
      }
    }
    return Array.from(map.entries()).map(([key, val]) => ({ key, ...val }));
  }, [currentUser.teachingAssignments, knownClasses, roster, timetable]);

  const gradeSuggestions = useMemo(
    () => Array.from(new Set(classOptions.map((c) => c.grade))).sort((a, b) => a.localeCompare(b)),
    [classOptions]
  );

  const sectionSuggestions = useMemo(
    () => Array.from(new Set(classOptions.map((c) => c.section))).sort((a, b) => a.localeCompare(b)),
    [classOptions]
  );

  const [selectedClassKey, setSelectedClassKey] = useState<string>('all');
  const [selectedDayFilter, setSelectedDayFilter] = useState<'all' | WeekdayName>('all');
  const [showAddForm, setShowAddForm] = useState(false);

  const [dayOfWeek, setDayOfWeek] = useState<WeekdayName>('Monday');
  const [startTime, setStartTime] = useState('08:00');
  const [endTime, setEndTime] = useState('09:00');
  const [subject, setSubject] = useState('');
  const [teacherName, setTeacherName] = useState(() => teachers[0]?.name || '');
  const [room, setRoom] = useState('');
  const [gradeInput, setGradeInput] = useState(() => classOptions[0]?.grade || 'Grade 10');
  const [sectionInput, setSectionInput] = useState(() => classOptions[0]?.section || 'A');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const visibleSlots = useMemo(() => {
    return timetable.filter((slot) => {
      if (selectedClassKey !== 'all') {
        const key = `${slot.grade.trim().toLowerCase()}::${slot.section
          .trim()
          .toLowerCase()}`;
        if (key !== selectedClassKey) return false;
      }
      if (selectedDayFilter !== 'all' && slot.dayOfWeek !== selectedDayFilter) {
        return false;
      }
      return true;
    });
  }, [selectedClassKey, selectedDayFilter, timetable]);

  const daysToRender = useMemo(() => {
    return selectedDayFilter === 'all' ? WEEKDAYS : [selectedDayFilter];
  }, [selectedDayFilter]);

  async function handleAddSlot(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const response = await fetch('/api/timetable', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          dayOfWeek,
          startTime,
          endTime,
          subject: subject.trim(),
          teacherName: teacherName.trim() || undefined,
          room: room.trim(),
          grade: gradeInput.trim(),
          section: sectionInput.trim(),
        }),
      });
      const data = await parseJsonSafe<{ error?: string }>(response);
      if (!response.ok) {
        throw new Error(data.error || 'Unable to add timetable slot.');
      }
      setSubject('');
      setRoom('');
      setShowAddForm(false);
      setStatusMessage('Class period added to weekly timetable.');
      await onRefresh();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to add timetable slot.'
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteSlot(id: string) {
    setDeletingId(id);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const response = await fetch(`/api/timetable/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await parseJsonSafe<{ error?: string }>(response);
      if (!response.ok) {
        throw new Error(data.error || 'Unable to remove timetable slot.');
      }
      setStatusMessage('Class period removed from timetable.');
      await onRefresh();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to remove timetable slot.'
      );
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="space-y-5">
      {statusMessage && (
        <div className="flex items-center gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-[13px] text-emerald-900">
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{statusMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="flex items-center gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-800"
        >
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      <div className="bg-white border border-[#e4e7eb] rounded-[10px] p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          {classOptions.length > 1 && (
            <select
              aria-label="Filter timetable by class"
              value={selectedClassKey}
              onChange={(e) => setSelectedClassKey(e.target.value)}
              className="h-[40px] border border-[#dce1e7] rounded-lg px-3 bg-white text-[13px] text-[#243044]"
            >
              <option value="all">
                {canEdit ? 'All classes' : 'All assigned classes'}
              </option>
              {classOptions.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.label}
                </option>
              ))}
            </select>
          )}

          <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#f7f8fa] border border-[#e4e7eb] rounded-lg">
            <button
              type="button"
              onClick={() => setSelectedDayFilter('all')}
              className={`px-3 py-1.5 text-[12px] font-bold rounded-md border-0 cursor-pointer whitespace-nowrap shrink-0 ${
                selectedDayFilter === 'all'
                  ? 'bg-[#152a46] text-white'
                  : 'bg-transparent text-[#7a8391] hover:text-[#152a46]'
              }`}
            >
              Full week
            </button>
            {WEEKDAYS.map((day) => (
              <button
                key={day}
                type="button"
                onClick={() => setSelectedDayFilter(day)}
                className={`px-3 py-1.5 text-[12px] font-bold rounded-md border-0 cursor-pointer whitespace-nowrap shrink-0 ${
                  selectedDayFilter === day
                    ? 'bg-[#152a46] text-white'
                    : 'bg-transparent text-[#7a8391] hover:text-[#152a46]'
                }`}
              >
                {day.slice(0, 3)}
              </button>
            ))}
          </div>
        </div>

        {canEdit && (
          <button
            type="button"
            onClick={() => {
              setShowAddForm((prev) => !prev);
              setErrorMessage(null);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[7px] border-0 bg-[#d6ad32] hover:bg-[#c59d26] text-[#152a46] text-[13px] font-bold cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>{showAddForm ? 'Close form' : 'Add class period'}</span>
          </button>
        )}
      </div>

      {canEdit && showAddForm && (
        <form
          onSubmit={handleAddSlot}
          className="bg-white border border-[#e4e7eb] rounded-[10px] p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#edf0f3]">
            <h2 className="m-0 font-serif-heritage text-[#152a46] text-[20px] font-medium">
              Set Weekly Timetable Period
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 min-[851px]:grid-cols-4 gap-4">
            <div>
              <label
                htmlFor="ttDaySelect"
                className="block mb-1.5 text-[12px] font-bold text-[#152a46]"
              >
                Day of week
              </label>
              <select
                id="ttDaySelect"
                value={dayOfWeek}
                onChange={(e) => setDayOfWeek(e.target.value as WeekdayName)}
                className="w-full h-[44px] border border-[#dce1e7] rounded-lg px-3 bg-white text-[14px]"
              >
                {WEEKDAYS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="ttStartTimeInput"
                className="block mb-1.5 text-[12px] font-bold text-[#152a46]"
              >
                Start time
              </label>
              <input
                id="ttStartTimeInput"
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                required
                className="w-full h-[44px] border border-[#dce1e7] rounded-lg px-3 text-[14px] tabular-nums"
              />
            </div>

            <div>
              <label
                htmlFor="ttEndTimeInput"
                className="block mb-1.5 text-[12px] font-bold text-[#152a46]"
              >
                End time
              </label>
              <input
                id="ttEndTimeInput"
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                required
                className="w-full h-[44px] border border-[#dce1e7] rounded-lg px-3 text-[14px] tabular-nums"
              />
            </div>

            <div>
              <label
                htmlFor="ttRoomInput"
                className="block mb-1.5 text-[12px] font-bold text-[#152a46]"
              >
                Room / Location
              </label>
              <input
                id="ttRoomInput"
                type="text"
                value={room}
                onChange={(e) => setRoom(e.target.value)}
                placeholder="e.g. Room 204"
                maxLength={40}
                required
                className="w-full h-[44px] border border-[#dce1e7] rounded-lg px-3.5 text-[14px]"
              />
            </div>

            <div>
              <label
                htmlFor="ttSubjectInput"
                className="block mb-1.5 text-[12px] font-bold text-[#152a46]"
              >
                Subject
              </label>
              <input
                id="ttSubjectInput"
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="e.g. Mathematics"
                maxLength={80}
                required
                className="w-full h-[44px] border border-[#dce1e7] rounded-lg px-3.5 text-[14px]"
              />
            </div>

            <div>
              <label
                htmlFor="ttTeacherInput"
                className="block mb-1.5 text-[12px] font-bold text-[#152a46]"
              >
                Assigned teacher
              </label>
              <input
                id="ttTeacherInput"
                type="text"
                list="ttTeacherSuggestions"
                value={teacherName}
                onChange={(e) => setTeacherName(e.target.value)}
                placeholder="e.g. Sr. Martha Alem"
                maxLength={80}
                required
                className="w-full h-[44px] border border-[#dce1e7] rounded-lg px-3.5 text-[14px]"
              />
              <datalist id="ttTeacherSuggestions">
                {teachers.map((t) => (
                  <option key={t.id} value={t.name} />
                ))}
              </datalist>
            </div>

            <div>
              <label
                htmlFor="ttGradeInput"
                className="block mb-1.5 text-[12px] font-bold text-[#152a46]"
              >
                Grade
              </label>
              <input
                id="ttGradeInput"
                type="text"
                list="ttGradeSuggestions"
                value={gradeInput}
                onChange={(e) => setGradeInput(e.target.value)}
                placeholder="e.g. Grade 10"
                maxLength={40}
                required
                className="w-full h-[44px] border border-[#dce1e7] rounded-lg px-3.5 text-[14px]"
              />
              <datalist id="ttGradeSuggestions">
                {gradeSuggestions.map((g) => (
                  <option key={g} value={g} />
                ))}
              </datalist>
            </div>

            <div>
              <label
                htmlFor="ttSectionInput"
                className="block mb-1.5 text-[12px] font-bold text-[#152a46]"
              >
                Section
              </label>
              <input
                id="ttSectionInput"
                type="text"
                list="ttSectionSuggestions"
                value={sectionInput}
                onChange={(e) => setSectionInput(e.target.value)}
                placeholder="e.g. St. Joseph"
                maxLength={40}
                required
                className="w-full h-[44px] border border-[#dce1e7] rounded-lg px-3.5 text-[14px]"
              />
              <datalist id="ttSectionSuggestions">
                {sectionSuggestions.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-4 py-2 rounded-[7px] bg-white border border-[#dce1e7] text-[#1d3557] text-[13px] font-bold cursor-pointer whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-[7px] border-0 bg-[#d6ad32] hover:bg-[#c59d26] text-[#152a46] text-[13px] font-bold cursor-pointer disabled:opacity-70 whitespace-nowrap shrink-0"
            >
              {saving ? 'Saving...' : 'Save period'}
            </button>
          </div>
        </form>
      )}

      {visibleSlots.length === 0 ? (
        <div className="bg-white border border-[#e4e7eb] rounded-[10px] p-8 text-center">
          <CalendarDays
            className="w-8 h-8 text-[#7a8391] mx-auto mb-2.5"
            aria-hidden="true"
          />
          <h3 className="m-0 mb-1.5 font-serif-heritage text-[#152a46] text-[20px] font-medium">
            No scheduled classes yet
          </h3>
          <p className="m-0 text-[13px] text-[#7a8391]">
            {canEdit
              ? 'Use Add class period to set weekly subject schedules for each grade and section.'
              : 'Your weekly subject timetable will appear here once set by the school administrator.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {daysToRender.map((day) => {
            const daySlots = visibleSlots.filter((s) => s.dayOfWeek === day);
            if (daySlots.length === 0) return null;

            return (
              <section
                key={day}
                className="bg-white border border-[#e4e7eb] rounded-[10px] overflow-hidden"
              >
                <div className="px-5 py-3.5 bg-[#f7f8fa] border-b border-[#edf0f3] flex items-center justify-between gap-3">
                  <h3 className="m-0 font-serif-heritage text-[#152a46] text-[19px] font-medium">
                    {day}
                  </h3>
                  <span className="text-[12px] text-[#7a8391] tabular-nums">
                    {daySlots.length} {daySlots.length === 1 ? 'period' : 'periods'}
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full border-collapse">
                    <thead>
                      <tr>
                        <th className="px-5 py-3 text-left border-b border-[#edf0f3] text-[#7a8391] text-[11px] uppercase">
                          Time
                        </th>
                        <th className="px-5 py-3 text-left border-b border-[#edf0f3] text-[#7a8391] text-[11px] uppercase">
                          Subject
                        </th>
                        <th className="px-5 py-3 text-left border-b border-[#edf0f3] text-[#7a8391] text-[11px] uppercase">
                          Teacher
                        </th>
                        <th className="px-5 py-3 text-left border-b border-[#edf0f3] text-[#7a8391] text-[11px] uppercase">
                          Room
                        </th>
                        <th className="px-5 py-3 text-left border-b border-[#edf0f3] text-[#7a8391] text-[11px] uppercase">
                          Class
                        </th>
                        {canEdit && (
                          <th className="px-5 py-3 text-right border-b border-[#edf0f3] text-[#7a8391] text-[11px] uppercase">
                            Actions
                          </th>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {daySlots.map((slot) => (
                        <tr key={slot.id} className="hover:bg-[#f7f8fa]/70">
                          <td className="px-5 py-3.5 border-b border-[#edf0f3] text-[13px] font-bold text-[#152a46] tabular-nums whitespace-nowrap">
                            <span className="inline-flex items-center gap-1.5">
                              <Clock
                                className="w-3.5 h-3.5 text-[#a87b10]"
                                aria-hidden="true"
                              />
                              <span>
                                {slot.startTime} &ndash; {slot.endTime}
                              </span>
                            </span>
                          </td>
                          <td className="px-5 py-3.5 border-b border-[#edf0f3] font-bold text-[#152a46]">
                            {slot.subject}
                          </td>
                          <td className="px-5 py-3.5 border-b border-[#edf0f3] text-[13px] text-[#243044]">
                            {slot.teacherName}
                          </td>
                          <td className="px-5 py-3.5 border-b border-[#edf0f3] text-[13px] text-[#7a8391]">
                            {slot.room}
                          </td>
                          <td className="px-5 py-3.5 border-b border-[#edf0f3] text-[13px] text-[#7a8391] whitespace-nowrap">
                            {slot.grade} &middot; {slot.section}
                          </td>
                          {canEdit && (
                            <td className="px-5 py-3.5 border-b border-[#edf0f3] text-right">
                              <button
                                type="button"
                                onClick={() => handleDeleteSlot(slot.id)}
                                disabled={deletingId === slot.id}
                                aria-label={`Remove ${slot.subject} on ${slot.dayOfWeek}`}
                                className="p-2 rounded-[7px] bg-white border border-[#dce1e7] text-[#7a8391] hover:text-red-700 hover:border-red-300 cursor-pointer disabled:opacity-60 shrink-0"
                              >
                                <Trash2 className="w-4 h-4" aria-hidden="true" />
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
