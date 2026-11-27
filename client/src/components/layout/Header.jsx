import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { RoleBadge } from '../common/Badge';
import { ShieldCheck, Building, UserCheck, ExternalLink, ChevronDown, Building2, GraduationCap, BookOpen, Layers } from 'lucide-react';
import { NotificationBell } from '../earlyWarning/NotificationBell';

export const Header = () => {
  const { user } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);

  if (!user) return null;

  const institutionName = user.institutionId?.name || (user.role === 'SUPER_ADMIN' ? 'EduTrust Platform' : 'Institution Portal');
  const institutionCode = user.institutionId?.code;

  const demoRoles = [
    { role: 'SUPER_ADMIN', label: 'Super Admin', icon: ShieldCheck },
    { role: 'INSTITUTION_ADMIN', label: 'Institution Admin', icon: Building2 },
    { role: 'FACULTY', label: 'Faculty', icon: GraduationCap },
    { role: 'STUDENT', label: 'Student', icon: BookOpen }
  ];

  const openRoleTab = (role) => {
    window.open(`/login?demoRole=${role}`, '_blank');
    setMenuOpen(false);
  };

  const launchAllRoles = () => {
    demoRoles.forEach(({ role }) => {
      window.open(`/login?demoRole=${role}`, '_blank');
    });
    setMenuOpen(false);
  };

  return (
    <header className="sticky top-0 z-30 h-16 bg-slate-900/80 backdrop-blur-md border-b border-slate-800/80 px-6 flex items-center justify-between">
      {/* Institution Context Indicator */}
      <div className="flex items-center gap-3">
        <div className="p-2 rounded-lg bg-slate-800 text-brand-400 border border-slate-700/80">
          <Building className="w-4 h-4" />
        </div>
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-bold text-slate-100">{institutionName}</h2>
            {institutionCode && (
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-brand-500/20 text-brand-300 border border-brand-500/30">
                {institutionCode}
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-400">Multi-Tenant Isolated Environment</p>
        </div>
      </div>

      {/* User Status & Controls */}
      <div className="flex items-center gap-3">
        {/* Early Warning Notification Bell */}
        <NotificationBell />

        {/* Quick Multi-Role Tab Launcher */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen(!menuOpen)}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700/80 border border-slate-700 text-xs font-medium text-slate-200 transition"
            title="Open another role in a separate tab in this browser"
          >
            <Layers className="w-3.5 h-3.5 text-brand-400" />
            <span>Open Other Role</span>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
          </button>

          {menuOpen && (
            <div className="absolute right-0 mt-2 w-56 rounded-xl bg-slate-900 border border-slate-800 shadow-2xl p-1.5 z-50 text-xs">
              <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Open In Separate Tab
              </div>
              {demoRoles.map(({ role, label, icon: Icon }) => (
                <button
                  key={role}
                  type="button"
                  onClick={() => openRoleTab(role)}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-left transition ${
                    user.role === role
                      ? 'bg-brand-500/10 text-brand-300 font-semibold'
                      : 'text-slate-300 hover:bg-slate-800/80'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Icon className="w-3.5 h-3.5 text-brand-400" />
                    <span>{label}</span>
                    {user.role === role && <span className="text-[9px] text-brand-400">(This Tab)</span>}
                  </span>
                  <ExternalLink className="w-3 h-3 text-slate-500" />
                </button>
              ))}
              <div className="my-1 border-t border-slate-800" />
              <button
                type="button"
                onClick={launchAllRoles}
                className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-left text-brand-300 font-medium hover:bg-brand-500/10 transition"
              >
                <span className="flex items-center gap-2">
                  <Layers className="w-3.5 h-3.5 text-brand-400" />
                  <span>Launch All 4 Tabs</span>
                </span>
                <ExternalLink className="w-3 h-3 text-brand-400" />
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-800/60 border border-slate-700/50 text-xs">
          <ShieldCheck className="w-4 h-4 text-emerald-400" />
          <span className="text-slate-300 font-medium">Session Authenticated</span>
        </div>

        <RoleBadge role={user.role} />

        <div className="flex items-center gap-2 pl-2 border-l border-slate-800">
          <div className="w-8 h-8 rounded-full bg-slate-800 text-slate-200 flex items-center justify-center font-semibold text-xs border border-slate-700">
            <UserCheck className="w-4 h-4 text-slate-300" />
          </div>
        </div>
      </div>
    </header>
  );
};
