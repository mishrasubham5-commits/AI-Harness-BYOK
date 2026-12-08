import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Info,
  Loader2,
  Menu,
  Moon,
  Search,
  Sun,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import type { DocumentRecord, KeyStatus } from '../types/workspace';

const MAX_FILE_BYTES = 20 * 1024 * 1024; // 20 MB

interface KnowledgeBaseViewProps {
  isDemoMode?: boolean;
  onExitDemo?: () => void;
  documents: DocumentRecord[];
  geminiKeyStatus: KeyStatus;
  openaiKeyStatus: KeyStatus;
  activeConversationId: string | null;
  uploading: boolean;
  uploadError: string;
  onUploadDocument: (file: File, scope: 'temporary' | 'permanent') => Promise<void>;
  onDeleteDocument: (docId: string) => Promise<void>;
  onChatWithDocument: (doc: DocumentRecord) => void;
  onNavigateToKeys: () => void;
  onOpenMobileSidebar: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(ts: unknown): string {
  if (!ts) return 'Just now';
  if (
    typeof ts === 'object' &&
    ts !== null &&
    'toDate' in ts &&
    typeof (ts as { toDate: () => Date }).toDate === 'function'
  ) {
    return (ts as { toDate: () => Date }).toDate().toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  }
  return 'Uploaded';
}

export function KnowledgeBaseView({
  isDemoMode = false,
  onExitDemo,
  documents,
  geminiKeyStatus,
  openaiKeyStatus,
  activeConversationId,
  uploading,
  uploadError,
  onUploadDocument,
  onDeleteDocument,
  onChatWithDocument,
  onNavigateToKeys,
  onOpenMobileSidebar,
}: KnowledgeBaseViewProps) {
  const { theme, toggleTheme } = useTheme();
  const [scope, setScope] = useState<'permanent' | 'temporary'>('permanent');
  const [searchQuery, setSearchQuery] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [localError, setLocalError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const hasEmbeddingProvider =
    geminiKeyStatus.status === 'connected' || openaiKeyStatus.status === 'connected';

  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return documents;
    return documents.filter(
      (d) => d.name.toLowerCase().includes(q) || d.fileType.toLowerCase().includes(q)
    );
  }, [documents, searchQuery]);

  const handleFiles = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    setLocalError('');
    if (file.size > MAX_FILE_BYTES) {
      setLocalError('File exceeds the 20 MB maximum upload limit. Please upload a PDF, DOCX, or TXT file under 20 MB.');
      return;
    }
    await onUploadDocument(file, scope);
  };

  const activeError = localError || uploadError;

  return (
    <div className="flex-1 flex flex-col h-full min-w-0 bg-slate-50 dark:bg-[#0B0C10]">
      <header className="h-14 px-4 lg:px-6 border-b border-slate-200 dark:border-slate-800/80 flex items-center justify-between gap-4 shrink-0 bg-white dark:bg-[#0B0C10]">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onOpenMobileSidebar}
            className="lg:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Open sidebar"
          >
            <Menu className="w-5 h-5" />
          </button>
          <div className="flex items-center gap-2 text-sm">
            <h1 className="font-semibold text-slate-900 dark:text-white">Knowledge Base</h1>
            <span className="text-slate-400">·</span>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {documents.filter((d) => d.status === 'indexed' || d.status === 'completed').length} documents indexed
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={toggleTheme}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111318] text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer"
        >
          {theme === 'dark' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
          <span>{theme === 'dark' ? 'Dark' : 'Light'}</span>
        </button>
      </header>

      <div className="flex-1 overflow-y-auto px-4 lg:px-8 py-6">
        <div className="max-w-4xl mx-auto space-y-6">
          {isDemoMode && (
            <div className="rounded-xl border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50/70 dark:bg-indigo-950/20 p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-700 dark:text-indigo-200">
              <span>
                <strong>Explore Demo Mode:</strong> Sample documents are simulated locally. Sign in with Google to upload real PDF, DOCX, and TXT files up to 20 MB.
              </span>
              {onExitDemo && (
                <button
                  type="button"
                  onClick={onExitDemo}
                  className="px-3 py-1.5 rounded-lg bg-[#5252E8] hover:bg-[#4444d6] text-white font-medium cursor-pointer"
                >
                  Sign in with Google
                </button>
              )}
            </div>
          )}

          {/* Optional Semantic Embedding Info Notice (never blocks upload) */}
          {!isDemoMode && !hasEmbeddingProvider && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111318] p-4 flex items-center justify-between gap-4 text-xs text-slate-600 dark:text-slate-300">
              <div className="flex items-start gap-2.5">
                <Info className="w-4 h-4 text-[#5252E8] dark:text-indigo-400 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold text-slate-900 dark:text-white">
                    Keyword Indexing Active (Zero Paid Embeddings Required)
                  </div>
                  <p className="mt-0.5">
                    PDF, DOCX, and TXT files are extracted, stored privately, and keyword-indexed for source-backed retrieval with no paid embedding key required. Optional Gemini/OpenAI keys add hybrid semantic ranking.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onNavigateToKeys}
                className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-[#5252E8] text-slate-800 dark:text-slate-200 font-medium whitespace-nowrap shrink-0 cursor-pointer"
              >
                API Keys
              </button>
            </div>
          )}

          {/* Upload Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              void handleFiles(e.dataTransfer.files);
            }}
            className={`rounded-xl border border-dashed p-8 text-center space-y-4 transition-colors ${
              dragActive
                ? 'border-[#5252E8] bg-indigo-50/50 dark:bg-indigo-950/20'
                : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111318]'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.docx,.txt,application/pdf"
              className="hidden"
              onChange={(e) => {
                void handleFiles(e.target.files);
                e.target.value = '';
              }}
            />

            <div className="w-10 h-10 rounded-full bg-indigo-50 dark:bg-indigo-500/15 text-[#5252E8] dark:text-indigo-400 flex items-center justify-center mx-auto">
              {uploading ? <Loader2 className="w-5 h-5 animate-spin" /> : <UploadCloud className="w-5 h-5" />}
            </div>

            <div className="space-y-1">
              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                {uploading ? 'Extracting text and indexing document...' : 'Drop PDF, DOCX, or TXT files here'}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Up to 20 MB per file · Grounded answers with page-level citations
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <div className="inline-flex items-center p-1 rounded-lg bg-slate-100 dark:bg-[#161922] border border-slate-200 dark:border-slate-800 text-xs">
                <button
                  type="button"
                  onClick={() => setScope('permanent')}
                  className={`px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    scope === 'permanent'
                      ? 'bg-white dark:bg-[#232736] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  Save to permanent knowledge base
                </button>
                <button
                  type="button"
                  onClick={() => setScope('temporary')}
                  className={`px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    scope === 'temporary'
                      ? 'bg-white dark:bg-[#232736] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  Use in current chat only
                </button>
              </div>

              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="px-4 py-2 rounded-lg bg-[#5252E8] hover:bg-[#4444d6] disabled:opacity-50 text-white text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
              >
                Browse Files
              </button>
            </div>

            {scope === 'temporary' && !activeConversationId && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                A new conversation will be created automatically for this temporary document (24h retention).
              </p>
            )}
          </div>

          {activeError && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-xl border border-rose-300 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-950/20 text-rose-700 dark:text-rose-300 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{activeError}</span>
            </div>
          )}

          {/* Search Bar */}
          <div className="relative max-w-sm">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search documents by name or type..."
              className="w-full pl-8 pr-3 py-2 rounded-lg text-xs bg-white dark:bg-[#111318] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#5252E8]"
            />
          </div>

          {/* Documents Table */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111318] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs tabular-nums border-collapse">
                <thead className="bg-slate-50 dark:bg-[#161922] border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3 font-medium">Document</th>
                    <th className="px-4 py-3 font-medium">Type & Size</th>
                    <th className="px-4 py-3 font-medium">Scope</th>
                    <th className="px-4 py-3 font-medium">Uploaded</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80">
                  {filteredDocs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400">
                        {searchQuery ? 'No matching documents.' : 'No documents uploaded yet.'}
                      </td>
                    </tr>
                  ) : (
                    filteredDocs.map((docItem) => (
                      <tr key={docItem.id} className="hover:bg-slate-50/60 dark:hover:bg-[#161922]/60">
                        <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100 max-w-[240px] truncate">
                          {docItem.name}
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-400 uppercase font-mono">
                          {docItem.fileType} · {formatBytes(docItem.sizeBytes)}
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-400 capitalize">
                          {docItem.scope === 'permanent' ? 'Knowledge Base' : 'Chat Only'}
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                          {formatDate(docItem.createdAt)}
                        </td>
                        <td className="px-4 py-3">
                          {docItem.status === 'indexed' || docItem.status === 'completed' ? (
                            <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                              Indexed ({docItem.chunkCount} chunks)
                            </span>
                          ) : docItem.status === 'failed' ? (
                            <span className="text-rose-600 dark:text-rose-400 font-medium" title={docItem.errorMessage}>
                              Failed{docItem.errorMessage ? `: ${docItem.errorMessage}` : ''}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400 font-medium">
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>{docItem.status === 'uploading' ? 'Uploading' : 'Processing'}</span>
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right space-x-3 whitespace-nowrap">
                          {(docItem.status === 'indexed' || docItem.status === 'completed') && (
                            <button
                              type="button"
                              onClick={() => onChatWithDocument(docItem)}
                              className="text-[#5252E8] dark:text-indigo-400 font-medium hover:underline cursor-pointer"
                            >
                              Chat
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void onDeleteDocument(docItem.id)}
                            className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Delete</span>
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
