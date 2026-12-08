import React, { useMemo, useState } from 'react';
import {
  CalendarCheck,
  Check,
  Database,
  KeyRound,
  Layers,
  LogOut,
  Mail,
  MessageSquare,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import type { Conversation, WorkspaceView } from '../types/workspace';

interface SidebarProps {
  conversations: Conversation[];
  activeConversationId: string | null;
  activeView: WorkspaceView;
  onSelectView: (view: WorkspaceView) => void;
  onNewChat: () => void;
  onSelectConversation: (id: string) => void;
  onRenameConversation: (id: string, title: string) => Promise<void>;
  onDeleteConversation: (id: string) => Promise<void>;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

function toMillis(ts: unknown): number {
  if (!ts) return Date.now();
  if (typeof ts === 'object' && ts !== null && 'toMillis' in ts && typeof (ts as { toMillis: () => number }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  if (typeof ts === 'number') return ts;
  return Date.now();
}

export function Sidebar({
  conversations,
  activeConversationId,
  activeView,
  onSelectView,
  onNewChat,
  onSelectConversation,
  onRenameConversation,
  onDeleteConversation,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const { profile, user, isDemoMode, exitDemoMode, logout } = useAuth();
  const [searchQuery, setSearchQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((c) => c.title.toLowerCase().includes(q));
  }, [conversations, searchQuery]);

  const grouped = useMemo(() => {
    const now = Date.now();
    const oneDay = 24 * 60 * 60 * 1000;
    const groups: Record<'Today' | 'Yesterday' | 'Previous 7 days' | 'Older', Conversation[]> = {
      Today: [],
      Yesterday: [],
      'Previous 7 days': [],
      Older: [],
    };

    for (const conv of filteredConversations) {
      const ms = toMillis(conv.updatedAt || conv.createdAt);
      const diff = now - ms;
      if (diff < oneDay) groups.Today.push(conv);
      else if (diff < oneDay * 2) groups.Yesterday.push(conv);
      else if (diff < oneDay * 7) groups['Previous 7 days'].push(conv);
      else groups.Older.push(conv);
    }
    return groups;
  }, [filteredConversations]);

  const startRename = (conv: Conversation, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingId(conv.id);
    setEditTitle(conv.title);
  };

  const commitRename = async (id: string) => {
    const trimmed = editTitle.trim();
    if (trimmed) {
      await onRenameConversation(id, trimmed.slice(0, 200));
    }
    setEditingId(null);
  };

  const navItems: Array<{ id: WorkspaceView; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'knowledge', label: 'Knowledge Base', icon: Database },
    { id: 'apps', label: 'Connected Apps', icon: Mail },
    { id: 'settings', label: 'Settings & API Keys', icon: KeyRound },
  ];

  const displayName = isDemoMode
    ? 'Demo Workspace'
    : profile?.displayName || user?.displayName || 'Workspace User';
  const email = isDemoMode ? 'Synthetic guest preview' : profile?.email || user?.email || '';
  const initials = displayName
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const content = (
    <aside className="w-[264px] h-full flex flex-col bg-white dark:bg-[#111318] border-r border-slate-200 dark:border-slate-800/80 select-none">
      {/* Brand + New Chat */}
      <div className="p-4 space-y-3">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => {
              onSelectView('chat');
              onCloseMobile();
            }}
            className="flex items-center gap-2.5 text-left cursor-pointer"
          >
            <div className="w-7 h-7 rounded-lg bg-[#5252E8] flex items-center justify-center text-white shrink-0">
              <Layers className="w-4 h-4" />
            </div>
            <div>
              <div className="text-sm font-semibold text-slate-900 dark:text-white leading-tight">
                AI Harness
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-tight">
                BYOK Workspace
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={onCloseMobile}
            className="lg:hidden p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white"
            aria-label="Close sidebar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            onNewChat();
            onCloseMobile();
          }}
          className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg bg-[#5252E8] hover:bg-[#4444d6] text-white text-sm font-medium transition-colors cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>New chat</span>
        </button>

        <button
          type="button"
          onClick={() => {
            onSelectView('daily-brief');
            onCloseMobile();
          }}
          className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer border ${
            activeView === 'daily-brief'
              ? 'bg-[#5252E8]/15 border-[#5252E8]/40 text-[#5252E8] dark:text-indigo-300'
              : 'bg-slate-50 dark:bg-[#161922] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-[#5252E8]/40 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <CalendarCheck className="w-4 h-4 shrink-0" />
          <span className="truncate">Daily Brief</span>
        </button>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search conversations..."
            className="w-full pl-8 pr-3 py-1.5 rounded-lg text-xs bg-slate-100 dark:bg-[#161922] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#5252E8]"
          />
        </div>
      </div>

      {/* Conversation History */}
      <div className="flex-1 overflow-y-auto px-2.5 space-y-4">
        {(['Today', 'Yesterday', 'Previous 7 days', 'Older'] as const).map((groupName) => {
          const list = grouped[groupName];
          if (list.length === 0) return null;

          return (
            <div key={groupName} className="space-y-1">
              <div className="px-2.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {groupName}
              </div>
              {list.map((conv) => {
                const isActive = activeView === 'chat' && activeConversationId === conv.id;
                const isEditing = editingId === conv.id;

                return (
                  <div
                    key={conv.id}
                    className={`group flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs transition-colors ${
                      isActive
                        ? 'bg-slate-100 dark:bg-[#1B1F2A] text-slate-900 dark:text-white font-medium'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100/70 dark:hover:bg-[#161922]'
                    }`}
                  >
                    {isEditing ? (
                      <div className="flex-1 flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="text"
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void commitRename(conv.id);
                            if (e.key === 'Escape') setEditingId(null);
                          }}
                          autoFocus
                          className="flex-1 min-w-0 px-1.5 py-0.5 rounded bg-white dark:bg-[#0B0C10] border border-[#5252E8] text-xs text-slate-900 dark:text-white focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => void commitRename(conv.id)}
                          className="p-1 text-emerald-600 dark:text-emerald-400 hover:bg-slate-200 dark:hover:bg-slate-800 rounded"
                          aria-label="Save title"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            onSelectConversation(conv.id);
                            onCloseMobile();
                          }}
                          className="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer"
                        >
                          <MessageSquare className="w-3.5 h-3.5 shrink-0 opacity-60" />
                          <span className="truncate">{conv.title}</span>
                        </button>
                        <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0">
                          <button
                            type="button"
                            onClick={(e) => startRename(conv, e)}
                            className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                            aria-label="Rename conversation"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void onDeleteConversation(conv.id);
                            }}
                            className="p-1 rounded hover:bg-rose-100 dark:hover:bg-rose-950/60 text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                            aria-label="Delete conversation"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}

        {filteredConversations.length === 0 && (
          <div className="px-3 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
            {searchQuery ? 'No matching conversations.' : 'Start a new chat to begin.'}
          </div>
        )}
      </div>

      {/* Workspace Navigation */}
      <div className="p-2.5 border-t border-slate-200 dark:border-slate-800/80 space-y-0.5">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectView(item.id);
                onCloseMobile();
              }}
              className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                active
                  ? 'bg-slate-100 dark:bg-[#1B1F2A] text-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100/70 dark:hover:bg-[#161922] hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* User Account Footer */}
      <div className="p-3 border-t border-slate-200 dark:border-slate-800/80 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          {!isDemoMode && profile?.photoURL ? (
            <img
              src={profile.photoURL}
              alt={displayName}
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-full object-cover shrink-0 border border-slate-200 dark:border-slate-700"
            />
          ) : (
            <div className="w-8 h-8 rounded-full bg-indigo-500/20 text-[#5252E8] dark:text-indigo-300 text-xs font-semibold flex items-center justify-center shrink-0">
              {initials}
            </div>
          )}
          <div className="min-w-0">
            <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
              {displayName}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {email}
            </div>
          </div>
        </div>
        {isDemoMode ? (
          <button
            type="button"
            onClick={exitDemoMode}
            title="Exit Demo Mode & Sign in"
            className="px-2.5 py-1.5 rounded-lg bg-[#5252E8] hover:bg-[#4444d6] text-white text-[11px] font-medium transition-colors shrink-0 cursor-pointer"
          >
            Sign in
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void logout()}
            title="Sign out"
            aria-label="Sign out"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        )}
      </div>
    </aside>
  );

  return (
    <>
      <div className="hidden lg:block h-full shrink-0">{content}</div>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/50" onClick={onCloseMobile} />
          <div className="relative z-10 h-full">{content}</div>
        </div>
      )}
    </>
  );
}
