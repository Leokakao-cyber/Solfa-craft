import React from 'react';
import {
  Bell,
  Check,
  Sparkles,
  Info,
  Calendar,
  ExternalLink,
  X,
  Clock,
} from 'lucide-react';
import type { SolfaNotification } from '../lib/notificationsData';

interface NotificationsModalProps {
  isOpen: boolean;
  onClose: () => void;
  notifications: SolfaNotification[];
  onMarkAllAsRead: () => void;
  onLaunchTour: () => void;
}

export function NotificationsModal({
  isOpen,
  onClose,
  notifications,
  onMarkAllAsRead,
  onLaunchTour,
}: NotificationsModalProps) {
  if (!isOpen) return null;

  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-end p-4 sm:p-6 bg-black/30 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="relative w-full max-w-sm overflow-hidden rounded-2xl bg-white shadow-2xl border border-stone-200 mt-14 sm:mt-16 animate-in slide-in-from-top-4 duration-200">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-stone-100 bg-stone-50 px-4 py-3.5">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-blue-100 text-blue-700">
              <Bell className="w-4 h-4" />
            </div>
            <h3 className="text-sm font-semibold text-stone-900">Updates & Notifications</h3>
            {unreadCount > 0 && (
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-blue-700 text-white">
                {unreadCount}
              </span>
            )}
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Quota & Reset Status Highlight Banner */}
        <div className="border-b border-blue-100 bg-blue-50/70 p-3.5">
          <div className="flex items-start gap-2.5">
            <Clock className="w-4 h-4 text-blue-700 mt-0.5 shrink-0" />
            <div className="text-xs">
              <span className="font-semibold text-blue-900 block">AI Credit & Engine Monitor</span>
              <p className="text-blue-800 text-[11px] mt-0.5 leading-snug">
                Gemini quota resets daily at <strong className="font-semibold">00:00 UTC</strong>. If credit runs out during peak hours, automated score tidying and export stay 100% active.
              </p>
            </div>
          </div>
        </div>

        {/* Notifications List */}
        <div className="max-h-[380px] overflow-y-auto divide-y divide-stone-100">
          {notifications.map((notif) => (
            <div
              key={notif.id}
              className={`p-3.5 transition-colors ${notif.read ? 'bg-white' : 'bg-blue-50/30'}`}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-xs font-semibold text-stone-900 leading-snug">
                  {notif.title}
                </span>
                <span className="text-[10px] text-stone-400 shrink-0">{notif.date}</span>
              </div>
              <p className="text-xs text-stone-600 mt-1 leading-relaxed">{notif.message}</p>
            </div>
          ))}
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between border-t border-stone-100 bg-stone-50 px-4 py-3">
          <button
            onClick={onLaunchTour}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:text-blue-800"
          >
            <Sparkles className="w-3.5 h-3.5" /> Re-open Tour
          </button>

          {unreadCount > 0 && (
            <button
              onClick={onMarkAllAsRead}
              className="inline-flex items-center gap-1 text-xs font-medium text-stone-600 hover:text-stone-900"
            >
              <Check className="w-3.5 h-3.5" /> Mark all read
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
