import React, { useState } from 'react';
import { ExternalLink, Moon, ShieldCheck, Sun } from 'lucide-react';
import { signInWithGoogle } from '../lib/firebase';
import { Button } from './ui';

export function AdminAuthGate({
  onViewStorefront,
  darkMode,
  onToggleDark,
  authError,
}: {
  onViewStorefront: () => void;
  darkMode: boolean;
  onToggleDark: () => void;
  authError?: string;
}) {
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState('');

  const handleSignIn = async () => {
    setSigningIn(true);
    setError('');
    try {
      await signInWithGoogle();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete sign-in. Please try again.');
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] dark:bg-[#0B1120] text-[#0F172A] dark:text-[#F8FAFC]">
      <header className="flex items-center justify-between px-6 h-16 border-b border-[#E2E8F0] dark:border-[#1E293B] bg-white dark:bg-[#111827]">
        <span className="text-lg font-bold tracking-tight text-[#172554] dark:text-white">NOTEORBIT</span>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onToggleDark}
            aria-label="Toggle light or dark mode"
            className="p-2 rounded-lg text-[#64748B] hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <Button variant="secondary" size="sm" onClick={onViewStorefront}>
            <ExternalLink className="w-3.5 h-3.5" />
            View Storefront
          </Button>
        </div>
      </header>

      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 max-w-6xl w-full mx-auto px-6 py-12 gap-10 items-center">
        <section className="lg:col-span-6 space-y-6">
          <p className="text-xs font-semibold tracking-wide text-[#14B8A6]">Enterprise Publishing Operations</p>
          <h1 className="text-4xl lg:text-5xl font-bold tracking-tight leading-[1.1] text-balance text-[#172554] dark:text-white">
            NOTEORBIT eBook Store Admin Panel
          </h1>
          <p className="text-base text-[#475569] dark:text-[#CBD5E1] leading-relaxed max-w-lg">
            Manage catalog editions, private PDF delivery, server-verified payment gateways, promotions, storefront CMS, and real-time analytics from a single PostgreSQL-backed workspace.
          </p>

          <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] rounded-xl p-6 max-w-md space-y-4">
            <div className="flex items-center gap-2 text-xs font-medium text-[#334155] dark:text-[#CBD5E1]">
              <ShieldCheck className="w-4 h-4 text-[#14B8A6]" />
              <span>Protected Administrator Sign-In</span>
            </div>

            {(error || authError) && (
              <p className="text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 rounded-lg p-3">
                {error || authError}
              </p>
            )}

            <Button className="w-full" loading={signingIn} onClick={handleSignIn}>
              Sign in with Google
            </Button>

            <p className="text-xs text-[#64748B] dark:text-[#94A3B8] leading-relaxed">
              Sign in with your authorized administrator Google account to access backend controls.
            </p>
          </div>
        </section>

        <section className="lg:col-span-6">
          <div className="grid grid-cols-2 gap-4">
            <img
              src="/src/assets/images/cover_system_design_1797837476576.jpg"
              alt="Distributed Systems Field Guide cover"
              className="w-full aspect-[3/4] object-cover rounded-xl border border-[#E2E8F0] dark:border-[#1E293B]"
            />
            <img
              src="/src/assets/images/cover_product_strategy_1797837477804.jpg"
              alt="The SaaS Operating Playbook cover"
              className="w-full aspect-[3/4] object-cover rounded-xl border border-[#E2E8F0] dark:border-[#1E293B] mt-6"
            />
          </div>
        </section>
      </main>
    </div>
  );
}
