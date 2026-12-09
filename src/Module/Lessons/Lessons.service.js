import crypto from 'crypto';
import lessonsRepository from './Lessons.repository.js';
import lessonGenerationsRepository from '../LessonGenerations/LessonGenerations.repository.js';
import { prepareLessonWhiteboards } from '../../Whiteboard/prepareLessonWhiteboards.js';
import { activeLessonVersion, isPublishedLesson, lessonSummary, normalizeVisibility, publishedLessonDocument } from '../../Whiteboard/lessonSummary.js';
import { ObjectId } from 'mongodb';
import { canStudyLesson } from '../../Security/access.js';
import { httpError } from '../../Security/input.js';
import { aiJsonRequest, isAiBackendConfigured, resolveFastApiModel } from '../../Utils/aiClient.js';
import { normalizeAiLessonToDocument, withClientLessonIds } from '../../Utils/aiNormalizer.js';
import coursesRepository from '../Courses/Courses.repository.js';
import modulesRepository from '../Modules/Modules.repository.js';
import studentsRepository from '../Students/Students.repository.js';
import teacherGroupsRepository from '../TeacherGroups/TeacherGroups.repository.js';

class LessonsService {
  async createLesson(data) {
    return await lessonsRepository.create(prepareLessonWhiteboards(data));
  }

  async getAllLessons(filter, options, user) {
    const lessons = await lessonsRepository.findAll(filter, options);
    const scoped = user?.role === 'student'
      ? lessons.filter(isPublishedLesson).map(publishedLessonDocument)
      : lessons;
    return scoped.map(withClientLessonIds);
  }

  async getMyLessons(user = null) {
    let student = null;
    if (user?._id && (!user.role || user.role === 'student')) {
      student = await studentsRepository.findById(user._id);
    }

    const enrolledCourseIds = student?.enrolled_courses || [];
    let availableLessons = [];

    // All courses cache for fast title lookup & group restriction check
    const allCourses = await coursesRepository.findAll({});
    const coursesMap = new Map();
    const courseGroupMap = new Map();
    const hiddenCourseIds = new Set();
    allCourses.forEach((c) => {
      const idStr = c._id.toString();
      coursesMap.set(idStr, c.title);
      if (c.group_id) courseGroupMap.set(idStr, String(c.group_id));
      if (c.status && c.status !== 'published') hiddenCourseIds.add(idStr);
    });

    // Joined Teacher Groups for this student (needed for strict group-only visibility)
    let studentGroups = [];
    if (student?._id) {
      try {
        studentGroups = await teacherGroupsRepository.findByStudentId(student._id);
      } catch (grpErr) {
        console.error('Error fetching student groups:', grpErr);
      }
    }
    const myGroupIdSet = new Set(studentGroups.map((g) => String(g._id)));
    const canSeeGroupScoped = (lesson) => {
      const lessonGroupId = lesson.group_id ? String(lesson.group_id) : null;
      const courseGroupId = lesson.course_id ? courseGroupMap.get(String(lesson.course_id)) || null : null;
      const restricted = lessonGroupId || courseGroupId;
      return !restricted || myGroupIdSet.has(restricted);
    };

    // All modules cache for fast title lookup
    const allModules = await modulesRepository.findAll({});
    const modulesMap = new Map();
    allModules.forEach((m) => {
      modulesMap.set(m._id.toString(), m.title);
    });

    // Strictly fetch lessons belonging to the enrolled courses of the logged in student
    if (enrolledCourseIds.length > 0) {
      availableLessons = await lessonsRepository.findByCourseIds(enrolledCourseIds);
    }

    const completedLessonSet = new Set(
      (student?.completed_lessons || []).map((id) => String(id))
    );

    // Enrich available lessons with course & module titles
    const enrichedAvailable = availableLessons
      .filter((l) => isPublishedLesson(l) && !(l.course_id && hiddenCourseIds.has(String(l.course_id))) && canSeeGroupScoped(l))
      .sort((a, b) => (a.order ?? 1e9) - (b.order ?? 1e9))
      .map((l) => {
        const courseIdStr = l.course_id ? l.course_id.toString() : null;
        const moduleIdStr = l.module_id ? l.module_id.toString() : null;
        const isDone = completedLessonSet.has(String(l._id));
        return {
          ...lessonSummary(l),
          topic: l.topic || l.title || 'Lesson',
          course_title: courseIdStr ? coursesMap.get(courseIdStr) || 'Platform Course' : 'Platform Course',
          module_title: moduleIdStr ? modulesMap.get(moduleIdStr) || 'Core Module' : 'Core Module',
          target_duration_minutes: l.target_duration_minutes || l.estimated_duration_minutes || 15,
          status: isDone ? 'completed' : 'not started',
        };
      });

    // Teacher group lessons strictly for the student's assigned teacher or joined teacher groups
    let teacherLessonsRaw = [];
    if (student?.teacher_id) {
      teacherLessonsRaw = await lessonsRepository.findTeacherLessons(student.teacher_id);
    }
    const enrichedTeacherLessons = teacherLessonsRaw
      .filter((l) => isPublishedLesson(l) && !(l.course_id && hiddenCourseIds.has(String(l.course_id))) && canSeeGroupScoped(l))
      .map((l) => {
        const courseIdStr = l.course_id ? l.course_id.toString() : null;
        const moduleIdStr = l.module_id ? l.module_id.toString() : null;
        const isDone = completedLessonSet.has(String(l._id));
        return {
          ...lessonSummary(l),
          topic: l.topic || l.title || 'Teacher Lesson',
          course_title: courseIdStr ? coursesMap.get(courseIdStr) || 'Classroom Room' : 'Teacher Classroom',
          module_title: moduleIdStr ? modulesMap.get(moduleIdStr) || 'Assigned Group Lesson' : 'Assigned Group Lesson',
          target_duration_minutes: l.target_duration_minutes || l.estimated_duration_minutes || 15,
          status: isDone ? 'completed' : 'active',
        };
      });

    // Also include lessons from joined Teacher Groups (both direct group lessons and group courses)
    if (student?._id && studentGroups.length > 0) {
      try {
        const linkedIds = [...new Set(studentGroups.flatMap(group => (group.lessons || []).map(lesson => lesson.lesson_id).filter(Boolean)))];
        const groupCourseIds = [...new Set(studentGroups.flatMap(group => (group.courses || []).map(c => String(c._id || c)).filter(Boolean)))];
        const linkedLessons = linkedIds.length ? await lessonsRepository.findByIds(linkedIds) : [];
        const groupCourseLessons = groupCourseIds.length ? await lessonsRepository.findByCourseIds(groupCourseIds) : [];
        const allLinkedById = new Map(linkedLessons.map(lesson => [lesson._id.toString(), lesson]));
        const linkedMap = new Map(
          linkedLessons
            .filter((lesson) => isPublishedLesson(lesson) && !(lesson.course_id && hiddenCourseIds.has(String(lesson.course_id))) && canSeeGroupScoped(lesson))
            .map(lesson => [lesson._id.toString(), lessonSummary(lesson)])
        );
        studentGroups.forEach((group) => {
          const groupCourseIdSet = new Set((group.courses || []).map((c) => String(c._id || c)));
          groupCourseLessons
            .filter((lesson) => lesson.course_id && groupCourseIdSet.has(String(lesson.course_id)) && isPublishedLesson(lesson) && !hiddenCourseIds.has(String(lesson.course_id)))
            .forEach((lesson) => {
              const lessonIdKey = String(lesson._id);
              const isDone = completedLessonSet.has(lessonIdKey);
              enrichedTeacherLessons.push({
                ...lessonSummary(lesson),
                _id: lessonIdKey,
                topic: lesson.topic || lesson.title,
                title: lesson.title || lesson.topic,
                course_title: `${group.name} · ${coursesMap.get(String(lesson.course_id)) || 'Class Course'}`,
                module_title: `${group.subject} · Group Course`,
                programming_language: lesson.programming_language || 'Python',
                target_duration_minutes: lesson.target_duration_minutes || 15,
                grade_level: group.grade_level,
                status: isDone ? 'completed' : 'active',
                teacher_name: group.teacher_name,
                is_group_lesson: true,
                is_available: true,
              });
            });
          (group.lessons || []).forEach((gl) => {
            // If the linked lesson exists in DB but is unpublished/draft, hide it from students
            if (gl.lesson_id && allLinkedById.has(gl.lesson_id) && !linkedMap.has(gl.lesson_id)) {
              return;
            }
            const linked = linkedMap.get(gl.lesson_id);
            const lessonIdKey = gl.lesson_id || gl._id.toString();
            const isDone = completedLessonSet.has(String(lessonIdKey));
            enrichedTeacherLessons.push({
              ...linked,
              _id: lessonIdKey,
              topic: gl.topic || gl.title,
              title: gl.title,
              course_title: group.name,
              module_title: `${group.subject} · Code: ${group.class_code}`,
              programming_language: gl.programming_language || 'Python',
              target_duration_minutes: gl.duration_minutes || 15,
              grade_level: group.grade_level,
              status: isDone ? 'completed' : 'active',
              teacher_name: group.teacher_name,
              is_group_lesson: true,
              is_available: Boolean(linked),
            });
          });
        });
      } catch (grpErr) {
        console.error('Error fetching student group lessons:', grpErr);
      }
    }

    return {
      available_lessons: enrichedAvailable,
      teacher_lessons: [...new Map(enrichedTeacherLessons.map(lesson => [lesson._id.toString(), lesson])).values()],
      enrolled_course_ids: enrolledCourseIds,
    };
  }

  async getLessonById(id, user, { authHeader, fetchImpl } = {}) {
    let lesson = await lessonsRepository.findById(id);
    if (!lesson && isAiBackendConfigured()) {
      try {
        const remote = await aiJsonRequest(`/api/v1/lessons/${encodeURIComponent(id)}`, {
          method: 'GET',
          authHeader,
          fetchImpl,
        });
        const normalized = normalizeAiLessonToDocument(remote);
        lesson = await lessonsRepository.upsertByLessonId(normalized.lesson_id || id, normalized);
        if (user && !await canStudyLesson(user, lesson)) {
          throw httpError(403, 'You do not have access to this lesson.');
        }
      } catch (err) {
        if (err.statusCode && err.statusCode !== 404) throw err;
      }
    }
    if (!lesson) {
      const error = new Error('Lesson not found');
      error.statusCode = 404;
      throw error;
    }
    if (user?.role === 'student') lesson = publishedLessonDocument(lesson);

    let courseTitle = 'Platform Course';
    if (lesson.course_id) {
      const course = await coursesRepository.findById(lesson.course_id);
      if (course) courseTitle = course.title;
    }

    let moduleTitle = 'Core Module';
    if (lesson.module_id) {
      const mod = await modulesRepository.findById(lesson.module_id);
      if (mod) moduleTitle = mod.title;
    }

    return withClientLessonIds({
      ...prepareLessonWhiteboards(lesson, { preserveExisting: true, upgradeExisting: true }),
      topic: lesson.topic || lesson.title,
      course_title: courseTitle,
      module_title: moduleTitle,
    });
  }

  async generateLessonNested(body, user, { authHeader, fetchImpl } = {}) {
    const spec = body?.spec;
    if (!spec || typeof spec !== 'object' || !spec.topic) {
      throw httpError(400, 'Provide a valid spec with topic and learning_objectives.');
    }
    if (!isAiBackendConfigured()) {
      throw httpError(503, 'AI lesson generation service is not configured.');
    }
    const provider = body.provider || 'gemini';
    const payload = {
      spec: {
        ...spec,
        course_id: spec.course_id ?? body.course_id ?? null,
        module_id: spec.module_id ?? body.module_id ?? null,
        created_by: spec.created_by ?? body.created_by ?? (user?._id ? String(user._id) : null),
      },
      provider,
      model: resolveFastApiModel(
        body.model !== undefined
          ? body.model
          : provider === 'gemini'
            ? process.env.GEMINI_MODEL || 'gemini-2.5-flash-lite'
            : null,
        provider,
      ),
      course_id: body.course_id ?? spec.course_id ?? null,
      module_id: body.module_id ?? spec.module_id ?? null,
      created_by: body.created_by ?? (user?._id ? String(user._id) : null),
    };
    const remote = await aiJsonRequest('/api/v1/lessons/generate', {
      method: 'POST',
      body: payload,
      authHeader,
      fetchImpl,
    });
    const remoteJob = remote?.data || remote;
    const jobRecord = {
      job_id: remoteJob?.job_id || `job_${crypto.randomBytes(5).toString('hex')}`,
      requested_by: user?._id ? String(user._id) : payload.created_by,
      course_id: payload.course_id || null,
      module_id: payload.module_id || null,
      topic: spec.topic,
      programming_language: spec.programming_language || 'Python',
      grade_level: spec.grade_level || 'Grade 8',
      model: payload.model,
      objectives: spec.learning_objectives || [],
      target_duration_minutes: spec.target_duration_minutes || 15,
      status: remoteJob?.status || 'pending',
      current_step: remoteJob?.current_step || 'queued',
      progress_percent: remoteJob?.progress_percent ?? 0,
      step_message: remoteJob?.step_message || 'Generation queued on AI service...',
      lesson_id: remoteJob?.lesson_id || null,
      error: remoteJob?.error || null,
    };
    return await lessonGenerationsRepository.create(jobRecord);
  }

  async syncAllLessons(user, { authHeader, fetchImpl } = {}) {
    if (!isAiBackendConfigured()) {
      return await this.getAllLessons({}, {}, user);
    }
    let remotePayload = null;
    try {
      remotePayload = await aiJsonRequest('/api/v1/lessons/sync/all', {
        method: 'GET',
        authHeader,
        fetchImpl,
      });
    } catch {
      remotePayload = await aiJsonRequest('/api/v1/lessons', {
        method: 'GET',
        authHeader,
        fetchImpl,
      });
    }

    const items = Array.isArray(remotePayload)
      ? remotePayload
      : Array.isArray(remotePayload?.lessons)
        ? remotePayload.lessons
        : Array.isArray(remotePayload?.data)
          ? remotePayload.data
          : [];

    for (const item of items) {
      const lessonId = item?.lesson_id || (item?._id ? String(item._id) : null);
      if (!lessonId) continue;
      let fullItem = item;
      if (!item.content && !item.versions) {
        try {
          fullItem = await aiJsonRequest(`/api/v1/lessons/${encodeURIComponent(lessonId)}`, {
            method: 'GET',
            authHeader,
            fetchImpl,
          });
        } catch {}
      }
      const existing = await lessonsRepository.findById(lessonId);
      const normalized = normalizeAiLessonToDocument(fullItem, existing, {
        created_by: user?._id ? String(user._id) : null,
      });
      await lessonsRepository.upsertByLessonId(lessonId, normalized);
    }

    const all = await lessonsRepository.findAll({});
    const visible = user?.role === 'student'
      ? all.filter(isPublishedLesson).map(publishedLessonDocument)
      : all;
    return visible.map(withClientLessonIds);
  }

  async editLessonVersion(id, body, { authHeader, fetchImpl } = {}) {
    const existing = await lessonsRepository.findById(id);
    if (!existing) throw httpError(404, 'Lesson not found.');
    const remoteId = existing.lesson_id || String(existing._id);
    const editPayload = {
      title: body.title || existing.title || existing.topic,
      sections: Array.isArray(body.sections) ? body.sections : [],
      ...(body.introduction !== undefined ? { introduction: body.introduction } : {}),
      ...(body.conclusion !== undefined ? { conclusion: body.conclusion } : {}),
    };

    if (isAiBackendConfigured()) {
      try {
        const aiUpdated = await aiJsonRequest(`/api/v1/lessons/${encodeURIComponent(remoteId)}/edit`, {
          method: 'PUT',
          body: editPayload,
          authHeader,
          fetchImpl,
        });
        const normalized = normalizeAiLessonToDocument(aiUpdated, existing);
        return withClientLessonIds(await lessonsRepository.update(existing._id, normalized));
      } catch (err) {
        if (err.statusCode !== 404) throw err;
      }
    }

    const existingVersions = Array.isArray(existing.versions) ? existing.versions : [];
    const current = activeLessonVersion(existing) || existingVersions[existingVersions.length - 1] || {};
    const nextVersionNo = existingVersions.reduce((m, v) => Math.max(m, Number(v?.version_no || 0)), 0) + 1;
    const preparedSections = prepareLessonWhiteboards(
      { sections: editPayload.sections },
      { preserveExisting: false },
    ).sections;
    const newVersion = {
      version_no: nextVersionNo,
      state: 'AWAITING_REVIEW',
      title: editPayload.title,
      introduction: editPayload.introduction ?? current.introduction ?? [],
      sections: preparedSections,
      conclusion: editPayload.conclusion ?? current.conclusion ?? [],
      segments: current.segments || [],
      teacher_feedback: null,
      created_at: new Date(),
    };
    const updated = await lessonsRepository.update(existing._id, {
      title: editPayload.title,
      current_version_no: nextVersionNo,
      current_state: 'AWAITING_REVIEW',
      versions: [...existingVersions, newVersion],
    });
    return withClientLessonIds(updated);
  }

  async approveLessonVersion(id, body = {}, { authHeader, fetchImpl } = {}) {
    const existing = await lessonsRepository.findById(id);
    if (!existing) throw httpError(404, 'Lesson not found.');
    const remoteId = existing.lesson_id || String(existing._id);
    if (isAiBackendConfigured()) {
      try {
        await aiJsonRequest(`/api/v1/lessons/${encodeURIComponent(remoteId)}/approve`, {
          method: 'POST',
          body: { acknowledged_warnings: body?.acknowledged_warnings || [] },
          authHeader,
          fetchImpl,
        });
      } catch (err) {
        if (err.statusCode !== 404) throw err;
      }
    }
    const latest = (await lessonsRepository.findById(existing._id)) || existing;
    const targetVersion = latest.current_version_no || latest.versions?.at(-1)?.version_no || 1;
    const versions = (latest.versions || []).map((v) =>
      v.version_no === targetVersion ? { ...v, state: 'APPROVED' } : v,
    );
    const updated = await lessonsRepository.update(existing._id, {
      approved_version_no: targetVersion,
      status: 'published',
      current_state: 'APPROVED',
      versions,
    });
    return withClientLessonIds(updated);
  }

  async rejectLessonVersion(id, body = {}, { authHeader, fetchImpl } = {}) {
    const existing = await lessonsRepository.findById(id);
    if (!existing) throw httpError(404, 'Lesson not found.');
    const reason =
      (typeof body?.rejection_reason === 'string' && body.rejection_reason.trim()) ||
      (typeof body?.teacher_feedback === 'string' && body.teacher_feedback.trim()) ||
      'Content scope unsuitable';
    const remoteId = existing.lesson_id || String(existing._id);
    if (isAiBackendConfigured()) {
      try {
        await aiJsonRequest(`/api/v1/lessons/${encodeURIComponent(remoteId)}/reject`, {
          method: 'POST',
          body: { rejection_reason: reason },
          authHeader,
          fetchImpl,
        });
      } catch (err) {
        if (err.statusCode !== 404) throw err;
      }
    }
    const targetVersion = existing.current_version_no || existing.versions?.at(-1)?.version_no || 1;
    const versions = (existing.versions || []).map((v) =>
      v.version_no === targetVersion ? { ...v, state: 'REJECTED', teacher_feedback: reason } : v,
    );
    const updated = await lessonsRepository.update(existing._id, {
      approved_version_no:
        existing.approved_version_no === targetVersion ? null : existing.approved_version_no,
      ...(existing.approved_version_no === targetVersion ? { status: 'draft' } : {}),
      current_state: 'REJECTED',
      versions,
    });
    return withClientLessonIds(updated);
  }

  async regenerateLessonVersion(id, body = {}, user, { authHeader, fetchImpl } = {}) {
    const existing = await lessonsRepository.findById(id);
    if (!existing) throw httpError(404, 'Lesson not found.');
    const feedback =
      (typeof body?.teacher_feedback === 'string' && body.teacher_feedback.trim()) ||
      'Improve clarity and examples based on teacher review.';
    const provider = body?.provider || 'gemini';
    const model = resolveFastApiModel(
      body?.model !== undefined
        ? body.model
        : provider === 'gemini'
          ? process.env.GEMINI_MODEL || 'gemini-2.5-flash-lite'
          : null,
      provider,
    );
    if (!isAiBackendConfigured()) {
      throw httpError(503, 'AI lesson regeneration service is not configured.');
    }

    const remoteId = existing.lesson_id || String(existing._id);
    let remoteJob = null;
    try {
      const remote = await aiJsonRequest(`/api/v1/lessons/${encodeURIComponent(remoteId)}/regenerate`, {
        method: 'POST',
        body: { teacher_feedback: feedback, provider, model },
        authHeader,
        fetchImpl,
      });
      remoteJob = remote?.data || remote;
    } catch (err) {
      if (err.statusCode !== 404) throw err;
      // Cold-start fallback when FastAPI MemoryLessonStore no longer has the lesson in RAM.
      const baseSpec = existing.spec || {};
      const fallbackSpec = {
        subject: baseSpec.subject || 'Computer Science',
        topic: existing.topic || baseSpec.topic || 'Programming Lesson',
        programming_language: existing.programming_language || baseSpec.programming_language || 'Python',
        grade_level: existing.grade_level || baseSpec.grade_level || 'Grade 8',
        learning_objectives:
          Array.isArray(baseSpec.learning_objectives) && baseSpec.learning_objectives.length
            ? baseSpec.learning_objectives
            : [`Master ${existing.topic || 'this topic'}`],
        desired_depth: baseSpec.desired_depth || 'standard',
        target_duration_minutes: existing.target_duration_minutes || baseSpec.target_duration_minutes || 15,
        additional_instructions: [baseSpec.additional_instructions, `Teacher revision feedback: ${feedback}`]
          .filter(Boolean)
          .join('\n'),
      };
      const remote = await aiJsonRequest('/api/v1/lessons/generate', {
        method: 'POST',
        body: {
          spec: fallbackSpec,
          provider,
          model,
          course_id: existing.course_id ? String(existing.course_id) : null,
          module_id: existing.module_id ? String(existing.module_id) : null,
          created_by: user?._id ? String(user._id) : null,
        },
        authHeader,
        fetchImpl,
      });
      remoteJob = remote?.data || remote;
    }

    return await lessonGenerationsRepository.create({
      job_id: remoteJob?.job_id || `job_${crypto.randomBytes(5).toString('hex')}`,
      target_lesson_id: String(existing._id),
      teacher_feedback: feedback,
      requested_by: user?._id ? String(user._id) : existing.created_by ? String(existing.created_by) : null,
      course_id: existing.course_id || null,
      module_id: existing.module_id || null,
      topic: existing.topic,
      programming_language: existing.programming_language || 'Python',
      grade_level: existing.grade_level || 'Grade 8',
      model,
      status: remoteJob?.status || 'pending',
      current_step: remoteJob?.current_step || 'queued',
      progress_percent: remoteJob?.progress_percent ?? 0,
      step_message: remoteJob?.step_message || 'Regenerating lesson version...',
      lesson_id: String(existing._id),
    });
  }

  async synthesizeLessonAudio(id, query = {}, { authHeader, fetchImpl } = {}) {
    const existing = await lessonsRepository.findById(id);
    if (!existing) throw httpError(404, 'Lesson not found.');
    const force = query.force === '1' || query.force === 'true' || query.force === true;
    const currentVer = activeLessonVersion(existing);
    const sections = currentVer?.sections || [];
    if (!force && sections.length > 0 && sections.every((s) => Boolean(s?.whiteboard?.audio_url))) {
      return {
        reused: true,
        cached: true,
        segments_count: sections.length,
        audio_urls: sections.map((s) => s.whiteboard.audio_url),
      };
    }
    if (!isAiBackendConfigured()) {
      throw httpError(503, 'AI audio synthesis service is not configured.');
    }
    const remoteId = existing.lesson_id || String(existing._id);
    const result = await aiJsonRequest(`/api/v1/lessons/${encodeURIComponent(remoteId)}/synthesize-audio`, {
      method: 'POST',
      query: {
        provider: query.provider || 'elevenlabs',
        ...(query.voice_name ? { voice_name: query.voice_name } : {}),
        speaking_rate: query.speaking_rate ?? 1.0,
      },
      authHeader,
      fetchImpl,
    });
    try {
      const refreshed = await aiJsonRequest(`/api/v1/lessons/${encodeURIComponent(remoteId)}`, {
        method: 'GET',
        authHeader,
        fetchImpl,
      });
      const normalized = normalizeAiLessonToDocument(refreshed, existing);
      await lessonsRepository.update(existing._id, normalized);
    } catch {}
    return result;
  }

  /**
   * Teacher controls for one lesson: draft/published state, which parts students may see,
   * hidden sections, and its place (course/module) in the teacher's catalogue.
   */
  async updateLessonSettings(id, body = {}) {
    const lesson = await lessonsRepository.findById(id);
    if (!lesson) throw httpError(404, 'Lesson not found.');
    const patch = {};
    let versions = Array.isArray(lesson.versions) ? lesson.versions.map((v) => ({ ...v })) : [];

    if (body.status !== undefined) {
      if (!['draft', 'published', 'archived'].includes(body.status)) throw httpError(400, 'Status must be draft, published or archived.');
      patch.status = body.status;
      if (body.status === 'published') {
        const hasContent = versions.some((v) => v?.sections?.length) || lesson.sections?.length || lesson.blocks?.length;
        if (!hasContent) throw httpError(422, 'Add lesson content before publishing.');
        if (versions.length && !versions.some((v) => v?.state === 'APPROVED' && v.version_no === lesson.approved_version_no)) {
          const target = lesson.current_version_no || versions.at(-1)?.version_no;
          versions = versions.map((v) => (v.version_no === target ? { ...v, state: 'APPROVED' } : v));
          patch.approved_version_no = target;
          patch.current_state = 'APPROVED';
        }
      }
    }
    if (body.student_visibility && typeof body.student_visibility === 'object')
      patch.student_visibility = normalizeVisibility(body.student_visibility);
    if (Array.isArray(body.hidden_sections)) {
      const hidden = new Set(body.hidden_sections.map(Number));
      const mark = (sections) => (sections || []).map((s, i) => ({ ...s, hidden: hidden.has(Number(s.order ?? i + 1)) }));
      versions = versions.map((v) => ({ ...v, sections: mark(v.sections) }));
      if (lesson.sections) patch.sections = mark(lesson.sections);
    }
    if ('course_id' in body || 'module_id' in body) {
      const oid = (value) => (value ? new ObjectId(String(value)) : null);
      const courseId = 'course_id' in body ? body.course_id : lesson.course_id;
      for (const value of [body.course_id, body.module_id]) if (value && !ObjectId.isValid(String(value))) throw httpError(400, 'Invalid course or module id.');
      patch.course_id = oid(courseId);
      patch.module_id = courseId && body.module_id ? oid(body.module_id) : null;
      if (body.module_id) {
        const module = await modulesRepository.findById(body.module_id);
        if (!module || String(module.course_id) !== String(courseId)) throw httpError(400, 'The module does not belong to this course.');
      }
      if (!lesson.order || String(patch.course_id) !== String(lesson.course_id)) {
        const siblings = patch.course_id ? await lessonsRepository.findByCourseIds([patch.course_id]) : [];
        patch.order = siblings.reduce((max, l) => Math.max(max, Number(l.order || 0)), siblings.length) + 1;
      }
    }
    if (versions.length) patch.versions = versions;
    if (!Object.keys(patch).length) throw httpError(400, 'No lesson settings were supplied.');
    return withClientLessonIds(await lessonsRepository.update(lesson._id, patch));
  }

  async updateLesson(id, data) {
    const lesson = await lessonsRepository.update(id, prepareLessonWhiteboards(data));
    if (!lesson) {
      const error = new Error('Lesson not found');
      error.statusCode = 404;
      throw error;
    }
    return lesson;
  }

  async deleteLesson(id) {
    const lesson = await lessonsRepository.delete(id);
    if (!lesson) {
      const error = new Error('Lesson not found');
      error.statusCode = 404;
      throw error;
    }
    return lesson;
  }
}

export default new LessonsService();

