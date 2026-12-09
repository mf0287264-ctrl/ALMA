import test from "node:test";
import assert from "node:assert/strict";
import {
  applyStudentVisibility,
  isPublishedLesson,
  publishedLessonDocument,
} from "../src/Whiteboard/lessonSummary.js";
import { updateCourseSchema } from "../src/Validation/Course.validation.js";
import { updateModuleSchema } from "../src/Validation/Module.validation.js";
import RuntimeService from "../src/Module/Runtime/Runtime.service.js";
import PracticeService from "../src/Module/Practice/Practice.service.js";
import AssessmentsService from "../src/Module/Assessments/Assessments.service.js";
import StudentsService from "../src/Module/Students/Students.service.js";
import CoursesService from "../src/Module/Courses/Courses.service.js";
import { canStudyLesson } from "../src/Security/access.js";
import {
  normalizeAiLessonToDocument,
  normalizeLessonState,
} from "../src/Utils/aiNormalizer.js";
import { ObjectId } from "mongodb";
import { db } from "../src/DB/db.connection.js";

test("isPublishedLesson requires both approved version and non-draft status", () => {
  assert.equal(
    isPublishedLesson({ status: "draft", approved_version_no: 1, versions: [{ version_no: 1, state: "APPROVED" }] }),
    false,
  );
  assert.equal(
    isPublishedLesson({ status: "published", approved_version_no: 1, versions: [{ version_no: 1, state: "APPROVED" }] }),
    true,
  );
  assert.equal(
    isPublishedLesson({ status: "archived", approved_version_no: 1, versions: [{ version_no: 1, state: "APPROVED" }] }),
    false,
  );
});

test("publishedLessonDocument enforces student_visibility and per-section hidden flags", () => {
  const doc = {
    _id: "les-vis-1",
    topic: "Loops",
    status: "published",
    approved_version_no: 1,
    current_version_no: 1,
    student_visibility: {
      introduction: false,
      explanations: true,
      examples: false,
      whiteboard: false,
      checkpoints: false,
      exercises: true,
      conclusion: false,
    },
    versions: [
      {
        version_no: 1,
        state: "APPROVED",
        title: "Loops",
        introduction: [{ type: "paragraph", text: "Intro text" }],
        conclusion: [{ type: "paragraph", text: "Outro text" }],
        sections: [
          {
            order: 1,
            title: "Visible Section",
            hidden: false,
            blocks: [
              { type: "paragraph", text: "Explanation" },
              { type: "code", code: "for i in range(3): print(i)" },
            ],
            whiteboard: { scenes: [{ id: "s1", action_type: "write_text", time_offset: 0, payload: {} }] },
            diagnostic_check: {
              question_text: "What prints?",
              options: ["0,1,2", "1,2,3"],
              correct_answer: "0,1,2",
              explanation: "range(3) starts at 0",
            },
          },
          {
            order: 2,
            title: "Hidden Section",
            hidden: true,
            blocks: [{ type: "paragraph", text: "Secret teacher note" }],
          },
        ],
      },
    ],
  };

  const filtered = publishedLessonDocument(doc);
  assert.ok(filtered);
  const version = filtered.versions[0];
  assert.deepEqual(version.introduction, []);
  assert.deepEqual(version.conclusion, []);
  assert.equal(version.sections.length, 1);
  assert.equal(version.sections[0].title, "Visible Section");
  assert.equal(version.sections[0].whiteboard, null);
  assert.equal(version.sections[0].diagnostic_check, null);
  // Code examples disabled, explanation paragraphs kept
  assert.equal(version.sections[0].blocks.length, 1);
  assert.equal(version.sections[0].blocks[0].type, "paragraph");
});

test("applyStudentVisibility preserves all sections when default visibility is enabled", () => {
  const version = {
    version_no: 1,
    state: "APPROVED",
    introduction: [{ type: "paragraph", text: "Hello" }],
    conclusion: [{ type: "paragraph", text: "Bye" }],
    sections: [
      {
        order: 1,
        title: "Sec 1",
        blocks: [{ type: "paragraph", text: "A" }, { type: "code", code: "x = 1" }],
        whiteboard: { scenes: [] },
        diagnostic_check: { question_text: "Q", options: ["A", "B"], correct_answer: "A", explanation: "E" },
      },
    ],
  };
  const out = applyStudentVisibility(version, {});
  assert.equal(out.introduction.length, 1);
  assert.equal(out.conclusion.length, 1);
  assert.equal(out.sections[0].blocks.length, 2);
  assert.ok(out.sections[0].whiteboard);
  assert.ok(out.sections[0].diagnostic_check);
});

test("updateCourseSchema and updateModuleSchema do not inject default status on partial update", () => {
  const parsedCourse = updateCourseSchema.parse({ title: "Updated Title" });
  assert.equal(parsedCourse.title, "Updated Title");
  assert.equal("status" in parsedCourse, false);

  const parsedModule = updateModuleSchema.parse({ title: "Updated Module" });
  assert.equal(parsedModule.title, "Updated Module");
  assert.equal("status" in parsedModule, false);
});

test("RuntimeService.getSlideAudioBundle reuses cached whiteboard audio_url without external API call", async () => {
  const originalCollection = db.collection;
  const cachedLesson = {
    _id: "les-audio-cache-1",
    approved_version_no: 1,
    current_version_no: 1,
    versions: [
      {
        version_no: 1,
        state: "APPROVED",
        sections: [
          {
            order: 1,
            title: "Intro",
            whiteboard: { audio_url: "/api/v1/audio/cached_seg_1.mp3" },
          },
        ],
      },
    ],
  };

  db.collection = () => ({
    findOne: async () => cachedLesson,
    updateOne: async () => ({ modifiedCount: 0 }),
  });

  try {
    const bundle = await RuntimeService.getSlideAudioBundle("les-audio-cache-1", 1, {
      student_id: "stu-1",
      provider: "elevenlabs",
    });
    assert.equal(bundle.core_audio_url, "/api/v1/audio/cached_seg_1.mp3");
    assert.equal(bundle.core_cached, true);
  } finally {
    db.collection = originalCollection;
  }
});

test("normalizeLessonState and normalizeAiLessonToDocument normalize state casing and preserve created_by", () => {
  assert.equal(normalizeLessonState("Approved"), "APPROVED");
  assert.equal(normalizeLessonState("Awaiting review"), "AWAITING_REVIEW");
  assert.equal(normalizeLessonState("Rejected"), "REJECTED");

  const mapped = normalizeAiLessonToDocument(
    {
      lesson_id: "les_ai_norm_1",
      current_state: "Approved",
      versions: [
        { version_no: 1, state: "Approved", title: "Loops", sections: [{ order: 1, title: "Intro", blocks: [] }] },
      ],
      spec: { topic: "Loops", programming_language: "Python", grade_level: "Grade 8" },
    },
    { created_by: "teacher_owner_1" },
    { created_by: "teacher_other_2" },
  );

  assert.equal(mapped.current_state, "APPROVED");
  assert.equal(mapped.versions[0].state, "APPROVED");
  assert.equal(String(mapped.created_by), "teacher_owner_1");
});

test("PracticeService resolves course/lesson links, filters student drafts, and supports update/delete", async () => {
  const originalCollection = db.collection;
  const courseId = new ObjectId();
  const lessonId = new ObjectId();
  const practiceStore = [
    {
      _id: new ObjectId(),
      practice_id: "prac_pub_1",
      topic: "For Loops",
      course_id: String(courseId),
      lesson_id: String(lessonId),
      status: "published",
      created_at: new Date(),
    },
    {
      _id: new ObjectId(),
      practice_id: "prac_draft_2",
      topic: "Draft Practice",
      course_id: String(courseId),
      lesson_id: String(lessonId),
      status: "draft",
      created_at: new Date(),
    },
  ];

  const makeCursor = (rows) => {
    const cursor = {
      sort: () => cursor,
      limit: () => cursor,
      project: () => cursor,
      toArray: async () => rows,
    };
    return cursor;
  };

  db.collection = (name) => {
    if (name === "lessons") {
      return {
        findOne: async () => ({ _id: lessonId, topic: "Iteration Basics", course_id: courseId, module_id: null }),
        find: () => makeCursor([{ _id: lessonId, topic: "Iteration Basics" }]),
      };
    }
    if (name === "courses") {
      return {
        findOne: async () => ({ _id: courseId, title: "Python 101" }),
        find: () => makeCursor([{ _id: courseId, title: "Python 101" }]),
      };
    }
    if (name === "practice_sets") {
      return {
        find: (filter = {}) => {
          const filtered = practiceStore.filter((row) => {
            if (filter.lesson_id && row.lesson_id !== filter.lesson_id) return false;
            if (filter.status?.$nin && filter.status.$nin.includes(row.status)) return false;
            return true;
          });
          return makeCursor(filtered);
        },
        findOne: async (query = {}) => {
          const clauses = query.$or || [query];
          return (
            practiceStore.find((row) =>
              clauses.some(
                (c) =>
                  (c.practice_id && row.practice_id === c.practice_id) ||
                  (c._id && String(row._id) === String(c._id)),
              ),
            ) || null
          );
        },
        updateOne: async (filter, update) => {
          const target = practiceStore.find(
            (row) => (filter._id && String(row._id) === String(filter._id)) || (filter.practice_id && row.practice_id === filter.practice_id),
          );
          if (target && update?.$set) Object.assign(target, update.$set);
          return { modifiedCount: target ? 1 : 0 };
        },
        deleteOne: async (query = {}) => {
          const clauses = query.$or || [query];
          const idx = practiceStore.findIndex((row) =>
            clauses.some(
              (c) =>
                (c.practice_id && row.practice_id === c.practice_id) ||
                (c._id && String(row._id) === String(c._id)),
            ),
          );
          if (idx === -1) return { deletedCount: 0 };
          practiceStore.splice(idx, 1);
          return { deletedCount: 1 };
        },
      };
    }
    return { find: () => makeCursor([]), findOne: async () => null };
  };

  try {
    const meta = await PracticeService._resolvePlacementMeta({ lesson_id: String(lessonId) });
    assert.equal(meta.course_id, String(courseId));
    assert.equal(meta.course_title, "Python 101");
    assert.equal(meta.lesson_title, "Iteration Basics");

    const studentVisible = await PracticeService.listPracticeSets(
      { lesson_id: String(lessonId) },
      { role: "student" },
    );
    assert.equal(studentVisible.length, 1);
    assert.equal(studentVisible[0].practice_id, "prac_pub_1");
    assert.equal(studentVisible[0].lesson_title, "Iteration Basics");

    const updated = await PracticeService.updatePracticeSet("prac_draft_2", { status: "published" });
    assert.equal(updated.status, "published");

    const removed = await PracticeService.deletePracticeSet("prac_draft_2");
    assert.equal(removed.deleted, true);
    assert.equal(practiceStore.length, 1);
  } finally {
    db.collection = originalCollection;
  }
});

test("PracticeService.submitSolution normalizes FastAPI status/new_difficulty into passed/next_difficulty", async () => {
  const originalCollection = db.collection;
  const prevAiUrl = process.env.AI_BACKEND_URL;
  process.env.AI_BACKEND_URL = "https://ai.example.test";

  db.collection = (name) => {
    if (name === "practice_sets") {
      return {
        findOne: async () => ({
          practice_id: "prac_eval_1",
          topic: "For Loops",
          status: "published",
          exercises: [{ difficulty: "easy", solution_code: "print(1)", expected_output: "1" }],
        }),
      };
    }
    return { find: () => ({ toArray: async () => [] }), findOne: async () => null };
  };

  try {
    const passRes = await PracticeService.submitSolution(
      "prac_eval_1",
      { current_difficulty: "easy", submitted_code: "print(1)", hints_used: 0 },
      { _id: new ObjectId(), role: "student", student_code: "STU-1" },
      {
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              status: "correct",
              previous_difficulty: "easy",
              new_difficulty: "medium",
              ladder_action: "promoted",
              feedback: "Outstanding work! Flawless solution at EASY level.",
              expected_output: "1",
              actual_output: "1",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
      },
    );
    assert.equal(passRes.passed, true);
    assert.equal(passRes.is_correct, true);
    assert.equal(passRes.next_difficulty, "medium");
    assert.equal(passRes.status, "correct");

    const failRes = await PracticeService.submitSolution(
      "prac_eval_1",
      { current_difficulty: "easy", submitted_code: "x = 0", hints_used: 0 },
      { _id: new ObjectId(), role: "student", student_code: "STU-1" },
      {
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              status: "needs_work",
              previous_difficulty: "easy",
              new_difficulty: "easy",
              ladder_action: "keep_level",
              feedback: "Solution needs refinement",
              expected_output: "1",
              actual_output: "",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
      },
    );
    assert.equal(failRes.passed, false);
    assert.equal(failRes.is_correct, false);
    assert.equal(failRes.next_difficulty, "easy");
  } finally {
    db.collection = originalCollection;
    if (prevAiUrl === undefined) delete process.env.AI_BACKEND_URL;
    else process.env.AI_BACKEND_URL = prevAiUrl;
  }
});

test("AssessmentsService.getAllAssessments preserves draft/published for teachers and maps student status", async () => {
  const originalCollection = db.collection;
  const courseId = new ObjectId();
  const lessonId = new ObjectId();
  const studentId = new ObjectId();
  const assessId = new ObjectId();

  const makeCursor = (rows) => {
    const cursor = {
      sort: () => cursor,
      limit: () => cursor,
      project: () => cursor,
      toArray: async () => rows,
    };
    return cursor;
  };

  db.collection = (name) => {
    if (name === "assessments") {
      return {
        find: () =>
          makeCursor([
            {
              _id: assessId,
              title: "Loop Checkpoint",
              course_id: courseId,
              lesson_id: lessonId,
              status: "draft",
              questions: [{ question_text: "Q1", options: ["A", "B"], correct_answer: "A" }],
            },
          ]),
      };
    }
    if (name === "courses") return { find: () => makeCursor([{ _id: courseId, title: "CS Core" }]) };
    if (name === "modules") return { find: () => makeCursor([]) };
    if (name === "lessons") return { find: () => makeCursor([{ _id: lessonId, topic: "For Loops" }]) };
    if (name === "students") {
      return { findOne: async () => ({ _id: studentId, enrolled_courses: [courseId] }) };
    }
    if (name === "assessment_submissions") return { find: () => makeCursor([]) };
    return { find: () => makeCursor([]), findOne: async () => null };
  };

  try {
    const teacherRows = await AssessmentsService.getAllAssessments({}, { _id: new ObjectId(), role: "teacher" });
    assert.equal(teacherRows[0].status, "draft");
    assert.equal(teacherRows[0].lesson_title, "For Loops");

    const studentRows = await AssessmentsService.getAllAssessments({}, { _id: studentId, role: "student" });
    assert.equal(studentRows[0].status, "available");
    assert.equal(studentRows[0].publish_status, "draft");
    assert.equal(studentRows[0].lesson_title, "For Loops");
  } finally {
    db.collection = originalCollection;
  }
});

test("AssessmentsService.getAllAssessments matches string-stored course_id against ObjectId enrolled_courses", async () => {
  const originalCollection = db.collection;
  const courseId = new ObjectId();
  const studentId = new ObjectId();
  const assessId = new ObjectId();

  const makeCursor = (rows) => {
    const cursor = {
      sort: () => cursor,
      limit: () => cursor,
      project: () => cursor,
      toArray: async () => rows,
    };
    return cursor;
  };

  const storedAssessments = [
    {
      _id: assessId,
      title: "Loop Quiz",
      course_id: String(courseId),
      status: "published",
      questions: [{ question_text: "Q1", options: ["A", "B"], correct_answer: "A" }],
    },
  ];

  db.collection = (name) => {
    if (name === "assessments") {
      return {
        find: (query = {}) => {
          const allowed = query.course_id?.$in || [];
          const matched = storedAssessments.filter((doc) =>
            allowed.some((candidate) => candidate === doc.course_id || (candidate instanceof ObjectId && doc.course_id instanceof ObjectId && candidate.equals(doc.course_id))),
          );
          return makeCursor(matched);
        },
      };
    }
    if (name === "courses") return { find: () => makeCursor([{ _id: courseId, title: "Custom Course", status: "published" }]) };
    if (name === "modules") return { find: () => makeCursor([]) };
    if (name === "lessons") return { find: () => makeCursor([]) };
    if (name === "students") {
      return { findOne: async () => ({ _id: studentId, enrolled_courses: [courseId] }) };
    }
    if (name === "assessment_submissions") return { find: () => makeCursor([]) };
    return { find: () => makeCursor([]), findOne: async () => null };
  };

  try {
    const studentRows = await AssessmentsService.getAllAssessments(
      { status: "published" },
      { _id: studentId, role: "student" },
    );
    assert.equal(studentRows.length, 1);
    assert.equal(studentRows[0].title, "Loop Quiz");
    assert.equal(studentRows[0].course_title, "Custom Course");
  } finally {
    db.collection = originalCollection;
  }
});

test("StudentsService.getNotificationsSummary counts pending friend requests and unread messages", async () => {
  const originalCollection = db.collection;
  const studentId = new ObjectId();
  const senderId = new ObjectId();
  const requesterId = new ObjectId();

  const makeCursor = (rows) => {
    const cursor = {
      sort: () => cursor,
      limit: () => cursor,
      project: () => cursor,
      toArray: async () => rows,
    };
    return cursor;
  };

  db.collection = (name) => {
    if (name === "students") {
      return {
        findOne: async () => ({ _id: studentId, friend_requests_received: [requesterId] }),
        find: (query = {}) => {
          const ids = (query._id?.$in || []).map(String);
          const rows = [];
          if (ids.includes(String(requesterId))) {
            rows.push({ _id: requesterId, first_name: "Sara", last_name: "Ali", student_code: "STU-102" });
          }
          if (ids.includes(String(senderId))) {
            rows.push({ _id: senderId, first_name: "Omar", last_name: "Zaid", student_code: "STU-103" });
          }
          return makeCursor(rows);
        },
      };
    }
    if (name === "messages") {
      return {
        find: () =>
          makeCursor([
            {
              _id: new ObjectId(),
              sender_id: senderId,
              receiver_id: studentId,
              read: false,
              message: "Hey, ready for practice?",
              created_at: new Date(),
            },
            {
              _id: new ObjectId(),
              sender_id: senderId,
              receiver_id: studentId,
              read: false,
              message: "Ping!",
              created_at: new Date(),
            },
          ]),
      };
    }
    return { find: () => makeCursor([]), findOne: async () => null };
  };

  try {
    const summary = await StudentsService.getNotificationsSummary(studentId);
    assert.equal(summary.friend_requests_count, 1);
    assert.equal(summary.unread_messages_count, 2);
    assert.equal(summary.total_notifications, 3);
    assert.equal(summary.friend_requests[0].name, "Sara Ali");
    assert.equal(summary.unread_messages[0].sender_name, "Omar Zaid");
  } finally {
    db.collection = originalCollection;
  }
});

test("Group-only courses and lessons are visible ONLY to students in that specific group", async () => {
  const originalCollection = db.collection;
  const groupId = new ObjectId();
  const groupCourseId = new ObjectId();
  const publicCourseId = new ObjectId();
  const memberStudentId = new ObjectId();
  const outsiderStudentId = new ObjectId();
  const teacherId = new ObjectId();

  const makeCursor = (rows) => {
    const cursor = {
      sort: () => cursor,
      limit: () => cursor,
      project: () => cursor,
      toArray: async () => rows,
    };
    return cursor;
  };

  const coursesStore = [
    { _id: publicCourseId, title: "Public Python", status: "published", created_by: teacherId, group_id: null },
    { _id: groupCourseId, title: "Cohort A Exclusive", status: "published", created_by: teacherId, group_id: groupId },
  ];

  const groupsStore = [
    { _id: groupId, name: "Cohort A", teacher_id: teacherId, students: [memberStudentId], courses: [groupCourseId], lessons: [] },
  ];

  db.collection = (name) => {
    if (name === "courses") {
      return {
        find: () => makeCursor(coursesStore),
        findOne: async (query = {}) =>
          coursesStore.find((c) => query._id && String(c._id) === String(query._id)) || null,
      };
    }
    if (name === "modules") {
      return { countDocuments: async () => 0, find: () => makeCursor([]) };
    }
    if (name === "teachergroups") {
      const matchGroup = (g, query = {}) => {
        if (query._id?.$in && !query._id.$in.some((id) => String(id) === String(g._id))) return false;
        if (query.students?.$in && !g.students.some((s) => query.students.$in.some((id) => String(id) === String(s)))) return false;
        return true;
      };
      return {
        find: (query = {}) => makeCursor(groupsStore.filter((g) => matchGroup(g, query))),
        findOne: async (query = {}) => groupsStore.find((g) => matchGroup(g, query)) || null,
      };
    }
    return { find: () => makeCursor([]), findOne: async () => null };
  };

  try {
    // 1. Course catalog hides group-only course from outsider & anonymous, shows it to member
    const outsiderCourses = await CoursesService.getAllCourses({}, { _id: outsiderStudentId, role: "student", enrolled_courses: [] });
    assert.deepEqual(outsiderCourses.map((c) => c.title), ["Public Python"]);

    const anonCourses = await CoursesService.getAllCourses({}, null);
    assert.deepEqual(anonCourses.map((c) => c.title), ["Public Python"]);

    const memberCourses = await CoursesService.getAllCourses({}, { _id: memberStudentId, role: "student", enrolled_courses: [] });
    assert.deepEqual(memberCourses.map((c) => c.title), ["Public Python", "Cohort A Exclusive"]);
    assert.equal(memberCourses[1].is_enrolled, true);
    assert.equal(memberCourses[1].is_group_only, true);

    // 2. Group-restricted lesson can only be studied by a member of that group
    const groupLesson = {
      _id: new ObjectId(),
      topic: "Secret Cohort Lesson",
      status: "published",
      course_id: groupCourseId,
      group_id: groupId,
      created_by: teacherId,
    };
    const memberAllowed = await canStudyLesson(
      { _id: memberStudentId, role: "student", enrolled_courses: [], teacher_id: teacherId },
      groupLesson,
    );
    const outsiderAllowed = await canStudyLesson(
      { _id: outsiderStudentId, role: "student", enrolled_courses: [groupCourseId], teacher_id: teacherId },
      groupLesson,
    );
    assert.equal(memberAllowed, true);
    assert.equal(outsiderAllowed, false);
  } finally {
    db.collection = originalCollection;
  }
});
