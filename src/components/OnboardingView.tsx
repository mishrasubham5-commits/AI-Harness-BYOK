import React from 'react';
import { Layers, Lock, AlertCircle, Loader2, Sparkles } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

export function OnboardingView({ loading }: { loading: boolean }) {
  const { signInWithGoogle, enterDemoMode, authError } = useAuth();

  const steps = [
    {
      num: '1',
      title: 'Sign in with Google or Explore Demo',
      desc: 'Create your private workspace with Firebase Authentication or preview synthetic workspace data first.',
    },
    {
      num: '2',
      title: 'Connect an OpenAI or Gemini API key',
      desc: 'Paste one key to unlock models immediately; add the second anytime.',
    },
    {
      num: '3',
      title: 'Select your preferred model',
      desc: 'Switch between GPT-4o, o3-mini, Gemini 4 Hydrogen, or Neon per chat.',
    },
    {
      num: '4',
      title: 'Start your first conversation',
      desc: 'Configure Knowledge Base and Custom Instructions later.',
    },
  ];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0B0C10] text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Top minimal bar */}
      <header className="px-6 py-4 flex items-center justify-between border-b border-slate-200/80 dark:border-slate-800/80">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[#5252E8] flex items-center justify-center text-white">
            <Layers className="w-4 h-4" />
          </div>
          <span className="text-base font-semibold tracking-tight whitespace-nowrap">AI Harness</span>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="max-w-5xl w-full grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          {/* Left Sign-In Card */}
          <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111318] p-8 space-y-6">
            <div className="space-y-2">
              <p className="text-xs font-medium text-[#5252E8] dark:text-indigo-400">
                Bring Your Own Key
              </p>
              <h1 className="text-3xl font-semibold tracking-tight text-slate-900 dark:text-white text-balance">
                Your intelligence, your keys.
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                One clean workspace for OpenAI and Google Gemini. Analyze documents, search the web, and personalize your AI without markups or lock-in.
              </p>
            </div>

            {authError && (
              <div className="flex items-start gap-2.5 p-3 rounded-lg border border-rose-300 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 text-xs">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{authError}</span>
              </div>
            )}

            <div className="space-y-3">
              <button
                type="button"
                onClick={signInWithGoogle}
                disabled={loading}
                className="w-full flex items-center justify-center gap-3 px-4 py-3 rounded-lg bg-[#5252E8] hover:bg-[#4444d6] disabled:opacity-60 text-white text-sm font-medium transition-colors cursor-pointer"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Loading workspace...</span>
                  </>
                ) : (
                  <>
                    <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="currentColor"
                        d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27c3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10c5.35 0 9.25-3.67 9.25-9.09c0-1.15-.15-1.81-.15-1.81Z"
                      />
                    </svg>
                    <span>Continue with Google</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={enterDemoMode}
                disabled={loading}
                className="w-full flex items-center justify-center gap-2.5 px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0C10] hover:border-[#5252E8]/60 hover:text-[#5252E8] dark:hover:text-indigo-300 disabled:opacity-60 text-slate-700 dark:text-slate-200 text-sm font-medium transition-colors cursor-pointer"
              >
                <Sparkles className="w-4 h-4 text-[#5252E8] dark:text-indigo-400" />
                <span>Explore Demo</span>
              </button>
              <p className="text-[11px] text-center text-slate-500 dark:text-slate-400">
                Explore Demo loads synthetic sample data locally with zero live API calls or access to real user records.
              </p>
            </div>

            <div className="pt-2 border-t border-slate-200 dark:border-slate-800/80 flex items-start gap-2.5 text-xs text-slate-500 dark:text-slate-400">
              <Lock className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
              <p>
                <strong className="font-medium text-slate-700 dark:text-slate-300">Privacy-first by design.</strong>{' '}
                Your API keys are encrypted on the server with AES-256-GCM and never stored in browser storage or used to train models.
              </p>
            </div>
          </div>

          {/* Right Quick Setup Checklist */}
          <div className="lg:col-span-6 space-y-5">
            <div className="space-y-1">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Quick Setup</p>
              <h2 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
                Start in under two minutes
              </h2>
            </div>

            <div className="space-y-3">
              {steps.map((step) => (
                <div
                  key={step.num}
                  className="flex items-start gap-4 p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111318]"
                >
                  <div className="w-7 h-7 rounded-md bg-indigo-50 dark:bg-indigo-500/15 text-[#5252E8] dark:text-indigo-400 text-xs font-semibold flex items-center justify-center shrink-0 tabular-nums">
                    {step.num}
                  </div>
                  <div className="space-y-0.5">
                    <h3 className="text-sm font-medium text-slate-900 dark:text-slate-100">{step.title}</h3>
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{step.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
