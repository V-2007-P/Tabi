"use client";

import { Activity, AlertCircle, Database, Mail, Server, Zap } from "lucide-react";
import type { AdminSystemHealth } from "@/lib/adminStore";

interface AdminSystemHealthSectionProps {
  health: AdminSystemHealth;
}

export function AdminSystemHealthSection({ health }: AdminSystemHealthSectionProps) {
  const cards = [
    {
      title: "Backend Status (FastAPI)",
      icon: Server,
      status: health.fastapiStatus === "healthy" ? "Healthy" : health.fastapiStatus,
      ok: health.fastapiStatus === "healthy",
      detail: `Uptime: ${Math.round(health.uptimeSeconds)}s`,
    },
    {
      title: "PostgreSQL + pgvector",
      icon: Database,
      status: health.postgresConnected ? "Connected" : "Offline",
      ok: health.postgresConnected && health.pgvectorEnabled,
      detail: `pgvector: ${health.pgvectorEnabled ? "Active" : "Missing"} · ${health.staysCount} stays · ${health.bookingsCount} bookings`,
    },
    {
      title: "Redis Status",
      icon: Zap,
      status: health.redisConnected ? "Connected" : "Offline",
      ok: health.redisConnected,
      detail: `PING: ${health.redisLatencyMs ?? "—"} ms · RPM: ${health.rpmUsed}/${health.rpmLimit}`,
    },
    {
      title: "SMTP / Email Provider",
      icon: Mail,
      status: health.emailConfigured ? `${health.emailProvider} Configured` : "Unconfigured",
      ok: health.emailConfigured,
      detail: health.emailConfigured ? "Resend API & sender ready" : "Set RESEND_API_KEY in .env",
    },
    {
      title: "API Health",
      icon: Activity,
      status: health.fastapiStatus === "healthy" ? "200 OK" : "Degraded",
      ok: health.fastapiStatus === "healthy",
      detail: `${health.usersCount} users · ${health.itinerariesCount} itineraries`,
    },
  ];

  const workerEntries = Object.entries(health.workers || {});
  const failedWorkers = workerEntries.filter(
    ([, w]) => (w.consecutive_failures || 0) > 0 || Boolean(w.last_error)
  );

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((c) => {
          const Icon = c.icon;
          return (
            <div key={c.title} className="rounded-2xl border border-[#E7E5E4] bg-white p-5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#78716C]">
                  {c.title}
                </span>
                <Icon className="h-4 w-4 text-[#E84C3D]" />
              </div>
              <div className="mt-3 flex items-center gap-2">
                <span
                  className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    c.ok
                      ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                      : "bg-amber-50 text-amber-700 ring-1 ring-amber-200"
                  }`}
                >
                  {c.status}
                </span>
              </div>
              <p className="mt-2 text-xs text-[#57534E]">{c.detail}</p>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <div className="rounded-2xl border border-[#E7E5E4] bg-white p-5">
          <div className="flex items-center justify-between">
            <h3 className="font-[family-name:var(--font-serif)] text-base font-bold text-[#1C1917]">
              Background Workers Monitor
            </h3>
            <span className="text-xs text-[#78716C]">{workerEntries.length} tracked</span>
          </div>
          {workerEntries.length === 0 ? (
            <p className="mt-3 text-xs text-[#78716C]">
              Worker telemetry available when backend lifespan is active.
            </p>
          ) : (
            <div className="mt-3 space-y-2">
              {workerEntries.map(([name, info]) => (
                <div
                  key={name}
                  className="flex items-center justify-between rounded-xl bg-[#FAF8F5] px-3.5 py-2.5 text-xs"
                >
                  <div>
                    <p className="font-semibold text-[#1C1917]">{name}</p>
                    <p className="text-[11px] text-[#78716C]">
                      Failures: {info.consecutive_failures ?? 0}
                    </p>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                      info.status === "healthy" || info.running
                        ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                        : "bg-amber-50 text-amber-700 ring-1 ring-amber-200"
                    }`}
                  >
                    {info.status || (info.running ? "running" : "stopped")}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-[#E7E5E4] bg-white p-5">
          <div className="flex items-center justify-between">
            <h3 className="font-[family-name:var(--font-serif)] text-base font-bold text-[#1C1917]">
              Recent Errors & Failed Tasks
            </h3>
            <AlertCircle className="h-4 w-4 text-[#E84C3D]" />
          </div>
          {failedWorkers.length === 0 ? (
            <div className="mt-3 rounded-xl bg-emerald-50/70 p-4 text-xs text-emerald-800 ring-1 ring-emerald-200">
              No recent background worker errors or failed system tasks detected.
            </div>
          ) : (
            <div className="mt-3 space-y-2">
              {failedWorkers.map(([name, info]) => (
                <div
                  key={name}
                  className="rounded-xl bg-rose-50 p-3 text-xs text-rose-800 ring-1 ring-rose-200"
                >
                  <p className="font-semibold">{name}</p>
                  <p className="text-[11px]">{info.last_error || "Consecutive failure recorded"}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
