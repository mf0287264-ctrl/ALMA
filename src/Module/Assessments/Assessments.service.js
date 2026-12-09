import { ObjectId } from 'mongodb';
import { db } from '../../DB/db.connection.js';
import { gradeAssessment, questionsForViewer } from '../../Security/grading.js';
import assessmentsRepository from './Assessments.repository.js';
import coursesRepository from '../Courses/Courses.repository.js';
import modulesRepository from '../Modules/Modules.repository.js';
import studentsRepository from '../Students/Students.repository.js';

class AssessmentsService {
  async createAssessment(data) {
    return await assessmentsRepository.create(data);
  }

  async getAllAssessments(filter, user = null) {
    let student = null;
    if (user?._id && (!user.role || user.role === 'student')) {
      student = await studentsRepository.findById(user._id);
    }

    const query = { ...filter };

    // If logged in student, strictly show assessments for their enrolled or joined-group courses
    let myGroupIdSet = new Set();
    if (student) {
      const uidForms = ObjectId.isValid(String(student._id)) ? [new ObjectId(String(student._id)), String(student._id)] : [student._id];
      const studentGroups = await db
        .collection('teachergroups')
        .find({ students: { $in: uidForms } }, { projection: { _id: 1, courses: 1 } })
        .limit(100)
        .toArray();
      myGroupIdSet = new Set(studentGroups.map((g) => String(g._id)));
      const groupCourseIds = studentGroups.flatMap((g) => g.courses || []);
      const enrolledIds = [...(student.enrolled_courses || []), ...groupCourseIds];
      if (enrolledIds.length === 0) {
        return [];
      }
      const enrolledStrSet = new Set(enrolledIds.map((id) => String(id)));
      const toForms = (ids) =>
        ids.flatMap((id) => {
          const str = String(id);
          return ObjectId.isValid(str) && String(new ObjectId(str)) === str
            ? [new ObjectId(str), str]
            : [id];
        });

      if (filter?.course_id && typeof filter.course_id === 'string') {
        if (!enrolledStrSet.has(filter.course_id)) {
          return [];
        }
        query.course_id = { $in: toForms([filter.course_id]) };
      } else {
        query.course_id = { $in: toForms(enrolledIds) };
      }
    }

    const list = await assessmentsRepository.findAll(query);
    const allCourses = await coursesRepository.findAll({});
    const coursesMap = new Map();
    const hiddenCourseIds = new Set();
    allCourses.forEach((c) => {
      const idStr = c._id.toString();
      coursesMap.set(idStr, c.title);
      if (c.status && c.status !== 'published') {
        hiddenCourseIds.add(idStr);
      }
      if (student && c.group_id && !myGroupIdSet.has(String(c.group_id))) {
        hiddenCourseIds.add(idStr);
      }
    });

    const visibleList = student
      ? list.filter((a) => !(a.course_id && hiddenCourseIds.has(String(a.course_id))))
      : list;

    const allModules = await modulesRepository.findAll({});
    const modulesMap = new Map();
    allModules.forEach((m) => modulesMap.set(m._id.toString(), m.title));

    const lessonIds = [...new Set(visibleList.map((a) => a.lesson_id).filter(Boolean).map(String))];
    const lessonsMap = new Map();
    if (lessonIds.length) {
      const forms = lessonIds.flatMap((id) => (ObjectId.isValid(id) ? [new ObjectId(id), id] : [id]));
      const lessons = await db.collection('lessons').find({ $or: [{ _id: { $in: forms } }, { lesson_id: { $in: lessonIds } }] }, { projection: { title: 1, topic: 1, lesson_id: 1 } }).toArray();
      lessons.forEach((l) => {
        const title = l.topic || l.title;
        lessonsMap.set(String(l._id), title);
        if (l.lesson_id) lessonsMap.set(String(l.lesson_id), title);
      });
    }

    // Fetch user's submissions to mark completed status and real scores
    let userSubmissions = [];
    if (student) {
      userSubmissions = await assessmentsRepository.findSubmissionsByStudent(student._id);
    }
    const submissionsMap = new Map();
    userSubmissions.forEach((sub) => {
      submissionsMap.set(sub.assessment_id.toString(), sub);
    });

    return visibleList.map((a) => {
      const cId = a.course_id ? a.course_id.toString() : null;
      const mId = a.module_id ? a.module_id.toString() : null;
      const lId = a.lesson_id ? a.lesson_id.toString() : null;
      const sub = submissionsMap.get(a._id.toString());

      return {
        ...questionsForViewer(a, user),
        course_title: cId ? coursesMap.get(cId) || 'Platform Course' : 'Platform Course',
        module_title: mId ? modulesMap.get(mId) || '' : '',
        lesson_title: lId ? lessonsMap.get(lId) || '' : '',
        status: student ? (sub ? 'completed' : 'available') : (a.status || 'draft'),
        publish_status: a.status || 'draft',
        user_score: sub ? sub.score_percent : null,
        passed: sub ? sub.passed : null,
      };
    });
  }

  async getAssessmentById(id, user = null) {
    const assessment = await assessmentsRepository.findById(id);
    if (!assessment) {
      const error = new Error('Assessment not found');
      error.statusCode = 404;
      throw error;
    }

    let courseTitle = 'Platform Course';
    if (assessment.course_id) {
      const course = await coursesRepository.findById(assessment.course_id);
      if (course) courseTitle = course.title;
    }

    let moduleTitle = '';
    if (assessment.module_id) {
      const mod = await modulesRepository.findById(assessment.module_id);
      if (mod) moduleTitle = mod.title;
    }

    return {
      ...questionsForViewer(assessment, user),
      course_title: courseTitle,
      module_title: moduleTitle,
    };
  }

  async submitAssessment(assessmentId, studentId, data) {
    const assessment = await assessmentsRepository.findById(assessmentId);
    if (!assessment) {
      const error = new Error('Assessment not found');
      error.statusCode = 404;
      throw error;
    }

    const submission = await assessmentsRepository.saveSubmission({
      ...gradeAssessment(assessment, data.answers),
      student_id: studentId,
      assessment_id: assessment._id,
      course_id: assessment.course_id,
    });

    return submission;
  }

  async getMyResult(assessmentId, studentId) {
    const submission = await assessmentsRepository.findLatestSubmission(studentId, assessmentId);
    if (!submission) {
      // If no submission yet, return null
      return null;
    }

    let courseTitle = 'Platform Course';
    if (submission.course_id) {
      const course = await coursesRepository.findById(submission.course_id);
      if (course) courseTitle = course.title;
    }

    return {
      ...submission,
      course_title: courseTitle,
    };
  }

  async updateAssessment(id, data) {
    const assessment = await assessmentsRepository.update(id, data);
    if (!assessment) {
      const error = new Error('Assessment not found');
      error.statusCode = 404;
      throw error;
    }
    return assessment;
  }

  async deleteAssessment(id) {
    const assessment = await assessmentsRepository.delete(id);
    if (!assessment) {
      const error = new Error('Assessment not found');
      error.statusCode = 404;
      throw error;
    }
    return assessment;
  }
}

export default new AssessmentsService();
