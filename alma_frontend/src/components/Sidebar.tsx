"use client";
import { deferRequest } from "@/lib/defer-request";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import MangoIcon from "./MangoIcon";
import { useAuth, getProfileImageUrl } from "@/app/_Context/AuthContext";
import { useSidebar } from "@/app/_Context/SidebarContext";
import { NavigationDrawer, useMobileNavigation } from "@/components/ui/navigation-drawer";
import api from "@/services/api";
import { NOTIFY_UPDATED_EVENT } from "@/lib/notifications-events";
import {
  LayoutGrid,
  BookOpen,
  BookMarked,
  FileCheck,
  CheckSquare,
  Code2,
  Sparkles,
  Trophy,
  Award,
  User,
  MessageSquare,
  Menu,
  X,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Users,
  Mail,
  Bell,
  Settings,
  Compass,
} from "lucide-react";
import FriendsPopover from "./FriendsPopover";
import MessagesPopover from "./MessagesPopover";
import { useLiveChallenges } from "@/app/_Context/LiveChallengeContext";

interface NavItem {
  label: string;
  href: string;
  icon: React.ElementType;
  badge?: string | number;
}

interface NavSection {
  title: string;
  items: NavItem[];
}

interface NotificationFriendReq {
  _id: string;
  name: string;
  student_code?: string | null;
  grade_level?: string | null;
}

interface NotificationUnreadMsg {
  _id: string;
  sender_id: string;
  sender_name: string;
  student_code?: string | null;
  message?: string;
  created_at?: string | null;
}

interface NotificationsSummary {
  friend_requests_count: number;
  unread_messages_count: number;
  total_notifications: number;
  friend_requests: NotificationFriendReq[];
  unread_messages: NotificationUnreadMsg[];
}

const EMPTY_NOTIFICATIONS: NotificationsSummary = {
  friend_requests_count: 0,
  unread_messages_count: 0,
  total_notifications: 0,
  friend_requests: [],
  unread_messages: [],
};

function CountBadge({ count }: { count: number }) {
  if (!count || count <= 0) return null;
  return (
    <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#f25c78] text-white text-[9px] font-black flex items-center justify-center leading-none shadow-xs">
      {count > 99 ? "99+" : count}
    </span>
  );
}

const STUDENT_SECTIONS: NavSection[] = [
  {
    title: "LEARN",
    items: [
      { label: "Home", href: "/home", icon: LayoutGrid },
      { label: "Courses", href: "/courses", icon: BookOpen },
      { label: "My lessons", href: "/my-lessons", icon: BookMarked },
      { label: "Practice Arena", href: "/practice", icon: Code2 },
      { label: "Assessments", href: "/assessments", icon: FileCheck },
      { label: "Quizzes", href: "/quize", icon: CheckSquare },
    ],
  },
  {
    title: "GROW",
    items: [
      { label: "AI journey", href: "/ai-lesson", icon: Sparkles },
      { label: "Competition", href: "/compete", icon: Trophy },
      { label: "Achievements", href: "/achievements", icon: Award },
      { label: "Profile", href: "/profile", icon: User },
    ],
  },
  {
    title: "CONNECT",
    items: [
      { label: "Feeds", href: "/feeds", icon: Compass },
      { label: "Community", href: "/teachers", icon: MessageSquare },
    ],
  },
];

export default function Sidebar({ className = "" }: { className?: string }) {
  const pathname = usePathname();
  const { user, logout } = useAuth();
  const challengeFeed = useLiveChallenges();
  const incomingChallenges = (challengeFeed.data?.challenges.filter((room) => room.state === "invited" && room.invitee_id === room.me_id).length || 0) + (challengeFeed.data?.league_invitation_count || 0);
  const { isCollapsed, isAnimating, toggleCollapsed } = useSidebar();
  const { isOpen: mobileMenuOpen, close: closeMobileMenu, toggle: toggleMobileMenu } = useMobileNavigation(pathname);
  const [friendsPopoverOpen, setFriendsPopoverOpen] = useState(false);
  const [messagesPopoverOpen, setMessagesPopoverOpen] = useState(false);
  const [notificationsPopoverOpen, setNotificationsPopoverOpen] = useState(false);
  const [notifSummary, setNotifSummary] = useState<NotificationsSummary>(EMPTY_NOTIFICATIONS);

  const fetchNotifications = useCallback(async () => {
    if (user?.role !== "student") return;
    try {
      const res = await api.get("/students/notifications-summary");
      if (res.data?.success && res.data?.data) {
        setNotifSummary(res.data.data);
      }
    } catch {}
  }, [user?.role]);

  useEffect(() => {
    if (user?.role !== "student") return;
    const cancelInitial = deferRequest(fetchNotifications);
    const interval = setInterval(() => {
      if (!document.hidden) void fetchNotifications();
    }, 15000);
    const onFocus = () => void fetchNotifications();
    const onVisibility = () => {
      if (!document.hidden) void fetchNotifications();
    };
    const onUpdated = () => void fetchNotifications();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener(NOTIFY_UPDATED_EVENT, onUpdated);
    return () => {
      cancelInitial();
      clearInterval(interval);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener(NOTIFY_UPDATED_EVENT, onUpdated);
    };
  }, [user?.role, fetchNotifications]);

  const studentName =
    user?.name ||
    (user?.first_name ? `${user.first_name} ${user.last_name || ""}`.trim() : user?.email ? user.email.split("@")[0] : "");
  const studentCode = user?.student_code || "";
  const gradeLevel = user?.grade_level || "";

  const initials =
    studentName
      ? studentName
          .split(" ")
          .filter(Boolean)
          .map((n) => n[0])
          .slice(0, 2)
          .join("")
          .toUpperCase()
      : "ST";

  const isActive = (href: string) => {
    if (href === "/home") return pathname === "/home";
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  return (
    <>
      {/* Mobile Top Header */}
      <div className="lg:hidden fixed top-0 left-0 right-0 h-16 bg-white border-b border-[#e8eeea] flex items-center justify-between px-5 z-50 select-none shadow-xs">
        <Link href="/home" className="flex items-center gap-2">
          <MangoIcon size={28} animated />
          <span className="font-extrabold text-lg text-[#10292e]">ALMA</span>
          <span className="bg-[#dff0fa] text-[#2b88d8] text-[9px] font-black uppercase px-2 py-0.5 rounded-full ml-1">
            Student
          </span>
        </Link>

        <button
          onClick={toggleMobileMenu}
          className="p-2 rounded-xl text-[#10292e] hover:bg-[#fafaf8] border border-[#e8eeea] cursor-pointer"
          aria-label="Toggle Navigation"
          aria-expanded={mobileMenuOpen}
          aria-controls="student-navigation"
        >
          {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
      </div>

      {/* Mobile Drawer */}
      <NavigationDrawer open={mobileMenuOpen} onClose={closeMobileMenu} title="Student navigation" id="student-navigation">
          <div className="flex min-h-full flex-col justify-between">
            <div className="space-y-6">
              {STUDENT_SECTIONS.map((section) => (
                <div key={section.title} className="space-y-1">
                  <span className="text-[10px] font-bold text-[#8a999b] uppercase tracking-wider px-3 block">
                    {section.title}
                  </span>
                  {section.items.map((item) => {
                    const active = isActive(item.href);
                    const Icon = item.icon;
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={closeMobileMenu}
                        aria-current={active ? "page" : undefined}
                        className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-all ${
                          active
                            ? "bg-[#fff7ee] text-[#10292e] font-bold border-l-4 border-[#ffa11f]"
                            : "text-[#607274] hover:text-[#10292e] hover:bg-[#fafaf8] border-l-4 border-transparent"
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <Icon size={18} className={active ? "text-[#ffa11f]" : "text-[#8a999b]"} />
                          <span>{item.label}</span>
                        </div>
                        {item.badge !== undefined && item.badge !== null && (
                          <span className="w-5 h-5 rounded-full bg-[#ffa11f] text-[#10292e] text-[10px] font-black flex items-center justify-center">
                            {item.badge}
                          </span>
                        )}
                        {item.href === "/compete" && incomingChallenges > 0 && <CountBadge count={incomingChallenges} />}
                      </Link>
                    );
                  })}
                </div>
              ))}
            </div>

            <div className="pt-4 border-t border-[#e8eeea] mt-6">
              <p className="text-[11px] text-[#8a999b] mb-3 font-medium">Small steps. Bright futures.</p>
              <div className="flex items-center gap-3 p-2 rounded-xl bg-[#fafaf8]">
                <Link
                  href="/profile"
                  onClick={closeMobileMenu}
                  title="Profile settings"
                  className="w-9 h-9 rounded-full overflow-hidden bg-[#f3e8ff] text-[#9333ea] flex items-center justify-center font-bold text-xs border border-[#e9d5ff] shrink-0 hover:ring-2 hover:ring-[#118a80] transition-all cursor-pointer"
                >
                  {user?.profile_image ? (
                    <img
                      src={getProfileImageUrl(user.profile_image)}
                      alt={studentName}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    initials
                  )}
                </Link>
                <Link
                  href="/profile"
                  onClick={closeMobileMenu}
                  className="flex-1 min-w-0 hover:opacity-80 transition-opacity"
                >
                  <p className="text-xs font-bold text-[#10292e] truncate">{studentName}</p>
                  <p className="text-[10px] text-[#8a999b]">{studentCode} · {gradeLevel}</p>
                </Link>
                <button
                  onClick={() => logout()}
                  title="Log out"
                  className="p-1.5 text-[#8a999b] hover:text-red-500 rounded-lg hover:bg-white"
                >
                  <LogOut size={16} />
                </button>
              </div>

              {/* 4 Social / Quick action icons */}
              <div className="flex items-center justify-around pt-3 mt-2 border-t border-[#f0ede4]">
                <Link
                  href="/friends"
                  onClick={closeMobileMenu}
                  title="Friends & Requests"
                  className={`relative p-2 rounded-xl transition-colors cursor-pointer ${
                    friendsPopoverOpen
                      ? "bg-[#ffa11f]/20 text-[#10292e] font-bold"
                      : "text-[#7a8a8c] hover:text-[#10292e] hover:bg-[#f0ede4]"
                  }`}
                >
                  <Users size={18} />
                  <CountBadge count={notifSummary.friend_requests_count} />
                </Link>
                <Link
                  href="/messages"
                  onClick={closeMobileMenu}
                  title="Messages"
                  className={`relative p-2 rounded-xl transition-colors cursor-pointer ${
                    messagesPopoverOpen
                      ? "bg-[#ffa11f]/20 text-[#10292e] font-bold"
                      : "text-[#7a8a8c] hover:text-[#10292e] hover:bg-[#f0ede4]"
                  }`}
                >
                  <Mail size={18} />
                  <CountBadge count={notifSummary.unread_messages_count} />
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    closeMobileMenu();
                    setNotificationsPopoverOpen((prev) => !prev);
                    setFriendsPopoverOpen(false);
                    setMessagesPopoverOpen(false);
                    void fetchNotifications();
                  }}
                  title="Notifications"
                  className={`relative p-2 rounded-xl transition-colors cursor-pointer ${
                    notificationsPopoverOpen
                      ? "bg-[#ffa11f]/20 text-[#10292e] font-bold"
                      : "text-[#7a8a8c] hover:text-[#10292e] hover:bg-[#f0ede4]"
                  }`}
                >
                  <Bell size={18} />
                  <CountBadge count={notifSummary.total_notifications} />
                </button>
                <Link
                  href="/profile"
                  onClick={closeMobileMenu}
                  title="Settings"
                  className="p-2 rounded-xl text-[#7a8a8c] hover:text-[#10292e] hover:bg-[#f0ede4] transition-colors"
                >
                  <Settings size={18} />
                </Link>
              </div>
            </div>
          </div>
      </NavigationDrawer>

      {/* Desktop Sticky In-Flow Sidebar (Fitted to 100vh with no overflow/slide) */}
      <aside
        className={`hidden lg:flex flex-col justify-between select-none z-30 sticky top-0 h-screen shrink-0 bg-white border-r border-[#e8eeea] overflow-hidden ${
          isAnimating ? "transition-[width] duration-250 ease-in-out" : "transition-none"
        } ${
          isCollapsed ? "w-20" : "w-60"
        } ${className}`}
      >
        {/* Top Navigation Area - Compact so it fits on all screens */}
        <div className="min-h-0 flex-1 sidebar-tabs-slider py-4 px-3 space-y-4">
          {/* Header with Logo and Collapse/Expand Toggle */}
          <div
            className={`flex items-center ${
              isCollapsed ? "flex-col gap-2 justify-center" : "justify-between px-2"
            } pb-2 border-b border-[#f4f4f2]`}
          >
            <Link
              href="/home"
              className={`flex items-center gap-2 ${isCollapsed ? "justify-center" : ""}`}
              title="ALMA Student Portal"
            >
              <MangoIcon size={isCollapsed ? 26 : 28} animated />
              {!isCollapsed && (
                <>
                  <span className="font-black text-lg text-[#10292e] tracking-tight">ALMA</span>
                  <span className="bg-[#dff0fa] text-[#2b88d8] text-[9px] font-black uppercase px-1.5 py-0.5 rounded-md ml-0.5">
                    Student
                  </span>
                </>
              )}
            </Link>

            <button
              onClick={toggleCollapsed}
              title={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              className="p-1 rounded-lg text-[#8a999b] hover:text-[#10292e] hover:bg-[#f1f3f2] transition-colors cursor-pointer"
            >
              {isCollapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
            </button>
          </div>

          {/* Sections List */}
          {STUDENT_SECTIONS.map((section) => (
            <div key={section.title} className="space-y-0.5">
              {!isCollapsed && (
                <span className="text-[10px] font-black text-[#8a999b] uppercase tracking-wider px-2.5 block mb-1">
                  {section.title}
                </span>
              )}
              {isCollapsed && (
                <div className="w-full flex justify-center my-1">
                  <span className="w-6 h-[1px] bg-[#e8eeea]" />
                </div>
              )}

              <nav className="space-y-0.5">
                {section.items.map((item) => {
                  const active = isActive(item.href);
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      title={isCollapsed ? item.label : undefined}
                      className={`relative flex items-center ${
                        isCollapsed
                          ? "justify-center p-2 rounded-xl"
                          : "justify-between px-3 py-2.5 rounded-xl"
                      } text-sm ${
                        isAnimating ? "transition-colors duration-150" : "transition-none"
                      } ${
                        active
                          ? "bg-[#fff7ee] text-[#10292e] font-black border-l-4 border-[#ffa11f]"
                          : "text-[#607274] hover:text-[#10292e] hover:bg-[#fafaf8] border-l-4 border-transparent font-medium"
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <Icon
                          size={18}
                          className={active ? "text-[#ffa11f]" : "text-[#7f9092]"}
                        />
                        {!isCollapsed && <span className="font-semibold text-sm">{item.label}</span>}
                      </div>

                      {/* Badge indicator */}
                      {item.href === "/compete" && incomingChallenges > 0 && <CountBadge count={incomingChallenges} />}
                      {item.badge !== undefined && item.badge !== null &&
                        (isCollapsed ? (
                          <span className="absolute top-1 right-1 w-3.5 h-3.5 rounded-full bg-[#ffa11f] text-[#10292e] text-[8px] font-black flex items-center justify-center shadow-xs">
                            {item.badge}
                          </span>
                        ) : (
                          <span className="w-4 h-4 rounded-full bg-[#ffa11f] text-[#10292e] text-[9px] font-black flex items-center justify-center">
                            {item.badge}
                          </span>
                        ))}
                    </Link>
                  );
                })}
              </nav>
            </div>
          ))}
        </div>

        {/* Bottom Student Profile Card with integrated action icons */}
        <div className="p-2 border-t border-[#f0ede4] bg-white relative shrink-0">
          <div
            className={`rounded-2xl bg-[#fafaf8] border border-[#f0ede4] transition-all ${
              isCollapsed ? "p-1.5 flex flex-col items-center gap-1" : "p-2"
            }`}
          >
            {/* User row: Avatar + Name + Logout */}
            <div className={`flex items-center ${isCollapsed ? "justify-center" : "gap-2"}`}>
              <Link
                href="/profile"
                title={`Profile settings · ${studentName} (${studentCode} · ${gradeLevel})`}
                className="w-7 h-7 rounded-full overflow-hidden bg-[#f3e8ff] text-[#9333ea] flex items-center justify-center font-black text-[11px] border border-[#e9d5ff] shrink-0 hover:ring-2 hover:ring-[#118a80] transition-all cursor-pointer"
              >
                {user?.profile_image ? (
                  <img
                    src={getProfileImageUrl(user.profile_image)}
                    alt={studentName}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  initials
                )}
              </Link>

              {!isCollapsed && (
                <Link href="/profile" className="flex-1 min-w-0 hover:opacity-80 transition-opacity">
                  <p className="text-xs font-black text-[#10292e] truncate leading-tight">{studentName}</p>
                  <p className="text-[10px] text-[#8a999b] truncate leading-tight">{studentCode} · {gradeLevel}</p>
                </Link>
              )}

              {!isCollapsed && (
                <button
                  onClick={() => logout()}
                  title="Log out"
                  className="text-[#a0afb1] hover:text-red-500 p-1 rounded-lg hover:bg-white transition-colors cursor-pointer shrink-0"
                >
                  <LogOut size={14} />
                </button>
              )}
            </div>

            {/* Icons row: Friends, Messages, Notifications, Settings right here */}
            {!isCollapsed ? (
              <div className="flex items-center justify-between pt-1.5 mt-1.5 border-t border-[#f0ede4]">
                <button
                  data-popover-trigger="friends"
                  onClick={() => {
                    setFriendsPopoverOpen((prev) => !prev);
                    setMessagesPopoverOpen(false);
                    setNotificationsPopoverOpen(false);
                  }}
                  title="Friends & Requests"
                  className={`relative p-1.5 rounded-lg transition-colors cursor-pointer ${
                    friendsPopoverOpen
                      ? "bg-[#ffa11f]/20 text-[#10292e] font-bold"
                      : "text-[#7a8a8c] hover:text-[#10292e] hover:bg-[#f0ede4]"
                  }`}
                >
                  <Users size={15} />
                  <CountBadge count={notifSummary.friend_requests_count} />
                </button>
                <button
                  data-popover-trigger="messages"
                  onClick={() => {
                    setMessagesPopoverOpen((prev) => !prev);
                    setFriendsPopoverOpen(false);
                    setNotificationsPopoverOpen(false);
                  }}
                  title="Messages"
                  className={`relative p-1.5 rounded-lg transition-colors cursor-pointer ${
                    messagesPopoverOpen
                      ? "bg-[#ffa11f]/20 text-[#10292e] font-bold"
                      : "text-[#7a8a8c] hover:text-[#10292e] hover:bg-[#f0ede4]"
                  }`}
                >
                  <Mail size={15} />
                  <CountBadge count={notifSummary.unread_messages_count} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNotificationsPopoverOpen((prev) => !prev);
                    setFriendsPopoverOpen(false);
                    setMessagesPopoverOpen(false);
                    void fetchNotifications();
                  }}
                  title="Notifications"
                  className={`relative p-1.5 rounded-lg transition-colors cursor-pointer ${
                    notificationsPopoverOpen
                      ? "bg-[#ffa11f]/20 text-[#10292e] font-bold"
                      : "text-[#7a8a8c] hover:text-[#10292e] hover:bg-[#f0ede4]"
                  }`}
                >
                  <Bell size={15} />
                  <CountBadge count={notifSummary.total_notifications} />
                </button>
                <Link
                  href="/profile"
                  title="Settings"
                  className="p-1.5 rounded-lg text-[#7a8a8c] hover:text-[#10292e] hover:bg-[#f0ede4] transition-colors"
                >
                  <Settings size={15} />
                </Link>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-1 pt-1 mt-1 border-t border-[#f0ede4]">
                <button
                  data-popover-trigger="friends"
                  onClick={() => {
                    setFriendsPopoverOpen((prev) => !prev);
                    setMessagesPopoverOpen(false);
                    setNotificationsPopoverOpen(false);
                  }}
                  title="Friends & Requests"
                  className={`relative p-1.5 rounded-lg transition-colors cursor-pointer ${
                    friendsPopoverOpen
                      ? "bg-[#ffa11f]/20 text-[#10292e] font-bold"
                      : "text-[#7a8a8c] hover:text-[#10292e] hover:bg-[#f0ede4]"
                  }`}
                >
                  <Users size={14} />
                  <CountBadge count={notifSummary.friend_requests_count} />
                </button>
                <button
                  data-popover-trigger="messages"
                  onClick={() => {
                    setMessagesPopoverOpen((prev) => !prev);
                    setFriendsPopoverOpen(false);
                    setNotificationsPopoverOpen(false);
                  }}
                  title="Messages"
                  className={`relative p-1.5 rounded-lg transition-colors cursor-pointer ${
                    messagesPopoverOpen
                      ? "bg-[#ffa11f]/20 text-[#10292e] font-bold"
                      : "text-[#7a8a8c] hover:text-[#10292e] hover:bg-[#f0ede4]"
                  }`}
                >
                  <Mail size={14} />
                  <CountBadge count={notifSummary.unread_messages_count} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNotificationsPopoverOpen((prev) => !prev);
                    setFriendsPopoverOpen(false);
                    setMessagesPopoverOpen(false);
                    void fetchNotifications();
                  }}
                  title="Notifications"
                  className={`relative p-1.5 rounded-lg transition-colors cursor-pointer ${
                    notificationsPopoverOpen
                      ? "bg-[#ffa11f]/20 text-[#10292e] font-bold"
                      : "text-[#7a8a8c] hover:text-[#10292e] hover:bg-[#f0ede4]"
                  }`}
                >
                  <Bell size={14} />
                  <CountBadge count={notifSummary.total_notifications} />
                </button>
                <Link
                  href="/profile"
                  title="Settings"
                  className="p-1.5 rounded-lg text-[#7a8a8c] hover:text-[#10292e] hover:bg-[#f0ede4] transition-colors"
                >
                  <Settings size={14} />
                </Link>
                <button
                  onClick={() => logout()}
                  title="Log out"
                  className="text-[#a0afb1] hover:text-red-500 p-1 rounded-lg hover:bg-white transition-colors cursor-pointer mt-0.5"
                >
                  <LogOut size={14} />
                </button>
              </div>
            )}
          </div>

          {/* Friends Popover anchored above user card */}
          <FriendsPopover
            isOpen={friendsPopoverOpen}
            onClose={() => setFriendsPopoverOpen(false)}
            isCollapsed={isCollapsed}
          />

          {/* Messages Popover anchored above user card */}
          <MessagesPopover
            isOpen={messagesPopoverOpen}
            onClose={() => setMessagesPopoverOpen(false)}
            isCollapsed={isCollapsed}
          />

          {/* Live Notifications Popover */}
          {notificationsPopoverOpen && (
            <div
              role="dialog"
              aria-label="Notifications"
              className={`fixed bottom-4 left-4 z-[70] w-80 max-w-[calc(100vw-32px)] max-h-[calc(100dvh-32px)] bg-white rounded-2xl shadow-2xl border border-[#e8eeea] text-[#10292e] overflow-hidden flex flex-col ${
                isCollapsed ? "lg:left-20" : "lg:left-60"
              }`}
              style={{
                boxShadow: "0 10px 30px -5px rgba(16, 41, 46, 0.15), 0 0 1px 1px rgba(16, 41, 46, 0.05)",
              }}
            >
              <div className="flex items-center justify-between px-4 py-3 border-b border-[#f0ede4] bg-[#fafaf8]">
                <div className="flex items-center gap-2">
                  <Bell size={15} className="text-[#ffa11f]" />
                  <span className="text-xs font-black text-[#10292e]">Notifications</span>
                  {notifSummary.total_notifications > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-[#f25c78] text-white text-[10px] font-black">
                      {notifSummary.total_notifications}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setNotificationsPopoverOpen(false)}
                  className="p-1 text-[#8a999b] hover:text-[#10292e] rounded-lg cursor-pointer"
                >
                  <X size={14} />
                </button>
              </div>

              <div className="overflow-y-auto max-h-80 p-3 space-y-3">
                {notifSummary.total_notifications === 0 ? (
                  <p className="text-xs text-[#607274] text-center py-6">
                    You&apos;re all caught up! No pending requests or unread messages.
                  </p>
                ) : (
                  <>
                    {notifSummary.friend_requests.length > 0 && (
                      <div className="space-y-1.5">
                        <p className="text-[10px] font-black uppercase tracking-wider text-[#8a999b] px-1">
                          Friend Requests ({notifSummary.friend_requests_count})
                        </p>
                        {notifSummary.friend_requests.map((req) => (
                          <Link
                            key={req._id}
                            href="/friends"
                            onClick={() => setNotificationsPopoverOpen(false)}
                            className="flex items-center justify-between gap-2 rounded-xl border border-[#e8eeea] bg-[#fffaf0] px-3 py-2 hover:border-[#ffa11f] transition-colors"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-[#10292e] truncate">
                                {req.name}
                              </p>
                              <p className="text-[10px] text-[#607274]">Sent you a friend request</p>
                            </div>
                            <span className="text-[10px] font-black text-[#118a80] shrink-0">Review</span>
                          </Link>
                        ))}
                      </div>
                    )}

                    {notifSummary.unread_messages.length > 0 && (
                      <div className="space-y-1.5">
                        <p className="text-[10px] font-black uppercase tracking-wider text-[#8a999b] px-1">
                          Unread Messages ({notifSummary.unread_messages_count})
                        </p>
                        {notifSummary.unread_messages.map((msg) => (
                          <Link
                            key={msg.sender_id}
                            href={`/messages/${encodeURIComponent(msg.student_code || msg.sender_id)}`}
                            onClick={() => setNotificationsPopoverOpen(false)}
                            className="flex items-center justify-between gap-2 rounded-xl border border-[#e8eeea] bg-[#fafaf8] px-3 py-2 hover:border-[#118a80] transition-colors"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-[#10292e] truncate">
                                {msg.sender_name}
                              </p>
                              <p className="text-[10px] text-[#607274] truncate">
                                {msg.message || "New message"}
                              </p>
                            </div>
                            <span className="px-1.5 py-0.5 rounded-full bg-[#f25c78] text-white text-[10px] font-black shrink-0">
                              New
                            </span>
                          </Link>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
