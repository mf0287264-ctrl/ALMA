import crypto from "node:crypto";
import { ObjectId } from "mongodb";
import { db } from "../../DB/db.connection.js";
import { httpError } from "../../Security/input.js";
import { aiJsonRequest, isAiBackendConfigured, resolveFastApiModel } from "../../Utils/aiClient.js";

function normalizePracticeEvaluation(raw = {}, fallbackDifficulty = "easy") {
  const statusStr = typeof raw.status === "string" ? raw.status.trim().toLowerCase() : "";
  const passed =
    typeof raw.passed === "boolean"
      ? raw.passed
      : typeof raw.is_correct === "boolean"
        ? raw.is_correct
        : ["correct", "passed", "pass", "success"].includes(statusStr);
  const nextDifficulty =
    raw.next_difficulty || raw.new_difficulty || raw.recommended_difficulty || null;

  return {
    ...raw,
    status: raw.status || (passed ? "correct" : "needs_work"),
    passed,
    is_correct: passed,
    current_difficulty: raw.current_difficulty || raw.previous_difficulty || fallbackDifficulty,
    next_difficulty: nextDifficulty,
    new_difficulty: raw.new_difficulty || nextDifficulty,
  };
}

class PracticeService {
  get collection() {
    return db.collection("practice_sets");
  }

  async _resolvePlacementMeta({ course_id = null, module_id = null, lesson_id = null } = {}) {
    let resolvedCourseId = course_id ? String(course_id) : null;
    let resolvedModuleId = module_id ? String(module_id) : null;
    const resolvedLessonId = lesson_id ? String(lesson_id) : null;
    let courseTitle = null;
    let lessonTitle = null;

    if (resolvedLessonId) {
      const lessonClauses = [{ _id: resolvedLessonId }, { lesson_id: resolvedLessonId }];
      if (ObjectId.isValid(resolvedLessonId) && String(new ObjectId(resolvedLessonId)) === resolvedLessonId) {
        lessonClauses.unshift({ _id: new ObjectId(resolvedLessonId) });
      }
      const lesson = await db.collection("lessons").findOne(
        { $or: lessonClauses },
        { projection: { title: 1, topic: 1, course_id: 1, module_id: 1 } },
      );
      if (lesson) {
        lessonTitle = lesson.topic || lesson.title || null;
        if (!resolvedCourseId && lesson.course_id) resolvedCourseId = String(lesson.course_id);
        if (!resolvedModuleId && lesson.module_id) resolvedModuleId = String(lesson.module_id);
      }
    }

    if (resolvedCourseId) {
      const courseClauses = [{ _id: resolvedCourseId }];
      if (ObjectId.isValid(resolvedCourseId) && String(new ObjectId(resolvedCourseId)) === resolvedCourseId) {
        courseClauses.unshift({ _id: new ObjectId(resolvedCourseId) });
      }
      const course = await db.collection("courses").findOne(
        { $or: courseClauses },
        { projection: { title: 1 } },
      );
      if (course) {
        courseTitle = course.title || null;
      }
    }

    return {
      course_id: resolvedCourseId,
      module_id: resolvedModuleId,
      lesson_id: resolvedLessonId,
      course_title: courseTitle,
      lesson_title: lessonTitle,
    };
  }

  async _enrichPracticeSets(list = []) {
    if (!Array.isArray(list) || list.length === 0) return [];
    const needCourseIds = [...new Set(list.filter((s) => s.course_id && !s.course_title).map((s) => String(s.course_id)))];
    const needLessonIds = [...new Set(list.filter((s) => s.lesson_id && !s.lesson_title).map((s) => String(s.lesson_id)))];

    const courseMap = new Map();
    if (needCourseIds.length) {
      const forms = needCourseIds.flatMap((id) => (ObjectId.isValid(id) ? [new ObjectId(id), id] : [id]));
      const courses = await db.collection("courses").find({ _id: { $in: forms } }, { projection: { title: 1 } }).toArray();
      courses.forEach((c) => courseMap.set(String(c._id), c.title));
    }

    const lessonMap = new Map();
    if (needLessonIds.length) {
      const forms = needLessonIds.flatMap((id) => (ObjectId.isValid(id) ? [new ObjectId(id), id] : [id]));
      const lessons = await db
        .collection("lessons")
        .find({ $or: [{ _id: { $in: forms } }, { lesson_id: { $in: needLessonIds } }] }, { projection: { title: 1, topic: 1, lesson_id: 1 } })
        .toArray();
      lessons.forEach((l) => {
        const title = l.topic || l.title;
        lessonMap.set(String(l._id), title);
        if (l.lesson_id) lessonMap.set(String(l.lesson_id), title);
      });
    }

    return list.map((s) => ({
      ...s,
      practice_id: s.practice_id || String(s._id),
      status: s.status || "published",
      course_title: s.course_title || (s.course_id ? courseMap.get(String(s.course_id)) || null : null),
      lesson_title: s.lesson_title || (s.lesson_id ? lessonMap.get(String(s.lesson_id)) || null : null),
    }));
  }

  async _upsertPracticeSet(practiceSet, extra = {}) {
    const practiceId = practiceSet.practice_id || `prac_${crypto.randomBytes(5).toString("hex")}`;
    const existing = await this.collection.findOne({ practice_id: practiceId });
    const merged = {
      ...practiceSet,
      ...extra,
      practice_id: practiceId,
      course_id: extra.course_id !== undefined ? extra.course_id : existing?.course_id ?? practiceSet.course_id ?? null,
      module_id: extra.module_id !== undefined ? extra.module_id : existing?.module_id ?? practiceSet.module_id ?? null,
      lesson_id: extra.lesson_id !== undefined ? extra.lesson_id : existing?.lesson_id ?? practiceSet.lesson_id ?? null,
      course_title: extra.course_title !== undefined ? extra.course_title : existing?.course_title ?? practiceSet.course_title ?? null,
      lesson_title: extra.lesson_title !== undefined ? extra.lesson_title : existing?.lesson_title ?? practiceSet.lesson_title ?? null,
      created_by: extra.created_by !== undefined ? extra.created_by : existing?.created_by ?? practiceSet.created_by ?? null,
      status: extra.status || existing?.status || practiceSet.status || "published",
      updated_at: new Date(),
    };
    const { _id, ...rest } = merged;
    await this.collection.updateOne(
      { practice_id: practiceId },
      { $set: rest, $setOnInsert: { created_at: new Date() } },
      { upsert: true },
    );
    return await this.collection.findOne({ practice_id: practiceId });
  }

  async generatePracticeSet(body = {}, user, { authHeader, fetchImpl } = {}) {
    if (!body.topic || typeof body.topic !== "string" || !body.topic.trim()) {
      throw httpError(400, "Provide a topic for the practice set.");
    }
    if (!isAiBackendConfigured()) {
      throw httpError(503, "AI practice generator is not configured.");
    }

    const placement = await this._resolvePlacementMeta({
      course_id: body.course_id,
      module_id: body.module_id,
      lesson_id: body.lesson_id,
    });

    const provider = body.provider || "gemini";
    const payload = {
      topic: body.topic.trim(),
      course_id: placement.course_id,
      module_id: placement.module_id,
      programming_language: body.programming_language || "Python",
      grade_level: body.grade_level || "Grade 8",
      concepts_to_cover: Array.isArray(body.concepts_to_cover) ? body.concepts_to_cover : [],
      provider,
      model: resolveFastApiModel(
        body.model !== undefined
          ? body.model
          : provider === "gemini"
            ? process.env.GEMINI_MODEL || "gemini-2.5-flash-lite"
            : null,
        provider,
      ),
    };

    const remoteSet = await aiJsonRequest("/api/v1/practice/generate", {
      method: "POST",
      body: payload,
      authHeader,
      fetchImpl,
    });
    const status = body.status === "draft" ? "draft" : "published";
    const saved = await this._upsertPracticeSet(remoteSet, {
      ...placement,
      status,
      created_by: user?._id ? String(user._id) : null,
    });
    return { ...saved, practice_id: saved.practice_id || String(saved._id) };
  }

  async listPracticeSets(query = {}, user = null, { authHeader, fetchImpl } = {}) {
    const filter = {};
    if (query.course_id) filter.course_id = String(query.course_id);
    if (query.module_id) filter.module_id = String(query.module_id);
    if (query.lesson_id) filter.lesson_id = String(query.lesson_id);
    if (user?.role === "student") {
      filter.status = { $nin: ["draft", "archived"] };
    }

    if (isAiBackendConfigured() && !query.lesson_id && !query.module_id) {
      try {
        const remote = await aiJsonRequest("/api/v1/practice", {
          method: "GET",
          query: query.course_id ? { course_id: query.course_id } : undefined,
          authHeader,
          fetchImpl,
        });
        const remoteList = Array.isArray(remote) ? remote : Array.isArray(remote?.data) ? remote.data : [];
        for (const item of remoteList) {
          if (item?.practice_id) {
            await this._upsertPracticeSet(item);
          }
        }
      } catch {
        // Fallback to local MongoDB records
      }
    }

    const list = await this.collection.find(filter).sort({ created_at: -1 }).limit(100).toArray();
    return await this._enrichPracticeSets(list);
  }

  async getPracticeSet(practiceId, { authHeader, fetchImpl } = {}) {
    const clauses = [{ practice_id: practiceId }, { _id: practiceId }];
    if (ObjectId.isValid(practiceId) && String(new ObjectId(practiceId)) === practiceId) {
      clauses.unshift({ _id: new ObjectId(practiceId) });
    }
    let found = await this.collection.findOne({ $or: clauses });

    if (!found && isAiBackendConfigured()) {
      const remote = await aiJsonRequest(`/api/v1/practice/${encodeURIComponent(practiceId)}`, {
        method: "GET",
        authHeader,
        fetchImpl,
      });
      found = await this._upsertPracticeSet(remote);
    }
    if (!found) throw httpError(404, "Practice set not found.");
    const [enriched] = await this._enrichPracticeSets([found]);
    return enriched;
  }

  async updatePracticeSet(practiceId, body = {}) {
    const existing = await this.getPracticeSet(practiceId);
    const nextCourseId = body.course_id !== undefined ? (body.course_id || null) : existing.course_id || null;
    const nextModuleId = body.module_id !== undefined ? (body.module_id || null) : existing.module_id || null;
    const nextLessonId = body.lesson_id !== undefined ? (body.lesson_id || null) : existing.lesson_id || null;

    const placement = await this._resolvePlacementMeta({
      course_id: nextCourseId,
      module_id: nextModuleId,
      lesson_id: nextLessonId,
    });

    const patch = {
      ...placement,
      updated_at: new Date(),
    };
    if (typeof body.topic === "string" && body.topic.trim()) {
      patch.topic = body.topic.trim();
    }
    if (["draft", "published", "archived"].includes(body.status)) {
      patch.status = body.status;
    }

    const filter = existing._id ? { _id: existing._id } : { practice_id: existing.practice_id };
    await this.collection.updateOne(filter, { $set: patch });
    const updated = await this.collection.findOne(filter);
    const [enriched] = await this._enrichPracticeSets([updated]);
    return enriched;
  }

  async deletePracticeSet(practiceId) {
    const clauses = [{ practice_id: practiceId }, { _id: practiceId }];
    if (ObjectId.isValid(practiceId) && String(new ObjectId(practiceId)) === practiceId) {
      clauses.unshift({ _id: new ObjectId(practiceId) });
    }
    const result = await this.collection.deleteOne({ $or: clauses });
    if (!result || result.deletedCount === 0) {
      throw httpError(404, "Practice set not found.");
    }
    return { deleted: true, practice_id: practiceId };
  }

  async submitSolution(practiceId, body = {}, user, { authHeader, fetchImpl } = {}) {
    if (typeof body.submitted_code !== "string" || !body.submitted_code.trim()) {
      throw httpError(400, "Submitted code is required.");
    }
    const existing = await this.getPracticeSet(practiceId, { authHeader, fetchImpl }).catch(() => null);
    const remotePracticeId = existing?.practice_id || practiceId;
    const studentId =
      user?.role === "student"
        ? user.student_code || String(user._id)
        : body.student_id || (user?._id ? String(user._id) : null);

    let evaluation = null;
    if (isAiBackendConfigured()) {
      try {
        evaluation = await aiJsonRequest(
          `/api/v1/practice/${encodeURIComponent(remotePracticeId)}/submit`,
          {
            method: "POST",
            body: {
              student_id: studentId,
              current_difficulty: body.current_difficulty || "easy",
              submitted_code: body.submitted_code,
              hints_used: Number(body.hints_used || 0),
            },
            authHeader,
            fetchImpl,
          },
        );
      } catch (err) {
        if (err.statusCode !== 404 || !existing) throw err;
      }
    }

    if (!evaluation && existing) {
      const exercises = Array.isArray(existing.exercises) ? existing.exercises : [];
      const diff = (body.current_difficulty || "easy").toLowerCase();
      const exercise = exercises.find((ex) => ex.difficulty === diff) || exercises[0];
      const normalizedSubmitted = body.submitted_code.replace(/\s+/g, " ").trim();
      const normalizedSolution = (exercise?.solution_code || "").replace(/\s+/g, " ").trim();
      const passed = Boolean(normalizedSolution && normalizedSubmitted.includes(normalizedSolution.slice(0, 20)));
      const nextMap = { easy: "medium", medium: "hard", hard: "hard" };
      evaluation = {
        passed,
        is_correct: passed,
        current_difficulty: diff,
        next_difficulty: passed ? nextMap[diff] || "medium" : diff,
        feedback: passed
          ? "Great solution! Ready for the next difficulty tier."
          : "Compare your logic with the task requirements and check edge cases or loop bounds.",
        expected_output: exercise?.expected_output || null,
      };
    }

    return normalizePracticeEvaluation(evaluation || {}, body.current_difficulty || "easy");
  }
}

export default new PracticeService();
