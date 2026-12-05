import crypto from "node:crypto";
import { ObjectId } from "mongodb";
import { db } from "../../DB/db.connection.js";
import { httpError } from "../../Security/input.js";
import { aiJsonRequest, isAiBackendConfigured, resolveFastApiModel } from "../../Utils/aiClient.js";

class PracticeService {
  get collection() {
    return db.collection("practice_sets");
  }

  async _upsertPracticeSet(practiceSet, extra = {}) {
    const practiceId = practiceSet.practice_id || `prac_${crypto.randomBytes(5).toString("hex")}`;
    const doc = {
      ...practiceSet,
      ...extra,
      practice_id: practiceId,
      updated_at: new Date(),
    };
    const { _id, ...rest } = doc;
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

    const payload = {
      topic: body.topic.trim(),
      course_id: body.course_id || null,
      module_id: body.module_id || null,
      programming_language: body.programming_language || "Python",
      grade_level: body.grade_level || "Grade 8",
      concepts_to_cover: Array.isArray(body.concepts_to_cover) ? body.concepts_to_cover : [],
      provider: body.provider || "gemini",
      model: resolveFastApiModel(body.model || process.env.GEMINI_MODEL, body.provider || "gemini"),
    };

    const remoteSet = await aiJsonRequest("/api/v1/practice/generate", {
      method: "POST",
      body: payload,
      authHeader,
      fetchImpl,
    });
    const saved = await this._upsertPracticeSet(remoteSet, {
      created_by: user?._id ? String(user._id) : null,
    });
    return { ...saved, practice_id: saved.practice_id || String(saved._id) };
  }

  async listPracticeSets(query = {}, { authHeader, fetchImpl } = {}) {
    const filter = query.course_id ? { course_id: String(query.course_id) } : {};
    const localSets = await this.collection.find(filter).sort({ created_at: -1 }).limit(100).toArray();

    if (!isAiBackendConfigured()) return localSets;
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
      return await this.collection.find(filter).sort({ created_at: -1 }).limit(100).toArray();
    } catch {
      return localSets;
    }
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
    return found;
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

    return evaluation;
  }
}

export default new PracticeService();
