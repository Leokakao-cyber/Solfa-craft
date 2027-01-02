import React, { useState } from 'react';
import { Music2, Eye, EyeOff, Sun, Moon, ArrowRight } from 'lucide-react';
import {
  registerAccount,
  signInAccount,
  type UserProfile,
} from '../lib/localAuth';

interface AuthScreenProps {
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onAuthenticated: (user: UserProfile, isNewUser: boolean) => void;
}

export function AuthScreen({
  darkMode,
  onToggleDarkMode,
  onAuthenticated,
}: AuthScreenProps) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (mode === 'signup') {
      const res = registerAccount(email, password, fullName);
      if (res.error || !res.user) {
        setError(res.error || 'Could not create account.');
        return;
      }
      onAuthenticated(res.user, true);
    } else {
      const res = signInAccount(email, password);
      if (res.error || !res.user) {
        setError(res.error || 'Could not sign in.');
        return;
      }
      onAuthenticated(res.user, false);
    }
  };

  return (
    <div
      className={`min-h-screen flex flex-col items-center justify-center px-4 py-10 transition-colors ${
        darkMode
          ? 'bg-[#090B0A] text-[#F2F5F3]'
          : 'bg-[#F4F7F5] text-[#111513]'
      }`}
    >
      {/* Theme Toggle */}
      <button
        type="button"
        onClick={onToggleDarkMode}
        aria-label="Toggle light or dark mode"
        className={`fixed top-4 right-4 p-2.5 rounded-xl border transition-colors cursor-pointer ${
          darkMode
            ? 'bg-[#121614] border-emerald-900/60 text-emerald-300 hover:bg-[#18201C]'
            : 'bg-white border-stone-200 text-stone-700 hover:bg-emerald-50'
        }`}
      >
        {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
      </button>

      <div
        className={`w-full max-w-md rounded-2xl border p-7 sm:p-8 shadow-xl ${
          darkMode
            ? 'bg-[#111513] border-emerald-900/50'
            : 'bg-white border-stone-200'
        }`}
      >
        {/* Brand Header */}
        <div className="flex flex-col items-center text-center mb-7">
          <div className="w-12 h-12 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-lg shadow-emerald-600/25 mb-3">
            <Music2 className="w-6 h-6" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight font-display">
            SolfaCraft
          </h1>
          <p
            className={`text-xs font-medium mt-1 ${
              darkMode ? 'text-emerald-400' : 'text-emerald-700'
            }`}
          >
            Made by KAKAO
          </p>
        </div>

        {/* Heading */}
        <div className="mb-5">
          <h2 className="text-lg font-bold tracking-tight">
            {mode === 'signin' ? 'Get Started' : 'Create Your Account'}
          </h2>
          <p
            className={`text-xs mt-1 ${
              darkMode ? 'text-stone-400' : 'text-stone-600'
            }`}
          >
            {mode === 'signin'
              ? 'Sign in with your email and password to continue.'
              : 'Register to save your Sol-fa scripts and choir scores.'}
          </p>
        </div>

        {error && (
          <div className="mb-4 p-3 rounded-lg border border-red-500/40 bg-red-500/10 text-red-500 text-xs font-medium">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'signup' && (
            <div>
              <label
                className={`block text-xs font-semibold mb-1.5 ${
                  darkMode ? 'text-stone-200' : 'text-stone-800'
                }`}
              >
                Full Name
              </label>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Leo Kakao"
                className={`w-full px-3.5 py-2.5 text-sm rounded-xl border focus:outline-none focus:ring-2 focus:ring-emerald-500 ${
                  darkMode
                    ? 'bg-[#090B0A] border-stone-700 text-white placeholder-stone-500'
                    : 'bg-white border-stone-300 text-stone-900 placeholder-stone-400'
                }`}
              />
            </div>
          )}

          <div>
            <label
              className={`block text-xs font-semibold mb-1.5 ${
                darkMode ? 'text-stone-200' : 'text-stone-800'
              }`}
            >
              Email Address
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className={`w-full px-3.5 py-2.5 text-sm rounded-xl border focus:outline-none focus:ring-2 focus:ring-emerald-500 ${
                darkMode
                  ? 'bg-[#090B0A] border-stone-700 text-white placeholder-stone-500'
                  : 'bg-white border-stone-300 text-stone-900 placeholder-stone-400'
              }`}
            />
          </div>

          <div>
            <label
              className={`block text-xs font-semibold mb-1.5 ${
                darkMode ? 'text-stone-200' : 'text-stone-800'
              }`}
            >
              Password
            </label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className={`w-full px-3.5 py-2.5 pr-10 text-sm rounded-xl border focus:outline-none focus:ring-2 focus:ring-emerald-500 ${
                  darkMode
                    ? 'bg-[#090B0A] border-stone-700 text-white placeholder-stone-500'
                    : 'bg-white border-stone-300 text-stone-900 placeholder-stone-400'
                }`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className={`absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer ${
                  darkMode
                    ? 'text-stone-400 hover:text-white'
                    : 'text-stone-500 hover:text-stone-900'
                }`}
              >
                {showPassword ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          <button
            type="submit"
            className="w-full py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-sm transition-colors flex items-center justify-center gap-2 shadow-md shadow-emerald-600/20 cursor-pointer"
          >
            {mode === 'signin' ? 'Sign In' : 'Create Account'}
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        {/* Sign up / Sign in toggle */}
        <div
          className={`mt-6 pt-5 border-t text-center text-xs ${
            darkMode ? 'border-stone-800 text-stone-400' : 'border-stone-200 text-stone-600'
          }`}
        >
          {mode === 'signin' ? (
            <>
              Don&apos;t have an account?{' '}
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setError(null);
                }}
                className={`font-semibold underline underline-offset-2 cursor-pointer ${
                  darkMode
                    ? 'text-emerald-400 hover:text-emerald-300'
                    : 'text-emerald-700 hover:text-emerald-800'
                }`}
              >
                Sign up
              </button>
            </>
          ) : (
            <>
              Already have an account?{' '}
              <button
                type="button"
                onClick={() => {
                  setMode('signin');
                  setError(null);
                }}
                className={`font-semibold underline underline-offset-2 cursor-pointer ${
                  darkMode
                    ? 'text-emerald-400 hover:text-emerald-300'
                    : 'text-emerald-700 hover:text-emerald-800'
                }`}
              >
                Sign in
              </button>
            </>
          )}
        </div>
      </div>

      <p
        className={`mt-6 text-[11px] ${
          darkMode ? 'text-stone-500' : 'text-stone-500'
        }`}
      >
        © {new Date().getFullYear()} KAKAO · All rights reserved
      </p>
    </div>
  );
}
