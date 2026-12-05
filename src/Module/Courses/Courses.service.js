import coursesRepository from './Courses.repository.js';
import modulesRepository from '../Modules/Modules.repository.js';
import lessonsRepository from '../Lessons/Lessons.repository.js';
import studentsRepository from '../Students/Students.repository.js';
import { normalizeVisibility } from '../../Whiteboard/lessonSummary.js';
import { isPublishedLesson } from '../../Whiteboard/lessonSummary.js';
import { ObjectId } from 'mongodb';
import { db } from '../../DB/db.connection.js';
import { httpError } from '../../Security/input.js';

class CoursesService {
  async createCourse(data) {
    return await coursesRepository.create(data);
  }

  async getAllCourses(filter, user = null) {
    const courses = await coursesRepository.findAll(filter);
    const userEnrolledIds = user?.enrolled_courses?.map(id => id.toString()) || [];

    const coursesWithModules = await Promise.all(
      courses.map(async (course) => {
        const modulesCount = await modulesRepository.countByCourse(course._id);
        const isEnrolled = userEnrolledIds.includes(course._id.toString());
        return {
          ...course,
          modules_count: modulesCount,
          is_enrolled: isEnrolled,
        };
      })
    );
    return coursesWithModules;
  }

  async getCourseById(id, user = null) {
    const course = await coursesRepository.findById(id);
    if (!course) {
      const error = new Error('Course not found');
      error.statusCode = 404;
      throw error;
    }

    // Always fetch modules using the resolved course._id
    const author = user?.role === 'admin' || (user?.role === 'teacher' && String(course.created_by) === String(user._id));
    const modules = await modulesRepository.findAll({ course_id: course._id, ...(!author ? { status: { $ne: 'draft' } } : {}) });

    const allLessons = await lessonsRepository.findByCourseIds([course._id]);
    const summarize = (l) => ({
      _id: l._id,
      title: l.title || l.topic,
      topic: l.topic || l.title,
      module_id: l.module_id || null,
      course_id: l.course_id,
      order: l.order ?? null,
      target_duration_minutes: l.target_duration_minutes || 15,
      status: l.status || (isPublishedLesson(l) ? 'published' : 'draft'),
      student_visibility: normalizeVisibility(l.student_visibility),
      versions_count: (l.versions || []).length,
      programming_language: l.programming_language,
    });
    const byOrder = (a, b) => (a.order ?? 1e9) - (b.order ?? 1e9) || new Date(a.created_at || 0) - new Date(b.created_at || 0);
    // Catalog access never delivers the lesson body or its answer keys; students never see drafts.
    const visibleLessons = allLessons.filter((l) => author || isPublishedLesson(l)).sort(byOrder).map((l) => ({ ...summarize(l), created_at: l.created_at }));
    const modulesWithLessons = modules.map((mod) => ({
      ...mod,
      lessons: visibleLessons.filter((l) => l.module_id && String(l.module_id) === String(mod._id)),
    }));
    const unassigned = visibleLessons.filter((l) => !l.module_id || !modules.some((m) => String(m._id) === String(l.module_id)));
    let isEnrolled = false;
    if (user) {
      if (user.enrolled_courses && Array.isArray(user.enrolled_courses)) {
        isEnrolled = user.enrolled_courses.some(eId => eId.toString() === course._id.toString());
      } else {
        isEnrolled = await studentsRepository.isEnrolled(user._id, course._id);
      }
    }

    return {
      ...course,
      modules: modulesWithLessons,
      lessons: unassigned,
      is_owner: Boolean(author),
      is_enrolled: isEnrolled,
    };
  }

  async enrollStudent(courseIdOrSlug, studentId) {
    const course = await coursesRepository.findById(courseIdOrSlug);
    if (!course) {
      const error = new Error('Course not found');
      error.statusCode = 404;
      throw error;
    }
    await studentsRepository.enrollCourse(studentId, course._id);
    return { course_id: course._id, is_enrolled: true };
  }

  async checkStudentEnrollment(courseIdOrSlug, studentId) {
    const course = await coursesRepository.findById(courseIdOrSlug);
    if (!course) return false;
    return await studentsRepository.isEnrolled(studentId, course._id);
  }

  async updateCourse(id, data) {
    const course = await coursesRepository.update(id, data);
    if (!course) {
      const error = new Error('Course not found');
      error.statusCode = 404;
      throw error;
    }
    return course;
  }

  /** Persist teacher-defined lesson order. Every id must belong to this course. */
  async reorderLessons(courseIdOrSlug, lessonIds) {
    const course = await coursesRepository.findById(courseIdOrSlug);
    if (!course) throw httpError(404, 'Course not found');
    if (!Array.isArray(lessonIds) || !lessonIds.length || lessonIds.length > 500) throw httpError(400, 'Provide the ordered lesson ids.');
    const ids = lessonIds.map(String);
    if (new Set(ids).size !== ids.length || ids.some((id) => !ObjectId.isValid(id))) throw httpError(400, 'Invalid lesson ids.');
    const owned = await db.collection('lessons').find({ _id: { $in: ids.map((id) => new ObjectId(id)) }, course_id: { $in: [course._id, String(course._id)] } }, { projection: { _id: 1 } }).toArray();
    if (owned.length !== ids.length) throw httpError(400, 'Every lesson must belong to this course.');
    await db.collection('lessons').bulkWrite(ids.map((id, index) => ({ updateOne: { filter: { _id: new ObjectId(id) }, update: { $set: { order: index + 1, updated_at: new Date() } } } })));
    return { course_id: course._id, lesson_ids: ids };
  }

  async deleteCourse(id) {
    const result = await coursesRepository.delete(id);
    if (!result || result.deletedCount === 0) {
      const error = new Error('Course not found');
      error.statusCode = 404;
      throw error;
    }
    return result;
  }
}

export default new CoursesService();

