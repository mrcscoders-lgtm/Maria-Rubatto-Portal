import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import { AlertCircle, CheckCircle2, Download, Plus, Trash2, Upload } from 'lucide-react';
import type { PortalUser, TeachingAssignment, TimetableSlot, UserRole } from '../types/portal';
import { TimetableSection } from './TimetableSection';
import { parseJsonSafe } from '../utils/api';

interface AdminDashboardProps {
  token: string;
  currentUser: PortalUser;
  adminView?: 'accounts' | 'timetable';
}

const EMPTY_ASSIGNMENT: TeachingAssignment = { grade: '', section: '' };

function formatUserClassSummary(user: PortalUser): string {
  if (user.role === 'student') {
    if (user.grade && user.section) {
      return `${user.grade} · Section ${user.section}`;
    }
    return user.grade || user.section || '—';
  }
  if (user.role === 'teacher') {
    if (user.teachingAssignments && user.teachingAssignments.length > 0) {
      return user.teachingAssignments
        .map((item) => `${item.grade} (${item.section})`)
        .join(', ');
    }
    return '—';
  }
  return '—';
}

export function AdminDashboard({
  token,
  currentUser,
  adminView = 'accounts',
}: AdminDashboardProps) {
  const [users, setUsers] = useState<PortalUser[]>([]);
  const [timetable, setTimetable] = useState<TimetableSlot[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');

  // Add / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<UserRole>('student');
  const [grade, setGrade] = useState('');
  const [section, setSection] = useState('');
  const [teachingAssignments, setTeachingAssignments] = useState<TeachingAssignment[]>([
    { ...EMPTY_ASSIGNMENT },
  ]);
  const [newPassword, setNewPassword] = useState('');
  const [modalError, setModalError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Delete confirmation modal state
  const [userToDelete, setUserToDelete] = useState<PortalUser | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Bulk CSV student import modal state
  const [csvModalOpen, setCsvModalOpen] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [importingCsv, setImportingCsv] = useState(false);
  const [csvError, setCsvError] = useState<string | null>(null);
  const [csvResult, setCsvResult] = useState<{
    createdCount: number;
    skippedCount: number;
    errors: string[];
  } | null>(null);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const response = await fetch('/api/users', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await parseJsonSafe(response);
      if (!response.ok) {
        throw new Error(data.error || 'Failed to load accounts.');
      }
      setUsers(data.users);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to load accounts.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  const loadTimetable = useCallback(async () => {
    try {
      const response = await fetch('/api/timetable', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await parseJsonSafe<{ timetable?: TimetableSlot[]; error?: string }>(
        response
      );
      if (response.ok && Array.isArray(data.timetable)) {
        setTimetable(data.timetable);
      }
    } catch {
      // Keep existing timetable on transient error
    }
  }, [token]);

  useEffect(() => {
    loadUsers();
    loadTimetable();
  }, [loadTimetable, loadUsers]);

  function openAddModal() {
    setEditingUserId(null);
    setFullName('');
    setUsername('');
    setEmail('');
    setRole('student');
    setGrade('');
    setSection('');
    setTeachingAssignments([{ ...EMPTY_ASSIGNMENT }]);
    setNewPassword('');
    setModalError(null);
    setModalOpen(true);
  }

  function openEditModal(user: PortalUser) {
    setEditingUserId(user.id);
    setFullName(user.name);
    setUsername(user.username);
    setEmail(user.email || '');
    setRole(user.role);
    setGrade(user.grade || '');
    setSection(user.section || '');
    setTeachingAssignments(
      user.teachingAssignments && user.teachingAssignments.length > 0
        ? user.teachingAssignments.map((item) => ({ ...item }))
        : [{ ...EMPTY_ASSIGNMENT }]
    );
    setNewPassword('');
    setModalError(null);
    setModalOpen(true);
  }

  function openRemakeAdminModal() {
    const storedSelf =
      currentUser.id !== 'env-admin'
        ? users.find((u) => u.id === currentUser.id)
        : undefined;
    if (storedSelf) {
      openEditModal(storedSelf);
      return;
    }
    setEditingUserId(null);
    setFullName('School Administrator');
    setUsername('');
    setEmail('mrcscoders@gmail.com');
    setRole('admin');
    setGrade('');
    setSection('');
    setTeachingAssignments([{ ...EMPTY_ASSIGNMENT }]);
    setNewPassword('');
    setModalError(null);
    setModalOpen(true);
  }

  function updateAssignment(
    index: number,
    field: 'grade' | 'section',
    value: string
  ) {
    setTeachingAssignments((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, [field]: value } : item))
    );
  }

  function addAssignmentRow() {
    if (teachingAssignments.length >= 20) return;
    setTeachingAssignments((prev) => [...prev, { ...EMPTY_ASSIGNMENT }]);
  }

  function removeAssignmentRow(index: number) {
    if (teachingAssignments.length <= 1) return;
    setTeachingAssignments((prev) => prev.filter((_, idx) => idx !== index));
  }

  async function handleSaveUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setModalError(null);

    if (!editingUserId && newPassword.length < 12) {
      setModalError('A password of at least 12 characters is required for a new account.');
      return;
    }
    if (editingUserId && newPassword.length > 0 && newPassword.length < 12) {
      setModalError('New password must be at least 12 characters.');
      return;
    }

    if (role === 'student' && (!grade.trim() || !section.trim())) {
      setModalError('Please enter both the student grade and section.');
      return;
    }

    const cleanedAssignments = teachingAssignments.map((item) => ({
      grade: item.grade.trim(),
      section: item.section.trim(),
    }));
    if (
      role === 'teacher' &&
      (cleanedAssignments.length === 0 ||
        cleanedAssignments.some((item) => !item.grade || !item.section))
    ) {
      setModalError(
        'Please complete both grade and section for every class this teacher teaches.'
      );
      return;
    }

    setSaving(true);
    try {
      const url = editingUserId ? `/api/users/${editingUserId}` : '/api/users';
      const method = editingUserId ? 'PUT' : 'POST';
      const response = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: fullName.trim(),
          username: username.trim(),
          email: email.trim(),
          role,
          grade: role === 'student' ? grade.trim() : undefined,
          section: role === 'student' ? section.trim() : undefined,
          teachingAssignments: role === 'teacher' ? cleanedAssignments : undefined,
          password: newPassword,
        }),
      });
      const data = await parseJsonSafe(response);
      if (!response.ok) {
        throw new Error(data.error || 'Failed to save account.');
      }
      setModalOpen(false);
      await loadUsers();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Failed to save account.');
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDelete() {
    if (!userToDelete) return;
    setDeleting(true);
    setErrorMessage(null);
    try {
      const response = await fetch(`/api/users/${userToDelete.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await parseJsonSafe(response);
      if (!response.ok) {
        throw new Error(data.error || 'Failed to delete account.');
      }
      setUserToDelete(null);
      await loadUsers();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to delete account.');
      setUserToDelete(null);
    } finally {
      setDeleting(false);
    }
  }

  const teachers = useMemo(
    () => users.filter((u) => u.role === 'teacher'),
    [users]
  );

  const knownClasses = useMemo(() => {
    const classes: TeachingAssignment[] = [];
    for (const u of users) {
      if (u.role === 'student' && u.grade && u.section) {
        classes.push({ grade: u.grade, section: u.section });
      }
      if (u.role === 'teacher' && u.teachingAssignments) {
        for (const a of u.teachingAssignments) {
          if (a.grade && a.section) {
            classes.push({ grade: a.grade, section: a.section });
          }
        }
      }
    }
    return classes;
  }, [users]);

  const filteredUsers =
    roleFilter === 'all' ? users : users.filter((user) => user.role === roleFilter);

  if (adminView === 'timetable') {
    return (
      <TimetableSection
        token={token}
        currentUser={currentUser}
        timetable={timetable}
        teachers={teachers}
        knownClasses={knownClasses}
        onRefresh={loadTimetable}
      />
    );
  }

  return (
    <div>
      {errorMessage && (
        <div
          role="alert"
          className="mb-4 flex items-center gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-800"
        >
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
        <div className="inline-flex items-center gap-1 p-1 bg-white border border-[#e4e7eb] rounded-lg">
          {(
            [
              { id: 'all', label: 'All accounts' },
              { id: 'student', label: 'Students' },
              { id: 'teacher', label: 'Teachers' },
              { id: 'admin', label: 'Administrators' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setRoleFilter(tab.id)}
              className={`px-3 py-1.5 text-[13px] font-bold rounded-md border-0 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                roleFilter === tab.id
                  ? 'bg-[#152a46] text-white'
                  : 'bg-transparent text-[#7a8391] hover:text-[#152a46]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              setCsvModalOpen(true);
              setCsvError(null);
              setCsvResult(null);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-3 rounded-[7px] bg-white border border-[#dce1e7] text-[#1d3557] text-[14px] font-bold cursor-pointer hover:border-[#d6ad32] transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Import CSV</span>
          </button>
          <button
            type="button"
            onClick={openRemakeAdminModal}
            className="px-3.5 py-3 rounded-[7px] bg-white border border-[#dce1e7] text-[#1d3557] text-[14px] font-bold cursor-pointer hover:border-[#d6ad32] transition-colors whitespace-nowrap shrink-0"
          >
            Remake admin
          </button>
          <button
            type="button"
            id="addUserButton"
            onClick={openAddModal}
            className="px-4 py-3 rounded-[7px] border-0 bg-[#d6ad32] hover:bg-[#c59d26] text-[#152a46] text-[14px] font-bold cursor-pointer transition-colors whitespace-nowrap shrink-0"
          >
            Add account
          </button>
        </div>
      </div>

      <div className="overflow-x-auto bg-white border border-[#e4e7eb] rounded-[10px]">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th className="p-[14px] text-left border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase tracking-wider">
                Name
              </th>
              <th className="p-[14px] text-left border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase tracking-wider">
                Username
              </th>
              <th className="p-[14px] text-left border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase tracking-wider">
                Email
              </th>
              <th className="p-[14px] text-left border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase tracking-wider">
                Role
              </th>
              <th className="p-[14px] text-left border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase tracking-wider">
                Grade &amp; Section
              </th>
              <th className="p-[14px] text-left border-b border-[#edf0f3] text-[#7a8391] text-[12px] uppercase tracking-wider">
                Actions
              </th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} className="p-6 text-center text-[#7a8391] text-[14px]">
                  Loading accounts...
                </td>
              </tr>
            ) : filteredUsers.length === 0 ? (
              <tr>
                <td colSpan={6} className="p-8 text-center text-[#7a8391] text-[14px]">
                  No accounts match this filter yet.
                </td>
              </tr>
            ) : (
              filteredUsers.map((user) => {
                const isSelf = user.id === currentUser.id;
                const isEnvAdmin = user.id === 'env-admin';
                return (
                  <tr key={user.id} className="hover:bg-[#f7f8fa]/70 transition-colors">
                    <td className="p-[14px] border-b border-[#edf0f3] text-[#243044] font-medium">
                      {user.name}
                    </td>
                    <td className="p-[14px] border-b border-[#edf0f3] text-[#243044] tabular-nums">
                      {user.username}
                    </td>
                    <td className="p-[14px] border-b border-[#edf0f3] text-[#7a8391] text-[14px]">
                      {user.email || '—'}
                    </td>
                    <td className="p-[14px] border-b border-[#edf0f3] text-[#243044] capitalize">
                      {user.role}
                    </td>
                    <td className="p-[14px] border-b border-[#edf0f3] text-[#243044] text-[13px] tabular-nums">
                      {formatUserClassSummary(user)}
                    </td>
                    <td className="p-[14px] border-b border-[#edf0f3]">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isEnvAdmin}
                          onClick={() => openEditModal(user)}
                          className="px-3 py-[9px] rounded-[7px] bg-white border border-[#dce1e7] text-[#1d3557] text-[13px] font-bold cursor-pointer hover:bg-[#f7f8fa] disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={isSelf || isEnvAdmin}
                          onClick={() => setUserToDelete(user)}
                          className="px-3 py-[9px] rounded-[7px] bg-white border border-[#dce1e7] text-[#1d3557] text-[13px] font-bold cursor-pointer hover:border-red-300 hover:text-red-700 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Add / Edit Account Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-20 grid place-items-center p-5 bg-[#152a46]/55"
          role="dialog"
          aria-modal="true"
          aria-labelledby="userModalTitle"
        >
          <form
            className="w-[min(520px,100%)] max-h-[90vh] overflow-y-auto rounded-[12px] p-6 bg-white shadow-xl"
            onSubmit={handleSaveUser}
          >
            <h2
              id="userModalTitle"
              className="mt-0 mb-5 font-serif-heritage text-[#152a46] text-[24px] font-medium"
            >
              {editingUserId ? 'Edit account' : 'Add account'}
            </h2>

            {modalError && (
              <div
                role="alert"
                className="mb-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-[13px] text-red-800"
              >
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                <span>{modalError}</span>
              </div>
            )}

            <div className="mb-4">
              <label
                htmlFor="fullName"
                className="block mb-2 text-[#152a46] text-[13px] font-bold"
              >
                Full name
              </label>
              <input
                id="fullName"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
                autoFocus
                className="w-full h-[50px] border border-[#dce1e7] rounded-lg px-4 bg-white text-[#243044] text-[15px] outline-none focus:border-[#a87b10] focus:shadow-[0_0_0_3px_rgba(214,173,50,0.12)]"
              />
            </div>

            <div className="mb-4">
              <label
                htmlFor="username"
                className="block mb-2 text-[#152a46] text-[13px] font-bold"
              >
                Username
              </label>
              <input
                id="username"
                type="text"
                pattern="[A-Za-z0-9._-]{3,32}"
                title="Use 3-32 letters, numbers, dots, underscores or hyphens."
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                className="w-full h-[50px] border border-[#dce1e7] rounded-lg px-4 bg-white text-[#243044] text-[15px] outline-none focus:border-[#a87b10] focus:shadow-[0_0_0_3px_rgba(214,173,50,0.12)]"
              />
            </div>

            <div className="mb-4">
              <label
                htmlFor="accountEmail"
                className="block mb-2 text-[#152a46] text-[13px] font-bold"
              >
                Email address (for password recovery)
              </label>
              <input
                id="accountEmail"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@school.edu"
                className="w-full h-[50px] border border-[#dce1e7] rounded-lg px-4 bg-white text-[#243044] text-[15px] placeholder:text-[#adb5c0] outline-none focus:border-[#a87b10] focus:shadow-[0_0_0_3px_rgba(214,173,50,0.12)]"
              />
            </div>

            <div className="mb-4">
              <label
                htmlFor="role"
                className="block mb-2 text-[#152a46] text-[13px] font-bold"
              >
                Role
              </label>
              <select
                id="role"
                value={role}
                onChange={(e) => setRole(e.target.value as UserRole)}
                required
                className="w-full h-[50px] border border-[#dce1e7] rounded-lg px-4 bg-white text-[#243044] text-[15px] outline-none focus:border-[#a87b10]"
              >
                <option value="student">Student</option>
                <option value="teacher">Teacher</option>
                <option value="admin">Administrator</option>
              </select>
            </div>

            {role === 'student' && (
              <div className="grid grid-cols-2 gap-3 mb-4">
                <div>
                  <label
                    htmlFor="studentGrade"
                    className="block mb-2 text-[#152a46] text-[13px] font-bold"
                  >
                    Grade
                  </label>
                  <input
                    id="studentGrade"
                    type="text"
                    value={grade}
                    onChange={(e) => setGrade(e.target.value)}
                    placeholder="e.g. Grade 10"
                    maxLength={40}
                    required
                    className="w-full h-[50px] border border-[#dce1e7] rounded-lg px-4 bg-white text-[#243044] text-[15px] placeholder:text-[#adb5c0] outline-none focus:border-[#a87b10] focus:shadow-[0_0_0_3px_rgba(214,173,50,0.12)]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="studentSection"
                    className="block mb-2 text-[#152a46] text-[13px] font-bold"
                  >
                    Section
                  </label>
                  <input
                    id="studentSection"
                    type="text"
                    value={section}
                    onChange={(e) => setSection(e.target.value)}
                    placeholder="e.g. A"
                    maxLength={40}
                    required
                    className="w-full h-[50px] border border-[#dce1e7] rounded-lg px-4 bg-white text-[#243044] text-[15px] placeholder:text-[#adb5c0] outline-none focus:border-[#a87b10] focus:shadow-[0_0_0_3px_rgba(214,173,50,0.12)]"
                  />
                </div>
              </div>
            )}

            {role === 'teacher' && (
              <div className="mb-4">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[#152a46] text-[13px] font-bold">
                    Grades &amp; Sections Taught
                  </span>
                  <button
                    type="button"
                    onClick={addAssignmentRow}
                    disabled={teachingAssignments.length >= 20}
                    className="inline-flex items-center gap-1 border-0 bg-transparent p-0 text-[#1d3557] text-[12px] font-bold cursor-pointer hover:underline disabled:opacity-40 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Add class</span>
                  </button>
                </div>
                <div className="space-y-2.5">
                  {teachingAssignments.map((assignment, index) => (
                    <div key={index} className="flex items-center gap-2">
                      <input
                        type="text"
                        aria-label={`Grade taught ${index + 1}`}
                        value={assignment.grade}
                        onChange={(e) => updateAssignment(index, 'grade', e.target.value)}
                        placeholder="Grade (e.g. Grade 9)"
                        maxLength={40}
                        required
                        className="flex-1 h-[46px] border border-[#dce1e7] rounded-lg px-3.5 bg-white text-[#243044] text-[14px] placeholder:text-[#adb5c0] outline-none focus:border-[#a87b10]"
                      />
                      <input
                        type="text"
                        aria-label={`Section taught ${index + 1}`}
                        value={assignment.section}
                        onChange={(e) => updateAssignment(index, 'section', e.target.value)}
                        placeholder="Section (e.g. B)"
                        maxLength={40}
                        required
                        className="w-[120px] h-[46px] border border-[#dce1e7] rounded-lg px-3.5 bg-white text-[#243044] text-[14px] placeholder:text-[#adb5c0] outline-none focus:border-[#a87b10]"
                      />
                      {teachingAssignments.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeAssignmentRow(index)}
                          aria-label={`Remove class ${index + 1}`}
                          className="h-[46px] px-2.5 rounded-lg bg-white border border-[#dce1e7] text-[#7a8391] hover:text-red-700 hover:border-red-300 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="mb-6">
              <label
                htmlFor="newPassword"
                className="block mb-2 text-[#152a46] text-[13px] font-bold"
              >
                Password
              </label>
              <input
                id="newPassword"
                type="password"
                minLength={editingUserId ? undefined : 12}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder={
                  editingUserId
                    ? 'Leave blank to keep current password'
                    : 'At least 12 characters for new accounts'
                }
                className="w-full h-[50px] border border-[#dce1e7] rounded-lg px-4 bg-white text-[#243044] text-[15px] placeholder:text-[#adb5c0] outline-none focus:border-[#a87b10] focus:shadow-[0_0_0_3px_rgba(214,173,50,0.12)]"
              />
            </div>

            <div className="flex gap-2.5 justify-end">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2.5 rounded-[7px] bg-white border border-[#dce1e7] text-[#1d3557] text-[14px] font-bold cursor-pointer whitespace-nowrap shrink-0"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2.5 rounded-[7px] border-0 bg-[#d6ad32] hover:bg-[#c59d26] text-[#152a46] text-[14px] font-bold cursor-pointer disabled:opacity-70 whitespace-nowrap shrink-0"
              >
                {saving ? 'Saving...' : 'Save account'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {userToDelete && (
        <div
          className="fixed inset-0 z-20 grid place-items-center p-5 bg-[#152a46]/55"
          role="dialog"
          aria-modal="true"
          aria-labelledby="deleteModalTitle"
        >
          <div className="w-[min(420px,100%)] rounded-[12px] p-6 bg-white shadow-xl">
            <h2
              id="deleteModalTitle"
              className="mt-0 mb-2 font-serif-heritage text-[#152a46] text-[22px] font-medium"
            >
              Delete account
            </h2>
            <p className="m-0 mb-6 text-[#243044] text-[14px] leading-relaxed">
              Remove <strong>{userToDelete.name}</strong> ({userToDelete.username}) from MRCS Portal? This action cannot be undone.
            </p>
            <div className="flex gap-2.5 justify-end">
              <button
                type="button"
                onClick={() => setUserToDelete(null)}
                disabled={deleting}
                className="px-4 py-2.5 rounded-[7px] bg-white border border-[#dce1e7] text-[#1d3557] text-[14px] font-bold cursor-pointer whitespace-nowrap shrink-0"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={deleting}
                className="px-4 py-2.5 rounded-[7px] border-0 bg-red-600 hover:bg-red-700 text-white text-[14px] font-bold cursor-pointer disabled:opacity-70 whitespace-nowrap shrink-0"
              >
                {deleting ? 'Deleting...' : 'Delete account'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk CSV Student Import Modal */}
      {csvModalOpen && (
        <CsvImportModal
          csvText={csvText}
          setCsvText={setCsvText}
          importing={importingCsv}
          error={csvError}
          result={csvResult}
          onClose={() => {
            if (!importingCsv) setCsvModalOpen(false);
          }}
          onSubmit={async (e) => {
            e.preventDefault();
            setCsvError(null);
            setCsvResult(null);

            const parsedRows = parseStudentCsvRows(csvText);
            if (parsedRows.length === 0) {
              setCsvError(
                'No valid CSV rows detected. Include header: name,username,email,grade,section,password'
              );
              return;
            }

            setImportingCsv(true);
            try {
              const response = await fetch('/api/users/bulk-import', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({ students: parsedRows }),
              });
              const data = await parseJsonSafe<{
                error?: string;
                createdCount?: number;
                skippedCount?: number;
                errors?: string[];
              }>(response);
              if (!response.ok) {
                if (Array.isArray(data.errors) && data.errors.length > 0) {
                  setCsvResult({
                    createdCount: 0,
                    skippedCount: data.errors.length,
                    errors: data.errors,
                  });
                }
                throw new Error(data.error || 'CSV import failed.');
              }
              setCsvResult({
                createdCount: data.createdCount ?? 0,
                skippedCount: data.skippedCount ?? 0,
                errors: Array.isArray(data.errors) ? data.errors : [],
              });
              await loadUsers();
            } catch (err) {
              setCsvError(err instanceof Error ? err.message : 'CSV import failed.');
            } finally {
              setImportingCsv(false);
            }
          }}
        />
      )}
    </div>
  );
}

interface ParsedCsvStudentRow {
  name: string;
  username: string;
  email: string;
  grade: string;
  section: string;
  password: string;
}

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function parseStudentCsvRows(raw: string): ParsedCsvStudentRow[] {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (lines.length === 0) return [];

  const firstCells = splitCsvLine(lines[0]).map((c) => c.toLowerCase());
  const hasHeader =
    firstCells.includes('username') ||
    firstCells.includes('name') ||
    firstCells.includes('grade');

  const dataLines = hasHeader ? lines.slice(1) : lines;
  const colIndex = (colName: string, fallbackIdx: number) => {
    if (!hasHeader) return fallbackIdx;
    const idx = firstCells.indexOf(colName);
    return idx >= 0 ? idx : fallbackIdx;
  };

  const nameIdx = colIndex('name', 0);
  const usernameIdx = colIndex('username', 1);
  const emailIdx = colIndex('email', 2);
  const gradeIdx = colIndex('grade', 3);
  const sectionIdx = colIndex('section', 4);
  const passwordIdx = colIndex('password', 5);

  return dataLines.map((line) => {
    const cells = splitCsvLine(line);
    return {
      name: cells[nameIdx] ?? '',
      username: cells[usernameIdx] ?? '',
      email: cells[emailIdx] ?? '',
      grade: cells[gradeIdx] ?? '',
      section: cells[sectionIdx] ?? '',
      password: cells[passwordIdx] ?? '',
    };
  });
}

function CsvImportModal({
  csvText,
  setCsvText,
  importing,
  error,
  result,
  onClose,
  onSubmit,
}: {
  csvText: string;
  setCsvText: (val: string) => void;
  importing: boolean;
  error: string | null;
  result: { createdCount: number; skippedCount: number; errors: string[] } | null;
  onClose: () => void;
  onSubmit: (e: FormEvent<HTMLFormElement>) => void;
}) {
  function handleFileUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCsvText(reader.result);
      }
    };
    reader.readAsText(file);
  }

  function downloadSampleCsv() {
    const sample =
      'name,username,email,grade,section,password\n' +
      'Abebe Bikila,abebe.b,abebe@mrcs.edu,Grade 10,A,MrcsStudent#2026\n' +
      'Sara Tadesse,sara.t,sara@mrcs.edu,Grade 10,A,MrcsStudent#2026\n';
    const blob = new Blob([sample], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'mrcs-students-template.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  const detectedCount = parseStudentCsvRows(csvText).length;

  return (
    <div
      className="fixed inset-0 z-20 grid place-items-center p-5 bg-[#152a46]/55"
      role="dialog"
      aria-modal="true"
      aria-labelledby="csvModalTitle"
      onClick={onClose}
    >
      <form
        className="w-[min(620px,100%)] max-h-[90vh] overflow-y-auto rounded-[12px] p-6 bg-white shadow-xl"
        onSubmit={onSubmit}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
          <div>
            <h2
              id="csvModalTitle"
              className="m-0 mb-1 font-serif-heritage text-[#152a46] text-[24px] font-medium"
            >
              Bulk import students
            </h2>
            <p className="m-0 text-[13px] text-[#7a8391]">
              Upload a CSV file or paste rows with columns: name, username, email, grade, section, password (12+ chars).
            </p>
          </div>
          <button
            type="button"
            onClick={downloadSampleCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[7px] bg-white border border-[#dce1e7] text-[#1d3557] text-[12px] font-bold cursor-pointer hover:border-[#d6ad32] whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Sample CSV</span>
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-[13px] text-red-800"
          >
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {result && result.createdCount > 0 && (
          <div className="mb-4 flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-[13px] text-emerald-900">
            <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
            <div>
              <strong>
                Imported {result.createdCount} student{result.createdCount === 1 ? '' : 's'}
              </strong>
              {result.skippedCount > 0 ? ` (${result.skippedCount} skipped)` : ''}.
            </div>
          </div>
        )}

        {result && result.errors.length > 0 && (
          <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12px] text-amber-900 max-h-[120px] overflow-y-auto">
            <div className="font-bold mb-1">Skipped rows:</div>
            <ul className="m-0 pl-4 space-y-0.5">
              {result.errors.map((errLine, idx) => (
                <li key={idx}>{errLine}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="mb-3">
          <label
            htmlFor="csvFileInput"
            className="block mb-1.5 text-[13px] font-bold text-[#152a46]"
          >
            Upload .csv file
          </label>
          <input
            id="csvFileInput"
            type="file"
            accept=".csv,text/csv"
            onChange={handleFileUpload}
            className="block w-full text-[13px] text-[#243044] file:mr-3 file:py-2 file:px-3 file:rounded-[7px] file:border file:border-[#dce1e7] file:bg-[#f7f8fa] file:text-[#152a46] file:font-bold file:cursor-pointer"
          />
        </div>

        <div className="mb-5">
          <div className="flex items-center justify-between mb-1.5">
            <label
              htmlFor="csvTextarea"
              className="text-[13px] font-bold text-[#152a46]"
            >
              CSV rows
            </label>
            <span className="text-[12px] text-[#7a8391] tabular-nums">
              {detectedCount} student row{detectedCount === 1 ? '' : 's'} ready
            </span>
          </div>
          <textarea
            id="csvTextarea"
            rows={6}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            placeholder={'name,username,email,grade,section,password\nAbebe Bikila,abebe.b,abebe@mrcs.edu,Grade 10,A,MrcsStudent#2026'}
            className="w-full border border-[#dce1e7] rounded-lg p-3 bg-white text-[#243044] text-[13px] font-mono outline-none focus:border-[#a87b10]"
          />
        </div>

        <div className="flex gap-2.5 justify-end">
          <button
            type="button"
            onClick={onClose}
            disabled={importing}
            className="px-4 py-2.5 rounded-[7px] bg-white border border-[#dce1e7] text-[#1d3557] text-[14px] font-bold cursor-pointer whitespace-nowrap shrink-0"
          >
            Close
          </button>
          <button
            type="submit"
            disabled={importing || detectedCount === 0}
            className="px-4 py-2.5 rounded-[7px] border-0 bg-[#d6ad32] hover:bg-[#c59d26] text-[#152a46] text-[14px] font-bold cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            {importing ? 'Importing...' : `Import ${detectedCount} student${detectedCount === 1 ? '' : 's'}`}
          </button>
        </div>
      </form>
    </div>
  );
}

