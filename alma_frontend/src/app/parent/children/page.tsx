"use client";

import { apiError } from "@/lib/api-error";
import { deferRequest } from "@/lib/defer-request";
import type { LinkedChildSummary } from "@/types/Parent.type";
import { getProfileImageUrl } from "@/app/_Context/AuthContext";

import React, { useEffect, useState, useRef } from "react";
import Link from "next/link";
import api from "@/services/api";
import { toast } from "sonner";
import { Check, AlertCircle, Plus, Loader2, Flame, BookOpen, Award } from "lucide-react";

export default function MyChildrenPage() {
  const [children, setChildren] = useState<LinkedChildSummary[]>([]);
  const [loading, setLoading] = useState(true);

  // Link child form state (student code or child email — no verification blocker)
  const [identifier, setIdentifier] = useState("");
  const [linking, setLinking] = useState(false);
  const [unlinkingId, setUnlinkingId] = useState<string | null>(null);

  // Feedback banners
  const [successMsg, setSuccessMsg] = useState<{ name: string } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);

  const loadChildren = async () => {
    setLoading(true);
    try {
      const res = await api.get("/parents/children");
      setChildren(Array.isArray(res.data?.data) ? res.data.data : []);
    } catch {
      setChildren([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    return deferRequest(() => {
      loadChildren();
    });
  }, []);

  const handleLinkChild = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = identifier.trim();
    if (!trimmed) {
      setErrorMsg("Enter your child's student code or email address.");
      return;
    }

    setLinking(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const payload = trimmed.includes("@")
        ? { child_email: trimmed, identifier: trimmed }
        : { student_code: trimmed, identifier: trimmed };

      const res = await api.post("/parents/link-child", payload);
      const linkedChild = res.data?.data?.child;
      const linkedName =
        `${linkedChild?.first_name || ""} ${linkedChild?.last_name || ""}`.trim() || trimmed;

      setSuccessMsg({ name: linkedName });
      toast.success(`${linkedName} linked to your account!`);
      setIdentifier("");
      await loadChildren();
    } catch (err: unknown) {
      const msg = apiError(err, "Could not find a student with that code or email.");
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setLinking(false);
    }
  };

  const handleUnlink = async (childId: string, name: string) => {
    if (!confirm(`Are you sure you want to unlink ${name}?`)) return;

    setUnlinkingId(childId);
    try {
      await api.post("/parents/unlink-child", { child_id: childId });
      toast.success(`Unlinked ${name}`);
      setChildren((prev) => prev.filter((c) => (c._id || c.student_id) !== childId));
    } catch (err: unknown) {
      toast.error(apiError(err, "Failed to unlink child"));
    } finally {
      setUnlinkingId(null);
    }
  };

  const initials = (first?: string, last?: string) => {
    const f = (first || "").trim();
    const l = (last || "").trim();
    if (!f && !l) return "ST";
    return `${f[0] || ""}${l[0] || ""}`.toUpperCase();
  };

  return (
    <div className="p-6 md:p-10 max-w-7xl mx-auto space-y-8 select-none">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl md:text-4xl font-extrabold tracking-tight text-[#10292e]">
            My children
          </h1>
          <p className="text-sm md:text-base text-[#607274] mt-1 font-medium">
            Manage the student accounts connected to your parent portal.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Column: Linked Children List */}
        <div className="lg:col-span-7 bg-white rounded-3xl p-6 md:p-8 border border-[#ece8de] shadow-2xs">
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-2.5">
              <h2 className="text-xl font-extrabold text-[#10292e]">Linked children</h2>
              <span className="bg-[#e6f5f2] text-[#118a80] text-xs font-bold px-2.5 py-0.5 rounded-full">
                {children.length}
              </span>
            </div>

            <button
              onClick={() => inputRef.current?.focus()}
              className="flex items-center gap-1.5 bg-[#ffa11f] hover:bg-[#ff9505] text-[#10292e] text-xs font-extrabold px-3.5 py-2 rounded-full transition-colors cursor-pointer shadow-xs"
            >
              <Plus size={14} />
              <span>Link a child</span>
            </button>
          </div>

          <div className="space-y-4">
            {loading ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 className="w-6 h-6 animate-spin text-[#ffa11f]" />
              </div>
            ) : children.length === 0 ? (
              <div className="text-center py-10 bg-[#faf8f5] rounded-2xl border border-dashed border-[#e8eeea]">
                <p className="text-sm text-[#7f9092] font-medium">No children linked yet.</p>
                <p className="text-xs text-[#a0afb1] mt-1">
                  Enter your child&apos;s Student Code or email on the right to connect instantly.
                </p>
              </div>
            ) : (
              children.map((child) => {
                const cid = child._id || child.student_id;
                const fullName = `${child.first_name} ${child.last_name}`.trim();
                const avatarUrl = getProfileImageUrl(child.profile_image);
                return (
                  <div
                    key={cid}
                    className="flex flex-col sm:flex-row sm:items-center justify-between p-4 sm:p-5 rounded-2xl bg-[#fffcf7] border border-[#f0ede4] gap-4"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="w-12 h-12 rounded-full overflow-hidden flex items-center justify-center font-black text-sm shrink-0 bg-[#e2f7ed] text-[#118a80]">
                        {avatarUrl ? (
                          <img src={avatarUrl} alt={fullName} className="w-full h-full object-cover" />
                        ) : (
                          initials(child.first_name, child.last_name)
                        )}
                      </div>
                      <div className="min-w-0">
                        <h3 className="font-extrabold text-base text-[#10292e] truncate">{fullName}</h3>
                        <p className="text-xs text-[#7f9092] mt-0.5 truncate">
                          {child.student_code || "Student"}
                          {child.grade_level ? ` · ${child.grade_level}` : ""}
                          {child.school_name ? ` · ${child.school_name}` : ""}
                        </p>
                        <div className="flex items-center gap-3 mt-1.5 text-[11px] font-bold text-[#607274] flex-wrap">
                          <span className="inline-flex items-center gap-1">
                            <Flame size={12} className="text-[#ffa11f]" />
                            {child.current_streak ?? 0}-day streak
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <BookOpen size={12} className="text-[#118a80]" />
                            {child.lessons_completed ?? 0} lessons
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Award size={12} className="text-[#3b82f6]" />
                            Level {child.level ?? 1}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                      <Link
                        href={`/parent/progress?childId=${cid}`}
                        className="px-4 py-1.5 rounded-full bg-[#ffa11f] hover:bg-[#ff9505] text-[#10292e] text-xs font-extrabold transition-colors"
                      >
                        Progress
                      </Link>
                      <button
                        disabled={unlinkingId === cid}
                        onClick={() => handleUnlink(cid, fullName)}
                        className="px-4 py-1.5 rounded-full border border-[#10292e] text-[#10292e] text-xs font-bold hover:bg-red-50 hover:border-red-500 hover:text-red-600 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {unlinkingId === cid ? "..." : "Unlink"}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right Column: Link A Child Form */}
        <div className="lg:col-span-5 bg-white rounded-3xl p-6 md:p-8 border border-[#ece8de] shadow-2xs space-y-6">
          <div>
            <h2 className="text-xl font-extrabold text-[#10292e]">Link a child</h2>
            <p className="text-xs text-[#7f9092] mt-1 font-medium">
              Connect any registered student directly using their Student Code or email address.
            </p>
          </div>

          <form onSubmit={handleLinkChild} className="space-y-4">
            <div>
              <label
                htmlFor="child-identifier"
                className="text-xs font-bold text-[#10292e] block mb-1.5"
              >
                Student code or email
              </label>
              <input
                id="child-identifier"
                ref={inputRef}
                type="text"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="STU-10001 or student@alma.edu"
                className="w-full px-4 py-3 rounded-2xl border border-[#e8eeea] bg-[#fafaf8] text-sm text-[#10292e] focus:outline-hidden focus:border-[#ffa11f] font-medium"
              />
            </div>

            <p className="text-xs text-[#8a999b] leading-relaxed">
              Your child&apos;s student code is visible on their ALMA profile page. Once linked, their
              progress, activity, courses, and achievements sync automatically.
            </p>

            <button
              type="submit"
              disabled={linking}
              className="w-full py-3.5 rounded-2xl bg-[#ffa11f] hover:bg-[#ff9505] text-[#10292e] font-extrabold text-sm transition-colors cursor-pointer shadow-xs flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {linking ? <Loader2 size={18} className="animate-spin" /> : null}
              <span>{linking ? "Linking..." : "Link child"}</span>
            </button>
          </form>

          {/* Success Banner */}
          {successMsg && (
            <div className="p-4 rounded-2xl bg-[#e6f7ef] border border-[#b2e5cb] text-[#0d7d59] flex items-start gap-3">
              <Check size={18} className="shrink-0 mt-0.5 text-[#0d7d59]" />
              <div>
                <p className="font-extrabold text-sm">Linked: {successMsg.name}</p>
                <p className="text-xs mt-0.5">
                  You can now view their dashboard, progress, and activity in real time.
                </p>
              </div>
            </div>
          )}

          {/* Error Banner */}
          {errorMsg && (
            <div className="p-4 rounded-2xl bg-[#fff1f2] border border-[#fecdd3] text-[#be123c] flex items-start gap-3">
              <AlertCircle size={18} className="shrink-0 mt-0.5 text-[#be123c]" />
              <div>
                <p className="font-extrabold text-sm">{errorMsg}</p>
                <p className="text-xs mt-0.5">
                  Double-check the student code or registered student email and try again.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
