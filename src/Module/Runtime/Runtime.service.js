import crypto from "node:crypto";
import { ObjectId } from "mongodb";
import { db } from "../../DB/db.connection.js";
import lessonsRepository from "../Lessons/Lessons.repository.js";
import achievementsService from "../Achievements/Achievements.service.js";
import { canStudyLesson } from "../../Security/access.js";
import { httpError } from "../../Security/input.js";
import { aiJsonRequest, isAiBackendConfigured } from "../../Utils/aiClient.js";
import { normalizeAudioUrl } from "../../Utils/aiNormalizer.js";
import { activeLessonVersion, publishedLessonDocument } from "../../Whiteboard/lessonSummary.js";
import { normalizeNarrationTiming } from "../../Whiteboard/audioTiming.js";

function sanitizeStudentProfile(student, sessions = []) {
  if (!student) return null;
  const completedCount =
    student.lessons_completed ??
    (Array.isArray(student.completed_lessons) ? student.completed_lessons.length : 0);
  const struggling = Array.isArray(student.struggling_concepts)
    ? student.struggling_concepts.map((item) => ({
        concept_id: item.concept_id,
        concept_label: item.concept_label || item.concept_id,
        times_tested: item.times_tested || 0,
        times_correct: item.times_correct || 0,
        times_wrong: item.times_wrong || 0,
        last_misconception: item.last_misconception || item.last_diagnosed_misconception || null,
      }))
    : [];
  const archetype =
    student.coding_experience === "advanced"
      ? "fast_learner"
      : student.learning_styles?.includes("hands-on")
        ? "practical_code_first"
        : "foundational";

  return {
    student_id: student.student_code || String(student._id),
    mongo_id: String(student._id),
    first_name: student.first_name || "Student",
    last_name: student.last_name || "",
    email: student.email || "",
    student_code: student.student_code || String(student._id),
    grade_level: student.grade_level || "Grade 8",
    school_name: student.school_name || "ALMA Academy",
    lessons_completed: completedCount,
    current_streak: student.current_streak || 0,
    longest_streak: student.longest_streak || 0,
    xp: student.xp || 0,
    archetype,
    struggling_concepts: struggling,
    recent_sessions: sessions.slice(0, 10),
    preferences: student.preferences || {
      pacing: "standard",
      tone: "encouraging",
      voice_id: "en-US-Journey-F",
      language: "en",
    },
    created_at: student.created_at || new Date().toISOString(),
  };
}

class RuntimeService {
  get sessionsCollection() {
    return db.collection("student_lesson_sessions");
  }

  get studentsCollection() {
    return db.collection("students");
  }

  async resolveStudent(identifier, authUser) {
    const raw = (!identifier || identifier === "me") && authUser?._id
      ? String(authUser._id)
      : String(identifier || authUser?._id || "");
    if (!raw) throw httpError(400, "Student identifier is required.");

    if (authUser?.role === "student") {
      const matchesOwnId = String(authUser._id) === raw;
      const matchesOwnCode = authUser.student_code && String(authUser.student_code) === raw;
      if (!matchesOwnId && !matchesOwnCode) {
        throw httpError(403, "You can only access your own learning runtime.");
      }
    }

    const clauses = [{ student_code: raw }, { _id: raw }];
    if (ObjectId.isValid(raw) && String(new ObjectId(raw)) === raw) {
      clauses.unshift({ _id: new ObjectId(raw) });
    }
    const student = await this.studentsCollection.findOne({ $or: clauses });
    if (!student && authUser?.role === "student" && String(authUser._id) === raw) {
      return authUser;
    }
    return student;
  }

  async resolveLesson(lessonId, authUser) {
    const lesson = await lessonsRepository.findById(lessonId);
    if (lesson && authUser?.role === "student") {
      const allowed = await canStudyLesson(authUser, lesson);
      if (!allowed) throw httpError(403, "You do not have access to this lesson.");
    }
    return lesson;
  }

  _remoteLessonId(lesson, rawLessonId) {
    return lesson?.lesson_id || String(lesson?._id || rawLessonId);
  }

  _remoteStudentId(student, rawStudentId) {
    return student?.student_code || (student?._id ? String(student._id) : String(rawStudentId));
  }

  async getStudentProfile(studentIdParam, authUser, { authHeader, fetchImpl } = {}) {
    const student = await this.resolveStudent(studentIdParam, authUser);
    const remoteStudentId = this._remoteStudentId(student, studentIdParam);

    let remoteProfile = null;
    if (isAiBackendConfigured()) {
      try {
        remoteProfile = await aiJsonRequest(
          `/api/v1/runtime/students/${encodeURIComponent(remoteStudentId)}`,
          { method: "GET", authHeader, fetchImpl },
        );
      } catch (err) {
        if (err.statusCode !== 404 && !student) throw err;
      }
    }

    if (!student && !remoteProfile) {
      throw httpError(404, "Student not found.");
    }

    const sessionFilter = student?._id
      ? { $or: [{ student_id: student._id }, { student_id: String(student._id) }, { student_code: remoteStudentId }] }
      : { $or: [{ student_id: remoteStudentId }, { student_code: remoteStudentId }] };
    const sessions = await this.sessionsCollection.find(sessionFilter).sort({ updated_at: -1 }).limit(15).toArray();

    const baseProfile = sanitizeStudentProfile(student, sessions) || {};
    return {
      ...baseProfile,
      ...(remoteProfile || {}),
      student_id: remoteProfile?.student_id || baseProfile.student_id || remoteStudentId,
      mongo_id: baseProfile.mongo_id || null,
      lessons_completed: Math.max(baseProfile.lessons_completed || 0, remoteProfile?.lessons_completed || 0),
      current_streak: Math.max(baseProfile.current_streak || 0, remoteProfile?.current_streak || 0),
      struggling_concepts: baseProfile.struggling_concepts?.length
        ? baseProfile.struggling_concepts
        : remoteProfile?.struggling_concepts || [],
      recent_sessions: sessions,
    };
  }

  async startLessonSession(lessonId, body = {}, authUser, { authHeader, fetchImpl } = {}) {
    const student = await this.resolveStudent(body.student_id || "me", authUser);
    const lesson = await this.resolveLesson(lessonId, authUser);
    const remoteLessonId = this._remoteLessonId(lesson, lessonId);
    const remoteStudentId = this._remoteStudentId(student, body.student_id || authUser?._id);

    let remoteSession = null;
    if (isAiBackendConfigured()) {
      try {
        remoteSession = await aiJsonRequest(
          `/api/v1/runtime/lessons/${encodeURIComponent(remoteLessonId)}/start`,
          {
            method: "POST",
            body: { student_id: remoteStudentId },
            authHeader,
            fetchImpl,
          },
        );
      } catch (err) {
        if (err.statusCode !== 404 && !lesson) throw err;
      }
    }

    if (!remoteSession && !lesson) {
      throw httpError(404, "Lesson not found.");
    }

    const firstName = student?.first_name || "there";
    const streak = student?.current_streak || 0;
    const version = lesson ? activeLessonVersion(authUser?.role === "student" ? publishedLessonDocument(lesson) : lesson) : null;
    const sections = version?.sections || lesson?.sections || [];
    const sessionId = remoteSession?.session_id || `sess_${crypto.randomBytes(6).toString("hex")}`;
    const greeting =
      remoteSession?.personalized_wrapper?.prefix_audio_text ||
      (streak > 0
        ? `Welcome back, ${firstName}! You're on a ${streak}-day streak. Let's explore ${lesson?.topic || "this lesson"} together.`
        : `Hi ${firstName}! Let's walk through ${lesson?.topic || "this lesson"} step by step.`);

    const sessionDoc = {
      session_id: sessionId,
      student_id: student?._id || remoteStudentId,
      student_code: student?.student_code || remoteStudentId,
      lesson_id: String(lesson?._id || lessonId),
      ai_lesson_id: remoteLessonId,
      lesson_title: remoteSession?.lesson_title || version?.title || lesson?.topic || "Lesson",
      current_section_order: 1,
      personalized_greeting: greeting,
      checkpoint_logs: [],
      dialogue_logs: [],
      status: "active",
      created_at: new Date(),
      updated_at: new Date(),
    };

    await this.sessionsCollection.updateOne(
      { session_id: sessionId },
      { $setOnInsert: sessionDoc },
      { upsert: true },
    );

    const profile = sanitizeStudentProfile(student);
    const mergedStudent = remoteSession?.student
      ? {
          ...profile,
          ...remoteSession.student,
          archetype: remoteSession.student.archetype || profile?.archetype || null,
        }
      : profile;
    const remoteWrapper = remoteSession?.personalized_wrapper;

    return {
      session_id: sessionId,
      lesson_id: String(lesson?._id || lessonId),
      ai_lesson_id: remoteLessonId,
      lesson_title: sessionDoc.lesson_title,
      student: mergedStudent,
      personalized_wrapper: remoteWrapper
        ? {
            ...remoteWrapper,
            struggling_concepts_addressed: Array.isArray(remoteWrapper.struggling_concepts_addressed)
              ? remoteWrapper.struggling_concepts_addressed
              : [],
          }
        : {
            prefix_audio_text: greeting,
            suffix_audio_text: null,
            student_name: firstName,
            streak,
            struggling_concepts_addressed: [],
          },
      total_segments: remoteSession?.total_segments || version?.segments?.length || sections.length || 1,
      est_duration_minutes: remoteSession?.est_duration_minutes || lesson?.target_duration_minutes || 15,
      segmentation: remoteSession?.segmentation || lesson?.segmentation || null,
    };
  }

  async getRuntimeSession(sessionId, authUser, { authHeader, fetchImpl } = {}) {
    const localSession = await this.sessionsCollection.findOne({ session_id: sessionId });
    if (localSession && authUser?.role === "student") {
      const matches =
        String(localSession.student_id) === String(authUser._id) ||
        (authUser.student_code && localSession.student_code === authUser.student_code);
      if (!matches) throw httpError(403, "You do not have access to this session.");
    }

    let remoteSession = null;
    if (isAiBackendConfigured()) {
      try {
        remoteSession = await aiJsonRequest(
          `/api/v1/runtime/sessions/${encodeURIComponent(sessionId)}`,
          { method: "GET", authHeader, fetchImpl },
        );
      } catch (err) {
        if (err.statusCode !== 404 && !localSession) throw err;
      }
    }

    if (!localSession && !remoteSession) {
      throw httpError(404, "Runtime session not found.");
    }

    return {
      ...(remoteSession || {}),
      ...(localSession || {}),
      checkpoint_logs: localSession?.checkpoint_logs?.length
        ? localSession.checkpoint_logs
        : remoteSession?.checkpoint_logs || [],
      dialogue_logs: localSession?.dialogue_logs?.length
        ? localSession.dialogue_logs
        : remoteSession?.dialogue_logs || [],
    };
  }

  async getSlideAudioBundle(lessonId, segmentOrder, body = {}, authUser, { authHeader, fetchImpl } = {}) {
    const student = await this.resolveStudent(body.student_id || "me", authUser);
    const lesson = await this.resolveLesson(lessonId, authUser);
    const remoteLessonId = this._remoteLessonId(lesson, lessonId);
    const remoteStudentId = this._remoteStudentId(student, body.student_id || authUser?._id);
    const segOrderNum = Number(segmentOrder);

    const version = lesson
      ? activeLessonVersion(authUser?.role === "student" ? publishedLessonDocument(lesson) : lesson)
      : null;
    const sectionIdx = version?.sections?.findIndex((s) => Number(s.order) === segOrderNum) ?? -1;
    const section = sectionIdx >= 0 ? version.sections[sectionIdx] : version?.sections?.[segOrderNum - 1];
    const segmentIdx = version?.segments?.findIndex((s) => Number(s.order_in_lesson) === segOrderNum) ?? -1;
    const segment = segmentIdx >= 0 ? version.segments[segmentIdx] : version?.segments?.[segOrderNum - 1];
    const coreScript = segment?.narration_text || section?.whiteboard?.narration || "";
    const cleanScript = (value) => String(value || "").replace(/\s+/g, " ").trim();
    const boardMatchesScript = cleanScript(section?.whiteboard?.narration) === cleanScript(coreScript);

    const usePersonalized = body.use_personalized ?? true;
    const cachedUrl = normalizeAudioUrl(segment?.audio_url || (boardMatchesScript ? section?.whiteboard?.audio_url : null));
    const cachedBundle = cachedUrl
      ? {
          segment_order: segOrderNum,
          core_text: coreScript,
          audio_timing: normalizeNarrationTiming(segment?.audio_timing || (boardMatchesScript ? section?.whiteboard?.audio_timing : null)),
          core_audio_url: cachedUrl,
          core_cached: true,
          core_provider: body.provider || "elevenlabs",
          prefix_text: null,
          prefix_audio_url: null,
          suffix_text: null,
          suffix_audio_url: null,
        }
      : null;

    if (cachedBundle && !body.force_regenerate && (!usePersonalized || !isAiBackendConfigured())) {
      return cachedBundle;
    }

    if (!isAiBackendConfigured()) {
      throw httpError(503, "AI voice service is not configured and no cached narration audio exists for this section.");
    }

    let bundle;
    try {
      bundle = await aiJsonRequest(
        `/api/v1/runtime/lessons/${encodeURIComponent(remoteLessonId)}/segments/${segOrderNum}/audio`,
        {
          method: "POST",
          body: {
            student_id: remoteStudentId,
            provider: body.provider || "elevenlabs",
            ...(body.voice_name ? { voice_name: body.voice_name } : {}),
            speaking_rate: body.speaking_rate ?? 1.0,
            use_personalized: usePersonalized,
            ...(coreScript ? { narration_text: coreScript, narration_script_hash: crypto.createHash("sha256").update(coreScript).digest("hex"), audio_timing_version: 1 } : {}),
            ...(boardMatchesScript && Array.isArray(section?.whiteboard?.scenes) ? { whiteboard_captions: section.whiteboard.scenes.filter((scene) => scene.action_type === "draw_caption").map((scene) => ({ scene_id: scene.id, text: scene.payload?.content || "", time_offset: scene.time_offset })) } : {}),
          },
          authHeader,
          fetchImpl,
        },
      );
    } catch (err) {
      if (cachedBundle && !body.force_regenerate) {
        return cachedBundle;
      }
      throw err;
    }

    const normalizedCoreUrl = normalizeAudioUrl(bundle?.core_audio_url);
    if (coreScript && bundle?.core_text && cleanScript(bundle.core_text) !== cleanScript(coreScript)) {
      if (cachedBundle && !body.force_regenerate) return cachedBundle;
      throw httpError(409, "The voice script differs from this lesson. Regenerate the audio for the current written explanation.");
    }
    const audioTiming = normalizeNarrationTiming(bundle?.audio_timing);
    if (normalizedCoreUrl && lesson?._id && Array.isArray(lesson.versions) && version?.version_no != null) {
      try {
        const versionIndex = lesson.versions.findIndex((item) => item.version_no === version.version_no);
        const localSegment = lesson.versions[versionIndex]?.segments?.findIndex((item, idx) => Number(item.order_in_lesson ?? idx + 1) === segOrderNum) ?? -1;
        const localSection = lesson.versions[versionIndex]?.sections?.findIndex((item, idx) => Number(item.order ?? idx + 1) === segOrderNum) ?? -1;
        // Only audio fields change. Concurrent teacher edits, questions and
        // lesson versions are never replaced with an older fetched document.
        await lessonsRepository.attachNarrationAudio(lesson._id, { versionIndex, versionNo: version.version_no, segmentIndex: localSegment, sectionIndex: boardMatchesScript ? localSection : -1, script: coreScript, audioUrl: normalizedCoreUrl, audioTiming });
      } catch {}
    }

    return {
      ...bundle,
      audio_timing: audioTiming,
      prefix_text: bundle?.prefix_text ?? null,
      core_text: bundle?.core_text ?? coreScript,
      suffix_text: bundle?.suffix_text ?? null,
      core_audio_url: normalizedCoreUrl,
      prefix_audio_url: normalizeAudioUrl(bundle?.prefix_audio_url),
      suffix_audio_url: normalizeAudioUrl(bundle?.suffix_audio_url),
    };
  }

  async answerCheckpoint(lessonId, body = {}, authUser, { authHeader, fetchImpl } = {}) {
    const student = await this.resolveStudent(body.student_id || "me", authUser);
    const lesson = await this.resolveLesson(lessonId, authUser);
    const remoteLessonId = this._remoteLessonId(lesson, lessonId);
    const remoteStudentId = this._remoteStudentId(student, body.student_id || authUser?._id);
    const selected = body.selected_option ?? body.selected_answer ?? body.student_answer_text ?? "";
    const sectionOrder = Number(body.section_order || 1);
    const currentSegmentOrder = Number(body.current_segment_order || sectionOrder);

    let evaluation = null;
    if (isAiBackendConfigured()) {
      try {
        evaluation = await aiJsonRequest(
          `/api/v1/runtime/lessons/${encodeURIComponent(remoteLessonId)}/checkpoints/answer`,
          {
            method: "POST",
            body: {
              session_id: body.session_id,
              student_id: remoteStudentId,
              section_order: sectionOrder,
              current_segment_order: currentSegmentOrder,
              selected_option: selected,
              selected_answer: selected,
            },
            authHeader,
            fetchImpl,
          },
        );
      } catch (err) {
        if (err.statusCode !== 404 && !lesson) throw err;
      }
    }

    const version = lesson ? activeLessonVersion(authUser?.role === "student" ? publishedLessonDocument(lesson) : lesson) : null;
    const sections = version?.sections || lesson?.sections || [];
    const section = sections.find((s) => Number(s.order) === sectionOrder) || sections[sectionOrder - 1];

    if (!evaluation) {
      if (!section?.diagnostic_check) throw httpError(404, "Checkpoint not found for this section.");
      const check = section.diagnostic_check;
      const isCorrect = selected === check.correct_answer;
      const misconception = !isCorrect ? (check.misconception_map?.[selected] || null) : null;
      evaluation = {
        is_correct: isCorrect,
        explanation: check.explanation,
        detected_misconception: misconception,
        action: isCorrect ? "CONTINUE" : "ROUTE_TO_REMEDIATION",
        remediation_blocks: isCorrect ? null : (section.remediation_blocks || []),
        current_streak: student?.current_streak || 0,
        feedback_message: isCorrect
          ? check.explanation
          : misconception || "Let's review the worked example step by step.",
      };
    }

    if (body.session_id) {
      await this.sessionsCollection.updateOne(
        { session_id: body.session_id },
        {
          $set: {
            current_section_order: evaluation.is_correct ? sectionOrder + 1 : sectionOrder,
            updated_at: new Date(),
          },
          $push: {
            checkpoint_logs: {
              section_order: sectionOrder,
              selected_answer: String(selected),
              is_correct: Boolean(evaluation.is_correct),
              detected_misconception: evaluation.detected_misconception || null,
              routed_to_remediation: evaluation.action === "ROUTE_TO_REMEDIATION",
              answered_at: new Date(),
            },
          },
        },
      );
    }

    if (student?._id && section?.diagnostic_check?.concept_tag) {
      const conceptId = section.diagnostic_check.concept_tag;
      const existingStruggle = (student.struggling_concepts || []).find((c) => c.concept_id === conceptId);
      if (existingStruggle) {
        await this.studentsCollection.updateOne(
          { _id: student._id, "struggling_concepts.concept_id": conceptId },
          {
            $inc: {
              "struggling_concepts.$.times_tested": 1,
              "struggling_concepts.$.times_wrong": evaluation.is_correct ? 0 : 1,
            },
            ...(evaluation.detected_misconception
              ? { $set: { "struggling_concepts.$.last_diagnosed_misconception": evaluation.detected_misconception } }
              : {}),
          },
        );
      } else if (!evaluation.is_correct) {
        await this.studentsCollection.updateOne(
          { _id: student._id },
          {
            $push: {
              struggling_concepts: {
                concept_id: conceptId,
                concept_label: section.title || conceptId.replace(/_/g, " "),
                times_tested: 1,
                times_wrong: 1,
                last_diagnosed_misconception: evaluation.detected_misconception || null,
              },
            },
          },
        );
      }
    }

    return evaluation;
  }

  async askAlma(lessonId, body = {}, authUser, { authHeader, fetchImpl } = {}) {
    const student = await this.resolveStudent(body.student_id || "me", authUser);
    const lesson = await this.resolveLesson(lessonId, authUser);
    const remoteLessonId = this._remoteLessonId(lesson, lessonId);
    const remoteStudentId = this._remoteStudentId(student, body.student_id || authUser?._id);
    const sectionOrder = Number(body.current_section_order || 1);
    const questionText = String(body.question_text || "").trim();
    if (!questionText) throw httpError(400, "Enter a question for ALMA.");

    let answer = null;
    if (isAiBackendConfigured()) {
      try {
        answer = await aiJsonRequest(
          `/api/v1/runtime/lessons/${encodeURIComponent(remoteLessonId)}/ask-alma`,
          {
            method: "POST",
            body: {
              session_id: body.session_id || "default",
              student_id: remoteStudentId,
              current_section_order: sectionOrder,
              question_text: questionText,
            },
            authHeader,
            fetchImpl,
          },
        );
      } catch (err) {
        if (err.statusCode !== 404 && !lesson) throw err;
      }
    }

    if (!answer) {
      const version = lesson ? activeLessonVersion(lesson) : null;
      const section = version?.sections?.[sectionOrder - 1] || lesson?.sections?.[sectionOrder - 1];
      const codeBlock = section?.blocks?.find((b) => b.type === "code")?.code || null;
      const explanation =
        section?.blocks?.find((b) => b.type === "paragraph")?.text ||
        section?.purpose ||
        "Let's trace the worked example line by line to see how each step changes the result.";
      answer = {
        student_name: student?.first_name || "Student",
        question: questionText,
        spoken_answer: `Great question! In "${section?.title || lesson?.topic || "this section"}": ${explanation}`,
        referenced_code: codeBlock,
      };
    }

    if (body.session_id) {
      await this.sessionsCollection.updateOne(
        { session_id: body.session_id },
        {
          $set: { updated_at: new Date() },
          $push: {
            dialogue_logs: {
              section_order: sectionOrder,
              question: questionText,
              spoken_answer: answer.spoken_answer,
              asked_at: new Date(),
            },
          },
        },
      );
    }

    return answer;
  }

  async startLiveInterrupt(lessonId, body = {}, authUser, { authHeader, fetchImpl } = {}) {
    const student = await this.resolveStudent(body.student_id || "me", authUser);
    const lesson = await this.resolveLesson(lessonId, authUser);
    const remoteLessonId = this._remoteLessonId(lesson, lessonId);
    const remoteStudentId = this._remoteStudentId(student, body.student_id || authUser?._id);

    if (!isAiBackendConfigured()) {
      throw httpError(503, "Live voice interrupt requires the AI backend service.");
    }

    return await aiJsonRequest(
      `/api/v1/runtime/lessons/${encodeURIComponent(remoteLessonId)}/live-interrupt/start`,
      {
        method: "POST",
        body: {
          session_id: body.session_id || null,
          student_id: remoteStudentId,
          current_segment_order: Number(body.current_segment_order || 1),
          current_section_order: body.current_section_order ? Number(body.current_section_order) : null,
          paused_at_seconds: body.paused_at_seconds ?? 0,
          voice_name: body.voice_name || "Kore",
          ...(body.initial_question_hint ? { initial_question_hint: body.initial_question_hint } : {}),
        },
        authHeader,
        fetchImpl,
      },
    );
  }

  async endLiveInterrupt(lessonId, body = {}, authUser, { authHeader, fetchImpl } = {}) {
    const student = await this.resolveStudent(body.student_id || "me", authUser);
    const lesson = await this.resolveLesson(lessonId, authUser);
    const remoteLessonId = this._remoteLessonId(lesson, lessonId);
    const remoteStudentId = this._remoteStudentId(student, body.student_id || authUser?._id);
    const turns = Array.isArray(body.turns) ? body.turns : [];

    let remoteResult = null;
    if (isAiBackendConfigured()) {
      try {
        remoteResult = await aiJsonRequest(
          `/api/v1/runtime/lessons/${encodeURIComponent(remoteLessonId)}/live-interrupt/end`,
          {
            method: "POST",
            body: {
              session_id: body.session_id,
              student_id: remoteStudentId,
              current_segment_order: Number(body.current_segment_order || 1),
              ...(body.current_section_order ? { current_section_order: Number(body.current_section_order) } : {}),
              ...(body.interrupt_id ? { interrupt_id: body.interrupt_id } : {}),
              duration_seconds: body.duration_seconds ?? 0,
              turns,
            },
            authHeader,
            fetchImpl,
          },
        );
      } catch (err) {
        if (err.statusCode !== 404) throw err;
      }
    }

    if (body.session_id && turns.length) {
      const entries = turns.map((turn) => ({
        section_order: Number(body.current_section_order || body.current_segment_order || 1),
        question: turn.student_text || "",
        spoken_answer: turn.alma_text || "",
        asked_at: new Date(),
      }));
      await this.sessionsCollection.updateOne(
        { session_id: body.session_id },
        {
          $set: { updated_at: new Date() },
          $push: { dialogue_logs: { $each: entries } },
        },
      );
    }

    const updatedSession = body.session_id
      ? await this.sessionsCollection.findOne({ session_id: body.session_id })
      : null;

    return remoteResult || {
      status: "saved",
      session_id: body.session_id,
      turns_saved: turns.length,
      total_dialogue_logs: updatedSession?.dialogue_logs?.length || turns.length,
    };
  }

  async completeLessonSession(lessonId, body = {}, authUser, { authHeader, fetchImpl } = {}) {
    const student = await this.resolveStudent(body.student_id || "me", authUser);
    const lesson = await this.resolveLesson(lessonId, authUser);
    const remoteLessonId = this._remoteLessonId(lesson, lessonId);
    const remoteStudentId = this._remoteStudentId(student, body.student_id || authUser?._id);

    let remoteResult = null;
    if (isAiBackendConfigured()) {
      try {
        remoteResult = await aiJsonRequest(
          `/api/v1/runtime/lessons/${encodeURIComponent(remoteLessonId)}/complete`,
          {
            method: "POST",
            body: {
              session_id: body.session_id,
              student_id: remoteStudentId,
              ...(body.current_segment_order != null
                ? { current_segment_order: Number(body.current_segment_order) }
                : {}),
            },
            authHeader,
            fetchImpl,
          },
        );
      } catch (err) {
        if (err.statusCode !== 404) throw err;
      }
    }

    if (body.session_id) {
      await this.sessionsCollection.updateOne(
        { session_id: body.session_id },
        {
          $set: {
            status: "completed",
            completed_at: new Date(),
            updated_at: new Date(),
          },
        },
      );
    }

    let achievementResult = null;
    if (student?._id && lesson && body.answers && body.version_no != null) {
      try {
        achievementResult = await achievementsService.completeLesson(
          String(student._id),
          String(lesson._id),
          { version_no: body.version_no, answers: body.answers },
        );
      } catch {}
    }

    return {
      ...(remoteResult || {}),
      session_id: body.session_id,
      status: "completed",
      ...(achievementResult ? { achievement: achievementResult } : {}),
    };
  }
}

export default new RuntimeService();
