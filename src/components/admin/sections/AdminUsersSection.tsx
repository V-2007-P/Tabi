"use client";

import { useMemo, useState } from "react";
import { ArrowUpDown, Eye } from "lucide-react";
import { paginateRecords, sortRecords, type AdminUserRecord } from "@/lib/adminStore";

interface AdminUsersSectionProps {
  users: AdminUserRecord[];
  globalQuery: string;
  pageSize: number;
  onInspectUser: (user: AdminUserRecord) => void;
  onUserAction?: (
    user: AdminUserRecord,
    action: "suspend" | "reactivate" | "soft_delete" | "restore"
  ) => void;
}

export function AdminUsersSection({
  users,
  globalQuery,
  pageSize,
  onInspectUser,
  onUserAction,
}: AdminUsersSectionProps) {
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [verifiedFilter, setVerifiedFilter] = useState<string>("all");
  const [countryFilter, setCountryFilter] = useState<string>("all");
  const [sortBy, setSortBy] = useState<"name" | "created" | "status">("created");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);

  const countries = useMemo(
    () => Array.from(new Set(users.map((u) => u.country))).sort(),
    [users]
  );

  const filtered = useMemo(() => {
    const q = globalQuery.trim().toLowerCase();
    const base = users.filter((u) => {
      if (statusFilter !== "all" && u.accountStatus !== statusFilter) return false;
      if (verifiedFilter === "verified" && !u.emailVerified) return false;
      if (verifiedFilter === "unverified" && u.emailVerified) return false;
      if (countryFilter !== "all" && u.country !== countryFilter) return false;
      if (!q) return true;
      return (
        u.fullName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.id.toLowerCase().includes(q) ||
        u.country.toLowerCase().includes(q)
      );
    });
    return sortRecords(base, sortDir, (u) => {
      if (sortBy === "name") return u.fullName;
      if (sortBy === "status") return u.accountStatus;
      return u.createdAt;
    });
  }, [users, globalQuery, statusFilter, verifiedFilter, countryFilter, sortBy, sortDir]);

  const { slice, totalPages, safePage } = paginateRecords(filtered, page, pageSize);

  const toggleSort = (col: "name" | "created" | "status") => {
    if (sortBy === col) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortBy(col);
      setSortDir("asc");
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E7E5E4] bg-white p-4">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by account status"
            className="rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-3 py-1.5 text-xs font-medium text-[#1C1917]"
          >
            <option value="all">All Account Statuses</option>
            <option value="active">Active</option>
            <option value="pending_verification">Pending Verification</option>
            <option value="suspended">Suspended</option>
            <option value="deleted">Deleted</option>
          </select>

          <select
            value={verifiedFilter}
            onChange={(e) => {
              setVerifiedFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by email verification"
            className="rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-3 py-1.5 text-xs font-medium text-[#1C1917]"
          >
            <option value="all">All Verification</option>
            <option value="verified">Email Verified</option>
            <option value="unverified">Unverified</option>
          </select>

          <select
            value={countryFilter}
            onChange={(e) => {
              setCountryFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by country"
            className="rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-3 py-1.5 text-xs font-medium text-[#1C1917]"
          >
            <option value="all">All Countries</option>
            {countries.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <span className="text-xs text-[#78716C]">
          Showing <strong className="text-[#1C1917]">{filtered.length}</strong> users
        </span>
      </div>

      <div className="overflow-hidden rounded-2xl border border-[#E7E5E4] bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] text-left text-xs">
            <thead className="border-b border-[#E7E5E4] bg-[#FAF8F5] text-[11px] font-bold uppercase tracking-[0.08em] text-[#78716C]">
              <tr>
                <th className="px-4 py-3">User ID</th>
                <th className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => toggleSort("name")}
                    className="inline-flex items-center gap-1 cursor-pointer hover:text-[#1C1917]"
                  >
                    Full Name <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-4 py-3">Email Address</th>
                <th className="px-4 py-3">Phone</th>
                <th className="px-4 py-3">Country</th>
                <th className="px-4 py-3">Verification</th>
                <th className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => toggleSort("status")}
                    className="inline-flex items-center gap-1 cursor-pointer hover:text-[#1C1917]"
                  >
                    Account Status <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-4 py-3">Currency</th>
                <th className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => toggleSort("created")}
                    className="inline-flex items-center gap-1 cursor-pointer hover:text-[#1C1917]"
                  >
                    Registered <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-4 py-3">Last Login</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F5F5F4]">
              {slice.map((u) => (
                <tr
                  key={u.id}
                  onClick={() => onInspectUser(u)}
                  className="cursor-pointer transition-colors hover:bg-[#FAF8F5]"
                >
                  <td className="px-4 py-3 font-[family-name:var(--font-mono)] text-[11px] text-[#78716C]">
                    {u.id.slice(0, 10)}
                  </td>
                  <td className="px-4 py-3 font-semibold text-[#1C1917]">
                    {u.fullName}
                    {u.origin === "sample" && (
                      <span className="ml-1.5 rounded bg-[#F5F5F4] px-1.5 py-0.5 text-[9px] font-medium text-[#78716C]">
                        Sample
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-[#44403C]">{u.email}</td>
                  <td className="px-4 py-3 text-[#57534E]">{u.phone || "—"}</td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    {u.countryFlag} {u.country}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                        u.emailVerified
                          ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                          : "bg-amber-50 text-amber-700 ring-1 ring-amber-200"
                      }`}
                    >
                      {u.emailVerified ? "Verified" : "Pending"}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                        u.accountStatus === "active"
                          ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                          : u.accountStatus === "deleted" || u.accountStatus === "suspended"
                          ? "bg-rose-50 text-rose-700 ring-1 ring-rose-200"
                          : "bg-amber-50 text-amber-700 ring-1 ring-amber-200"
                      }`}
                    >
                      {u.accountStatus.replace("_", " ")}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-[family-name:var(--font-mono)] font-semibold">
                    {u.preferredCurrency}
                  </td>
                  <td className="px-4 py-3 text-[#57534E]">
                    {new Date(u.createdAt).toLocaleDateString()}
                  </td>
                  <td className="px-4 py-3 text-[#57534E]">
                    {new Date(u.lastLoginAt).toLocaleDateString()}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      {onUserAction && u.origin === "live" && (
                        u.deletedAt || u.accountStatus === "deleted" ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onUserAction(u, "restore");
                            }}
                            className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                          >
                            Restore
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onUserAction(u, "soft_delete");
                            }}
                            className="rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
                          >
                            Delete
                          </button>
                        )
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onInspectUser(u);
                        }}
                        className="inline-flex items-center gap-1 rounded-full border border-[#E7E5E4] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#1C1917] hover:border-[#E84C3D] hover:text-[#E84C3D] cursor-pointer"
                      >
                        <Eye className="h-3 w-3" /> Inspect
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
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
