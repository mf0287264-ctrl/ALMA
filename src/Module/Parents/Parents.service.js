import { ObjectId } from 'mongodb';
import parentsRepository from './Parents.repository.js';
import studentsRepository from '../Students/Students.repository.js';
import teachersRepository from '../Teachers/Teachers.repository.js';
import { db } from '../../DB/db.connection.js';
import { hashPassword, verifyPassword } from '../../Utils/argon2.util.js';
import authService from '../Auth/Auth.service.js';
import sessions from '../Auth/AuthSessions.repository.js';
import { escapeSearch } from '../../Security/input.js';
import { isPublishedLesson } from '../../Whiteboard/lessonSummary.js';

const DEFAULT_PRIVACY_SETTINGS = {
  show_alma_questions: false,
  show_session_times: true,
  weekly_report_email: true
};

const DEFAULT_ALERT_RULES = {
  streak_broken: true,
  new_struggling_concept: true,
  session_abandoned: false,
  new_achievement: true,
  delivery_channel: 'email'
};

class ParentsService {
  async _findStudentByIdentifier({ identifier, student_code, child_student_code, child_email } = {}) {
    const rawIdentifier = (identifier || '').trim();
    const rawCode = (student_code || child_student_code || '').trim();
    const rawEmail = (child_email || '').trim().toLowerCase();

    const codeCandidates = [];
    const emailCandidates = [];

    if (rawCode) {
      if (rawCode.includes('@')) emailCandidates.push(rawCode.toLowerCase());
      else codeCandidates.push(rawCode);
    }
    if (rawEmail) emailCandidates.push(rawEmail);
    if (rawIdentifier) {
      if (rawIdentifier.includes('@')) emailCandidates.push(rawIdentifier.toLowerCase());
      else codeCandidates.push(rawIdentifier);
    }

    for (const code of codeCandidates) {
      let student = await db.collection('students').findOne({ student_code: code });
      if (!student) {
        student = await db.collection('students').findOne({
          student_code: { $regex: `^${escapeSearch(code)}$`, $options: 'i' }
        });
      }
      if (student) return student;
    }

    for (const email of emailCandidates) {
      const student = await studentsRepository.findByEmail(email);
      if (student) return student;
    }

    return null;
  }

  async _linkStudentRecord(parent, student, inputPhone = null) {
    const updatedParent = await parentsRepository.addChild(parent._id, student._id);
    await studentsRepository.update(student._id, {
      parent_id: new ObjectId(String(parent._id)),
      parent_name: `${parent.first_name || ''} ${parent.last_name || ''}`.trim(),
      parent_phone: parent.phone_number || inputPhone || student.parent_phone || null,
      parent_email: parent.email,
      parent_relation: parent.relation || 'guardian'
    });
    return updatedParent;
  }

  _formatChildSummary(c) {
    const completedLessonsArr = Array.isArray(c.completed_lessons) ? c.completed_lessons : [];
    const lessonsCompleted = Math.max(Number(c.lessons_completed || 0), completedLessonsArr.length);
    const xp = Number(c.xp || 0);
    const level = Math.max(1, Math.floor(xp / 100) + 1);
    const struggling = Array.isArray(c.struggling_concepts) ? c.struggling_concepts : [];

    return {
      student_id: c._id,
      _id: c._id,
      first_name: c.first_name,
      last_name: c.last_name,
      email: c.email || null,
      student_code: c.student_code,
      grade_level: c.grade_level,
      school_name: c.school_name || null,
      profile_image: c.profile_image || c.profileImage || null,
      xp,
      level,
      current_streak: c.current_streak || 0,
      longest_streak: c.longest_streak || 0,
      lessons_completed: lessonsCompleted,
      enrolled_courses_count: Array.isArray(c.enrolled_courses) ? c.enrolled_courses.length : 0,
      completed_courses_count: Array.isArray(c.completed_courses) ? c.completed_courses.length : 0,
      status: 'active',
      struggling_concepts: struggling,
      on_track: struggling.length <= 1
    };
  }

  async createParent(data) {
    const childEmail = data.child_email || null;
    const childStudentCode = data.child_student_code || null;

    if (data.name && (!data.first_name || data.first_name === 'Parent')) {
      const parts = data.name.trim().split(' ');
      data.first_name = parts[0] || 'Parent';
      data.last_name = parts.slice(1).join(' ') || parts[0];
    }
    delete data.name;
    delete data.child_email;
    delete data.child_student_code;

    if (!data.parent_code) {
      const accountId = new ObjectId();
      data._id = accountId;
      data.parent_code = `PAR-${accountId.toHexString().toUpperCase()}`;
    }
    if (data.is_active === undefined) {
      data.is_active = true;
    }
    if (data.role === undefined) {
      data.role = 'parent';
    }
    if (data.profile_image === undefined) {
      data.profile_image = null;
    }
    if (data.phone_number === undefined) {
      data.phone_number = null;
    }
    if (data.national_id === undefined) {
      data.national_id = null;
    }
    if (data.relation === undefined) {
      data.relation = 'guardian';
    }
    data.children = [];
    data.privacy_settings = {
      ...DEFAULT_PRIVACY_SETTINGS,
      ...(data.privacy_settings || {})
    };
    data.alert_rules = {
      ...DEFAULT_ALERT_RULES,
      ...(data.alert_rules || {})
    };

    if (data.email) {
      const existingParent = await parentsRepository.findByEmail(data.email);
      if (existingParent) {
        const error = new Error('Email already exists');
        error.statusCode = 400;
        throw error;
      }
    }

    if (!data.password) throw Object.assign(new Error('A password is required.'), { statusCode: 400 });
    const rawPassword = data.password;
    data.password_hash = await hashPassword(rawPassword);
    delete data.password;

    let createdParent = await parentsRepository.create(data);

    // Optional immediate child linking during registration (no admin validation required)
    if (childStudentCode || childEmail) {
      const matchedStudent = await this._findStudentByIdentifier({
        child_student_code: childStudentCode,
        child_email: childEmail
      });
      if (matchedStudent) {
        createdParent = await this._linkStudentRecord(createdParent, matchedStudent);
      }
    }

    const payload = {
      id: createdParent._id,
      auth_version: createdParent.auth_version || 0,
      name: `${createdParent.first_name || ''} ${createdParent.last_name || ''}`.trim(),
      email: createdParent.email,
      role: 'parent'
    };

    const { accessToken, refreshToken } = await authService.generateTokenPair(payload);

    const { password_hash, ...parentWithoutPassword } = createdParent;

    return {
      parent: parentWithoutPassword,
      accessToken,
      refreshToken
    };
  }

  async login({ email, password }) {
    if (!email || !password) {
      const error = new Error('Email and password are required');
      error.statusCode = 400;
      throw error;
    }

    const parent = await parentsRepository.findByEmail(email);
    if (!parent || parent.is_active === false || !parent.password_hash) {
      const error = new Error('Invalid email or password');
      error.statusCode = 401;
      throw error;
    }

    const isValid = await verifyPassword(parent.password_hash, password);
    if (!isValid) {
      const error = new Error('Invalid email or password');
      error.statusCode = 401;
      throw error;
    }

    const payload = {
      id: parent._id,
      auth_version: parent.auth_version || 0,
      name: `${parent.first_name || ''} ${parent.last_name || ''}`.trim(),
      email: parent.email,
      role: 'parent'
    };

    const { accessToken, refreshToken } = await authService.generateTokenPair(payload);

    const { password_hash, ...parentWithoutPassword } = parent;

    return {
      parent: parentWithoutPassword,
      accessToken,
      refreshToken
    };
  }

  async getAllParents(filter = {}) {
    return await parentsRepository.findAll(filter);
  }

  async getParentById(id) {
    const parent = await parentsRepository.findById(id);
    if (!parent) {
      const error = new Error('Parent not found');
      error.statusCode = 404;
      throw error;
    }
    return parent;
  }

  async updateParent(id, data) {
    const existing = await parentsRepository.findById(id);
    if (!existing) {
      const error = new Error('Parent not found');
      error.statusCode = 404;
      throw error;
    }

    const updatePayload = { ...data };
    delete updatePayload.role;
    delete updatePayload.parent_code;
    delete updatePayload.children;

    if (updatePayload.email) {
      const existingParent = await parentsRepository.findByEmail(updatePayload.email);
      if (existingParent && existingParent._id.toString() !== id.toString()) {
        const error = new Error('Email already exists');
        error.statusCode = 400;
        throw error;
      }
    }

    if (updatePayload.privacy_settings) {
      updatePayload.privacy_settings = {
        ...DEFAULT_PRIVACY_SETTINGS,
        ...(existing.privacy_settings || {}),
        ...updatePayload.privacy_settings
      };
    }

    if (updatePayload.alert_rules) {
      updatePayload.alert_rules = {
        ...DEFAULT_ALERT_RULES,
        ...(existing.alert_rules || {}),
        ...updatePayload.alert_rules
      };
    }

    const revokeSessions = Boolean(
      updatePayload.password ||
      updatePayload.is_active === false ||
      (updatePayload.email && updatePayload.email !== existing.email)
    );
    if (updatePayload.password) {
      updatePayload.password_hash = await hashPassword(updatePayload.password);
      delete updatePayload.password;
    }

    const parent = await (
      revokeSessions
        ? parentsRepository.updateCredentials(id, updatePayload)
        : parentsRepository.update(id, updatePayload)
    );
    if (!parent) {
      const error = new Error('Parent not found');
      error.statusCode = 404;
      throw error;
    }
    if (revokeSessions) await sessions.revokeUser(id, parent.auth_version);
    return parent;
  }

  async deleteParent(id) {
    await sessions.revokeUser(id);
    const result = await parentsRepository.delete(id);
    if (!result || result.deletedCount === 0) {
      const error = new Error('Parent not found');
      error.statusCode = 404;
      throw error;
    }
    return result;
  }

  async linkChild(parentId, { identifier, child_email, child_student_code, student_code, parent_phone }) {
    const parent = await parentsRepository.findById(parentId);
    if (!parent) {
      const error = new Error('Parent not found');
      error.statusCode = 404;
      throw error;
    }

    const student = await this._findStudentByIdentifier({
      identifier,
      student_code,
      child_student_code,
      child_email
    });

    if (!student) {
      const error = new Error('Student not found. Please check the student code or email.');
      error.statusCode = 404;
      throw error;
    }

    const updatedParent = await this._linkStudentRecord(parent, student, parent_phone || null);

    return {
      message: 'Child linked successfully',
      child: this._formatChildSummary(student),
      parent: updatedParent
    };
  }

  async unlinkChild(parentId, childId) {
    const parent = await parentsRepository.findById(parentId);
    if (!parent) {
      const error = new Error('Parent not found');
      error.statusCode = 404;
      throw error;
    }

    if (!childId || !ObjectId.isValid(String(childId))) {
      const error = new Error('Valid child ID is required');
      error.statusCode = 400;
      throw error;
    }

    const updatedParent = await parentsRepository.removeChild(parentId, childId);
    return {
      message: 'Child unlinked successfully',
      parent: updatedParent
    };
  }

  async getLinkedChildren(parentId) {
    const parent = await parentsRepository.findById(parentId);
    if (!parent) {
      const error = new Error('Parent not found');
      error.statusCode = 404;
      throw error;
    }

    const children = await parentsRepository.findChildrenDetails(parent.children || [], parentId);
    return children.map((c) => this._formatChildSummary(c));
  }

  async _isChildLinkedToParent(parent, student) {
    if (!parent || !student) return false;
    const childIdStr = String(student._id);
    const parentIdStr = String(parent._id);
    const inChildrenArray = (parent.children || []).some((c) => String(c) === childIdStr);
    const matchesParentId = student.parent_id && String(student.parent_id) === parentIdStr;
    return inChildrenArray || Boolean(matchesParentId);
  }

  async getChildProgress(parentId, childId) {
    const parent = await parentsRepository.findById(parentId);
    if (!parent) {
      const error = new Error('Parent not found');
      error.statusCode = 404;
      throw error;
    }

    if (!childId || !ObjectId.isValid(String(childId))) {
      const error = new Error('Invalid child ID');
      error.statusCode = 400;
      throw error;
    }

    const childObjectId = typeof childId === 'string' ? new ObjectId(childId) : childId;
    const student = await studentsRepository.findById(childObjectId);
    if (!student) {
      const error = new Error('Student not found');
      error.statusCode = 404;
      throw error;
    }

    const linked = await this._isChildLinkedToParent(parent, student);
    if (!linked) {
      const error = new Error('Unauthorized: This child is not linked to your parent account');
      error.statusCode = 403;
      throw error;
    }

    const [
      rawSessions,
      dbAchievements,
      quizAttempts,
      assessmentSubmissions,
      groups,
      cheers
    ] = await Promise.all([
      parentsRepository.getChildSessions(childObjectId),
      parentsRepository.getChildAchievements(childObjectId),
      parentsRepository.getChildQuizAttempts(childObjectId),
      parentsRepository.getChildAssessmentSubmissions(childObjectId),
      parentsRepository.getChildGroups(childObjectId),
      parentsRepository.getCheersByChild(parentId, childObjectId)
    ]);

    // Resolve enrolled courses & group courses
    const courseIdSet = new Set();
    (student.enrolled_courses || []).forEach((id) => courseIdSet.add(String(id)));
    groups.forEach((g) => (g.courses || []).forEach((id) => courseIdSet.add(String(id))));

    const sessionLessonIds = rawSessions.map((s) => s.lesson_id).filter(Boolean);
    const [coursesList, courseLessonsList, sessionLessonsList] = await Promise.all([
      parentsRepository.getCoursesByIds([...courseIdSet]),
      parentsRepository.getLessonsByCourseIds([...courseIdSet]),
      parentsRepository.getLessonsByIds(sessionLessonIds)
    ]);

    // Also load any course titles referenced by session lessons that weren't in enrolled_courses
    const extraCourseIds = sessionLessonsList
      .map((l) => (l.course_id ? String(l.course_id) : null))
      .filter((cid) => cid && !courseIdSet.has(cid));
    const extraCourses = extraCourseIds.length
      ? await parentsRepository.getCoursesByIds(extraCourseIds)
      : [];

    const courseById = new Map();
    [...coursesList, ...extraCourses].forEach((c) => courseById.set(String(c._id), c));

    const lessonById = new Map();
    [...courseLessonsList, ...sessionLessonsList].forEach((l) => {
      lessonById.set(String(l._id), l);
      if (l.lesson_id) lessonById.set(String(l.lesson_id), l);
    });

    // Enrich sessions with real lesson title, course name, and section count
    const enrichedSessions = rawSessions.map((s) => {
      const lesson = s.lesson_id ? lessonById.get(String(s.lesson_id)) : null;
      const course = lesson?.course_id ? courseById.get(String(lesson.course_id)) : null;
      const versionSections = Array.isArray(lesson?.versions) && lesson.versions.length > 0
        ? (lesson.versions.find((v) => v?.version_no === lesson.current_version_no)?.sections ||
           lesson.versions[lesson.versions.length - 1]?.sections || [])
        : [];
      const detectedTotalSections =
        s.total_sections ||
        (Array.isArray(lesson?.sections) && lesson.sections.length > 0 ? lesson.sections.length : 0) ||
        versionSections.length ||
        4;

      return {
        ...s,
        session_id: s.session_id || String(s._id),
        lesson_title: s.lesson_title || lesson?.topic || lesson?.title || 'Interactive Lesson',
        course_name: s.course_name || course?.title || 'ALMA Curriculum',
        current_section_order: s.current_section_order || 1,
        total_sections: detectedTotalSections,
        checkpoint_logs: Array.isArray(s.checkpoint_logs) ? s.checkpoint_logs : [],
        dialogue_logs: Array.isArray(s.dialogue_logs) ? s.dialogue_logs : []
      };
    });

    // Build per-course progress list
    const completedLessonIds = new Set((student.completed_lessons || []).map((id) => String(id)));
    enrichedSessions.forEach((s) => {
      if (s.status === 'completed' && s.lesson_id) {
        completedLessonIds.add(String(s.lesson_id));
      }
    });
    const completedCourseIds = new Set((student.completed_courses || []).map((id) => String(id)));

    const enrolledCoursesProgress = coursesList.map((course) => {
      const cid = String(course._id);
      const lessonsInCourse = courseLessonsList.filter(
        (l) => String(l.course_id) === cid && (l.status !== 'draft' || isPublishedLesson(l))
      );
      const totalLessons = lessonsInCourse.length;
      const finishedLessons = lessonsInCourse.filter(
        (l) => completedLessonIds.has(String(l._id)) || (l.lesson_id && completedLessonIds.has(String(l.lesson_id)))
      ).length;
      const isCompleted = completedCourseIds.has(cid) || (totalLessons > 0 && finishedLessons >= totalLessons);
      const progressPercent = isCompleted
        ? 100
        : totalLessons > 0
          ? Math.round((finishedLessons / totalLessons) * 100)
          : 0;

      return {
        course_id: cid,
        title: course.title || 'Course',
        category: course.category || course.subject || 'Programming',
        level: course.level || course.difficulty || 'Beginner',
        completed_lessons: isCompleted ? totalLessons : finishedLessons,
        total_lessons: totalLessons,
        progress_percent: progressPercent,
        is_completed: isCompleted
      };
    });

    // Merge achievements from both achievements collection and student.achievements
    const mergedAchievementsMap = new Map();
    const pushAchievement = (a) => {
      if (!a) return;
      const key = a.achievement_id || `${a.title || ''}:${a.course_id || ''}` || String(a._id || Math.random());
      if (!mergedAchievementsMap.has(key)) {
        mergedAchievementsMap.set(key, {
          _id: a._id ? String(a._id) : key,
          achievement_id: a.achievement_id || null,
          title: a.title || 'Milestone Achievement',
          description: a.description || '',
          badge_icon: a.badge_icon || 'trophy',
          badge_color: a.badge_color || 'bg-[#ffa11f]',
          category: a.category || 'Milestone',
          course_title: a.course_title || null,
          awarded_at: a.awarded_at || a.created_at || null
        });
      }
    };
    (dbAchievements || []).forEach(pushAchievement);
    (student.achievements || []).forEach(pushAchievement);
    const mergedAchievements = [...mergedAchievementsMap.values()].sort(
      (a, b) => new Date(b.awarded_at || 0).getTime() - new Date(a.awarded_at || 0).getTime()
    );

    // Calculate checkpoint accuracy
    let totalCheckpoints = 0;
    let correctCheckpoints = 0;
    enrichedSessions.forEach((s) => {
      (s.checkpoint_logs || []).forEach((cp) => {
        totalCheckpoints += 1;
        if (cp.is_correct) correctCheckpoints += 1;
      });
    });
    const accuracy = totalCheckpoints > 0 ? Math.round((correctCheckpoints / totalCheckpoints) * 100) : null;

    // Quiz and Assessment averages
    const formattedQuizzes = (quizAttempts || []).map((q) => ({
      _id: String(q._id),
      quiz_id: q.quiz_id ? String(q.quiz_id) : null,
      title: q.quiz_title || q.title || 'Practice Quiz',
      score: Number(q.score ?? 0),
      total_questions: Number(q.total_questions ?? 0),
      score_percent: q.score_percent != null
        ? Number(q.score_percent)
        : q.total_questions > 0
          ? Math.round((Number(q.score || 0) / Number(q.total_questions)) * 100)
          : 0,
      completed_at: q.completed_at || q.created_at || null
    }));

    const formattedAssessments = (assessmentSubmissions || []).map((a) => ({
      _id: String(a._id),
      assessment_id: a.assessment_id ? String(a.assessment_id) : null,
      title: a.title || a.assessment_title || 'Course Assessment',
      score_percent: Number(a.score_percent ?? a.score ?? 0),
      passed: Boolean(a.passed),
      submitted_at: a.submitted_at || a.created_at || null
    }));

    const quizAverage = formattedQuizzes.length > 0
      ? Math.round(formattedQuizzes.reduce((acc, q) => acc + q.score_percent, 0) / formattedQuizzes.length)
      : null;

    const assessmentAverage = formattedAssessments.length > 0
      ? Math.round(formattedAssessments.reduce((acc, a) => acc + a.score_percent, 0) / formattedAssessments.length)
      : null;

    // Calculate weekly activity per day (Mon - Sun) over the last 7 days across sessions, quizzes, and assessments
    const weeklyCounts = { Mon: 0, Tue: 0, Wed: 0, Thu: 0, Fri: 0, Sat: 0, Sun: 0 };
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

    const recordActivityTimestamp = (ts) => {
      if (!ts) return;
      const d = new Date(ts);
      if (!Number.isNaN(d.getTime()) && d >= sevenDaysAgo) {
        const day = dayNames[d.getDay()];
        if (weeklyCounts[day] !== undefined) weeklyCounts[day] += 1;
      }
    };

    enrichedSessions.forEach((s) => recordActivityTimestamp(s.completed_at || s.updated_at || s.created_at));
    formattedQuizzes.forEach((q) => recordActivityTimestamp(q.completed_at));
    formattedAssessments.forEach((a) => recordActivityTimestamp(a.submitted_at));

    // Resolve child's teachers
    const teacherIds = [];
    if (student.teacher_id) teacherIds.push(student.teacher_id);
    groups.forEach((g) => {
      if (g.teacher_id) teacherIds.push(g.teacher_id);
    });
    const childTeachers = await parentsRepository.getTeachersByIds(teacherIds);

    const completedSessionsCount = enrichedSessions.filter((s) => s.status === 'completed').length;
    const lessonsCompleted = Math.max(
      Number(student.lessons_completed || 0),
      (student.completed_lessons || []).length,
      completedSessionsCount
    );
    const computedXp = (lessonsCompleted * 50) + (formattedQuizzes.length * 25) + (formattedAssessments.length * 50);
    const xp = Math.max(Number(student.xp || 0), computedXp);
    const level = Math.max(1, Math.floor(xp / 100) + 1);

    return {
      student_id: student._id,
      _id: student._id,
      first_name: student.first_name,
      last_name: student.last_name,
      email: student.email || null,
      student_code: student.student_code,
      grade_level: student.grade_level,
      school_name: student.school_name || null,
      profile_image: student.profile_image || student.profileImage || null,
      xp,
      level,
      current_streak: student.current_streak || 0,
      longest_streak: student.longest_streak || 0,
      lessons_completed: lessonsCompleted,
      struggling_concepts: student.struggling_concepts || [],
      checkpoint_accuracy: accuracy,
      checkpoints_correct: correctCheckpoints,
      checkpoints_total: totalCheckpoints,
      quiz_average: quizAverage,
      assessment_average: assessmentAverage,
      weekly_activity: weeklyCounts,
      enrolled_courses: enrolledCoursesProgress,
      sessions: enrichedSessions,
      quiz_attempts: formattedQuizzes,
      assessment_submissions: formattedAssessments,
      achievements: mergedAchievements,
      teachers: childTeachers.map((t) => ({
        _id: String(t._id),
        first_name: t.first_name || '',
        last_name: t.last_name || '',
        specialization: t.specialization || 'Educator',
        school_name: t.school_name || null,
        profile_image: t.profile_image || t.profileImage || null
      })),
      cheers: cheers.map((ch) => ({
        _id: String(ch._id),
        message: ch.message,
        achievement_title: ch.achievement_title || null,
        created_at: ch.created_at
      })),
      privacy_settings: {
        ...DEFAULT_PRIVACY_SETTINGS,
        ...(parent.privacy_settings || {})
      }
    };
  }

  async getDashboardSummary(parentId, selectedChildId = null) {
    const parent = await parentsRepository.findById(parentId);
    if (!parent) {
      const error = new Error('Parent not found');
      error.statusCode = 404;
      throw error;
    }

    const [children, messages] = await Promise.all([
      this.getLinkedChildren(parentId),
      parentsRepository.getMessagesByParent(parentId)
    ]);

    let targetChildId = selectedChildId;
    if (!targetChildId || !children.some((c) => String(c._id) === String(targetChildId))) {
      targetChildId = children[0]?._id ? String(children[0]._id) : null;
    }

    const selectedChildProgress = targetChildId
      ? await this.getChildProgress(parentId, targetChildId)
      : null;

    const totalLessonsCompleted = children.reduce((acc, c) => acc + (c.lessons_completed || 0), 0);
    const totalStruggling = children.reduce((acc, c) => acc + (c.struggling_concepts?.length || 0), 0);

    return {
      parent: {
        _id: parent._id,
        first_name: parent.first_name,
        last_name: parent.last_name,
        email: parent.email,
        parent_code: parent.parent_code,
        relation: parent.relation || 'guardian',
        privacy_settings: { ...DEFAULT_PRIVACY_SETTINGS, ...(parent.privacy_settings || {}) },
        alert_rules: { ...DEFAULT_ALERT_RULES, ...(parent.alert_rules || {}) }
      },
      children,
      selected_child_id: targetChildId,
      selected_child_progress: selectedChildProgress,
      summary_stats: {
        children_count: children.length,
        total_lessons_completed: totalLessonsCompleted,
        total_struggling_concepts: totalStruggling,
        messages_count: messages.length,
        replied_messages_count: messages.filter((m) => Boolean(m.reply)).length
      }
    };
  }

  async sendCheer(parentId, childId, { message, achievement_title } = {}) {
    const parent = await parentsRepository.findById(parentId);
    if (!parent) {
      const error = new Error('Parent not found');
      error.statusCode = 404;
      throw error;
    }

    if (!childId || !ObjectId.isValid(String(childId))) {
      const error = new Error('Invalid child ID');
      error.statusCode = 400;
      throw error;
    }

    const student = await studentsRepository.findById(childId);
    if (!student) {
      const error = new Error('Student not found');
      error.statusCode = 404;
      throw error;
    }

    const linked = await this._isChildLinkedToParent(parent, student);
    if (!linked) {
      const error = new Error('Unauthorized: This child is not linked to your parent account');
      error.statusCode = 403;
      throw error;
    }

    const cheer = await parentsRepository.saveCheer({
      parent_id: new ObjectId(String(parent._id)),
      parent_name: `${parent.first_name || ''} ${parent.last_name || ''}`.trim() || 'Parent',
      student_id: new ObjectId(String(student._id)),
      student_name: `${student.first_name || ''} ${student.last_name || ''}`.trim() || 'Student',
      message: (message || 'Well done! Keep up the great work!').trim(),
      achievement_title: achievement_title || null
    });

    return cheer;
  }

  async sendMessage(parentId, data) {
    const parent = await parentsRepository.findById(parentId);
    if (!parent) {
      const error = new Error('Parent not found');
      error.statusCode = 404;
      throw error;
    }

    let teacherName = null;
    let teacherId = null;

    if (data.type === 'teacher' && data.teacher_id && ObjectId.isValid(String(data.teacher_id))) {
      const teacher = await teachersRepository.findById(data.teacher_id);
      if (teacher) {
        teacherName = `${teacher.first_name || ''} ${teacher.last_name || ''}`.trim();
        teacherId = teacher._id;
      }
    }

    let childName = null;
    let relatedChildId = null;
    if (data.related_child_id && ObjectId.isValid(String(data.related_child_id))) {
      const child = await studentsRepository.findById(data.related_child_id);
      if (child) {
        childName = `${child.first_name || ''} ${child.last_name || ''}`.trim();
        relatedChildId = new ObjectId(String(child._id));
      }
    }

    const messageRecord = await parentsRepository.saveMessage({
      from_parent_id: parent._id,
      from_parent_name: `${parent.first_name || ''} ${parent.last_name || ''}`.trim(),
      from_parent_email: parent.email,
      type: data.type || 'teacher',
      to_teacher_id: teacherId,
      to_teacher_name: teacherName || (data.type === 'support' ? 'Administration · Parent support' : null),
      inquiry_type: data.inquiry_type || 'General inquiry',
      related_child_id: relatedChildId,
      related_child_name: childName,
      subject: data.subject,
      message: data.message,
      status: 'Received',
      reply: null
    });

    return messageRecord;
  }

  async sendMessageToTeacher(parentId, { teacher_id, subject, message }) {
    return await this.sendMessage(parentId, { type: 'teacher', teacher_id, subject, message });
  }

  async getMessageHistory(parentId) {
    return await parentsRepository.getMessagesByParent(parentId);
  }
}

export default new ParentsService();
