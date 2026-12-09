"use client";

import { apiError } from "@/lib/api-error";
import { deferRequest } from "@/lib/defer-request";

import React, { useState, useEffect, useRef, useMemo } from "react";
import Link from "next/link";
import TeacherSidebar from "@/components/TeacherSidebar";
import api from "@/services/api";
import { useAuth } from "@/app/_Context/AuthContext";
import {
  Users,
  Plus,
  Copy,
  Check,
  BookOpen,
  CheckSquare,
  MessageSquare,
  Search,
  Trash2,
  ExternalLink,
  Calendar,
  Clock,
  Send,
  Loader2,
  Sparkles,
  GraduationCap,
  UserPlus,
  Shield,
  Layers,
  Lock,
} from "lucide-react";
import { toast } from "sonner";

interface StudentItem {
  _id: string;
  first_name: string;
  last_name?: string;
  student_code?: string;
  email?: string;
  grade_level?: string;
  profile_image?: string | null;
}

interface CourseLessonBrief {
  _id: string;
  title: string;
  topic: string;
  duration_minutes: number;
  programming_language: string;
  status: string;
  group_only?: boolean;
}

interface GroupCourse {
  _id: string;
  title: string;
  description?: string;
  subject: string;
  grade_level: string;
  status?: string;
  group_id?: string | null;
  is_group_only?: boolean;
  lessons_count?: number;
  lessons?: CourseLessonBrief[];
}

interface GroupLesson {
  _id: string;
  title: string;
  topic: string;
  duration_minutes: number;
  programming_language: string;
  lesson_id?: string | null;
  course_id?: string | null;
  course_title?: string | null;
  group_only?: boolean;
  lesson_status?: string | null;
  created_at: string;
}

interface TaskSubmission {
  _id?: string;
  student_id: string;
  student_name: string;
  response_text?: string;
  submitted_at: string;
}

interface GroupTask {
  _id: string;
  title: string;
  description?: string;
  due_date?: string | null;
  lesson_id?: string | null;
  lesson_title?: string | null;
  course_id?: string | null;
  status: "assigned" | "completed";
  submissions?: TaskSubmission[];
  created_at: string;
}

interface GroupMessage {
  _id: string;
  sender_id: string;
  sender_name: string;
  sender_role: "teacher" | "student";
  sender_image?: string | null;
  message: string;
  created_at: string;
}

interface TeacherGroup {
  _id: string;
  name: string;
  description?: string;
  subject: string;
  grade_level: string;
  class_code: string;
  teacher_id: string | { _id: string };
  teacher_name: string;
  students: StudentItem[];
  courses: GroupCourse[];
  lessons: GroupLesson[];
  tasks: GroupTask[];
  messages: GroupMessage[];
  created_at: string;
}

interface ExistingLessonOption {
  _id: string;
  title?: string;
  topic: string;
  course_id?: string | null;
  programming_language?: string;
  target_duration_minutes?: number;
  status?: string;
  group_id?: string | null;
}

interface ExistingCourseOption {
  _id: string;
  title: string;
  subject?: string;
  grade_level?: string;
  status?: string;
  created_by?: string | null;
  group_id?: string | null;
}

export default function TeacherGroupsPage() {
  const { user } = useAuth();
  const [groups, setGroups] = useState<TeacherGroup[]>([]);
  const [availableLessons, setAvailableLessons] = useState<ExistingLessonOption[]>([]);
  const [availableCourses, setAvailableCourses] = useState<ExistingCourseOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"roster" | "courses" | "lessons" | "tasks" | "chat">("roster");

  // Modals state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showAddCourseModal, setShowAddCourseModal] = useState(false);
  const [showAddLessonModal, setShowAddLessonModal] = useState(false);
  const [showAddTaskModal, setShowAddTaskModal] = useState(false);
  const [showAddStudentModal, setShowAddStudentModal] = useState(false);

  // Create group form
  const [createForm, setCreateForm] = useState({
    name: "",
    subject: "Computer Science & Python",
    grade_level: "Grade 8",
    description: "",
  });
  const [isSubmittingGroup, setIsSubmittingGroup] = useState(false);

  // Add course to group modal state
  const [courseMode, setCourseMode] = useState<"create" | "existing">("create");
  const [selectedExistingCourseId, setSelectedExistingCourseId] = useState("");
  const [newCourseForm, setNewCourseForm] = useState({
    title: "",
    subject: "",
    grade_level: "",
    description: "",
  });
  const [courseGroupOnly, setCourseGroupOnly] = useState(true);
  const [courseIncludeLessons, setCourseIncludeLessons] = useState(true);
  const [selectedCourseLessonIds, setSelectedCourseLessonIds] = useState<string[]>([]);
  const [isSubmittingCourse, setIsSubmittingCourse] = useState(false);

  // Assign lesson modal state
  const [lessonMode, setLessonMode] = useState<"existing" | "custom">("existing");
  const [lessonSearch, setLessonSearch] = useState("");
  const [selectedLessonId, setSelectedLessonId] = useState("");
  const [targetCourseId, setTargetCourseId] = useState("");
  const [lessonGroupOnly, setLessonGroupOnly] = useState(true);
  const [lessonForm, setLessonForm] = useState({
    title: "",
    topic: "",
    duration_minutes: 15,
    programming_language: "Python",
  });
  const [isSubmittingLesson, setIsSubmittingLesson] = useState(false);

  // Assign task modal state
  const [taskForm, setTaskForm] = useState({
    title: "",
    description: "",
    due_date: "",
    lesson_id: "",
  });
  const [isSubmittingTask, setIsSubmittingTask] = useState(false);

  // Add student modal state
  const [studentIdentifier, setStudentIdentifier] = useState("");
  const [isSubmittingStudent, setIsSubmittingStudent] = useState(false);

  // Chat state
  const [chatInput, setChatInput] = useState("");
  const [isSendingMessage, setIsSendingMessage] = useState(false);
  const chatBottomRef = useRef<HTMLDivElement>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const fetchAll = async (selectId?: string) => {
    try {
      const [groupsRes, lessonsRes, coursesRes] = await Promise.all([
        api.get("/teacher-groups/my-groups"),
        api.get("/lessons?summary=true").catch(() => ({ data: { data: [] } })),
        api.get("/courses").catch(() => ({ data: { data: [] } })),
      ]);
      const list: TeacherGroup[] = groupsRes.data?.data || [];
      setGroups(list);
      setAvailableLessons(Array.isArray(lessonsRes.data?.data) ? lessonsRes.data.data : []);
      setAvailableCourses(Array.isArray(coursesRes.data?.data) ? coursesRes.data.data : []);
      if (selectId) {
        setSelectedGroupId(selectId);
      } else if (!selectedGroupId && list.length > 0) {
        setSelectedGroupId(list[0]._id);
      }
    } catch (err: unknown) {
      console.error("Failed to load teacher groups:", err);
      toast.error(apiError(err, "Failed to load class groups"));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    return deferRequest(() => {
      void fetchAll();
    });
  }, []);

  const activeGroup = groups.find((g) => g._id === selectedGroupId) || null;

  useEffect(() => {
    if (activeTab === "chat" && chatBottomRef.current) {
      chatBottomRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [activeGroup?.messages, activeTab]);

  const myOwnCourses = useMemo(() => {
    const attachedIds = new Set((activeGroup?.courses || []).map((c) => String(c._id)));
    return availableCourses.filter((c) => {
      const isMine =
        !c.created_by ||
        (user?._id && String(c.created_by) === String(user._id)) ||
        user?.role === "admin";
      return isMine && !attachedIds.has(String(c._id));
    });
  }, [availableCourses, activeGroup?.courses, user]);

  const filteredExistingLessons = useMemo(() => {
    const q = lessonSearch.trim().toLowerCase();
    return availableLessons.filter((l) => {
      if (!q) return true;
      return (
        (l.topic || "").toLowerCase().includes(q) ||
        (l.title || "").toLowerCase().includes(q) ||
        (l.programming_language || "").toLowerCase().includes(q)
      );
    });
  }, [availableLessons, lessonSearch]);

  const handleCopyCode = (code: string) => {
    navigator.clipboard.writeText(code);
    setCopiedCode(code);
    toast.success(`Class code ${code} copied! Share it with your students.`);
    setTimeout(() => setCopiedCode(null), 2500);
  };

  const openAddCourseModal = () => {
    setCourseMode(myOwnCourses.length > 0 ? "existing" : "create");
    setSelectedExistingCourseId(myOwnCourses[0]?._id || "");
    setNewCourseForm({
      title: "",
      subject: activeGroup?.subject || "Computer Science & Python",
      grade_level: activeGroup?.grade_level || "Grade 8",
      description: "",
    });
    setCourseGroupOnly(true);
    setCourseIncludeLessons(true);
    setSelectedCourseLessonIds([]);
    setShowAddCourseModal(true);
  };

  const openAddLessonModal = (preselectedCourseId = "") => {
    setLessonMode(availableLessons.length > 0 ? "existing" : "custom");
    setLessonSearch("");
    setSelectedLessonId("");
    setTargetCourseId(preselectedCourseId);
    setLessonGroupOnly(true);
    setLessonForm({
      title: "",
      topic: "",
      duration_minutes: 15,
      programming_language: "Python",
    });
    setShowAddLessonModal(true);
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createForm.name.trim()) {
      toast.error("Please enter a group name");
      return;
    }
    setIsSubmittingGroup(true);
    try {
      const res = await api.post("/teacher-groups", createForm);
      const newGroup = res.data?.data;
      toast.success(`Group "${newGroup?.name}" created with code ${newGroup?.class_code}!`);
      setShowCreateModal(false);
      setCreateForm({
        name: "",
        subject: "Computer Science & Python",
        grade_level: "Grade 8",
        description: "",
      });
      await fetchAll(newGroup?._id);
    } catch (err: unknown) {
      toast.error(apiError(err, "Failed to create group"));
    } finally {
      setIsSubmittingGroup(false);
    }
  };

  const handleAddStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeGroup || !studentIdentifier.trim()) return;
    setIsSubmittingStudent(true);
    try {
      const res = await api.post(`/teacher-groups/${activeGroup._id}/students`, {
        student_identifier: studentIdentifier.trim(),
      });
      const updated = res.data?.data;
      setGroups((prev) => prev.map((g) => (g._id === updated._id ? updated : g)));
      toast.success("Student enrolled successfully!");
      setStudentIdentifier("");
      setShowAddStudentModal(false);
    } catch (err: unknown) {
      toast.error(apiError(err, "Failed to add student. Ensure code/email is correct."));
    } finally {
      setIsSubmittingStudent(false);
    }
  };

  const handleRemoveStudent = async (studentId: string, studentName: string) => {
    if (!activeGroup) return;
    if (!confirm(`Are you sure you want to remove ${studentName} from this group?`)) return;
    try {
      const res = await api.delete(`/teacher-groups/${activeGroup._id}/students/${studentId}`);
      const updated = res.data?.data;
      setGroups((prev) => prev.map((g) => (g._id === updated._id ? updated : g)));
      toast.success(`${studentName} removed from class.`);
    } catch (err: unknown) {
      toast.error(apiError(err, "Failed to remove student"));
    }
  };

  const handleAddCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeGroup) return;
    if (courseMode === "existing" && !selectedExistingCourseId) {
      toast.error("Select a course to add to this group.");
      return;
    }
    if (courseMode === "create" && !newCourseForm.title.trim()) {
      toast.error("Enter a title for the new group course.");
      return;
    }

    setIsSubmittingCourse(true);
    try {
      const payload =
        courseMode === "existing"
          ? {
              course_id: selectedExistingCourseId,
              group_only: courseGroupOnly,
              include_lessons: courseIncludeLessons,
            }
          : {
              title: newCourseForm.title.trim(),
              subject: newCourseForm.subject.trim() || activeGroup.subject,
              grade_level: newCourseForm.grade_level.trim() || activeGroup.grade_level,
              description: newCourseForm.description.trim(),
              group_only: courseGroupOnly,
              include_lessons: true,
              lesson_ids: selectedCourseLessonIds,
            };

      const res = await api.post(`/teacher-groups/${activeGroup._id}/courses`, payload);
      const updated = res.data?.data;
      setGroups((prev) => prev.map((g) => (g._id === updated._id ? updated : g)));
      toast.success(
        courseGroupOnly
          ? "Course added and locked to this group only!"
          : "Course added to this class group!",
      );
      setShowAddCourseModal(false);
      await fetchAll(activeGroup._id);
    } catch (err: unknown) {
      toast.error(apiError(err, "Failed to add course to group"));
    } finally {
      setIsSubmittingCourse(false);
    }
  };

  const handleRemoveCourse = async (courseId: string, courseTitle: string) => {
    if (!activeGroup) return;
    if (!confirm(`Remove course "${courseTitle}" from this class group?`)) return;
    try {
      const res = await api.delete(`/teacher-groups/${activeGroup._id}/courses/${courseId}`);
      const updated = res.data?.data;
      setGroups((prev) => prev.map((g) => (g._id === updated._id ? updated : g)));
      toast.success(`Course "${courseTitle}" removed from group.`);
    } catch (err: unknown) {
      toast.error(apiError(err, "Failed to remove course"));
    }
  };

  const handleAddLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeGroup) return;
    if (lessonMode === "existing" && !selectedLessonId) {
      toast.error("Please select an existing lesson to assign.");
      return;
    }
    if (lessonMode === "custom" && !lessonForm.title.trim()) {
      toast.error("Please enter a lesson title.");
      return;
    }

    setIsSubmittingLesson(true);
    try {
      const payload =
        lessonMode === "existing"
          ? {
              lesson_id: selectedLessonId,
              course_id: targetCourseId || undefined,
              group_only: lessonGroupOnly,
            }
          : {
              ...lessonForm,
              course_id: targetCourseId || undefined,
              group_only: lessonGroupOnly,
            };

      const res = await api.post(`/teacher-groups/${activeGroup._id}/lessons`, payload);
      const updated = res.data?.data;
      setGroups((prev) => prev.map((g) => (g._id === updated._id ? updated : g)));
      toast.success(
        lessonGroupOnly
          ? "Lesson assigned exclusively to this class group!"
          : "Lesson assigned to class group!",
      );
      setShowAddLessonModal(false);
      await fetchAll(activeGroup._id);
    } catch (err: unknown) {
      toast.error(apiError(err, "Failed to assign lesson"));
    } finally {
      setIsSubmittingLesson(false);
    }
  };

  const handleRemoveLesson = async (lessonEntryId: string, lessonTitle: string) => {
    if (!activeGroup) return;
    if (!confirm(`Remove "${lessonTitle}" from this class group?`)) return;
    try {
      const res = await api.delete(`/teacher-groups/${activeGroup._id}/lessons/${lessonEntryId}`);
      const updated = res.data?.data;
      setGroups((prev) => prev.map((g) => (g._id === updated._id ? updated : g)));
      toast.success(`Removed "${lessonTitle}" from group.`);
    } catch (err: unknown) {
      toast.error(apiError(err, "Failed to remove lesson"));
    }
  };

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeGroup || !taskForm.title.trim()) return;
    setIsSubmittingTask(true);
    try {
      const res = await api.post(`/teacher-groups/${activeGroup._id}/tasks`, {
        title: taskForm.title.trim(),
        description: taskForm.description.trim(),
        due_date: taskForm.due_date || undefined,
        lesson_id: taskForm.lesson_id || undefined,
      });
      const updated = res.data?.data;
      setGroups((prev) => prev.map((g) => (g._id === updated._id ? updated : g)));
      toast.success("Task assigned to this class group!");
      setTaskForm({ title: "", description: "", due_date: "", lesson_id: "" });
      setShowAddTaskModal(false);
    } catch (err: unknown) {
      toast.error(apiError(err, "Failed to assign task"));
    } finally {
      setIsSubmittingTask(false);
    }
  };

  const handleToggleTaskStatus = async (task: GroupTask) => {
    if (!activeGroup) return;
    const nextStatus = task.status === "completed" ? "assigned" : "completed";
    try {
      const res = await api.patch(`/teacher-groups/${activeGroup._id}/tasks/${task._id}`, {
        status: nextStatus,
      });
      const updated = res.data?.data;
      setGroups((prev) => prev.map((g) => (g._id === updated._id ? updated : g)));
      toast.success(`Task marked as ${nextStatus}.`);
    } catch (err: unknown) {
      toast.error(apiError(err, "Failed to update task status"));
    }
  };

  const handleDeleteTask = async (task: GroupTask) => {
    if (!activeGroup) return;
    if (!confirm(`Delete task "${task.title}"?`)) return;
    try {
      const res = await api.delete(`/teacher-groups/${activeGroup._id}/tasks/${task._id}`);
      const updated = res.data?.data;
      setGroups((prev) => prev.map((g) => (g._id === updated._id ? updated : g)));
      toast.success(`Task "${task.title}" deleted.`);
    } catch (err: unknown) {
      toast.error(apiError(err, "Failed to delete task"));
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeGroup || !chatInput.trim()) return;
    const text = chatInput.trim();
    setChatInput("");
    setIsSendingMessage(true);
    try {
      const res = await api.post(`/teacher-groups/${activeGroup._id}/messages`, {
        message: text,
      });
      const newMsg = res.data?.data;
      setGroups((prev) =>
        prev.map((g) =>
          g._id === activeGroup._id
            ? { ...g, messages: [...(g.messages || []), newMsg] }
            : g,
        ),
      );
    } catch (err: unknown) {
      toast.error(apiError(err, "Failed to send message"));
    } finally {
      setIsSendingMessage(false);
    }
  };

  const toggleCourseLessonSelection = (lessonId: string) => {
    setSelectedCourseLessonIds((prev) =>
      prev.includes(lessonId) ? prev.filter((id) => id !== lessonId) : [...prev, lessonId],
    );
  };

  return (
    <div className="w-full min-h-screen flex bg-[#fff8ec]">
      <TeacherSidebar />

      <main className="flex-1 min-w-0 min-h-screen bg-[#fff8ec] px-4 sm:px-8 lg:px-10 pt-20 lg:pt-8 pb-16 flex flex-col">
        {/* Top Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-8">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-black uppercase tracking-wider text-[#ffa11f] bg-[#ffa11f]/15 px-2.5 py-1 rounded-full">
                Classroom Management
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black text-[#10292e] tracking-tight mt-1">
              Student Groups &amp; Classes
            </h1>
            <p className="text-sm font-medium text-[#607274] mt-1">
              Create student cohorts, assign group-only courses &amp; existing lessons, assign tasks, and chat with your students.
            </p>
          </div>

          <button
            onClick={() => setShowCreateModal(true)}
            className="inline-flex items-center justify-center gap-2 bg-[#ffa11f] hover:bg-[#ff9400] text-[#10292e] font-extrabold text-sm px-5 py-3 rounded-2xl transition-all shadow-xs cursor-pointer shrink-0"
          >
            <Plus size={18} strokeWidth={2.5} />
            <span>Create New Class Group</span>
          </button>
        </div>

        {loading ? (
          <div className="flex-1 flex flex-col items-center justify-center py-20 text-[#607274]">
            <Loader2 className="animate-spin text-[#ffa11f] mb-3" size={32} />
            <p className="text-sm font-semibold">Loading your class groups...</p>
          </div>
        ) : groups.length === 0 ? (
          <div className="bg-white rounded-3xl border border-[#e8eeea] p-12 text-center max-w-xl mx-auto my-auto shadow-xs">
            <div className="w-16 h-16 rounded-2xl bg-[#ffa11f]/15 text-[#ffa11f] flex items-center justify-center mx-auto mb-4">
              <Users size={32} />
            </div>
            <h2 className="text-xl font-bold text-[#10292e] mb-2">No Class Groups Yet</h2>
            <p className="text-sm text-[#607274] mb-6">
              Create your first student class group! You&apos;ll receive a unique class code that your students can enter to join your class, access group-exclusive courses and lessons, and complete tasks.
            </p>
            <button
              onClick={() => setShowCreateModal(true)}
              className="inline-flex items-center gap-2 bg-[#ffa11f] hover:bg-[#ff9400] text-[#10292e] font-extrabold text-sm px-6 py-3 rounded-2xl transition-all shadow-xs cursor-pointer"
            >
              <Plus size={18} />
              <span>Create Your First Class</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Column: Groups List */}
            <div className="lg:col-span-4 flex flex-col gap-3">
              <div className="flex items-center justify-between px-1">
                <span className="text-xs font-bold text-[#607274] uppercase tracking-wider">
                  Your Classes ({groups.length})
                </span>
                <span className="text-xs font-semibold text-[#ffa11f]">
                  {groups.reduce((acc, g) => acc + (g.students?.length || 0), 0)} Enrolled Students
                </span>
              </div>

              {groups.map((group) => {
                const isSelected = group._id === selectedGroupId;
                return (
                  <div
                    key={group._id}
                    onClick={() => setSelectedGroupId(group._id)}
                    className={`p-4 rounded-2xl border transition-all cursor-pointer relative ${
                      isSelected
                        ? "bg-white border-[#ffa11f] shadow-md ring-2 ring-[#ffa11f]/20"
                        : "bg-white/80 hover:bg-white border-[#e8eeea] hover:border-[#ccd7d3]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-md bg-[#10292e]/10 text-[#10292e]">
                            {group.grade_level}
                          </span>
                          <span className="text-[10px] font-bold text-[#607274]">
                            {group.subject}
                          </span>
                        </div>
                        <h3 className="text-base font-black text-[#10292e] truncate mt-1">
                          {group.name}
                        </h3>
                      </div>
                    </div>

                    <div className="mt-3 bg-[#fff8ec] border border-[#f3e5cb] rounded-xl px-3 py-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-[#607274]">
                          Class Code
                        </div>
                        <div className="font-mono text-xs sm:text-sm font-extrabold text-[#10292e] tracking-wider truncate">
                          {group.class_code}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleCopyCode(group.class_code);
                        }}
                        title="Copy code to share with students"
                        className="p-2 rounded-lg bg-white hover:bg-[#ffa11f] hover:text-[#10292e] border border-[#e8eeea] text-[#607274] transition-all cursor-pointer shadow-xs flex items-center gap-1 text-xs font-bold shrink-0"
                      >
                        {copiedCode === group.class_code ? (
                          <>
                            <Check size={14} className="text-emerald-600" />
                            <span className="text-[11px] text-emerald-700">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy size={14} />
                            <span className="text-[11px]">Copy</span>
                          </>
                        )}
                      </button>
                    </div>

                    <div className="mt-3 pt-3 border-t border-[#f0f4f2] grid grid-cols-4 gap-2 text-center text-xs">
                      <div>
                        <span className="block font-black text-[#10292e]">
                          {group.students?.length || 0}
                        </span>
                        <span className="text-[10px] font-semibold text-[#607274]">Students</span>
                      </div>
                      <div>
                        <span className="block font-black text-[#10292e]">
                          {group.courses?.length || 0}
                        </span>
                        <span className="text-[10px] font-semibold text-[#607274]">Courses</span>
                      </div>
                      <div>
                        <span className="block font-black text-[#10292e]">
                          {group.lessons?.length || 0}
                        </span>
                        <span className="text-[10px] font-semibold text-[#607274]">Lessons</span>
                      </div>
                      <div>
                        <span className="block font-black text-[#10292e]">
                          {group.tasks?.length || 0}
                        </span>
                        <span className="text-[10px] font-semibold text-[#607274]">Tasks</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Right Column: Selected Class Workspace */}
            <div className="lg:col-span-8 flex flex-col gap-4">
              {activeGroup ? (
                <div className="bg-white rounded-3xl border border-[#e8eeea] shadow-xs overflow-hidden flex flex-col">
                  {/* Class Header Banner */}
                  <div className="p-6 bg-gradient-to-r from-[#10292e] to-[#1c3e44] text-white">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                      <div>
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-xs font-bold bg-[#ffa11f] text-[#10292e] px-2.5 py-0.5 rounded-full">
                            {activeGroup.grade_level}
                          </span>
                          <span className="text-xs text-emerald-300 font-semibold">
                            {activeGroup.subject}
                          </span>
                        </div>
                        <h2 className="text-2xl font-black text-white tracking-tight">
                          {activeGroup.name}
                        </h2>
                        {activeGroup.description && (
                          <p className="text-xs text-white/80 mt-1 max-w-xl">
                            {activeGroup.description}
                          </p>
                        )}
                      </div>

                      <div className="bg-white/10 backdrop-blur-md border border-white/20 rounded-2xl p-3 sm:text-right shrink-0">
                        <div className="text-[10px] uppercase font-bold text-white/70">
                          Class Code for Students
                        </div>
                        <div className="flex items-center gap-2 mt-0.5 justify-start sm:justify-end">
                          <span className="font-mono text-sm sm:text-base font-black tracking-wider text-[#ffa11f]">
                            {activeGroup.class_code}
                          </span>
                          <button
                            onClick={() => handleCopyCode(activeGroup.class_code)}
                            className="p-1.5 rounded-lg bg-white/20 hover:bg-[#ffa11f] hover:text-[#10292e] text-white transition-all cursor-pointer"
                            title="Copy code"
                          >
                            {copiedCode === activeGroup.class_code ? (
                              <Check size={16} />
                            ) : (
                              <Copy size={16} />
                            )}
                          </button>
                        </div>
                        <div className="text-[10px] text-white/60 mt-0.5">
                          Students enter this to join
                        </div>
                      </div>
                    </div>

                    {/* Navigation Tabs */}
                    <div className="flex items-center gap-2 mt-6 pt-4 border-t border-white/10 overflow-x-auto">
                      <button
                        onClick={() => setActiveTab("roster")}
                        className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-extrabold transition-all cursor-pointer whitespace-nowrap ${
                          activeTab === "roster"
                            ? "bg-[#ffa11f] text-[#10292e] shadow-sm"
                            : "text-white/80 hover:text-white hover:bg-white/10"
                        }`}
                      >
                        <Users size={15} />
                        <span>Student Roster ({activeGroup.students?.length || 0})</span>
                      </button>

                      <button
                        onClick={() => setActiveTab("courses")}
                        className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-extrabold transition-all cursor-pointer whitespace-nowrap ${
                          activeTab === "courses"
                            ? "bg-[#ffa11f] text-[#10292e] shadow-sm"
                            : "text-white/80 hover:text-white hover:bg-white/10"
                        }`}
                      >
                        <Layers size={15} />
                        <span>Group Courses ({activeGroup.courses?.length || 0})</span>
                      </button>

                      <button
                        onClick={() => setActiveTab("lessons")}
                        className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-extrabold transition-all cursor-pointer whitespace-nowrap ${
                          activeTab === "lessons"
                            ? "bg-[#ffa11f] text-[#10292e] shadow-sm"
                            : "text-white/80 hover:text-white hover:bg-white/10"
                        }`}
                      >
                        <BookOpen size={15} />
                        <span>Class Lessons ({activeGroup.lessons?.length || 0})</span>
                      </button>

                      <button
                        onClick={() => setActiveTab("tasks")}
                        className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-extrabold transition-all cursor-pointer whitespace-nowrap ${
                          activeTab === "tasks"
                            ? "bg-[#ffa11f] text-[#10292e] shadow-sm"
                            : "text-white/80 hover:text-white hover:bg-white/10"
                        }`}
                      >
                        <CheckSquare size={15} />
                        <span>Tasks &amp; Work ({activeGroup.tasks?.length || 0})</span>
                      </button>

                      <button
                        onClick={() => setActiveTab("chat")}
                        className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-extrabold transition-all cursor-pointer whitespace-nowrap ${
                          activeTab === "chat"
                            ? "bg-[#ffa11f] text-[#10292e] shadow-sm"
                            : "text-white/80 hover:text-white hover:bg-white/10"
                        }`}
                      >
                        <MessageSquare size={15} />
                        <span>Class Chat ({activeGroup.messages?.length || 0})</span>
                      </button>
                    </div>
                  </div>

                  {/* Tab Body */}
                  <div className="p-6">
                    {/* TAB 1: ROSTER */}
                    {activeTab === "roster" && (
                      <div className="space-y-6">
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                          <div>
                            <h3 className="text-base font-black text-[#10292e]">
                              Enrolled Students
                            </h3>
                            <p className="text-xs text-[#607274]">
                              Students who joined via code {activeGroup.class_code} or added directly.
                            </p>
                          </div>
                          <button
                            onClick={() => setShowAddStudentModal(true)}
                            className="inline-flex items-center gap-1.5 bg-[#10292e] hover:bg-[#1b434b] text-white text-xs font-bold px-3.5 py-2 rounded-xl transition-all cursor-pointer shadow-xs self-start sm:self-auto"
                          >
                            <UserPlus size={15} />
                            <span>Add Student Direct</span>
                          </button>
                        </div>

                        {!activeGroup.students || activeGroup.students.length === 0 ? (
                          <div className="p-8 text-center bg-[#fafaf8] rounded-2xl border border-dashed border-[#ccd7d3]">
                            <GraduationCap className="mx-auto text-[#607274] mb-2" size={32} />
                            <p className="text-sm font-bold text-[#10292e]">No students enrolled yet</p>
                            <p className="text-xs text-[#607274] mt-1 max-w-sm mx-auto">
                              Give students your Class Code{" "}
                              <span className="font-mono font-bold text-[#10292e] bg-[#ffa11f]/20 px-1 rounded">
                                {activeGroup.class_code}
                              </span>
                              . When they enter it in their dashboard, they will appear here automatically!
                            </p>
                          </div>
                        ) : (
                          <div className="overflow-x-auto rounded-2xl border border-[#e8eeea]">
                            <table className="w-full text-left text-xs">
                              <thead className="bg-[#fafaf8] text-[#607274] uppercase text-[10px] font-extrabold border-b border-[#e8eeea]">
                                <tr>
                                  <th className="px-4 py-3">Student</th>
                                  <th className="px-4 py-3">Code / ID</th>
                                  <th className="px-4 py-3">Grade</th>
                                  <th className="px-4 py-3">Status</th>
                                  <th className="px-4 py-3 text-right">Actions</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[#e8eeea]">
                                {activeGroup.students.map((student) => (
                                  <tr key={student._id} className="hover:bg-[#fafaf8] transition-colors">
                                    <td className="px-4 py-3">
                                      <div className="flex items-center gap-2.5">
                                        <div className="w-8 h-8 rounded-full bg-[#10292e]/10 text-[#10292e] font-black text-xs flex items-center justify-center shrink-0">
                                          {student.first_name?.[0] || "S"}
                                        </div>
                                        <div>
                                          <div className="font-bold text-[#10292e]">
                                            {student.first_name} {student.last_name || ""}
                                          </div>
                                          <div className="text-[11px] text-[#607274]">
                                            {student.email || "student@alma.school"}
                                          </div>
                                        </div>
                                      </div>
                                    </td>
                                    <td className="px-4 py-3 font-mono font-bold text-[#10292e]">
                                      {student.student_code || "STU-001"}
                                    </td>
                                    <td className="px-4 py-3 text-[#607274] font-medium">
                                      {student.grade_level || activeGroup.grade_level}
                                    </td>
                                    <td className="px-4 py-3">
                                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md">
                                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                        Active
                                      </span>
                                    </td>
                                    <td className="px-4 py-3 text-right">
                                      <button
                                        onClick={() => handleRemoveStudent(student._id, student.first_name)}
                                        className="p-1.5 text-[#607274] hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                                        title="Remove student"
                                      >
                                        <Trash2 size={15} />
                                      </button>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    )}

                    {/* TAB 2: GROUP COURSES */}
                    {activeTab === "courses" && (
                      <div className="space-y-6">
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                          <div>
                            <h3 className="text-base font-black text-[#10292e] flex items-center gap-2">
                              <span>Group Courses</span>
                              <span className="inline-flex items-center gap-1 text-[10px] font-extrabold bg-[#e6f5f2] text-[#118a80] px-2 py-0.5 rounded-full">
                                <Lock size={10} /> Group-Only Visibility
                              </span>
                            </h3>
                            <p className="text-xs text-[#607274] mt-0.5">
                              Create a private course or attach an existing course to this group and add lessons visible only to students in this cohort.
                            </p>
                          </div>
                          <button
                            onClick={openAddCourseModal}
                            className="inline-flex items-center gap-1.5 bg-[#ffa11f] hover:bg-[#ff9400] text-[#10292e] text-xs font-extrabold px-4 py-2.5 rounded-xl transition-all cursor-pointer shadow-xs self-start sm:self-auto"
                          >
                            <Plus size={15} />
                            <span>Add Course to Group</span>
                          </button>
                        </div>

                        {!activeGroup.courses || activeGroup.courses.length === 0 ? (
                          <div className="p-8 text-center bg-[#fafaf8] rounded-2xl border border-dashed border-[#ccd7d3]">
                            <Layers className="mx-auto text-[#607274] mb-2" size={32} />
                            <p className="text-sm font-bold text-[#10292e]">No courses added to this group yet</p>
                            <p className="text-xs text-[#607274] mt-1 max-w-md mx-auto">
                              Add an existing course or create a new group-exclusive course. Courses locked to this group are hidden from students outside {activeGroup.name}.
                            </p>
                            <button
                              onClick={openAddCourseModal}
                              className="mt-4 inline-flex items-center gap-1.5 bg-[#ffa11f] text-[#10292e] font-extrabold text-xs px-4 py-2 rounded-xl shadow-xs cursor-pointer"
                            >
                              <Plus size={14} /> Add Course to Group
                            </button>
                          </div>
                        ) : (
                          <div className="space-y-4">
                            {activeGroup.courses.map((course) => (
                              <div
                                key={course._id}
                                className="p-5 rounded-2xl border border-[#e8eeea] bg-[#fafaf8] space-y-4"
                              >
                                <div className="flex flex-wrap items-start justify-between gap-3">
                                  <div>
                                    <div className="flex flex-wrap items-center gap-2 mb-1">
                                      {course.is_group_only && (
                                        <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-[#e6f5f2] text-[#118a80]">
                                          <Shield size={10} /> Visible Only to This Group
                                        </span>
                                      )}
                                      <span className="text-[11px] font-semibold text-[#607274]">
                                        {course.subject} · {course.grade_level}
                                      </span>
                                    </div>
                                    <h4 className="text-base font-black text-[#10292e]">
                                      {course.title}
                                    </h4>
                                    {course.description && (
                                      <p className="text-xs text-[#607274] mt-0.5">
                                        {course.description}
                                      </p>
                                    )}
                                  </div>

                                  <div className="flex flex-wrap items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => openAddLessonModal(course._id)}
                                      className="inline-flex items-center gap-1 rounded-xl bg-[#ffa11f] hover:bg-[#ff9400] px-3 py-1.5 text-[11px] font-extrabold text-[#10292e] cursor-pointer"
                                    >
                                      <Plus size={13} /> Add Existing Lesson
                                    </button>
                                    <Link
                                      href={`/teacher/ai-generation?courseId=${encodeURIComponent(course._id)}`}
                                      className="inline-flex items-center gap-1 rounded-xl border border-[#fae2b8] bg-[#fff8ec] px-3 py-1.5 text-[11px] font-bold text-[#a96310] hover:bg-[#fff3db]"
                                    >
                                      <Sparkles size={13} /> Generate AI Lesson
                                    </Link>
                                    <Link
                                      href={`/teacher/courses/${encodeURIComponent(course._id)}`}
                                      className="inline-flex items-center gap-1 rounded-xl border border-[#e8eeea] bg-white px-3 py-1.5 text-[11px] font-bold text-[#10292e] hover:border-[#118a80]"
                                    >
                                      <span>Manage</span>
                                      <ExternalLink size={12} />
                                    </Link>
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveCourse(course._id, course.title)}
                                      className="p-1.5 rounded-xl border border-[#e8eeea] bg-white text-[#607274] hover:text-red-600 hover:bg-red-50 cursor-pointer"
                                      title="Remove course from group"
                                    >
                                      <Trash2 size={14} />
                                    </button>
                                  </div>
                                </div>

                                {/* Lessons inside this group course */}
                                <div className="pt-3 border-t border-[#e8eeea] space-y-2">
                                  <div className="flex items-center justify-between text-[11px] font-bold text-[#607274]">
                                    <span>Lessons in this course ({course.lessons?.length || 0})</span>
                                  </div>
                                  {course.lessons && course.lessons.length > 0 ? (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                      {course.lessons.map((l) => (
                                        <div
                                          key={l._id}
                                          className="flex items-center justify-between gap-2 rounded-xl border border-[#e8eeea] bg-white px-3 py-2 text-xs"
                                        >
                                          <div className="min-w-0">
                                            <p className="font-bold text-[#10292e] truncate">{l.title}</p>
                                            <p className="text-[10px] text-[#607274]">
                                              {l.programming_language} · {l.duration_minutes}m ·{" "}
                                              <span
                                                className={
                                                  l.status === "published"
                                                    ? "text-emerald-700 font-bold"
                                                    : "text-[#a96310] font-bold"
                                                }
                                              >
                                                {l.status}
                                              </span>
                                            </p>
                                          </div>
                                          <Link
                                            href={`/teacher/lessons?lessonId=${encodeURIComponent(l._id)}&preview=1`}
                                            className="text-[11px] font-bold text-[#118a80] hover:underline shrink-0"
                                          >
                                            Preview
                                          </Link>
                                        </div>
                                      ))}
                                    </div>
                                  ) : (
                                    <p className="text-xs text-[#8a999b] italic">
                                      No lessons in this course yet. Click &ldquo;Add Existing Lesson&rdquo; or &ldquo;Generate AI Lesson&rdquo; above.
                                    </p>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* TAB 3: CLASS LESSONS */}
                    {activeTab === "lessons" && (
                      <div className="space-y-6">
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                          <div>
                            <h3 className="text-base font-black text-[#10292e]">
                              Assigned Class Lessons
                            </h3>
                            <p className="text-xs text-[#607274]">
                              Assign existing lessons directly to this cohort. Lessons marked Group-Only are visible exclusively to students in {activeGroup.name}.
                            </p>
                          </div>
                          <button
                            onClick={() => openAddLessonModal("")}
                            className="inline-flex items-center gap-1.5 bg-[#ffa11f] hover:bg-[#ff9400] text-[#10292e] text-xs font-extrabold px-4 py-2.5 rounded-xl transition-all cursor-pointer shadow-xs self-start sm:self-auto"
                          >
                            <Plus size={15} />
                            <span>Assign Existing Lesson</span>
                          </button>
                        </div>

                        {!activeGroup.lessons || activeGroup.lessons.length === 0 ? (
                          <div className="p-8 text-center bg-[#fafaf8] rounded-2xl border border-dashed border-[#ccd7d3]">
                            <BookOpen className="mx-auto text-[#607274] mb-2" size={32} />
                            <p className="text-sm font-bold text-[#10292e]">No lessons assigned yet</p>
                            <p className="text-xs text-[#607274] mt-1 max-w-sm mx-auto">
                              Pick from your existing lessons to assign to this cohort. Students in this group will see them immediately.
                            </p>
                            <button
                              onClick={() => openAddLessonModal("")}
                              className="mt-4 inline-flex items-center gap-1.5 bg-[#ffa11f] text-[#10292e] font-extrabold text-xs px-4 py-2 rounded-xl shadow-xs cursor-pointer"
                            >
                              <Plus size={14} /> Assign Existing Lesson
                            </button>
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            {activeGroup.lessons.map((lesson, idx) => (
                              <div
                                key={lesson._id || idx}
                                className="p-4 rounded-2xl border border-[#e8eeea] bg-[#fafaf8] hover:bg-white hover:border-[#ffa11f] transition-all flex flex-col justify-between"
                              >
                                <div>
                                  <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] font-bold text-[#607274] mb-1.5">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span className="bg-[#10292e]/10 text-[#10292e] px-2 py-0.5 rounded">
                                        {lesson.programming_language || "Python"}
                                      </span>
                                      {lesson.group_only && (
                                        <span className="inline-flex items-center gap-1 bg-[#e6f5f2] text-[#118a80] px-2 py-0.5 rounded text-[10px] font-black">
                                          <Lock size={10} /> Group Only
                                        </span>
                                      )}
                                      {lesson.lesson_status === "draft" && (
                                        <span className="bg-[#fff3db] text-[#a96310] px-2 py-0.5 rounded text-[10px] font-black">
                                          Draft (publish to show students)
                                        </span>
                                      )}
                                    </div>
                                    <span className="flex items-center gap-1">
                                      <Clock size={12} /> {lesson.duration_minutes || 15} mins
                                    </span>
                                  </div>
                                  <h4 className="text-sm font-extrabold text-[#10292e] mt-1">
                                    {lesson.title}
                                  </h4>
                                  <p className="text-xs text-[#607274] mt-0.5">
                                    Topic: {lesson.topic}
                                  </p>
                                  {lesson.course_title && (
                                    <p className="text-[11px] font-semibold text-[#118a80] mt-1">
                                      Course: {lesson.course_title}
                                    </p>
                                  )}
                                </div>

                                <div className="mt-4 pt-3 border-t border-[#e8eeea] flex items-center justify-between">
                                  <span className="text-[10px] text-[#607274]">
                                    Assigned {new Date(lesson.created_at).toLocaleDateString()}
                                  </span>
                                  <div className="flex items-center gap-2">
                                    <Link
                                      href={
                                        lesson.lesson_id
                                          ? `/teacher/lessons?lessonId=${encodeURIComponent(lesson.lesson_id)}&preview=1`
                                          : "/teacher/lessons"
                                      }
                                      className="inline-flex items-center gap-1 text-xs font-bold text-[#ffa11f] hover:underline"
                                    >
                                      <span>Preview</span>
                                      <ExternalLink size={12} />
                                    </Link>
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveLesson(lesson._id, lesson.title)}
                                      className="p-1 text-[#607274] hover:text-red-600 rounded-lg cursor-pointer"
                                      title="Remove lesson from group"
                                    >
                                      <Trash2 size={14} />
                                    </button>
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* TAB 4: TASKS */}
                    {activeTab === "tasks" && (
                      <div className="space-y-6">
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                          <div>
                            <h3 className="text-base font-black text-[#10292e]">
                              Class Tasks &amp; Homework
                            </h3>
                            <p className="text-xs text-[#607274]">
                              Assign coding exercises and projects exclusively to students in {activeGroup.name}.
                            </p>
                          </div>
                          <button
                            onClick={() => setShowAddTaskModal(true)}
                            className="inline-flex items-center gap-1.5 bg-[#ffa11f] hover:bg-[#ff9400] text-[#10292e] text-xs font-extrabold px-4 py-2.5 rounded-xl transition-all cursor-pointer shadow-xs self-start sm:self-auto"
                          >
                            <Plus size={15} />
                            <span>Assign Task</span>
                          </button>
                        </div>

                        {!activeGroup.tasks || activeGroup.tasks.length === 0 ? (
                          <div className="p-8 text-center bg-[#fafaf8] rounded-2xl border border-dashed border-[#ccd7d3]">
                            <CheckSquare className="mx-auto text-[#607274] mb-2" size={32} />
                            <p className="text-sm font-bold text-[#10292e]">No tasks assigned yet</p>
                            <p className="text-xs text-[#607274] mt-1 max-w-sm mx-auto">
                              Create tasks and homework assignments for students in this group to complete and submit.
                            </p>
                            <button
                              onClick={() => setShowAddTaskModal(true)}
                              className="mt-4 inline-flex items-center gap-1.5 bg-[#ffa11f] text-[#10292e] font-extrabold text-xs px-4 py-2 rounded-xl shadow-xs cursor-pointer"
                            >
                              <Plus size={14} /> Assign Task
                            </button>
                          </div>
                        ) : (
                          <div className="space-y-3">
                            {activeGroup.tasks.map((task, idx) => {
                              const submissions = task.submissions || [];
                              return (
                                <div
                                  key={task._id || idx}
                                  className="p-4 rounded-2xl border border-[#e8eeea] bg-[#fafaf8] space-y-3"
                                >
                                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                                    <div className="min-w-0">
                                      <div className="flex flex-wrap items-center gap-2">
                                        <span
                                          className={`text-[10px] uppercase font-extrabold px-2 py-0.5 rounded ${
                                            task.status === "completed"
                                              ? "bg-[#e6f5f2] text-[#118a80]"
                                              : "bg-[#fff3db] text-[#a96310]"
                                          }`}
                                        >
                                          {task.status}
                                        </span>
                                        {task.due_date && (
                                          <span className="flex items-center gap-1 text-[11px] text-[#607274]">
                                            <Calendar size={12} />
                                            Due {new Date(task.due_date).toLocaleDateString()}
                                          </span>
                                        )}
                                        {task.lesson_title && (
                                          <span className="text-[11px] font-semibold text-[#118a80]">
                                            Lesson: {task.lesson_title}
                                          </span>
                                        )}
                                        <span className="text-[11px] font-bold text-[#10292e]">
                                          {submissions.length}/{activeGroup.students?.length || 0} submitted
                                        </span>
                                      </div>
                                      <h4 className="text-sm font-bold text-[#10292e] mt-1.5">
                                        {task.title}
                                      </h4>
                                      {task.description && (
                                        <p className="text-xs text-[#607274] mt-0.5 whitespace-pre-wrap">
                                          {task.description}
                                        </p>
                                      )}
                                    </div>

                                    <div className="flex items-center gap-1.5 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => handleToggleTaskStatus(task)}
                                        className="px-3 py-1.5 rounded-xl border border-[#e8eeea] bg-white text-[11px] font-bold text-[#10292e] hover:border-[#118a80] cursor-pointer"
                                      >
                                        {task.status === "completed" ? "Reopen" : "Mark Completed"}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteTask(task)}
                                        className="p-1.5 rounded-xl border border-[#e8eeea] bg-white text-[#607274] hover:text-red-600 hover:bg-red-50 cursor-pointer"
                                        title="Delete task"
                                      >
                                        <Trash2 size={14} />
                                      </button>
                                    </div>
                                  </div>

                                  {submissions.length > 0 && (
                                    <div className="pt-2.5 border-t border-[#e8eeea] space-y-1.5">
                                      <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#607274]">
                                        Student Submissions
                                      </p>
                                      {submissions.map((sub, sIdx) => (
                                        <div
                                          key={sub._id || sIdx}
                                          className="rounded-xl bg-white border border-[#e8eeea] px-3 py-2 text-xs"
                                        >
                                          <div className="flex items-center justify-between">
                                            <span className="font-bold text-[#10292e]">{sub.student_name}</span>
                                            <span className="text-[10px] text-[#8a999b]">
                                              {new Date(sub.submitted_at).toLocaleString()}
                                            </span>
                                          </div>
                                          {sub.response_text && (
                                            <p className="text-[11px] text-[#607274] mt-1 whitespace-pre-wrap">
                                              {sub.response_text}
                                            </p>
                                          )}
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}

                    {/* TAB 5: GROUP CHAT */}
                    {activeTab === "chat" && (
                      <div className="flex flex-col h-[520px] rounded-2xl border border-[#e8eeea] bg-[#fafaf8] overflow-hidden">
                        <div className="px-4 py-3 bg-white border-b border-[#e8eeea] flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
                            <span className="text-xs font-bold text-[#10292e]">
                              {activeGroup.name} Class Chat
                            </span>
                          </div>
                          <span className="text-[11px] text-[#607274]">
                            {activeGroup.students?.length || 0} students enrolled
                          </span>
                        </div>

                        <div className="flex-1 overflow-y-auto p-4 space-y-3">
                          {!activeGroup.messages || activeGroup.messages.length === 0 ? (
                            <div className="text-center py-12 text-[#607274] text-xs">
                              No messages yet. Send a greeting to welcome your students!
                            </div>
                          ) : (
                            activeGroup.messages.map((msg, idx) => {
                              const isTeacher = msg.sender_role === "teacher";
                              return (
                                <div
                                  key={msg._id || idx}
                                  className={`flex flex-col ${
                                    isTeacher ? "items-end" : "items-start"
                                  }`}
                                >
                                  <div className="flex items-center gap-1.5 mb-1 px-1">
                                    <span className="text-[11px] font-bold text-[#10292e]">
                                      {msg.sender_name}
                                    </span>
                                    <span
                                      className={`text-[9px] font-extrabold uppercase px-1.5 py-0.2 rounded ${
                                        isTeacher
                                          ? "bg-[#ffa11f] text-[#10292e]"
                                          : "bg-[#10292e]/10 text-[#10292e]"
                                      }`}
                                    >
                                      {isTeacher ? "Teacher" : "Student"}
                                    </span>
                                    <span className="text-[10px] text-[#607274]">
                                      {new Date(msg.created_at).toLocaleTimeString([], {
                                        hour: "2-digit",
                                        minute: "2-digit",
                                      })}
                                    </span>
                                  </div>

                                  <div
                                    className={`max-w-md px-3.5 py-2.5 rounded-2xl text-xs leading-relaxed ${
                                      isTeacher
                                        ? "bg-[#10292e] text-white rounded-br-xs"
                                        : "bg-white border border-[#e8eeea] text-[#10292e] rounded-bl-xs shadow-xs"
                                    }`}
                                  >
                                    {msg.message}
                                  </div>
                                </div>
                              );
                            })
                          )}
                          <div ref={chatBottomRef} />
                        </div>

                        <form
                          onSubmit={handleSendMessage}
                          className="p-3 bg-white border-t border-[#e8eeea] flex items-center gap-2"
                        >
                          <input
                            type="text"
                            value={chatInput}
                            onChange={(e) => setChatInput(e.target.value)}
                            placeholder={`Message ${activeGroup.name}...`}
                            className="flex-1 bg-[#fafaf8] border border-[#e8eeea] rounded-xl px-3.5 py-2.5 text-xs text-[#10292e] placeholder:text-[#607274] focus:outline-none focus:border-[#ffa11f]"
                          />
                          <button
                            type="submit"
                            disabled={isSendingMessage || !chatInput.trim()}
                            className="bg-[#ffa11f] hover:bg-[#ff9400] disabled:opacity-50 text-[#10292e] font-extrabold text-xs px-4 py-2.5 rounded-xl transition-all cursor-pointer shadow-xs flex items-center gap-1.5 shrink-0"
                          >
                            {isSendingMessage ? (
                              <Loader2 size={14} className="animate-spin" />
                            ) : (
                              <Send size={14} />
                            )}
                            <span>Send</span>
                          </button>
                        </form>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="bg-white rounded-3xl border border-[#e8eeea] p-12 text-center text-[#607274]">
                  Select a class group from the left to view roster, courses, lessons, tasks, and chat.
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {/* MODAL 1: CREATE NEW GROUP */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-[#e8eeea] max-w-md w-full p-6 shadow-xl">
            <h3 className="text-lg font-black text-[#10292e]">Create New Class Group</h3>
            <p className="text-xs text-[#607274] mt-1">
              A unique Class Code will be automatically generated for your students to join.
            </p>

            <form onSubmit={handleCreateGroup} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#10292e] mb-1">
                  Class / Group Name *
                </label>
                <input
                  type="text"
                  required
                  value={createForm.name}
                  onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
                  placeholder="e.g. Python Fundamentals - Grade 8A"
                  className="w-full bg-[#fafaf8] border border-[#e8eeea] rounded-xl px-3.5 py-2.5 text-xs text-[#10292e] focus:outline-none focus:border-[#ffa11f]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#10292e] mb-1">
                    Subject Area
                  </label>
                  <input
                    type="text"
                    value={createForm.subject}
                    onChange={(e) => setCreateForm({ ...createForm, subject: e.target.value })}
                    className="w-full bg-[#fafaf8] border border-[#e8eeea] rounded-xl px-3.5 py-2.5 text-xs text-[#10292e] focus:outline-none focus:border-[#ffa11f]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#10292e] mb-1">
                    Target Grade
                  </label>
                  <select
                    value={createForm.grade_level}
                    onChange={(e) => setCreateForm({ ...createForm, grade_level: e.target.value })}
                    className="w-full bg-[#fafaf8] border border-[#e8eeea] rounded-xl px-3 py-2 text-xs text-[#10292e] focus:outline-none focus:border-[#ffa11f]"
                  >
                    <option value="Grade 6">Grade 6</option>
                    <option value="Grade 7">Grade 7</option>
                    <option value="Grade 8">Grade 8</option>
                    <option value="Grade 9">Grade 9</option>
                    <option value="Grade 10">Grade 10</option>
                    <option value="Grade 11">Grade 11</option>
                    <option value="Grade 12">Grade 12</option>
                    <option value="All Grades">All Grades</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#10292e] mb-1">
                  Description (optional)
                </label>
                <textarea
                  rows={2}
                  value={createForm.description}
                  onChange={(e) => setCreateForm({ ...createForm, description: e.target.value })}
                  placeholder="Goals and syllabus notes for this class cohort..."
                  className="w-full bg-[#fafaf8] border border-[#e8eeea] rounded-xl px-3.5 py-2 text-xs text-[#10292e] focus:outline-none focus:border-[#ffa11f]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#e8eeea]">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-[#607274] hover:bg-[#fafaf8] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingGroup}
                  className="bg-[#ffa11f] hover:bg-[#ff9400] text-[#10292e] font-extrabold text-xs px-5 py-2.5 rounded-xl transition-all cursor-pointer shadow-xs flex items-center gap-1.5"
                >
                  {isSubmittingGroup ? <Loader2 size={14} className="animate-spin" /> : null}
                  <span>Create Class</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: ADD COURSE TO GROUP */}
      {showAddCourseModal && activeGroup && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-[#e8eeea] max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 shadow-xl">
            <h3 className="text-lg font-black text-[#10292e]">
              Add Course to {activeGroup.name}
            </h3>
            <p className="text-xs text-[#607274] mt-1">
              Attach an existing course or create a private course exclusively for this group.
            </p>

            {/* Mode Switcher */}
            <div className="grid grid-cols-2 gap-2 mt-4 p-1 bg-[#fafaf8] rounded-xl border border-[#e8eeea]">
              <button
                type="button"
                onClick={() => setCourseMode("create")}
                className={`py-2 rounded-lg text-xs font-extrabold cursor-pointer transition-all ${
                  courseMode === "create"
                    ? "bg-[#10292e] text-white"
                    : "text-[#607274] hover:text-[#10292e]"
                }`}
              >
                Create New Group Course
              </button>
              <button
                type="button"
                onClick={() => setCourseMode("existing")}
                className={`py-2 rounded-lg text-xs font-extrabold cursor-pointer transition-all ${
                  courseMode === "existing"
                    ? "bg-[#10292e] text-white"
                    : "text-[#607274] hover:text-[#10292e]"
                }`}
              >
                Attach Existing Course ({myOwnCourses.length})
              </button>
            </div>

            <form onSubmit={handleAddCourse} className="mt-4 space-y-4">
              {courseMode === "existing" ? (
                myOwnCourses.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-[#ccd7d3] bg-[#fafaf8] p-5 text-center text-xs text-[#607274]">
                    No unattached courses available. Switch to &ldquo;Create New Group Course&rdquo; to create one right now.
                  </div>
                ) : (
                  <>
                    <div>
                      <label className="block text-xs font-bold text-[#10292e] mb-1">
                        Select Course *
                      </label>
                      <select
                        required
                        value={selectedExistingCourseId}
                        onChange={(e) => setSelectedExistingCourseId(e.target.value)}
                        className="w-full bg-[#fafaf8] border border-[#e8eeea] rounded-xl px-3.5 py-2.5 text-xs text-[#10292e] focus:outline-none focus:border-[#ffa11f]"
                      >
                        <option value="">Choose a course…</option>
                        {myOwnCourses.map((c) => (
                          <option key={c._id} value={c._id}>
                            {c.title} ({c.subject || "Course"} · {c.status || "draft"})
                          </option>
                        ))}
                      </select>
                    </div>

                    <label className="flex items-start gap-2.5 rounded-xl bg-[#fafaf8] border border-[#e8eeea] p-3 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={courseIncludeLessons}
                        onChange={(e) => setCourseIncludeLessons(e.target.checked)}
                        className="mt-0.5 accent-[#118a80]"
                      />
                      <span className="text-xs text-[#10292e]">
                        <strong className="block">Also assign this course&apos;s lessons to this group</strong>
                        <span className="text-[11px] text-[#607274]">
                          Automatically adds all lessons inside the course to this group&apos;s lesson list.
                        </span>
                      </span>
                    </label>
                  </>
                )
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-bold text-[#10292e] mb-1">
                      Course Title *
                    </label>
                    <input
                      type="text"
                      required
                      value={newCourseForm.title}
                      onChange={(e) =>
                        setNewCourseForm({ ...newCourseForm, title: e.target.value })
                      }
                      placeholder="e.g. Cohort Python Foundations"
                      className="w-full bg-[#fafaf8] border border-[#e8eeea] rounded-xl px-3.5 py-2.5 text-xs text-[#10292e] focus:outline-none focus:border-[#ffa11f]"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-[#10292e] mb-1">
                        Subject
                      </label>
                      <input
                        type="text"
                        value={newCourseForm.subject}
                        onChange={(e) =>
                          setNewCourseForm({ ...newCourseForm, subject: e.target.value })
                        }
                        className="w-full bg-[#fafaf8] border border-[#e8eeea] rounded-xl px-3.5 py-2 text-xs text-[#10292e]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-[#10292e] mb-1">
                        Grade Level
                      </label>
                      <input
                        type="text"
                        value={newCourseForm.grade_level}
                        onChange={(e) =>
                          setNewCourseForm({ ...newCourseForm, grade_level: e.target.value })
                        }
                        className="w-full bg-[#fafaf8] border border-[#e8eeea] rounded-xl px-3.5 py-2 text-xs text-[#10292e]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#10292e] mb-1">
                      Description (optional)
                    </label>
                    <textarea
                      rows={2}
                      value={newCourseForm.description}
                      onChange={(e) =>
                        setNewCourseForm({ ...newCourseForm, description: e.target.value })
                      }
                      placeholder="What students in this group will learn..."
                      className="w-full bg-[#fafaf8] border border-[#e8eeea] rounded-xl px-3.5 py-2 text-xs text-[#10292e]"
                    />
                  </div>

                  {availableLessons.length > 0 && (
                    <div>
                      <label className="block text-xs font-bold text-[#10292e] mb-1.5">
                        Add Existing Lessons to This Course (optional)
                      </label>
                      <div className="max-h-40 overflow-y-auto space-y-1.5 rounded-xl border border-[#e8eeea] bg-[#fafaf8] p-2.5">
                        {availableLessons.map((l) => {
                          const checked = selectedCourseLessonIds.includes(l._id);
                          return (
                            <label
                              key={l._id}
                              className="flex items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-1.5 text-xs border border-[#e8eeea] cursor-pointer"
                            >
                              <span className="flex items-center gap-2 min-w-0">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleCourseLessonSelection(l._id)}
                                  className="accent-[#118a80]"
                                />
                                <span className="font-bold text-[#10292e] truncate">
                                  {l.topic || l.title}
                                </span>
                              </span>
                              <span className="text-[10px] text-[#607274] shrink-0">
                                {l.status || "draft"}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              )}

              <label className="flex items-start gap-2.5 rounded-xl bg-[#e6f5f2] border border-[#d2ede7] p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={courseGroupOnly}
                  onChange={(e) => setCourseGroupOnly(e.target.checked)}
                  className="mt-0.5 accent-[#118a80]"
                />
                <span className="text-xs text-[#10292e]">
                  <strong className="flex items-center gap-1">
                    <Lock size={12} className="text-[#118a80]" />
                    Visible ONLY to students in {activeGroup.name}
                  </strong>
                  <span className="text-[11px] text-[#607274] block mt-0.5">
                    Students outside this class group will not see this course or its lessons anywhere on the platform.
                  </span>
                </span>
              </label>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#e8eeea]">
                <button
                  type="button"
                  onClick={() => setShowAddCourseModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-[#607274] hover:bg-[#fafaf8] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    isSubmittingCourse ||
                    (courseMode === "existing" && myOwnCourses.length === 0)
                  }
                  className="bg-[#ffa11f] hover:bg-[#ff9400] disabled:opacity-50 text-[#10292e] font-extrabold text-xs px-5 py-2.5 rounded-xl transition-all cursor-pointer shadow-xs flex items-center gap-1.5"
                >
                  {isSubmittingCourse ? <Loader2 size={14} className="animate-spin" /> : null}
                  <span>
                    {courseMode === "create" ? "Create & Add Course" : "Add Course to Group"}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: ASSIGN LESSON (FROM EXISTING LESSONS OR CUSTOM) */}
      {showAddLessonModal && activeGroup && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-[#e8eeea] max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 shadow-xl">
            <h3 className="text-lg font-black text-[#10292e]">
              Assign Lesson to {activeGroup.name}
            </h3>
            <p className="text-xs text-[#607274] mt-1">
              Select from your existing lessons to assign directly to this group.
            </p>

            {/* Mode Switcher */}
            <div className="grid grid-cols-2 gap-2 mt-4 p-1 bg-[#fafaf8] rounded-xl border border-[#e8eeea]">
              <button
                type="button"
                onClick={() => setLessonMode("existing")}
                className={`py-2 rounded-lg text-xs font-extrabold cursor-pointer transition-all ${
                  lessonMode === "existing"
                    ? "bg-[#10292e] text-white"
                    : "text-[#607274] hover:text-[#10292e]"
                }`}
              >
                From Existing Lessons ({availableLessons.length})
              </button>
              <button
                type="button"
                onClick={() => setLessonMode("custom")}
                className={`py-2 rounded-lg text-xs font-extrabold cursor-pointer transition-all ${
                  lessonMode === "custom"
                    ? "bg-[#10292e] text-white"
                    : "text-[#607274] hover:text-[#10292e]"
                }`}
              >
                Custom Lesson Entry
              </button>
            </div>

            <form onSubmit={handleAddLesson} className="mt-4 space-y-4">
              {lessonMode === "existing" ? (
                <>
                  <div className="relative">
                    <Search
                      size={14}
                      className="text-[#8a999b] absolute left-3 top-1/2 -translate-y-1/2"
                    />
                    <input
                      type="text"
                      value={lessonSearch}
                      onChange={(e) => setLessonSearch(e.target.value)}
                      placeholder="Search existing lessons by title or language..."
                      className="w-full bg-[#fafaf8] border border-[#e8eeea] rounded-xl pl-8 pr-3.5 py-2 text-xs text-[#10292e] focus:outline-none focus:border-[#ffa11f]"
                    />
                  </div>

                  {filteredExistingLessons.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[#ccd7d3] bg-[#fafaf8] p-5 text-center text-xs text-[#607274]">
                      No matching lessons found. You can generate a lesson first or switch to Custom Lesson Entry.
                    </div>
                  ) : (
                    <div className="max-h-52 overflow-y-auto space-y-2 rounded-xl border border-[#e8eeea] bg-[#fafaf8] p-2.5">
                      {filteredExistingLessons.map((l) => {
                        const isPicked = selectedLessonId === l._id;
                        return (
                          <button
                            key={l._id}
                            type="button"
                            onClick={() => setSelectedLessonId(l._id)}
                            className={`w-full text-left p-3 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-2 ${
                              isPicked
                                ? "bg-white border-2 border-[#ffa11f] shadow-2xs"
                                : "bg-white border-[#e8eeea] hover:border-[#ffa11f]/50"
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-extrabold text-[#10292e] truncate">
                                {l.topic || l.title}
                              </p>
                              <p className="text-[10px] text-[#607274] mt-0.5">
                                {l.programming_language || "Python"} · {l.target_duration_minutes || 15} mins
                              </p>
                            </div>
                            <span
                              className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full shrink-0 ${
                                l.status === "published"
                                  ? "bg-[#e6f7ec] text-[#1e7e34]"
                                  : "bg-[#fff3db] text-[#a96310]"
                              }`}
                            >
                              {l.status || "draft"}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-bold text-[#10292e] mb-1">
                      Lesson Title *
                    </label>
                    <input
                      type="text"
                      required
                      value={lessonForm.title}
                      onChange={(e) => setLessonForm({ ...lessonForm, title: e.target.value })}
                      placeholder="e.g. For Loops & Sequence Iteration"
                      className="w-full bg-[#fafaf8] border border-[#e8eeea] rounded-xl px-3.5 py-2.5 text-xs text-[#10292e] focus:outline-none focus:border-[#ffa11f]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#10292e] mb-1">
                      Topic Keyword *
                    </label>
                    <input
                      type="text"
                      required
                      value={lessonForm.topic}
                      onChange={(e) => setLessonForm({ ...lessonForm, topic: e.target.value })}
                      placeholder="e.g. Iteration and range() in Python"
                      className="w-full bg-[#fafaf8] border border-[#e8eeea] rounded-xl px-3.5 py-2.5 text-xs text-[#10292e] focus:outline-none focus:border-[#ffa11f]"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-[#10292e] mb-1">
                        Duration (mins)
                      </label>
                      <input
                        type="number"
                        value={lessonForm.duration_minutes}
                        onChange={(e) =>
                          setLessonForm({ ...lessonForm, duration_minutes: Number(e.target.value) })
                        }
                        className="w-full bg-[#fafaf8] border border-[#e8eeea] rounded-xl px-3 py-2 text-xs text-[#10292e]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-[#10292e] mb-1">
                        Language
                      </label>
                      <input
                        type="text"
                        value={lessonForm.programming_language}
                        onChange={(e) =>
                          setLessonForm({ ...lessonForm, programming_language: e.target.value })
                        }
                        className="w-full bg-[#fafaf8] border border-[#e8eeea] rounded-xl px-3 py-2 text-xs text-[#10292e]"
                      />
                    </div>
                  </div>
                </>
              )}

              {/* Optional Group Course Link */}
              {activeGroup.courses && activeGroup.courses.length > 0 && (
                <div>
                  <label className="block text-xs font-bold text-[#10292e] mb-1">
                    Add into Group Course (optional)
                  </label>
                  <select
                    value={targetCourseId}
                    onChange={(e) => setTargetCourseId(e.target.value)}
                    className="w-full bg-[#fafaf8] border border-[#e8eeea] rounded-xl px-3.5 py-2 text-xs text-[#10292e]"
                  >
                    <option value="">Standalone class lesson (no specific course)</option>
                    {activeGroup.courses.map((c) => (
                      <option key={c._id} value={c._id}>
                        {c.title}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <label className="flex items-start gap-2.5 rounded-xl bg-[#e6f5f2] border border-[#d2ede7] p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={lessonGroupOnly}
                  onChange={(e) => setLessonGroupOnly(e.target.checked)}
                  className="mt-0.5 accent-[#118a80]"
                />
                <span className="text-xs text-[#10292e]">
                  <strong className="flex items-center gap-1">
                    <Lock size={12} className="text-[#118a80]" />
                    Visible ONLY to students in {activeGroup.name}
                  </strong>
                  <span className="text-[11px] text-[#607274] block mt-0.5">
                    Locks this lesson so only members of this group can access it.
                  </span>
                </span>
              </label>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#e8eeea]">
                <button
                  type="button"
                  onClick={() => setShowAddLessonModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-[#607274] hover:bg-[#fafaf8] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    isSubmittingLesson ||
                    (lessonMode === "existing" && !selectedLessonId)
                  }
                  className="bg-[#ffa11f] hover:bg-[#ff9400] disabled:opacity-50 text-[#10292e] font-extrabold text-xs px-5 py-2.5 rounded-xl transition-all cursor-pointer shadow-xs flex items-center gap-1.5"
                >
                  {isSubmittingLesson ? <Loader2 size={14} className="animate-spin" /> : null}
                  <span>Assign Lesson</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 4: ASSIGN TASK */}
      {showAddTaskModal && activeGroup && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-[#e8eeea] max-w-md w-full p-6 shadow-xl">
            <h3 className="text-lg font-black text-[#10292e]">
              Assign Task to {activeGroup.name}
            </h3>
            <p className="text-xs text-[#607274] mt-1">
              Visible only to students enrolled in this group.
            </p>

            <form onSubmit={handleAddTask} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#10292e] mb-1">
                  Task Title *
                </label>
                <input
                  type="text"
                  required
                  value={taskForm.title}
                  onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })}
                  placeholder="e.g. Write a loop counting multiples of 3"
                  className="w-full bg-[#fafaf8] border border-[#e8eeea] rounded-xl px-3.5 py-2.5 text-xs text-[#10292e] focus:outline-none focus:border-[#ffa11f]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#10292e] mb-1">
                  Instructions / Description
                </label>
                <textarea
                  rows={3}
                  value={taskForm.description}
                  onChange={(e) => setTaskForm({ ...taskForm, description: e.target.value })}
                  placeholder="Explain requirements, expected test output, or hints..."
                  className="w-full bg-[#fafaf8] border border-[#e8eeea] rounded-xl px-3.5 py-2.5 text-xs text-[#10292e] focus:outline-none focus:border-[#ffa11f]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#10292e] mb-1">
                    Due Date (optional)
                  </label>
                  <input
                    type="date"
                    value={taskForm.due_date}
                    onChange={(e) => setTaskForm({ ...taskForm, due_date: e.target.value })}
                    className="w-full bg-[#fafaf8] border border-[#e8eeea] rounded-xl px-3 py-2 text-xs text-[#10292e] focus:outline-none focus:border-[#ffa11f]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#10292e] mb-1">
                    Related Lesson (optional)
                  </label>
                  <select
                    value={taskForm.lesson_id}
                    onChange={(e) => setTaskForm({ ...taskForm, lesson_id: e.target.value })}
                    className="w-full bg-[#fafaf8] border border-[#e8eeea] rounded-xl px-3 py-2 text-xs text-[#10292e]"
                  >
                    <option value="">None</option>
                    {(activeGroup.lessons || [])
                      .filter((l) => Boolean(l.lesson_id))
                      .map((l) => (
                        <option key={l._id} value={l.lesson_id || ""}>
                          {l.title}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#e8eeea]">
                <button
                  type="button"
                  onClick={() => setShowAddTaskModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-[#607274] hover:bg-[#fafaf8] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingTask}
                  className="bg-[#ffa11f] hover:bg-[#ff9400] text-[#10292e] font-extrabold text-xs px-5 py-2.5 rounded-xl transition-all cursor-pointer shadow-xs flex items-center gap-1.5"
                >
                  {isSubmittingTask ? <Loader2 size={14} className="animate-spin" /> : null}
                  <span>Assign Task</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 5: ADD STUDENT DIRECT */}
      {showAddStudentModal && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-[#e8eeea] max-w-md w-full p-6 shadow-xl">
            <h3 className="text-lg font-black text-[#10292e]">Add Student Directly</h3>
            <p className="text-xs text-[#607274] mt-1">
              Enter the student&apos;s email or student code to enroll them.
            </p>

            <form onSubmit={handleAddStudent} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#10292e] mb-1">
                  Student Code or Email *
                </label>
                <input
                  type="text"
                  required
                  value={studentIdentifier}
                  onChange={(e) => setStudentIdentifier(e.target.value)}
                  placeholder="e.g. STU-4650 or layla@alma.school"
                  className="w-full bg-[#fafaf8] border border-[#e8eeea] rounded-xl px-3.5 py-2.5 text-xs text-[#10292e] focus:outline-none focus:border-[#ffa11f]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#e8eeea]">
                <button
                  type="button"
                  onClick={() => setShowAddStudentModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-[#607274] hover:bg-[#fafaf8] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingStudent}
                  className="bg-[#10292e] hover:bg-[#1b434b] text-white font-extrabold text-xs px-5 py-2.5 rounded-xl transition-all cursor-pointer shadow-xs flex items-center gap-1.5"
                >
                  {isSubmittingStudent ? <Loader2 size={14} className="animate-spin" /> : null}
                  <span>Enroll Student</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
