import { ObjectId } from 'mongodb';
import { db } from '../../DB/db.connection.js';
import teachersRepository from './Teachers.repository.js';
import { hashPassword, verifyPassword } from '../../Utils/argon2.util.js';
import authService from '../Auth/Auth.service.js';
import sessions from '../Auth/AuthSessions.repository.js';
import { isPublishedLesson } from '../../Whiteboard/lessonSummary.js';
import { normalizeLessonState } from '../../Utils/aiNormalizer.js';

class TeachersService {
  async createTeacher(data) {
    data.is_verified = true;
    if (data.name && (!data.first_name || data.first_name === 'Teacher')) {
      const parts = data.name.trim().split(' ');
      data.first_name = parts[0] || 'Teacher';
      data.last_name = parts.slice(1).join(' ') || parts[0];
    }
    delete data.name;

    if (!data.teacher_code) {
      data.teacher_code = `TEA-${Math.floor(1000 + Math.random() * 9000)}`;
    }
    if (!data.specialization) {
      data.specialization = 'Computer Science';
    }
    if (data.is_active === undefined) {
      data.is_active = true;
    }
    if (data.role === undefined) {
      data.role = 'teacher';
    }
    if (data.school_name === undefined) {
      data.school_name = null;
    }
    if (data.profile_image === undefined) {
      data.profile_image = null;
    }
    if (data.phone_number === undefined) {
      data.phone_number = null;
    }

    if (data.email) {
      const existingTeacher = await teachersRepository.findByEmail(data.email);
      if (existingTeacher) {
        const error = new Error('Email already exists');
        error.statusCode = 400;
        throw error;
      }
    }

    if (!data.password) throw Object.assign(new Error('A password is required.'), { statusCode: 400 });
    const rawPassword = data.password;
    data.password_hash = await hashPassword(rawPassword);
    delete data.password;

    const createdTeacher = await teachersRepository.create(data);

    const payload = {
      id: createdTeacher._id,
      auth_version: createdTeacher.auth_version || 0,
      name: `${createdTeacher.first_name || ''} ${createdTeacher.last_name || ''}`.trim(),
      email: createdTeacher.email,
      role: 'teacher',
    };

    const { accessToken, refreshToken } = await authService.generateTokenPair(payload);

    const { password_hash, ...teacherWithoutPassword } = createdTeacher;

    return {
      teacher: teacherWithoutPassword,
      accessToken,
      refreshToken,
    };
  }

  async login({ email, password }) {
    if (!email || !password) {
      const error = new Error('Email and password are required');
      error.statusCode = 400;
      throw error;
    }

    const teacher = await teachersRepository.findByEmail(email);
    if (!teacher || teacher.is_active === false || !teacher.password_hash) {
      const error = new Error('Invalid email or password');
      error.statusCode = 401;
      throw error;
    }

    const isValid = await verifyPassword(teacher.password_hash, password);
    if (!isValid) {
      const error = new Error('Invalid email or password');
      error.statusCode = 401;
      throw error;
    }

    const payload = {
      id: teacher._id,
      auth_version: teacher.auth_version || 0,
      name: `${teacher.first_name || ''} ${teacher.last_name || ''}`.trim(),
      email: teacher.email,
      role: 'teacher',
    };

    const { accessToken, refreshToken } = await authService.generateTokenPair(payload);

    const { password_hash, ...teacherWithoutPassword } = teacher;

    return {
      teacher: teacherWithoutPassword,
      accessToken,
      refreshToken,
    };
  }

  async getAllTeachers(filter) {
    return await teachersRepository.findAll(filter);
  }

  async getTeacherById(id) {
    const teacher = await teachersRepository.findById(id);
    if (!teacher) {
      const error = new Error('Teacher not found');
      error.statusCode = 404;
      throw error;
    }
    return teacher;
  }

  async updateTeacher(id, data) {
    // Teacher code is immutable once created and remains fixed across all updates
    delete data.teacher_code;
    delete data.teacherCode;

    if (data.email) {
      const existingTeacher = await teachersRepository.findByEmail(data.email);
      if (existingTeacher && existingTeacher._id.toString() !== id.toString()) {
        const error = new Error('Email already exists');
        error.statusCode = 400;
        throw error;
      }
    }

    const before = data.email ? await teachersRepository.findById(id) : null;
    const revokeSessions = Boolean(data.password || data.is_active === false || (data.email && data.email !== before?.email));
    if (data.password) {
      data.password_hash = await hashPassword(data.password);
      delete data.password;
    }
    const teacher = await (revokeSessions ? teachersRepository.updateCredentials(id, data) : teachersRepository.update(id, data));
    if (!teacher) {
      const error = new Error('Teacher not found');
      error.statusCode = 404;
      throw error;
    }
    if (revokeSessions) await sessions.revokeUser(id, teacher.auth_version);
    return teacher;
  }

  async deleteTeacher(id) {
    await sessions.revokeUser(id);
    const result = await teachersRepository.delete(id);
    if (!result || result.deletedCount === 0) {
      const error = new Error('Teacher not found');
      error.statusCode = 404;
      throw error;
    }
    return result;
  }

  async getDashboardSummary(teacherUser) {
    const teacherIdStr = String(teacherUser._id);
    const teacherForms = ObjectId.isValid(teacherIdStr)
      ? [new ObjectId(teacherIdStr), teacherIdStr]
      : [teacherIdStr];

    // 1. Courses authored by this teacher
    const courses = await db
      .collection('courses')
      .find(teacherUser.role === 'admin' ? {} : { created_by: { $in: teacherForms } })
      .sort({ created_at: -1 })
      .limit(200)
      .toArray();
    const courseIds = courses.map((c) => c._id);
    const courseForms = courseIds.flatMap((id) => [id, String(id)]);
    const courseTitleMap = new Map(courses.map((c) => [String(c._id), c.title]));

    // 2. Lessons authored by this teacher or in their courses
    const lessonFilter =
      teacherUser.role === 'admin'
        ? {}
        : {
            $or: [
              { created_by: { $in: teacherForms } },
              ...(courseForms.length ? [{ course_id: { $in: courseForms } }] : []),
            ],
          };
    const lessons = await db
      .collection('lessons')
      .find(lessonFilter, { projection: { 'versions.sections.whiteboard.scenes': 0, 'versions.sections.whiteboard.plan': 0 } })
      .sort({ updated_at: -1, created_at: -1 })
      .limit(200)
      .toArray();

    const getLessonState = (l) => {
      const versions = Array.isArray(l.versions) ? l.versions : [];
      const curr = versions.find((v) => v?.version_no === l.current_version_no) || versions[versions.length - 1];
      return normalizeLessonState(l.current_state || curr?.state || (isPublishedLesson(l) ? 'APPROVED' : 'AWAITING_REVIEW'));
    };

    const awaitingReviewLessons = lessons.filter((l) => getLessonState(l) === 'AWAITING_REVIEW');
    const publishedLessons = lessons.filter(isPublishedLesson);

    const reviewLessons = lessons.slice(0, 8).map((l) => ({
      _id: String(l._id),
      topic: l.topic || l.title || 'Untitled Lesson',
      course_title: l.course_id ? courseTitleMap.get(String(l.course_id)) || 'Course Lesson' : 'Standalone Lesson',
      version_no: l.current_version_no || (l.versions?.length || 1),
      state: getLessonState(l),
      status: l.status || (isPublishedLesson(l) ? 'published' : 'draft'),
    }));

    // 3. Generation jobs requested by this teacher
    const generationJobs = await db
      .collection('lesson_generations')
      .find(teacherUser.role === 'admin' ? {} : { requested_by: { $in: teacherForms } })
      .sort({ created_at: -1 })
      .limit(10)
      .toArray();

    // 4. Scoped students (in teacher's groups, directly assigned, or enrolled in teacher's courses)
    const groups = await db
      .collection('teachergroups')
      .find(teacherUser.role === 'admin' ? {} : { teacher_id: { $in: teacherForms } })
      .project({ students: 1, name: 1 })
      .limit(100)
      .toArray();
    const groupStudentForms = groups.flatMap((g) => (g.students || []).flatMap((id) =>
      ObjectId.isValid(String(id)) ? [new ObjectId(String(id)), String(id)] : [String(id)]
    ));

    const studentFilter =
      teacherUser.role === 'admin'
        ? {}
        : {
            $or: [
              { teacher_id: { $in: teacherForms } },
              ...(groupStudentForms.length ? [{ _id: { $in: groupStudentForms } }] : []),
              ...(courseForms.length ? [{ enrolled_courses: { $in: courseForms } }] : []),
            ],
          };
    const scopedStudents = await db
      .collection('students')
      .find(studentFilter)
      .project({
        first_name: 1,
        last_name: 1,
        student_code: 1,
        grade_level: 1,
        current_streak: 1,
        lessons_completed: 1,
        struggling_concepts: 1,
        achievements: 1,
      })
      .limit(200)
      .toArray();

    const studentsCount = scopedStudents.length;
    const avgLessonsCompleted = studentsCount
      ? Number((scopedStudents.reduce((s, st) => s + (st.lessons_completed || 0), 0) / studentsCount).toFixed(1))
      : 0;
    const avgCurrentStreak = studentsCount
      ? Number((scopedStudents.reduce((s, st) => s + (st.current_streak || 0), 0) / studentsCount).toFixed(1))
      : 0;

    // 5. Real checkpoint accuracy & remediation rate from student_lesson_sessions
    const studentObjIds = scopedStudents.map((s) => new ObjectId(s._id));
    let totalCheckpoints = 0;
    let correctCheckpoints = 0;
    let wrongCheckpoints = 0;
    let routedToRemediation = 0;

    if (studentObjIds.length > 0) {
      const studentSessions = await db
        .collection('student_lesson_sessions')
        .find({ student_id: { $in: studentObjIds } }, { projection: { checkpoint_logs: 1 } })
        .limit(500)
        .toArray();
      for (const sess of studentSessions) {
        for (const cp of sess.checkpoint_logs || []) {
          totalCheckpoints += 1;
          if (cp.is_correct) {
            correctCheckpoints += 1;
          } else {
            wrongCheckpoints += 1;
            if (cp.routed_to_remediation) routedToRemediation += 1;
          }
        }
      }
    }

    const checkpointAccuracy = totalCheckpoints > 0 ? Math.round((correctCheckpoints / totalCheckpoints) * 100) : null;
    const remediationRate = wrongCheckpoints > 0 ? Math.round((routedToRemediation / wrongCheckpoints) * 100) : null;

    // 6. Real struggling concepts aggregated from Student.struggling_concepts
    const conceptMap = new Map();
    for (const st of scopedStudents) {
      for (const c of st.struggling_concepts || []) {
        const key = c.concept_label || c.concept_id;
        if (!key) continue;
        const prev = conceptMap.get(key) || {
          concept_id: c.concept_id || key,
          concept_label: key,
          times_wrong: 0,
          times_tested: 0,
          student_count: 0,
          last_misconception: null,
        };
        prev.times_wrong += Number(c.times_wrong || 0);
        prev.times_tested += Number(c.times_tested || 0);
        prev.student_count += 1;
        if (!prev.last_misconception && (c.last_diagnosed_misconception || c.last_misconception)) {
          prev.last_misconception = c.last_diagnosed_misconception || c.last_misconception;
        }
        conceptMap.set(key, prev);
      }
    }
    const strugglingConcepts = [...conceptMap.values()]
      .sort((a, b) => b.times_wrong - a.times_wrong || b.student_count - a.student_count)
      .slice(0, 8);

    // 7. Real achievements summary for scoped students
    const studentNameMap = new Map(
      scopedStudents.map((s) => [String(s._id), `${s.first_name || ''} ${s.last_name || ''}`.trim() || 'Student'])
    );
    const dbAchievements = studentObjIds.length
      ? await db
          .collection('achievements')
          .find({ student_id: { $in: studentObjIds } })
          .sort({ awarded_at: -1, created_at: -1 })
          .limit(200)
          .toArray()
      : [];

    const categorySet = new Set();
    const studentsWithAwardsSet = new Set();
    const badgeCountsMap = new Map();
    for (const a of dbAchievements) {
      if (a.category) categorySet.add(a.category);
      if (a.student_id) studentsWithAwardsSet.add(String(a.student_id));
      const bKey = a.title || 'Achievement';
      const existing = badgeCountsMap.get(bKey) || {
        title: bKey,
        description: a.description || '',
        category: a.category || 'Course Completion',
        badge_icon: a.badge_icon || 'trophy',
        badge_color: a.badge_color || 'bg-[#ffa11f]',
        count: 0,
      };
      existing.count += 1;
      badgeCountsMap.set(bKey, existing);
    }

    const recentAwards = dbAchievements.slice(0, 10).map((a) => ({
      _id: String(a._id),
      student_name: studentNameMap.get(String(a.student_id)) || 'Student',
      title: a.title || 'Achievement',
      category: a.category || 'Course Completion',
      awarded_at: a.awarded_at || a.created_at || null,
    }));

    return {
      stats: {
        courses_count: courses.length,
        lessons_count: lessons.length,
        published_lessons_count: publishedLessons.length,
        awaiting_review_count: awaitingReviewLessons.length,
        students_count: studentsCount,
        avg_lessons_completed: avgLessonsCompleted,
        avg_current_streak: avgCurrentStreak,
        checkpoint_accuracy: checkpointAccuracy,
        checkpoints_total: totalCheckpoints,
        remediation_rate: remediationRate,
      },
      review_lessons: reviewLessons,
      generation_jobs: generationJobs.slice(0, 5).map((j) => ({
        job_id: j.job_id || String(j._id),
        topic: j.topic || 'Lesson',
        status: j.status || 'pending',
        progress_percent: j.progress_percent ?? 0,
        step_message: j.step_message || j.current_step || j.status,
      })),
      struggling_concepts: strugglingConcepts,
      students: scopedStudents.map((s) => ({
        _id: String(s._id),
        first_name: s.first_name || '',
        last_name: s.last_name || '',
        student_code: s.student_code || '',
        grade_level: s.grade_level || '',
        current_streak: s.current_streak || 0,
        lessons_completed: s.lessons_completed || 0,
        struggling_concepts: s.struggling_concepts || [],
      })),
      achievements_summary: {
        total_awards: dbAchievements.length,
        categories_count: categorySet.size,
        students_with_awards: studentsWithAwardsSet.size,
        earned_badges: [...badgeCountsMap.values()],
        recent_awards: recentAwards,
      },
    };
  }
}

export default new TeachersService();
