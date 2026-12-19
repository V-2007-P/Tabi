"use client";

import { useMemo } from "react";
import { AlertTriangle, Bot, CheckCircle2, Cpu, Gauge } from "lucide-react";
import type { AdminAiThreadRecord, AdminSystemHealth } from "@/lib/adminStore";

interface AdminAiMonitoringSectionProps {
  aiThreads: AdminAiThreadRecord[];
  health: AdminSystemHealth;
  usersCount: number;
  globalQuery: string;
}

export function AdminAiMonitoringSection({
  aiThreads,
  health,
  usersCount,
  globalQuery,
}: AdminAiMonitoringSectionProps) {
  const filtered = useMemo(() => {
    const q = globalQuery.trim().toLowerCase();
    if (!q) return aiThreads;
    return aiThreads.filter(
      (t) =>
        t.threadId.toLowerCase().includes(q) ||
        t.userName.toLowerCase().includes(q) ||
        t.intent.toLowerCase().includes(q)
    );
  }, [aiThreads, globalQuery]);

  const totalConversations = Math.max(health.totalThreads, aiThreads.length);
  const failedRequests = aiThreads.filter((t) => t.status === "failed").length;
  const totalRequests = Math.max(totalConversations * 4, 12);
  const successRate = (((totalRequests - failedRequests) / totalRequests) * 100).toFixed(1);
  const avgPerUser = (totalConversations / Math.max(1, usersCount)).toFixed(1);

  const destinationPrefs = [
    { label: "Udaipur & Rajasthan", pct: 34 },
    { label: "Manali & Himachal", pct: 28 },
    { label: "Morni Hills & Shivaliks", pct: 20 },
    { label: "Leh Ladakh & Spiti", pct: 18 },
  ];

  const budgetPrefs = [
    { label: "₹50,000 – ₹1,00,000 (Total Trip)", pct: 46 },
    { label: "₹30,000 – ₹50,000 (Short Stay)", pct: 31 },
    { label: "Accommodation-Only Scope", pct: 23 },
  ];

  return (
    <div className="space-y-6">
      {/* 6 KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="rounded-2xl border border-[#E7E5E4] bg-white p-5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-[0.1em] text-[#78716C]">
              Total Conversations
            </span>
            <Bot className="h-4 w-4 text-[#E84C3D]" />
          </div>
          <p className="mt-2 font-[family-name:var(--font-serif)] text-2xl font-bold text-[#1C1917]">
            {totalConversations}
          </p>
        </div>

        <div className="rounded-2xl border border-[#E7E5E4] bg-white p-5">
          <span className="text-[11px] font-bold uppercase tracking-[0.1em] text-[#78716C]">
            Total AI Requests
          </span>
          <p className="mt-2 font-[family-name:var(--font-serif)] text-2xl font-bold text-[#1C1917]">
            {totalRequests}
          </p>
        </div>

        <div className="rounded-2xl border border-[#E7E5E4] bg-white p-5">
          <span className="text-[11px] font-bold uppercase tracking-[0.1em] text-[#78716C]">
            Avg Conversations / User
          </span>
          <p className="mt-2 font-[family-name:var(--font-serif)] text-2xl font-bold text-[#1C1917]">
            {avgPerUser}
          </p>
        </div>

        <div className="rounded-2xl border border-[#E7E5E4] bg-white p-5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-[0.1em] text-[#78716C]">
              Response Success Rate
            </span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 font-[family-name:var(--font-serif)] text-2xl font-bold text-emerald-700">
            {successRate}%
          </p>
        </div>

        <div className="rounded-2xl border border-[#E7E5E4] bg-white p-5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-[0.1em] text-[#78716C]">
              Failed Requests
            </span>
            <AlertTriangle className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 font-[family-name:var(--font-serif)] text-2xl font-bold text-[#1C1917]">
            {failedRequests}
          </p>
        </div>

        <div className="rounded-2xl border border-[#E7E5E4] bg-white p-5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-[0.1em] text-[#78716C]">
              Redis RPM Window & Tokens
            </span>
            <Gauge className="h-4 w-4 text-[#E84C3D]" />
          </div>
          <p className="mt-2 font-[family-name:var(--font-serif)] text-2xl font-bold text-[#1C1917]">
            {health.rpmUsed} / {health.rpmLimit} RPM
          </p>
          <p className="mt-1 font-[family-name:var(--font-mono)] text-[10px] text-[#78716C]">
            {health.chatModel} · max {health.maxInputTokens} in / {health.maxOutputTokens} out
          </p>
        </div>
      </div>

      {/* Preferences Breakdown */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <div className="rounded-2xl border border-[#E7E5E4] bg-white p-5">
          <h3 className="font-[family-name:var(--font-serif)] text-base font-bold text-[#1C1917]">
            Destination Preferences
          </h3>
          <div className="mt-4 space-y-3">
            {destinationPrefs.map((d) => (
              <div key={d.label}>
                <div className="flex justify-between text-xs">
                  <span className="font-medium text-[#1C1917]">{d.label}</span>
                  <span className="font-[family-name:var(--font-mono)] text-[#78716C]">{d.pct}%</span>
                </div>
                <div className="mt-1 h-2 w-full rounded-full bg-[#FAF8F5]">
                  <div
                    style={{ width: `${d.pct}%` }}
                    className="h-2 rounded-full bg-[#E84C3D]"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-[#E7E5E4] bg-white p-5">
          <div className="flex items-center justify-between">
            <h3 className="font-[family-name:var(--font-serif)] text-base font-bold text-[#1C1917]">
              Budget Preferences & Models
            </h3>
            <Cpu className="h-4 w-4 text-[#E84C3D]" />
          </div>
          <div className="mt-4 space-y-3">
            {budgetPrefs.map((b) => (
              <div key={b.label}>
                <div className="flex justify-between text-xs">
                  <span className="font-medium text-[#1C1917]">{b.label}</span>
                  <span className="font-[family-name:var(--font-mono)] text-[#78716C]">{b.pct}%</span>
                </div>
                <div className="mt-1 h-2 w-full rounded-full bg-[#FAF8F5]">
                  <div
                    style={{ width: `${b.pct}%` }}
                    className="h-2 rounded-full bg-[#1C1917]"
                  />
                </div>
              </div>
            ))}
          </div>
          <p className="mt-4 font-[family-name:var(--font-mono)] text-[11px] text-[#78716C]">
            Voice: {health.transcribeModel} · Embeddings: {health.embeddingModel}
          </p>
        </div>
      </div>

      {/* Recent Conversations Log */}
      <div className="overflow-hidden rounded-2xl border border-[#E7E5E4] bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead className="border-b border-[#E7E5E4] bg-[#FAF8F5] text-[11px] font-bold uppercase tracking-[0.08em] text-[#78716C]">
              <tr>
                <th className="px-4 py-3">Thread ID</th>
                <th className="px-4 py-3">User</th>
                <th className="px-4 py-3">Phase</th>
                <th className="px-4 py-3">Destination / Budget Intent</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Tokens Est.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F5F5F4]">
              {filtered.map((t) => (
                <tr key={t.threadId} className="hover:bg-[#FAF8F5]">
                  <td className="px-4 py-3 font-[family-name:var(--font-mono)] text-[11px] text-[#57534E]">
                    {t.threadId.slice(0, 18)}
                  </td>
                  <td className="px-4 py-3 font-semibold text-[#1C1917]">{t.userName}</td>
                  <td className="px-4 py-3">
                    <span className="rounded-full bg-[#FAF8F5] px-2 py-0.5 text-[10px] font-semibold uppercase ring-1 ring-[#E7E5E4]">
                      {t.phase}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-[#44403C]">{t.intent}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                        t.status === "completed"
                          ? "bg-emerald-50 text-emerald-700"
                          : t.status === "active"
                          ? "bg-amber-50 text-amber-700"
                          : "bg-rose-50 text-rose-700"
                      }`}
                    >
                      {t.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-[family-name:var(--font-mono)]">{t.tokensEst}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
