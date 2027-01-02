import { useState } from 'react';
import {
  X,
  Sun,
  Moon,
  Heart,
  Crown,
  HelpCircle,
  Info,
  LogOut,
  Settings,
  Check,
} from 'lucide-react';
import type { UserProfile } from '../lib/localAuth';
import type { AppView } from '../types/song';

interface MenuDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  user: UserProfile;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onNavigate: (view: AppView) => void;
  onLaunchTour: () => void;
  onSignOut: () => void;
}

export function MenuDrawer({
  isOpen,
  onClose,
  user,
  darkMode,
  onToggleDarkMode,
  onNavigate,
  onLaunchTour,
  onSignOut,
}: MenuDrawerProps) {
  const [section, setSection] = useState<'main' | 'donate' | 'plans'>('main');
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const panelCls = darkMode
    ? 'bg-[#0F1411] border-emerald-900/50 text-stone-100'
    : 'bg-white border-stone-200 text-stone-900';

  const itemCls = darkMode
    ? 'hover:bg-emerald-950/60 text-stone-200 border-stone-800'
    : 'hover:bg-emerald-50 text-stone-800 border-stone-200';

  const handleCopySupport = () => {
    navigator.clipboard?.writeText('support@leokakao.com').catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-xs">
      <div
        className={`w-full max-w-xs h-full border-l shadow-2xl flex flex-col ${panelCls}`}
      >
        {/* Header */}
        <div
          className={`flex items-center justify-between px-5 py-4 border-b ${
            darkMode ? 'border-stone-800' : 'border-stone-200'
          }`}
        >
          <div className="flex items-center gap-2">
            <Settings className="w-4 h-4 text-emerald-500" />
            <span className="text-sm font-bold">Menu &amp; Settings</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setSection('main');
              onClose();
            }}
            className="p-1.5 rounded-lg hover:bg-stone-500/15 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* User Info */}
        <div
          className={`px-5 py-4 border-b ${
            darkMode
              ? 'border-stone-800 bg-[#0A0E0C]'
              : 'border-stone-200 bg-stone-50'
          }`}
        >
          <p className="text-sm font-bold truncate">{user.displayName}</p>
          <p
            className={`text-xs truncate ${
              darkMode ? 'text-stone-400' : 'text-stone-500'
            }`}
          >
            {user.email}
          </p>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          {section === 'main' && (
            <>
              <button
                type="button"
                onClick={onToggleDarkMode}
                className={`w-full flex items-center justify-between px-3.5 py-3 rounded-xl border text-xs font-medium cursor-pointer ${itemCls}`}
              >
                <span className="flex items-center gap-2.5">
                  {darkMode ? (
                    <Sun className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <Moon className="w-4 h-4 text-emerald-700" />
                  )}
                  {darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setSection('plans')}
                className={`w-full flex items-center gap-2.5 px-3.5 py-3 rounded-xl border text-xs font-medium cursor-pointer ${itemCls}`}
              >
                <Crown className="w-4 h-4 text-amber-500" />
                Subscription Plans (₦300–₦500/mo)
              </button>

              <button
                type="button"
                onClick={() => setSection('donate')}
                className={`w-full flex items-center gap-2.5 px-3.5 py-3 rounded-xl border text-xs font-medium cursor-pointer ${itemCls}`}
              >
                <Heart className="w-4 h-4 text-rose-500" />
                Donate to KAKAO
              </button>

              <button
                type="button"
                onClick={() => {
                  onNavigate('home');
                  onClose();
                }}
                className={`w-full flex items-center gap-2.5 px-3.5 py-3 rounded-xl border text-xs font-medium cursor-pointer ${itemCls}`}
              >
                <Info className="w-4 h-4 text-emerald-500" />
                About SolfaCraft (KAKAO)
              </button>

              <button
                type="button"
                onClick={() => {
                  onLaunchTour();
                  onClose();
                }}
                className={`w-full flex items-center gap-2.5 px-3.5 py-3 rounded-xl border text-xs font-medium cursor-pointer ${itemCls}`}
              >
                <HelpCircle className="w-4 h-4 text-emerald-500" />
                Startup Tour Guide
              </button>
            </>
          )}

          {section === 'plans' && (
            <div className="space-y-3">
              <button
                type="button"
                onClick={() => setSection('main')}
                className="text-xs font-semibold text-emerald-500 hover:underline cursor-pointer"
              >
                ← Back to Menu
              </button>
              <div
                className={`p-4 rounded-xl border space-y-1.5 ${
                  darkMode
                    ? 'bg-[#090B0A] border-stone-800'
                    : 'bg-stone-50 border-stone-200'
                }`}
              >
                <p className="text-xs font-bold">Free Offline Plan — ₦0</p>
                <p
                  className={`text-[11px] ${
                    darkMode ? 'text-stone-400' : 'text-stone-600'
                  }`}
                >
                  Unlimited Studio editing, Songbook, Auto-Tidy rules check, and
                  PDF/Word export on your device.
                </p>
              </div>
              <div className="p-4 rounded-xl border border-emerald-500/50 bg-emerald-600/10 space-y-1.5">
                <p className="text-xs font-bold text-emerald-500">
                  KAKAO Online Pro — ₦300 to ₦500 / month
                </p>
                <p
                  className={`text-[11px] ${
                    darkMode ? 'text-stone-300' : 'text-stone-700'
                  }`}
                >
                  Higher online AI limits for Voice Scan, Image Align, and Deep
                  AI Check. Payment integration (Paystack/Flutterwave) can be
                  connected whenever you are ready.
                </p>
              </div>
            </div>
          )}

          {section === 'donate' && (
            <div className="space-y-3">
              <button
                type="button"
                onClick={() => setSection('main')}
                className="text-xs font-semibold text-emerald-500 hover:underline cursor-pointer"
              >
                ← Back to Menu
              </button>
              <div
                className={`p-4 rounded-xl border space-y-2.5 ${
                  darkMode
                    ? 'bg-[#090B0A] border-stone-800'
                    : 'bg-stone-50 border-stone-200'
                }`}
              >
                <p className="text-xs font-bold">Support SolfaCraft by KAKAO</p>
                <p
                  className={`text-[11px] leading-relaxed ${
                    darkMode ? 'text-stone-400' : 'text-stone-600'
                  }`}
                >
                  Your support helps keep SolfaCraft growing with better vocal
                  transcription and free tools for choirs and musicians.
                </p>
                <button
                  type="button"
                  onClick={handleCopySupport}
                  className="w-full py-2 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5" /> Copied support@leokakao.com
                    </>
                  ) : (
                    'Copy Support Contact'
                  )}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer Sign Out */}
        <div
          className={`p-4 border-t ${
            darkMode ? 'border-stone-800' : 'border-stone-200'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              onClose();
              onSignOut();
            }}
            className="w-full py-2.5 px-4 rounded-xl border border-red-500/40 text-red-500 hover:bg-red-500/10 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
          >
            <LogOut className="w-4 h-4" /> Sign Out
          </button>
        </div>
      </div>
    </div>
  );
}
