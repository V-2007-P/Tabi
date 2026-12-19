"use client";

import { useMemo, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { paginateRecords, type AdminAuditLogRecord } from "@/lib/adminStore";

interface AdminAuditLogsSectionProps {
  auditLogs: AdminAuditLogRecord[];
  globalQuery: string;
  pageSize: number;
}

export function AdminAuditLogsSection({
  auditLogs,
  globalQuery,
  pageSize,
}: AdminAuditLogsSectionProps) {
  const [resultFilter, setResultFilter] = useState<string>("all");
  const [page, setPage] = useState(1);

  const filtered = useMemo(() => {
    const q = globalQuery.trim().toLowerCase();
    return auditLogs.filter((a) => {
      if (resultFilter !== "all" && a.result !== resultFilter) return false;
      if (!q) return true;
      return (
        a.adminEmail.toLowerCase().includes(q) ||
        a.action.toLowerCase().includes(q) ||
        a.targetType.toLowerCase().includes(q) ||
        a.targetId.toLowerCase().includes(q) ||
        (a.detail || "").toLowerCase().includes(q)
      );
    });
  }, [auditLogs, resultFilter, globalQuery]);

  const { slice, totalPages, safePage } = paginateRecords(filtered, page, pageSize);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E7E5E4] bg-white p-4">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1C1917]">
            <ShieldCheck className="h-4 w-4 text-[#E84C3D]" />
            Tamper-Resistant Admin Audit Trail
          </span>
          <select
            value={resultFilter}
            onChange={(e) => {
              setResultFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter audit logs by result"
            className="rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-3 py-1.5 text-xs font-medium text-[#1C1917]"
          >
            <option value="all">All Results ({auditLogs.length})</option>
            <option value="success">Success</option>
            <option value="rejected">Rejected</option>
            <option value="error">Error</option>
          </select>
        </div>

        <span className="text-xs text-[#78716C]">
          Showing <strong className="text-[#1C1917]">{filtered.length}</strong> audit events
        </span>
      </div>

      <div className="overflow-hidden rounded-2xl border border-[#E7E5E4] bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] text-left text-xs">
            <thead className="border-b border-[#E7E5E4] bg-[#FAF8F5] text-[11px] font-bold uppercase tracking-[0.08em] text-[#78716C]">
              <tr>
                <th className="px-4 py-3">Timestamp</th>
                <th className="px-4 py-3">Administrator</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Target</th>
                <th className="px-4 py-3">Result</th>
                <th className="px-4 py-3">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F5F5F4]">
              {slice.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-xs text-[#78716C]">
                    No administrative audit records yet.
                  </td>
                </tr>
              ) : (
                slice.map((a) => (
                  <tr key={a.id} className="hover:bg-[#FAF8F5]">
                    <td className="px-4 py-3 text-[#57534E]">
                      {new Date(a.createdAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-[#1C1917]">{a.adminEmail}</p>
                      <p className="font-[family-name:var(--font-mono)] text-[10px] text-[#78716C]">
                        {a.adminUserId ? a.adminUserId.slice(0, 8) : "system"}
                      </p>
                    </td>
                    <td className="px-4 py-3 font-[family-name:var(--font-mono)] text-[11px] font-semibold text-[#1C1917]">
                      {a.action}
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-full bg-[#FAF8F5] px-2 py-0.5 text-[10px] font-semibold text-[#57534E] ring-1 ring-[#E7E5E4]">
                        {a.targetType}
                      </span>
                      <span className="ml-1.5 font-[family-name:var(--font-mono)] text-[10px] text-[#78716C]">
                        {a.targetId}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase ${
                          a.result === "success"
                            ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                            : a.result === "rejected"
                            ? "bg-amber-50 text-amber-700 ring-1 ring-amber-200"
                            : "bg-rose-50 text-rose-700 ring-1 ring-rose-200"
                        }`}
                      >
                        {a.result}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-[#44403C]">{a.detail || "—"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between border-t border-[#E7E5E4] bg-[#FAF8F5] px-4 py-2.5 text-xs text-[#57534E]">
          <span>
            Page {safePage} of {totalPages}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded-lg border border-[#E7E5E4] bg-white px-2.5 py-1 disabled:opacity-40 cursor-pointer"
            >
              Prev
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="rounded-lg border border-[#E7E5E4] bg-white px-2.5 py-1 disabled:opacity-40 cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
