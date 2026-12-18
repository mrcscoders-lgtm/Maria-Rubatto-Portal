import { useEffect, useState, type FormEvent } from 'react';
import { AlertCircle, ArrowLeft, CheckCircle2 } from 'lucide-react';
import { BrandCrest } from './BrandCrest';
import type { PortalUser } from '../types/portal';
import { parseJsonSafe } from '../utils/api';

interface LoginScreenProps {
  needsAdminSetup: boolean;
  adminManagedBySecret: boolean;
  onAuthenticated: (token: string, user: PortalUser) => void;
}

type AuthPanelMode = 'login' | 'forgot-request' | 'forgot-verify';

const SAVED_USERNAME_KEY = 'mrcs_saved_username';

export function LoginScreen({
  needsAdminSetup,
  adminManagedBySecret,
  onAuthenticated,
}: LoginScreenProps) {
  const [panelMode, setPanelMode] = useState<AuthPanelMode>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // First-run administrator setup state
  const [setupName, setSetupName] = useState('School Administrator');
  const [setupUsername, setSetupUsername] = useState('admin');
  const [setupEmail, setSetupEmail] = useState('mrcscoders@gmail.com');
  const [setupPassword, setSetupPassword] = useState('');
  const [showSetupPassword, setShowSetupPassword] = useState(false);

  // Forgot password & verification code state
  const [resetIdentifier, setResetIdentifier] = useState('');
  const [verificationCode, setVerificationCode] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(false);

  useEffect(() => {
    try {
      const remembered = window.localStorage.getItem(SAVED_USERNAME_KEY);
      if (remembered) {
        setUsername(remembered);
        setRememberMe(true);
      }
    } catch {
      // Ignore storage access restrictions
    }
  }, []);

  async function handleLoginSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);
    setSubmitting(true);

    try {
      const response = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), password }),
      });
      const data = await parseJsonSafe(response);
      if (!response.ok) {
        throw new Error(data.error || 'Unable to sign in.');
      }

      try {
        if (rememberMe) {
          window.localStorage.setItem(SAVED_USERNAME_KEY, username.trim());
        } else {
          window.localStorage.removeItem(SAVED_USERNAME_KEY);
        }
      } catch {
        // Ignore storage access restrictions
      }

      onAuthenticated(data.token, data.user);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSetupSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);
    setSubmitting(true);

    try {
      const response = await fetch('/api/bootstrap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: setupName.trim(),
          username: setupUsername.trim(),
          email: setupEmail.trim(),
          password: setupPassword,
        }),
      });
      const data = await parseJsonSafe(response);
      if (!response.ok) {
        throw new Error(data.error || 'Unable to create administrator account.');
      }
      onAuthenticated(data.token, data.user);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to create administrator account.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleForgotRequestSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);
    setSubmitting(true);

    try {
      const response = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: resetIdentifier.trim() }),
      });
      const data = await parseJsonSafe(response);
      if (!response.ok) {
        throw new Error(data.error || 'Unable to send verification code.');
      }
      setSuccessMessage(
        data.message ||
          'If an account with a registered email matches your entry, a 6-digit verification code has been sent.'
      );
      setPanelMode('forgot-verify');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to send verification code.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResetVerifySubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);
    setSubmitting(true);

    try {
      const response = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: resetIdentifier.trim(),
          code: verificationCode.trim(),
          newPassword: resetNewPassword,
        }),
      });
      const data = await parseJsonSafe(response);
      if (!response.ok) {
        throw new Error(data.error || 'Unable to reset password.');
      }

      setVerificationCode('');
      setResetNewPassword('');
      setPassword('');
      setSuccessMessage(
        data.message || 'Password updated successfully. You can now sign in.'
      );
      setPanelMode('login');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to reset password.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  function openForgotPassword() {
    setErrorMessage(null);
    setSuccessMessage(null);
    setResetIdentifier(username.trim());
    setVerificationCode('');
    setResetNewPassword('');
    setPanelMode('forgot-request');
  }

  function backToLogin() {
    setErrorMessage(null);
    setSuccessMessage(null);
    setPanelMode('login');
  }

  return (
    <main className="min-h-screen grid grid-cols-1 min-[851px]:grid-cols-[44%_56%] login-backdrop">
      <section
        className="brand-gold-panel relative overflow-hidden flex flex-col justify-between min-h-[270px] px-8 py-7 min-[851px]:px-[68px] min-[851px]:py-[56px] text-[#152a46]"
        aria-label="MRCS Portal"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute w-[480px] h-[480px] -right-[250px] -bottom-[150px] rounded-full border border-white/30"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute w-[300px] h-[300px] -right-[160px] -bottom-[45px] rounded-full border border-white/30"
        />

        <div className="relative z-10 flex items-center gap-4">
          <BrandCrest
            sizeClassName="w-[58px] h-[58px] min-[851px]:w-[72px] min-[851px]:h-[72px]"
            alt="Maria Rubatto Catholic School crest"
          />
          <div className="text-[18px] leading-[1.25] tracking-[0.5px] font-bold">
            MRCS
            <br />
            Portal
          </div>
        </div>

        <div className="relative z-10 max-w-[420px] my-8 mb-5 min-[851px]:my-auto">
          <h1 className="font-serif-heritage m-0 mb-[18px] text-[42px] min-[851px]:text-[clamp(42px,5vw,72px)] leading-[1.02] font-medium [text-wrap:balance]">
            Welcome back
          </h1>
          <p className="hidden min-[851px]:block max-w-[360px] m-0 text-[#152a46]/72 text-[16px] leading-[1.7]">
            Sign in to continue to your school portal and access your account.
          </p>
        </div>

        <div className="hidden min-[851px]:block relative z-10 text-[#152a46]/60 text-[12px] tracking-[2px] uppercase">
          Promoting Holistic Human Formation &bull; Since 1982
        </div>
      </section>

      <section className="grid place-items-center px-6 py-11 min-[851px]:p-12">
        {needsAdminSetup ? (
          <form className="w-[min(420px,100%)]" onSubmit={handleSetupSubmit}>
            <h2 className="font-serif-heritage m-0 mb-2 text-[#152a46] text-[36px] min-[851px]:text-[42px] font-medium leading-[1.1]">
              Administrator setup
            </h2>
            <p className="m-0 mb-7 text-[#7a8391] leading-[1.5]">
              Create the initial school administrator account to manage students, teachers, and portal access.
            </p>

            {errorMessage && (
              <div
                role="alert"
                className="mb-5 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-800"
              >
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                <span>{errorMessage}</span>
              </div>
            )}

            <div className="mb-4">
              <label
                htmlFor="setupName"
                className="block mb-[9px] text-[#152a46] text-[13px] font-bold"
              >
                Administrator name
              </label>
              <input
                id="setupName"
                type="text"
                value={setupName}
                onChange={(e) => setSetupName(e.target.value)}
                placeholder="Enter full name"
                required
                className="w-full h-[54px] border border-[#dce1e7] rounded-lg px-4 bg-white text-[#243044] text-[15px] placeholder:text-[#adb5c0] outline-none transition-[border-color,box-shadow] duration-200 focus:border-[#a87b10] focus:shadow-[0_0_0_3px_rgba(214,173,50,0.12)]"
              />
            </div>

            <div className="mb-4">
              <label
                htmlFor="setupUsername"
                className="block mb-[9px] text-[#152a46] text-[13px] font-bold"
              >
                Username or school ID
              </label>
              <input
                id="setupUsername"
                type="text"
                pattern="[A-Za-z0-9._-]{3,32}"
                title="Use 3-32 letters, numbers, dots, underscores or hyphens."
                value={setupUsername}
                onChange={(e) => setSetupUsername(e.target.value)}
                placeholder="admin"
                autoComplete="username"
                required
                className="w-full h-[54px] border border-[#dce1e7] rounded-lg px-4 bg-white text-[#243044] text-[15px] placeholder:text-[#adb5c0] outline-none transition-[border-color,box-shadow] duration-200 focus:border-[#a87b10] focus:shadow-[0_0_0_3px_rgba(214,173,50,0.12)]"
              />
            </div>

            <div className="mb-4">
              <label
                htmlFor="setupEmail"
                className="block mb-[9px] text-[#152a46] text-[13px] font-bold"
              >
                Recovery email address
              </label>
              <input
                id="setupEmail"
                type="email"
                value={setupEmail}
                onChange={(e) => setSetupEmail(e.target.value)}
                placeholder="mrcscoders@gmail.com"
                autoComplete="email"
                required
                className="w-full h-[54px] border border-[#dce1e7] rounded-lg px-4 bg-white text-[#243044] text-[15px] placeholder:text-[#adb5c0] outline-none transition-[border-color,box-shadow] duration-200 focus:border-[#a87b10] focus:shadow-[0_0_0_3px_rgba(214,173,50,0.12)]"
              />
            </div>

            <div className="mb-6">
              <label
                htmlFor="setupPassword"
                className="block mb-[9px] text-[#152a46] text-[13px] font-bold"
              >
                Password (minimum 12 characters)
              </label>
              <div className="relative">
                <input
                  id="setupPassword"
                  type={showSetupPassword ? 'text' : 'password'}
                  minLength={12}
                  value={setupPassword}
                  onChange={(e) => setSetupPassword(e.target.value)}
                  placeholder="Create a strong password"
                  autoComplete="new-password"
                  required
                  className="w-full h-[54px] border border-[#dce1e7] rounded-lg pl-4 pr-[62px] bg-white text-[#243044] text-[15px] placeholder:text-[#adb5c0] outline-none transition-[border-color,box-shadow] duration-200 focus:border-[#a87b10] focus:shadow-[0_0_0_3px_rgba(214,173,50,0.12)]"
                />
                <button
                  type="button"
                  onClick={() => setShowSetupPassword((prev) => !prev)}
                  aria-label={showSetupPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 border-0 bg-transparent text-[#1d3557] cursor-pointer text-[12px] font-bold px-1.5 py-1 whitespace-nowrap shrink-0"
                >
                  {showSetupPassword ? 'Hide' : 'Show'}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="gold-cta w-full h-[54px] border-0 rounded-lg text-[#152a46] text-[15px] font-bold cursor-pointer transition-[background,transform] duration-200 hover:-translate-y-[1px] disabled:opacity-70 disabled:cursor-not-allowed whitespace-nowrap"
            >
              {submitting ? 'Creating administrator...' : 'Create administrator account'}
            </button>

            <p className="mt-6 text-center text-[#7a8391] text-[13px]">
              Once created, this setup closes automatically.
            </p>
          </form>
        ) : panelMode === 'forgot-request' ? (
          <form className="w-[min(420px,100%)]" onSubmit={handleForgotRequestSubmit}>
            <button
              type="button"
              onClick={backToLogin}
              className="inline-flex items-center gap-1.5 mb-5 border-0 bg-transparent p-0 text-[#1d3557] text-[13px] font-bold cursor-pointer hover:underline whitespace-nowrap"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>Back to sign in</span>
            </button>

            <h2 className="font-serif-heritage m-0 mb-2 text-[#152a46] text-[36px] min-[851px]:text-[42px] font-medium leading-[1.1]">
              Reset password
            </h2>
            <p className="m-0 mb-7 text-[#7a8391] leading-[1.5]">
              Enter your username, school ID, or registered email address to receive a 6-digit verification code.
            </p>

            {errorMessage && (
              <div
                role="alert"
                className="mb-5 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-800"
              >
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                <span>{errorMessage}</span>
              </div>
            )}

            <div className="mb-6">
              <label
                htmlFor="resetIdentifier"
                className="block mb-[9px] text-[#152a46] text-[13px] font-bold"
              >
                Username, school ID, or email
              </label>
              <input
                id="resetIdentifier"
                type="text"
                value={resetIdentifier}
                onChange={(e) => setResetIdentifier(e.target.value)}
                placeholder="Enter your username or email"
                autoComplete="username"
                required
                className="w-full h-[54px] border border-[#dce1e7] rounded-lg px-4 bg-white text-[#243044] text-[15px] placeholder:text-[#adb5c0] outline-none transition-[border-color,box-shadow] duration-200 focus:border-[#a87b10] focus:shadow-[0_0_0_3px_rgba(214,173,50,0.12)]"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="gold-cta w-full h-[54px] border-0 rounded-lg text-[#152a46] text-[15px] font-bold cursor-pointer transition-[background,transform] duration-200 hover:-translate-y-[1px] disabled:opacity-70 disabled:cursor-not-allowed whitespace-nowrap"
            >
              {submitting ? 'Sending code...' : 'Send verification code'}
            </button>

            <p className="mt-6 mb-0 text-center text-[#7a8391] text-[13px]">
              Verification emails are sent from the school administrator email.
            </p>

            {adminManagedBySecret && (
              <div className="mt-5 rounded-lg border border-[#d6ad32]/50 bg-[#f7f5ef] px-4 py-3 text-[13px] text-[#243044] leading-relaxed">
                <strong className="text-[#152a46]">Remaking the admin account:</strong>{' '}
                Your main <span className="font-bold">admin</span> login is currently managed by{' '}
                <code className="text-[12px] bg-white px-1.5 py-0.5 rounded border border-[#e4e7eb]">
                  MRCS_ADMIN_PASSWORD
                </code>{' '}
                in Settings &rarr; Secrets. Clear or update that secret to remake the administrator account.
              </div>
            )}
          </form>
        ) : panelMode === 'forgot-verify' ? (
          <form className="w-[min(420px,100%)]" onSubmit={handleResetVerifySubmit}>
            <button
              type="button"
              onClick={backToLogin}
              className="inline-flex items-center gap-1.5 mb-5 border-0 bg-transparent p-0 text-[#1d3557] text-[13px] font-bold cursor-pointer hover:underline whitespace-nowrap"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>Back to sign in</span>
            </button>

            <h2 className="font-serif-heritage m-0 mb-2 text-[#152a46] text-[36px] min-[851px]:text-[42px] font-medium leading-[1.1]">
              Enter code
            </h2>
            <p className="m-0 mb-6 text-[#7a8391] leading-[1.5]">
              Enter the 6-digit verification code sent to your email and choose a new password.
            </p>

            {successMessage && (
              <div className="mb-5 flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-[13px] text-emerald-900">
                <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                <span>{successMessage}</span>
              </div>
            )}

            {errorMessage && (
              <div
                role="alert"
                className="mb-5 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-800"
              >
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                <span>{errorMessage}</span>
              </div>
            )}

            <div className="mb-4">
              <label
                htmlFor="verificationCode"
                className="block mb-[9px] text-[#152a46] text-[13px] font-bold"
              >
                6-digit verification code
              </label>
              <input
                id="verificationCode"
                type="text"
                inputMode="numeric"
                pattern="\d{6}"
                maxLength={6}
                value={verificationCode}
                onChange={(e) => setVerificationCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="123456"
                required
                className="w-full h-[54px] border border-[#dce1e7] rounded-lg px-4 bg-white text-[#243044] text-[18px] tracking-[4px] font-bold tabular-nums placeholder:tracking-normal placeholder:font-normal placeholder:text-[15px] placeholder:text-[#adb5c0] outline-none transition-[border-color,box-shadow] duration-200 focus:border-[#a87b10] focus:shadow-[0_0_0_3px_rgba(214,173,50,0.12)]"
              />
            </div>

            <div className="mb-6">
              <label
                htmlFor="resetNewPassword"
                className="block mb-[9px] text-[#152a46] text-[13px] font-bold"
              >
                New password (minimum 12 characters)
              </label>
              <div className="relative">
                <input
                  id="resetNewPassword"
                  type={showResetPassword ? 'text' : 'password'}
                  minLength={12}
                  value={resetNewPassword}
                  onChange={(e) => setResetNewPassword(e.target.value)}
                  placeholder="Enter new password"
                  autoComplete="new-password"
                  required
                  className="w-full h-[54px] border border-[#dce1e7] rounded-lg pl-4 pr-[62px] bg-white text-[#243044] text-[15px] placeholder:text-[#adb5c0] outline-none transition-[border-color,box-shadow] duration-200 focus:border-[#a87b10] focus:shadow-[0_0_0_3px_rgba(214,173,50,0.12)]"
                />
                <button
                  type="button"
                  onClick={() => setShowResetPassword((prev) => !prev)}
                  aria-label={showResetPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 border-0 bg-transparent text-[#1d3557] cursor-pointer text-[12px] font-bold px-1.5 py-1 whitespace-nowrap shrink-0"
                >
                  {showResetPassword ? 'Hide' : 'Show'}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="gold-cta w-full h-[54px] border-0 rounded-lg text-[#152a46] text-[15px] font-bold cursor-pointer transition-[background,transform] duration-200 hover:-translate-y-[1px] disabled:opacity-70 disabled:cursor-not-allowed whitespace-nowrap"
            >
              {submitting ? 'Updating password...' : 'Reset password'}
            </button>

            <div className="mt-5 text-center">
              <button
                type="button"
                onClick={() => setPanelMode('forgot-request')}
                className="border-0 bg-transparent text-[#1d3557] text-[13px] font-bold cursor-pointer hover:underline whitespace-nowrap"
              >
                Request a new code
              </button>
            </div>
          </form>
        ) : (
          <form className="w-[min(420px,100%)]" onSubmit={handleLoginSubmit}>
            <h2 className="font-serif-heritage m-0 mb-2 text-[#152a46] text-[42px] font-medium">
              Sign in
            </h2>
            <p className="m-0 mb-[38px] text-[#7a8391] leading-[1.5]">
              Use the account provided by the school administration.
            </p>

            {successMessage && (
              <div className="mb-5 flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-[13px] text-emerald-900">
                <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                <span>{successMessage}</span>
              </div>
            )}

            {errorMessage && (
              <div
                role="alert"
                className="mb-5 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-800"
              >
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                <span>{errorMessage}</span>
              </div>
            )}

            <div className="mb-5">
              <label
                htmlFor="loginUsername"
                className="block mb-[9px] text-[#152a46] text-[13px] font-bold"
              >
                Username or school ID
              </label>
              <input
                id="loginUsername"
                name="username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Enter your username or school ID"
                autoComplete="username"
                required
                className="w-full h-[54px] border border-[#dce1e7] rounded-lg px-4 bg-white text-[#243044] text-[15px] placeholder:text-[#adb5c0] outline-none transition-[border-color,box-shadow] duration-200 focus:border-[#a87b10] focus:shadow-[0_0_0_3px_rgba(214,173,50,0.12)]"
              />
            </div>

            <div className="mb-5">
              <label
                htmlFor="password"
                className="block mb-[9px] text-[#152a46] text-[13px] font-bold"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  required
                  className="w-full h-[54px] border border-[#dce1e7] rounded-lg pl-4 pr-[62px] bg-white text-[#243044] text-[15px] placeholder:text-[#adb5c0] outline-none transition-[border-color,box-shadow] duration-200 focus:border-[#a87b10] focus:shadow-[0_0_0_3px_rgba(214,173,50,0.12)]"
                />
                <button
                  type="button"
                  id="togglePassword"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 border-0 bg-transparent text-[#1d3557] cursor-pointer text-[12px] font-bold px-1.5 py-1 whitespace-nowrap shrink-0"
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 mt-1.5 mb-[26px] text-[13px]">
              <label
                htmlFor="remember"
                className="flex items-center gap-2 text-[#7a8391] font-normal cursor-pointer m-0"
              >
                <input
                  id="remember"
                  name="remember"
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="w-4 h-4 accent-[#1d3557] cursor-pointer"
                />
                <span>Remember me</span>
              </label>
              <button
                type="button"
                id="forgotPasswordButton"
                onClick={openForgotPassword}
                className="border-0 bg-transparent p-0 text-[#1d3557] text-[13px] font-bold cursor-pointer hover:underline whitespace-nowrap shrink-0"
              >
                Forgot password?
              </button>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="gold-cta w-full h-[54px] border-0 rounded-lg text-[#152a46] text-[15px] font-bold cursor-pointer transition-[background,transform] duration-200 hover:-translate-y-[1px] disabled:opacity-70 disabled:cursor-not-allowed whitespace-nowrap"
            >
              {submitting ? 'Signing in...' : 'Sign in'}
            </button>

            <p className="mt-6 mb-0 text-center text-[#7a8391] text-[13px]">
              Account access is managed by the school administrator.
            </p>
          </form>
        )}
      </section>
    </main>
  );
}
