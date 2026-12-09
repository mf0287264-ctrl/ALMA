"use client";

import type {
  ChildProgress,
  LinkedChildSummary,
  ParentAchievement,
  ParentCheer,
} from "@/types/Parent.type";
import { deferRequest } from "@/lib/defer-request";
import { apiError } from "@/lib/api-error";

import React, { useEffect, useState } from "react";
import api from "@/services/api";
import { toast } from "sonner";
import { Trophy, Flame, Sparkles, Award, Zap, Heart } from "lucide-react";

interface AchievementItem {
  _id?: string;
  title: string;
  description?: string;
  badge_icon?: string;
  badge_color?: string;
  category: string;
  awarded_label: string;
}

export default function ParentAchievementsPage() {
  const [children, setChildren] = useState<LinkedChildSummary[]>([]);
  const [selectedChildId, setSelectedChildId] = useState<string>("");
  const [achievements, setAchievements] = useState<AchievementItem[]>([]);
  const [cheers, setCheers] = useState<ParentCheer[]>([]);
  const [cheerMessage, setCheerMessage] = useState("");
  const [stats, setStats] = useState({ earned: 0, current_streak: 0, longest_streak: 0 });
  const [sendingWellDone, setSendingWellDone] = useState(false);

  const loadChildren = async () => {
    try {
      const res = await api.get("/parents/children");
      const kids: LinkedChildSummary[] = Array.isArray(res.data?.data) ? res.data.data : [];
      setChildren(kids);
      if (kids.length > 0) {
        const requestedId =
          typeof window !== "undefined"
            ? new URLSearchParams(window.location.search).get("childId")
            : null;
        const matched = requestedId
          ? kids.find((k) => (k._id || k.student_id) === requestedId)
          : null;
        setSelectedChildId(matched ? matched._id || matched.student_id : kids[0]._id || kids[0].student_id);
      }
    } catch {
      setChildren([]);
    }
  };

  const loadAchievements = async (cid: string) => {
    try {
      const res = await api.get<{ data?: ChildProgress }>(`/parents/child/${cid}/progress`);
      const childData = res.data?.data;
      if (childData) {
        const list = Array.isArray(childData.achievements) ? childData.achievements : [];
        setStats({
          earned: list.length,
          current_streak: childData.current_streak ?? 0,
          longest_streak: childData.longest_streak ?? 0,
        });

        setAchievements(
          list.map((a: ParentAchievement) => ({
            ...a,
            awarded_label: a.awarded_at
              ? new Date(a.awarded_at).toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                })
              : "Recent",
          }))
        );
        setCheers(Array.isArray(childData.cheers) ? childData.cheers : []);
      }
    } catch {
      setAchievements([]);
      setCheers([]);
    }
  };

  useEffect(() => {
    return deferRequest(() => {
      loadChildren();
    });
  }, []);

  useEffect(() => {
    return deferRequest(() => {
      if (selectedChildId) {
        loadAchievements(selectedChildId);
      }
    });
  }, [selectedChildId]);

  const activeChild =
    children.find((c) => (c._id || c.student_id) === selectedChildId) || children[0];

  const childName = activeChild
    ? `${activeChild.first_name} ${activeChild.last_name}`
    : "Your child";

  const initials = (first?: string, last?: string) => {
    const f = (first || "").trim();
    const l = (last || "").trim();
    if (!f && !l) return "ST";
    return `${f[0] || ""}${l[0] || ""}`.toUpperCase();
  };

  const handleSendWellDone = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!selectedChildId) {
      toast.error("Link a child first to send encouragement.");
      return;
    }

    setSendingWellDone(true);
    try {
      const text =
        cheerMessage.trim() ||
        `Well done, ${activeChild?.first_name || "champ"}! So proud of your coding progress!`;
      const res = await api.post(`/parents/child/${selectedChildId}/cheer`, {
        message: text,
        achievement_title: achievements[0]?.title || null,
      });
      const savedCheer = res.data?.data;
      if (savedCheer) {
        setCheers((prev) => [savedCheer, ...prev]);
      }
      setCheerMessage("");
      toast.success(`Encouragement saved and sent to ${activeChild?.first_name || "your child"}!`);
    } catch (err: unknown) {
      toast.error(apiError(err, "Could not send encouragement. Please try again."));
    } finally {
      setSendingWellDone(false);
    }
  };

  const getArchColor = (color?: string, idx: number = 0) => {
    if (color && color.startsWith("bg-")) return `${color} border-white/30`;
    switch (color) {
      case "blue":
        return "bg-[#7ccbf0] border-[#55b3e2]";
      case "pink":
        return "bg-[#f25c78] border-[#e04562]";
      case "yellow":
        return "bg-[#fbc02d] border-[#f57f17]";
      case "teal":
        return "bg-[#118a80] border-[#0c6b63]";
      default:
        return idx % 2 === 0
          ? "bg-[#ffa11f] border-[#e68c10]"
          : "bg-[#118a80] border-[#0c6b63]";
    }
  };

  const renderBadgeIcon = (icon?: string) => {
    switch (icon) {
      case "award":
        return <Award size={20} />;
      case "sparkles":
        return <Sparkles size={20} />;
      case "flame":
        return <Flame size={20} />;
      case "zap":
        return <Zap size={20} />;
      default:
        return <Trophy size={20} />;
    }
  };

  return (
    <div className="p-6 md:p-10 max-w-7xl mx-auto space-y-8 select-none">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl md:text-4xl font-extrabold tracking-tight text-[#10292e]">
            Achievements
          </h1>
          <p className="text-sm md:text-base text-[#607274] mt-1 font-medium">
            Milestones and badges awarded to {childName}.
          </p>
        </div>
      </div>

      {/* Child Selector Pills */}
      {children.length > 0 && (
        <div className="flex items-center gap-3 flex-wrap">
          <span className="text-xs font-bold text-[#8a999b] uppercase tracking-wider">
            Viewing
          </span>
          {children.map((child) => {
            const cid = child._id || child.student_id;
            const isSelected = cid === (activeChild?._id || activeChild?.student_id);
            return (
              <button
                key={cid}
                onClick={() => setSelectedChildId(cid)}
                className={`flex items-center gap-2.5 px-3.5 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer ${
                  isSelected
                    ? "bg-[#fff7ee] text-[#10292e] border-2 border-[#ffa11f] shadow-xs"
                    : "bg-white text-[#607274] border border-[#e8eeea] hover:border-[#ffa11f]/60"
                }`}
              >
                <span className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-black bg-[#e2f7ed] text-[#118a80]">
                  {initials(child.first_name, child.last_name)}
                </span>
                <span>
                  {child.first_name} {child.last_name}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Top 3 Stat Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="bg-white rounded-3xl p-6 md:p-7 border border-[#ece8de] shadow-2xs">
          <span className="text-xs font-semibold text-[#7f9092]">Earned badges</span>
          <div className="mt-4">
            <span className="text-4xl font-extrabold text-[#10292e]">{stats.earned}</span>
          </div>
        </div>

        <div className="bg-white rounded-3xl p-6 md:p-7 border border-[#ece8de] shadow-2xs">
          <span className="text-xs font-semibold text-[#7f9092]">Current streak</span>
          <div className="mt-4 flex items-baseline gap-2">
            <span className="text-4xl font-extrabold text-[#10292e]">{stats.current_streak}</span>
            <span className="text-sm font-bold text-[#10292e]">days</span>
          </div>
        </div>

        <div className="bg-white rounded-3xl p-6 md:p-7 border border-[#ece8de] shadow-2xs">
          <span className="text-xs font-semibold text-[#7f9092]">Longest streak</span>
          <div className="mt-4 flex items-baseline gap-2">
            <span className="text-4xl font-extrabold text-[#10292e]">{stats.longest_streak}</span>
            <span className="text-sm font-bold text-[#10292e]">days</span>
          </div>
        </div>
      </div>

      {/* Grid of Achievement Cards or Empty State */}
      {achievements.length === 0 ? (
        <div className="bg-white rounded-3xl p-8 border border-[#ece8de] text-center">
          <Trophy className="w-10 h-10 text-[#ffa11f] mx-auto mb-3 opacity-60" />
          <h3 className="font-extrabold text-base text-[#10292e]">No achievements unlocked yet</h3>
          <p className="text-xs text-[#7f9092] mt-1 max-w-sm mx-auto">
            As {childName} completes lessons, masters coding concepts, and keeps up their daily
            streak, earned badges will appear here automatically.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {achievements.map((item, idx) => (
            <div
              key={item._id || item.title + idx}
              className="bg-white rounded-3xl p-5 md:p-6 border border-[#ece8de] shadow-2xs flex items-center gap-4 hover:border-[#ffa11f]/60 transition-colors"
            >
              <div
                className={`w-12 h-16 rounded-t-full rounded-b-md ${getArchColor(
                  item.badge_color,
                  idx
                )} border-2 flex items-center justify-center text-white shrink-0 shadow-xs`}
              >
                {renderBadgeIcon(item.badge_icon)}
              </div>

              <div className="flex-1 min-w-0">
                <h3 className="font-extrabold text-sm text-[#10292e] truncate">{item.title}</h3>
                {item.description && (
                  <p className="text-[11px] text-[#607274] mt-0.5 line-clamp-2">
                    {item.description}
                  </p>
                )}
                <p className="text-[11px] text-[#8a999b] mt-1">Earned {item.awarded_label}</p>
                <div className="mt-2">
                  <span className="bg-[#e6f5f2] text-[#118a80] text-[10px] font-bold px-2.5 py-0.5 rounded-full">
                    {item.category}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Bottom Card: Celebrate Together */}
      <div className="bg-white rounded-3xl p-6 md:p-8 border border-[#ece8de] shadow-2xs space-y-5">
        <div className="flex items-center gap-2">
          <Heart size={18} className="text-[#f25c78]" />
          <h2 className="text-lg font-extrabold text-[#10292e]">Celebrate together</h2>
        </div>

        <p className="text-xs md:text-sm text-[#7f9092] leading-relaxed max-w-2xl">
          Send a note of encouragement to celebrate {childName}&apos;s latest learning milestones.
        </p>

        <form onSubmit={handleSendWellDone} className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={cheerMessage}
            onChange={(e) => setCheerMessage(e.target.value)}
            maxLength={500}
            placeholder={`Write an encouraging note for ${activeChild?.first_name || "your child"}...`}
            className="flex-1 px-4 py-2.5 rounded-full border border-[#e8eeea] bg-[#fafaf8] text-sm text-[#10292e] focus:outline-hidden focus:border-[#ffa11f]"
          />
          <button
            type="submit"
            disabled={sendingWellDone || !selectedChildId}
            className="px-6 py-2.5 rounded-full bg-[#ffa11f] hover:bg-[#ff9505] text-[#10292e] text-xs font-extrabold transition-colors cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50 shrink-0"
          >
            <Sparkles size={14} />
            <span>{sendingWellDone ? "Sending..." : "Send a well done"}</span>
          </button>
        </form>

        {cheers.length > 0 && (
          <div className="pt-3 border-t border-[#f0ede4] space-y-2.5">
            <p className="text-xs font-bold text-[#8a999b] uppercase tracking-wider">
              Recent encouragement sent
            </p>
            {cheers.slice(0, 5).map((ch) => (
              <div
                key={ch._id}
                className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-[#fffcf7] border border-[#f0ede4]"
              >
                <p className="text-xs font-semibold text-[#10292e]">{ch.message}</p>
                <span className="text-[11px] text-[#8a999b] shrink-0">
                  {new Date(ch.created_at).toLocaleDateString("en-US", {
                    month: "short",
                    day: "numeric",
                  })}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
