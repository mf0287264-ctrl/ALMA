import { ObjectId } from 'mongodb';
import { db } from '../../DB/db.connection.js';
import { gradeQuiz, questionsForViewer } from '../../Security/grading.js';
import quizzesRepository from './Quizzes.repository.js';
import coursesRepository from '../Courses/Courses.repository.js';
import studentsRepository from '../Students/Students.repository.js';

class QuizzesService {
  async createQuiz(data) {
    return await quizzesRepository.create(data);
  }

  async getAllQuizzes(filter, user = null) {
    let student = null;
    if (user?._id && (!user.role || user.role === 'student')) {
      student = await studentsRepository.findById(user._id);
    }

    const query = { ...filter };

    // If logged in student, strictly show quizzes for their enrolled courses
    if (student) {
      const enrolledIds = student.enrolled_courses || [];
      if (enrolledIds.length === 0) {
        return [];
      }
      query.course_id = { $in: enrolledIds };
    }

    const list = await quizzesRepository.findAll(query);
    const allCourses = await coursesRepository.findAll({});
    const coursesMap = new Map();
    allCourses.forEach((c) => coursesMap.set(c._id.toString(), c.title));

    const lessonIds = [...new Set(list.map((q) => q.lesson_id).filter(Boolean).map(String))];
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

    // Fetch user attempts to attach live scores and progress
    let userAttempts = [];
    if (student) {
      userAttempts = await quizzesRepository.findAttemptsByStudent(student._id);
    }
    const attemptsMap = new Map();
    userAttempts.forEach((att) => {
      attemptsMap.set(att.quiz_id.toString(), att);
    });

    return list.map((q) => {
      const cId = q.course_id ? q.course_id.toString() : null;
      const lId = q.lesson_id ? q.lesson_id.toString() : null;
      const att = attemptsMap.get(q._id.toString());
      return {
        ...questionsForViewer(q, user),
        course_title: cId ? coursesMap.get(cId) || 'Platform Course' : 'Platform Course',
        lesson_title: lId ? lessonsMap.get(lId) || '' : '',
        has_attempted: Boolean(att),
        user_score: att ? att.score_percent : null,
      };
    });
  }

  async getQuizById(id, user = null) {
    const quiz = await quizzesRepository.findById(id);
    if (!quiz) {
      const error = new Error('Quiz not found');
      error.statusCode = 404;
      throw error;
    }

    let courseTitle = 'Platform Course';
    if (quiz.course_id) {
      const course = await coursesRepository.findById(quiz.course_id);
      if (course) courseTitle = course.title;
    }

    return {
      ...questionsForViewer(quiz, user),
      course_title: courseTitle,
    };
  }

  async recordAttempt(quizId, studentId, data) {
    const quiz = await quizzesRepository.findById(quizId);
    if (!quiz) {
      const error = new Error('Quiz not found');
      error.statusCode = 404;
      throw error;
    }

    const attempt = await quizzesRepository.saveAttempt({
      ...gradeQuiz(quiz, data.answers),
      quiz_title: quiz.title,
      student_id: studentId,
      quiz_id: quiz._id,
      course_id: quiz.course_id,
    });

    return attempt;
  }

  async getMyAttempt(quizId, studentId) {
    const attempt = await quizzesRepository.findLatestAttempt(studentId, quizId);
    return attempt;
  }

  async updateQuiz(id, data) {
    const quiz = await quizzesRepository.update(id, data);
    if (!quiz) {
      const error = new Error('Quiz not found');
      error.statusCode = 404;
      throw error;
    }
    return quiz;
  }

  async deleteQuiz(id) {
    const quiz = await quizzesRepository.delete(id);
    if (!quiz) {
      const error = new Error('Quiz not found');
      error.statusCode = 404;
      throw error;
    }
    return quiz;
  }
}

export default new QuizzesService();
