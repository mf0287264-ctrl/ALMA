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
