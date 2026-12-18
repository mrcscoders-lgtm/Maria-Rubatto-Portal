import { useCallback, useEffect, useState } from 'react';
import { AdminDashboard } from './components/AdminDashboard';
import { BrandCrest } from './components/BrandCrest';
import { LoginScreen } from './components/LoginScreen';
import { MemberPortal } from './components/MemberPortal';
import type { MemberSection, PortalUser } from './types/portal';
import { parseJsonSafe } from './utils/api';

const MEMBER_NAV_ITEMS: { id: MemberSection; label: string }[] = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'grades', label: 'Grades' },
  { id: 'attendance', label: 'Attendance' },
  { id: 'rank', label: 'Class Rank' },
  { id: 'report-card', label: 'Report Card' },
  { id: 'worksheets', label: 'Online Worksheets' },
  { id: 'timetable', label: 'Timetable' },
  { id: 'messages', label: 'Messages' },
  { id: 'profile', label: 'Profile Settings' },
];

export default function App() {
  const [token, setToken] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<PortalUser | null>(null);
  const [needsAdminSetup, setNeedsAdminSetup] = useState(false);
  const [adminManagedBySecret, setAdminManagedBySecret] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [activeSection, setActiveSection] = useState<MemberSection>('dashboard');
  const [adminView, setAdminView] = useState<'accounts' | 'timetable'>('accounts');
  const [confirmLogoutOpen, setConfirmLogoutOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const checkSession = useCallback(async (activeToken: string | null) => {
    try {
      const headers: Record<string, string> = {};
      if (activeToken) {
        headers.Authorization = `Bearer ${activeToken}`;
      }
      const response = await fetch('/api/session', { headers });
      const data = await parseJsonSafe<{
        user?: PortalUser;
        needsAdminSetup?: boolean;
        adminManagedBySecret?: boolean;
      }>(response);
      setNeedsAdminSetup(Boolean(data.needsAdminSetup));
      setAdminManagedBySecret(Boolean(data.adminManagedBySecret));
      if (response.ok && data.user) {
        setCurrentUser(data.user);
      } else {
        setCurrentUser(null);
        setToken(null);
      }
    } catch {
      setCurrentUser(null);
      setToken(null);
    } finally {
      setCheckingSession(false);
    }
  }, []);

  useEffect(() => {
    checkSession(null);
  }, [checkSession]);

  useEffect(() => {
    if (currentUser) {
      document.title =
        currentUser.role === 'admin'
          ? 'MRCS Portal - Account Management'
          : 'MRCS Portal - Dashboard';
    } else {
      document.title = 'MRCS Portal - Login';
    }
  }, [currentUser]);

  function handleAuthenticated(newToken: string, user: PortalUser) {
    setToken(newToken);
    setCurrentUser(user);
    setNeedsAdminSetup(false);
    setActiveSection('dashboard');
    setAdminView('accounts');
  }

  async function handleLogout() {
    setLoggingOut(true);
    try {
      if (token) {
        try {
          await fetch('/api/logout', {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}` },
          });
        } catch {
          // Proceed with local session clear
        }
      }
      setToken(null);
      setCurrentUser(null);
      setActiveSection('dashboard');
      setConfirmLogoutOpen(false);
    } finally {
      setLoggingOut(false);
    }
  }

  if (checkingSession) {
    return (
      <div className="min-h-screen grid place-items-center login-backdrop">
        <div className="flex flex-col items-center gap-3 text-[#152a46]">
          <BrandCrest sizeClassName="w-16 h-16" />
          <div className="text-[14px] font-bold">Loading MRCS Portal...</div>
        </div>
      </div>
    );
  }

  if (!currentUser || !token) {
    return (
      <LoginScreen
        needsAdminSetup={needsAdminSetup}
        adminManagedBySecret={adminManagedBySecret}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const sectionTitles: Record<MemberSection, string> = {
    dashboard: 'Student & Teacher Portal',
    grades: 'Grades',
    attendance: 'Attendance',
    rank: 'Class Rank',
    'report-card': 'Report Card',
    worksheets: 'Online Worksheets',
    timetable: 'Class Timetable',
    messages: 'Messages',
    profile: 'Profile Settings',
  };

  const navItems = MEMBER_NAV_ITEMS.filter(
    (item) => item.id !== 'rank' || currentUser.role === 'teacher'
  );

  const dashboardTitle =
    currentUser.role === 'admin'
      ? adminView === 'timetable'
        ? 'Class Timetables'
        : 'Account Management'
      : sectionTitles[activeSection];

  return (
    <main className="print-main-layout w-full min-h-screen bg-[#f7f8fa] grid grid-cols-1 min-[851px]:grid-cols-[230px_1fr]">
      <aside className="no-print hidden min-[851px]:flex flex-col bg-[#152a46] text-white px-[22px] py-7">
        <div className="flex items-center gap-3 mb-[38px] font-bold text-[16px]">
          <BrandCrest sizeClassName="w-12 h-12" alt="" />
          <span className="whitespace-nowrap shrink-0">MRCS Portal</span>
        </div>

        <nav className="flex flex-col gap-1.5" aria-label="Portal Navigation">
          {currentUser.role === 'admin' ? (
            <>
              <button
                type="button"
                onClick={() => setAdminView('accounts')}
                className={`text-left p-3 rounded-[7px] border-0 text-[14px] cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                  adminView === 'accounts'
                    ? 'bg-[#d6ad32] text-[#152a46] font-bold'
                    : 'bg-transparent text-white/75 hover:text-white hover:bg-white/10'
                }`}
              >
                Account Management
              </button>
              <button
                type="button"
                onClick={() => setAdminView('timetable')}
                className={`text-left p-3 rounded-[7px] border-0 text-[14px] cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                  adminView === 'timetable'
                    ? 'bg-[#d6ad32] text-[#152a46] font-bold'
                    : 'bg-transparent text-white/75 hover:text-white hover:bg-white/10'
                }`}
              >
                Class Timetables
              </button>
            </>
          ) : (
            navItems.map((item) => {
              const isActive = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveSection(item.id)}
                  className={`text-left p-3 rounded-[7px] border-0 text-[14px] cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'bg-[#d6ad32] text-[#152a46] font-bold'
                      : 'bg-transparent text-white/75 hover:text-white hover:bg-white/10'
                  }`}
                >
                  {item.label}
                </button>
              );
            })
          )}
        </nav>
      </aside>

      <section className="print-main-content px-4 py-6 min-[851px]:px-10 min-[851px]:py-[34px]">
        {/* Mobile header bar */}
        <div className="no-print flex min-[851px]:hidden items-center justify-between gap-3 pb-4 mb-5 border-b border-[#e4e7eb]">
          <div className="flex items-center gap-2.5 font-bold text-[#152a46]">
            <BrandCrest sizeClassName="w-9 h-9" alt="" />
            <span className="whitespace-nowrap shrink-0">MRCS Portal</span>
          </div>
          <button
            type="button"
            onClick={() => setConfirmLogoutOpen(true)}
            className="px-3 py-2 rounded-[7px] bg-white border border-[#dce1e7] text-[#1d3557] text-[13px] font-bold cursor-pointer transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] hover:scale-[1.04] hover:border-[#d6ad32] hover:bg-[#fdfaf0] hover:shadow-[0_4px_12px_rgba(21,42,70,0.08)] active:scale-[0.97] whitespace-nowrap shrink-0"
          >
            Sign out
          </button>
        </div>

        {currentUser.role === 'admin' ? (
          <div className="no-print flex min-[851px]:hidden items-center gap-1.5 overflow-x-auto pb-3 mb-4">
            <button
              type="button"
              onClick={() => setAdminView('accounts')}
              className={`px-3 py-1.5 rounded-md border text-[13px] whitespace-nowrap shrink-0 cursor-pointer ${
                adminView === 'accounts'
                  ? 'bg-[#d6ad32] border-[#d6ad32] text-[#152a46] font-bold'
                  : 'bg-white border-[#dce1e7] text-[#243044]'
              }`}
            >
              Account Management
            </button>
            <button
              type="button"
              onClick={() => setAdminView('timetable')}
              className={`px-3 py-1.5 rounded-md border text-[13px] whitespace-nowrap shrink-0 cursor-pointer ${
                adminView === 'timetable'
                  ? 'bg-[#d6ad32] border-[#d6ad32] text-[#152a46] font-bold'
                  : 'bg-white border-[#dce1e7] text-[#243044]'
              }`}
            >
              Class Timetables
            </button>
          </div>
        ) : (
          <div className="no-print flex min-[851px]:hidden items-center gap-1.5 overflow-x-auto pb-3 mb-4">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveSection(item.id)}
                className={`px-3 py-1.5 rounded-md border text-[13px] whitespace-nowrap shrink-0 cursor-pointer ${
                  activeSection === item.id
                    ? 'bg-[#d6ad32] border-[#d6ad32] text-[#152a46] font-bold'
                    : 'bg-white border-[#dce1e7] text-[#243044]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        )}

        <header className="no-print flex items-center justify-between gap-4 mb-7">
          <div>
            <h1 className="m-0 font-serif-heritage text-[#152a46] text-[28px] min-[851px]:text-[32px] font-medium">
              {dashboardTitle}
            </h1>
            <p className="mt-1 mb-0 text-[#7a8391] text-[14px]">
              Signed in as {currentUser.name} ({currentUser.role}
              {currentUser.role === 'student' && currentUser.grade && currentUser.section
                ? ` · ${currentUser.grade} · Section ${currentUser.section}`
                : ''}
              )
            </p>
          </div>
          <button
            type="button"
            id="logoutButton"
            onClick={() => setConfirmLogoutOpen(true)}
            className="hidden min-[851px]:inline-block px-3.5 py-2.5 rounded-[7px] bg-white border border-[#dce1e7] text-[#1d3557] text-[14px] font-bold cursor-pointer transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] hover:scale-[1.04] hover:border-[#d6ad32] hover:bg-[#fdfaf0] hover:shadow-[0_4px_12px_rgba(21,42,70,0.08)] active:scale-[0.97] whitespace-nowrap shrink-0"
          >
            Sign out
          </button>
        </header>

        {currentUser.role === 'admin' ? (
          <AdminDashboard
            token={token}
            currentUser={currentUser}
            adminView={adminView}
          />
        ) : (
          <MemberPortal
            token={token}
            currentUser={currentUser}
            activeSection={activeSection}
            onSelectSection={setActiveSection}
          />
        )}
      </section>

      {confirmLogoutOpen && (
        <div
          className="fixed inset-0 z-30 grid place-items-center p-5 bg-[#152a46]/55"
          role="dialog"
          aria-modal="true"
          aria-labelledby="logoutConfirmTitle"
          onClick={() => {
            if (!loggingOut) setConfirmLogoutOpen(false);
          }}
        >
          <div
            className="w-[min(420px,100%)] rounded-[12px] p-6 bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2
              id="logoutConfirmTitle"
              className="mt-0 mb-2 font-serif-heritage text-[#152a46] text-[22px] font-medium"
            >
              Sign out of MRCS Portal?
            </h2>
            <p className="m-0 mb-6 text-[#243044] text-[14px] leading-relaxed">
              You are signed in as <strong>{currentUser.name}</strong>. Confirm to end your current session.
            </p>
            <div className="flex gap-2.5 justify-end">
              <button
                type="button"
                onClick={() => setConfirmLogoutOpen(false)}
                disabled={loggingOut}
                className="px-4 py-2.5 rounded-[7px] bg-white border border-[#dce1e7] text-[#1d3557] text-[14px] font-bold cursor-pointer disabled:opacity-70 whitespace-nowrap shrink-0"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleLogout}
                disabled={loggingOut}
                className="px-4 py-2.5 rounded-[7px] border-0 bg-[#d6ad32] hover:bg-[#c59d26] text-[#152a46] text-[14px] font-bold cursor-pointer disabled:opacity-70 whitespace-nowrap shrink-0"
              >
                {loggingOut ? 'Signing out...' : 'Sign out'}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
