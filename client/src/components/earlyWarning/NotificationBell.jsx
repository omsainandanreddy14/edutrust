import React, { useState, useEffect } from 'react';
import { Bell, AlertTriangle, AlertCircle, Info, Check, ExternalLink } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import api from '../../services/api';

export const NotificationBell = () => {
  const { user } = useAuth();
  const [unreadCount, setUnreadCount] = useState(0);
  const [warnings, setWarnings] = useState([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);

  const fetchNotifications = async () => {
    if (!user) {
      setUnreadCount(0);
      setWarnings([]);
      return;
    }
    try {
      if (user.role === 'STUDENT') {
        const res = await api.get('/warnings/me', { params: { limit: 5 } });
        if (res.data.success) {
          setUnreadCount(res.data.meta?.unreadCount || 0);
          setWarnings(res.data.data || []);
        }
      } else if (user.role === 'FACULTY' || user.role === 'INSTITUTION_ADMIN') {
        const res = await api.get('/warnings/summary');
        if (res.data.success) {
          setUnreadCount(res.data.data?.critical || 0);
        }
      } else {
        setUnreadCount(0);
        setWarnings([]);
      }
    } catch (err) {
      // Quiet fail for polling
    }
  };

  useEffect(() => {
    setUnreadCount(0);
    setWarnings([]);
    fetchNotifications();
    const interval = setInterval(fetchNotifications, 60000);
    return () => clearInterval(interval);
  }, [user?._id, user?.role]);

  const handleMarkAllAsRead = async () => {
    if (user.role === 'STUDENT') {
      try {
        await api.patch('/warnings/read-all');
        setUnreadCount(0);
        setWarnings(prev => prev.map(w => ({ ...w, isRead: true })));
      } catch (e) {
        console.error('Failed to mark all as read:', e);
      }
    }
  };

  const handleOpenWarning = async (warning) => {
    if (user.role === 'STUDENT' && !warning.isRead) {
      try {
        await api.patch(`/warnings/${warning._id}/read`);
        setUnreadCount((prev) => Math.max(0, prev - 1));
        setWarnings(prev => prev.map(w => w._id === warning._id ? { ...w, isRead: true } : w));
      } catch (e) {}
    }
    setOpen(false);
    const el = document.getElementById('academic-early-warnings');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  if (!user) return null;

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="relative p-2 rounded-lg bg-slate-800/80 hover:bg-slate-700/80 border border-slate-700 text-slate-300 transition"
        title="Early Warning Notifications"
      >
        <Bell className="w-4 h-4 text-slate-300" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white shadow-sm ring-2 ring-slate-900 animate-pulse">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 rounded-xl bg-slate-900 border border-slate-800 shadow-2xl p-2 z-50 text-xs animate-in fade-in zoom-in-95 duration-100">
          <div className="flex items-center justify-between px-3 py-2 border-b border-slate-800">
            <span className="font-bold text-slate-200">
              {user.role === 'STUDENT' ? 'Academic Warnings' : 'Early Warning Alerts'}
            </span>
            <div className="flex items-center gap-2">
              {user.role === 'STUDENT' && unreadCount > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllAsRead}
                  className="text-[10px] text-brand-400 hover:text-brand-300 font-medium transition"
                >
                  Mark all read
                </button>
              )}
              <span className="text-[10px] text-slate-400">
                {unreadCount > 0 ? `${unreadCount} unread` : 'Up to date'}
              </span>
            </div>
          </div>

          <div className="max-h-72 overflow-y-auto py-1 space-y-1">
            {warnings.length === 0 ? (
              <div className="py-6 text-center text-slate-400 text-xs">
                {unreadCount > 0
                  ? `${unreadCount} critical warnings require attention.`
                  : 'No new early warning notifications.'}
              </div>
            ) : (
              warnings.slice(0, 5).map((w) => (
                <button
                  key={w._id}
                  type="button"
                  onClick={() => handleOpenWarning(w)}
                  className={`w-full text-left p-2.5 rounded-lg transition flex items-start gap-2.5 ${
                    w.isRead
                      ? 'text-slate-400 hover:bg-slate-800/50'
                      : 'bg-brand-500/10 text-slate-200 hover:bg-brand-500/20'
                  }`}
                >
                  <AlertTriangle className={`w-4 h-4 shrink-0 mt-0.5 ${
                    w.severity === 'CRITICAL' ? 'text-rose-400' : 'text-amber-400'
                  }`} />
                  <div className="space-y-0.5 flex-1 min-w-0">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold truncate block">{w.title}</span>
                      <span className="text-[9px] text-slate-400 font-mono">
                        {new Date(w.lastDetectedAt).toLocaleDateString()}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 truncate">{w.message}</p>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
