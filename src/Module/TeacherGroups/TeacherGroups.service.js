import crypto from "crypto";
import { ObjectId } from "mongodb";
import { db } from "../../DB/db.connection.js";
import teacherGroupsRepository from "./TeacherGroups.repository.js";
import Student from "../../DB/Models/Student.model.js";
import coursesRepository from "../Courses/Courses.repository.js";
import lessonsRepository from "../Lessons/Lessons.repository.js";
import { canStudyLesson } from "../../Security/access.js";
import { isPublishedLesson } from "../../Whiteboard/lessonSummary.js";

const toPlain = (doc) => (doc && typeof doc.toObject === "function" ? doc.toObject() : doc);
const sameId = (a, b) => Boolean(a && b && String(a._id || a) === String(b._id || b));

class TeacherGroupsService {
  _generateClassCode(prefix = "ALMA") {
    const num = crypto.randomBytes(12).toString("hex").toUpperCase();
    return `${prefix}-${num}`;
  }

  _assertGroupOwner(group, teacherUser) {
    const ownerId = group.teacher_id?._id || group.teacher_id;
    if (teacherUser.role !== "admin" && String(ownerId) !== String(teacherUser._id)) {
      const error = new Error("Only the group teacher can manage this class group");
      error.statusCode = 403;
      throw error;
    }
  }

  async _enrichGroups(rawGroups, currentUser) {
    const groups = (Array.isArray(rawGroups) ? rawGroups : [rawGroups]).filter(Boolean).map(toPlain);
    if (!groups.length) return Array.isArray(rawGroups) ? [] : null;

    const isStudent = currentUser?.role === "student";
    const allCourseIds = [
      ...new Set(
        groups.flatMap((g) => (g.courses || []).map((c) => String(c._id || c)).filter(Boolean)),
      ),
    ];
    const allLinkedLessonIds = [
      ...new Set(
        groups.flatMap((g) => (g.lessons || []).map((l) => l.lesson_id).filter(Boolean).map(String)),
      ),
    ];

    const [courseLessonsRaw, linkedLessonsRaw] = await Promise.all([
      allCourseIds.length ? lessonsRepository.findByCourseIds(allCourseIds) : [],
      allLinkedLessonIds.length ? lessonsRepository.findByIds(allLinkedLessonIds) : [],
    ]);

    const linkedById = new Map(linkedLessonsRaw.map((l) => [String(l._id), l]));

    const enriched = groups.map((g) => {
      const enrichedCourses = (g.courses || [])
        .filter((c) => c && typeof c === "object" && c._id)
        .filter((c) => !isStudent || !c.status || c.status === "published")
        .map((c) => {
          const cid = String(c._id);
          const lessonsForCourse = courseLessonsRaw
            .filter((l) => l.course_id && String(l.course_id) === cid)
            .filter((l) => !isStudent || isPublishedLesson(l))
            .sort((a, b) => (a.order ?? 1e9) - (b.order ?? 1e9))
            .map((l) => ({
              _id: String(l._id),
              title: l.title || l.topic,
              topic: l.topic || l.title,
              duration_minutes: l.target_duration_minutes || 15,
              programming_language: l.programming_language || "Python",
              status: l.status || (isPublishedLesson(l) ? "published" : "draft"),
              group_only: Boolean(l.group_id),
            }));
          return {
            ...c,
            is_group_only: Boolean(c.group_id && String(c.group_id) === String(g._id)),
            lessons_count: lessonsForCourse.length,
            lessons: lessonsForCourse,
          };
        });

      const enrichedLessons = (g.lessons || [])
        .map((gl) => {
          const real = gl.lesson_id ? linkedById.get(String(gl.lesson_id)) : null;
          if (isStudent && real && !isPublishedLesson(real)) {
            return null;
          }
          return {
            ...gl,
            lesson_status: real ? real.status || (isPublishedLesson(real) ? "published" : "draft") : null,
            group_only: Boolean(gl.group_only || real?.group_id),
          };
        })
        .filter(Boolean);

      return {
        ...g,
        courses: enrichedCourses,
        lessons: enrichedLessons,
      };
    });

    return Array.isArray(rawGroups) ? enriched : enriched[0];
  }

  async createGroup(teacherUser, data) {
    if (!teacherUser || teacherUser.role !== "teacher") {
      const error = new Error("Only teachers can create class groups");
      error.statusCode = 403;
      throw error;
    }

    // Generate unique class code
    let classCode = "";
    let isUnique = false;
    let attempts = 0;
    while (!isUnique && attempts < 10) {
      classCode = this._generateClassCode();
      const existing = await teacherGroupsRepository.findByCode(classCode);
      if (!existing) isUnique = true;
      attempts++;
    }

    const teacherName =
      teacherUser.first_name || teacherUser.last_name
        ? `${teacherUser.first_name || ""} ${teacherUser.last_name || ""}`.trim()
        : teacherUser.name || "Teacher";

    const payload = {
      name: data.name.trim(),
      description: data.description ? data.description.trim() : "",
      subject: data.subject ? data.subject.trim() : "Computer Science & Programming",
      grade_level: data.grade_level ? data.grade_level.trim() : "Grade 8",
      class_code: classCode,
      teacher_id: teacherUser._id,
      teacher_name: teacherName,
      students: [],
      courses: [],
      lessons: [],
      tasks: [],
      messages: [
        {
          sender_id: teacherUser._id,
          sender_name: teacherName,
          sender_role: "teacher",
          message: `Welcome to ${data.name}! Use class code ${classCode} to invite your classmates. Your teacher will add lessons and tasks here.`,
        },
      ],
    };

    const created = await teacherGroupsRepository.create(payload);
    return await this._enrichGroups(created, teacherUser);
  }

  async getMyGroups(currentUser) {
    if (!currentUser) {
      const error = new Error("Authentication required");
      error.statusCode = 401;
      throw error;
    }

    const groups =
      currentUser.role === "teacher"
        ? await teacherGroupsRepository.findByTeacherId(currentUser._id)
        : await teacherGroupsRepository.findByStudentId(currentUser._id);
    return await this._enrichGroups(groups, currentUser);
  }

  async getGroupDetails(currentUser, groupId) {
    const group = await teacherGroupsRepository.findById(groupId);
    if (!group) {
      const error = new Error("Class group not found");
      error.statusCode = 404;
      throw error;
    }

    // Check authorization: teacher or enrolled student
    const isTeacher = sameId(group.teacher_id, currentUser._id);
    const isStudent = (group.students || []).some((s) => sameId(s, currentUser._id));

    if (!isTeacher && !isStudent && currentUser.role !== "admin") {
      const error = new Error("You are not a member of this class group");
      error.statusCode = 403;
      throw error;
    }

    return await this._enrichGroups(group, currentUser);
  }

  async joinGroupWithCode(studentUser, rawCode) {
    if (typeof rawCode !== 'string' || !rawCode.trim() || rawCode.length > 64) {
      const error = new Error("Class code is required");
      error.statusCode = 400;
      throw error;
    }

    const cleanCode = rawCode.trim().toUpperCase();
    const group = await teacherGroupsRepository.findByCode(cleanCode);

    if (!group) {
      const error = new Error(`No class found matching code "${cleanCode}". Please check with your teacher.`);
      error.statusCode = 404;
      throw error;
    }

    // Check if student already in group
    const alreadyEnrolled = (group.students || []).some((s) => sameId(s, studentUser._id));

    if (alreadyEnrolled) {
      return await this._enrichGroups(group, studentUser);
    }

    // Add student to group
    const updatedGroup = await teacherGroupsRepository.addStudent(group._id, studentUser._id);

    // Update student enrolled_groups
    await Student.findByIdAndUpdate(studentUser._id, {
      $addToSet: { enrolled_groups: group._id },
    });

    // Post announcement message into group chat
    const studentName = `${studentUser.first_name || ""} ${studentUser.last_name || ""}`.trim() || "A new student";
    await teacherGroupsRepository.addMessage(group._id, {
      sender_id: studentUser._id,
      sender_name: studentName,
      sender_role: "student",
      message: `${studentName} joined the group using class code ${cleanCode}! 👋`,
    });

    return await this._enrichGroups(updatedGroup, studentUser);
  }

  async addStudentDirect(teacherUser, groupId, studentIdentifier) {
    const group = await teacherGroupsRepository.findById(groupId);
    if (!group) {
      const error = new Error("Class group not found");
      error.statusCode = 404;
      throw error;
    }

    this._assertGroupOwner(group, teacherUser);

    const cleanId = studentIdentifier.trim();
    const student = await Student.findOne({
      $or: [
        { student_code: cleanId.toUpperCase() },
        { email: cleanId.toLowerCase() },
      ],
    });

    if (!student) {
      const error = new Error(`Student with identifier "${cleanId}" not found`);
      error.statusCode = 404;
      throw error;
    }

    const updated = await teacherGroupsRepository.addStudent(groupId, student._id);
    await Student.findByIdAndUpdate(student._id, {
      $addToSet: { enrolled_groups: groupId },
    });

    return await this._enrichGroups(updated, teacherUser);
  }

  async removeStudent(teacherUser, groupId, studentId) {
    const group = await teacherGroupsRepository.findById(groupId);
    if (!group) {
      const error = new Error("Class group not found");
      error.statusCode = 404;
      throw error;
    }

    this._assertGroupOwner(group, teacherUser);

    await Student.findByIdAndUpdate(studentId, {
      $pull: { enrolled_groups: groupId },
    });

    const updated = await teacherGroupsRepository.removeStudent(groupId, studentId);
    return await this._enrichGroups(updated, teacherUser);
  }

  async addCourseToGroup(teacherUser, groupId, courseData = {}) {
    const group = await teacherGroupsRepository.findById(groupId);
    if (!group) {
      const error = new Error("Class group not found");
      error.statusCode = 404;
      throw error;
    }

    this._assertGroupOwner(group, teacherUser);

    const groupOnly = courseData.group_only !== false;
    const includeLessons = courseData.include_lessons !== false;
    let course = null;

    if (courseData.course_id) {
      course = await coursesRepository.findById(courseData.course_id);
      if (!course) {
        const error = new Error("Course not found");
        error.statusCode = 404;
        throw error;
      }
      if (
        teacherUser.role !== "admin" &&
        course.created_by &&
        String(course.created_by) !== String(teacherUser._id)
      ) {
        const error = new Error("You can only assign courses you created to this group");
        error.statusCode = 403;
        throw error;
      }
      if (groupOnly && (!course.created_by || String(course.created_by) === String(teacherUser._id) || teacherUser.role === "admin")) {
        course = await coursesRepository.update(course._id, {
          group_id: new ObjectId(String(group._id)),
          status: "published",
        });
        await db.collection("lessons").updateMany(
          { course_id: { $in: [course._id, String(course._id)] } },
          { $set: { group_id: new ObjectId(String(group._id)), updated_at: new Date() } },
        );
      }
    } else {
      if (!courseData.title || !String(courseData.title).trim()) {
        const error = new Error("Provide a course title or select an existing course");
        error.statusCode = 400;
        throw error;
      }
      course = await coursesRepository.create({
        title: String(courseData.title).trim(),
        description: courseData.description ? String(courseData.description).trim() : "",
        subject: courseData.subject ? String(courseData.subject).trim() : group.subject || "Computer Science",
        grade_level: courseData.grade_level ? String(courseData.grade_level).trim() : group.grade_level || "Grade 8",
        curriculum: courseData.curriculum ? String(courseData.curriculum).trim() : `Class: ${group.name}`,
        language: courseData.language || "en",
        status: "published",
        created_by: new ObjectId(String(teacherUser._id)),
        group_id: groupOnly ? new ObjectId(String(group._id)) : null,
      });
    }

    let updated = await teacherGroupsRepository.addCourse(groupId, course._id);

    // Attach explicitly selected lesson_ids to the new/linked course
    const selectedLessonIds = Array.isArray(courseData.lesson_ids)
      ? [...new Set(courseData.lesson_ids.filter(Boolean).map(String))]
      : [];
    if (selectedLessonIds.length) {
      for (const lid of selectedLessonIds) {
        const lesson = await lessonsRepository.findById(lid);
        if (!lesson) continue;
        const canUse = await canStudyLesson(teacherUser, lesson);
        if (!canUse) continue;
        if (
          teacherUser.role === "admin" ||
          !lesson.created_by ||
          String(lesson.created_by) === String(teacherUser._id)
        ) {
          await lessonsRepository.update(lesson._id, {
            course_id: new ObjectId(String(course._id)),
            ...(groupOnly ? { group_id: new ObjectId(String(group._id)) } : {}),
          });
        }
      }
    }

    // Optionally add all course lessons into group.lessons (deduplicated)
    if (includeLessons || selectedLessonIds.length) {
      const courseLessons = await lessonsRepository.findByCourseIds([course._id]);
      const existingLessonIds = new Set(
        (updated.lessons || []).map((l) => l.lesson_id).filter(Boolean).map(String),
      );
      for (const lesson of courseLessons) {
        const lid = String(lesson._id);
        if (existingLessonIds.has(lid)) continue;
        existingLessonIds.add(lid);
        updated = await teacherGroupsRepository.addLesson(groupId, {
          title: lesson.title || lesson.topic || "Lesson",
          topic: lesson.topic || lesson.title || "Lesson",
          duration_minutes: lesson.target_duration_minutes || 15,
          programming_language: lesson.programming_language || "Python",
          lesson_id: lid,
          course_id: String(course._id),
          course_title: course.title,
          group_only: Boolean(groupOnly || course.group_id),
        });
      }
    }

    return await this._enrichGroups(updated, teacherUser);
  }

  async removeCourseFromGroup(teacherUser, groupId, courseId) {
    const group = await teacherGroupsRepository.findById(groupId);
    if (!group) {
      const error = new Error("Class group not found");
      error.statusCode = 404;
      throw error;
    }

    this._assertGroupOwner(group, teacherUser);

    const course = await coursesRepository.findById(courseId);
    const updated = await teacherGroupsRepository.removeCourse(
      groupId,
      course ? course._id : courseId,
    );
    return await this._enrichGroups(updated, teacherUser);
  }

  async addLessonToGroup(teacherUser, groupId, lessonData = {}) {
    const group = await teacherGroupsRepository.findById(groupId);
    if (!group) {
      const error = new Error("Class group not found");
      error.statusCode = 404;
      throw error;
    }

    this._assertGroupOwner(group, teacherUser);

    const groupOnly = lessonData.group_only !== false;
    let resolvedCourseId = lessonData.course_id ? String(lessonData.course_id) : null;
    let resolvedCourseTitle = null;

    if (resolvedCourseId) {
      const course = await coursesRepository.findById(resolvedCourseId);
      if (!course) {
        const error = new Error("Selected course not found");
        error.statusCode = 404;
        throw error;
      }
      resolvedCourseId = String(course._id);
      resolvedCourseTitle = course.title;
    }

    let payload;
    if (lessonData.lesson_id) {
      const lesson = await lessonsRepository.findById(lessonData.lesson_id);
      if (!lesson || !(await canStudyLesson(teacherUser, lesson))) {
        throw Object.assign(new Error("You cannot assign another teacher's private lesson."), {
          statusCode: 403,
        });
      }
      const realLessonId = String(lesson._id);
      const alreadyAssigned = (group.lessons || []).some(
        (l) => l.lesson_id && String(l.lesson_id) === realLessonId,
      );

      // Update lesson placement / group-only restriction when teacher owns the lesson
      const teacherOwnsLesson =
        teacherUser.role === "admin" ||
        !lesson.created_by ||
        String(lesson.created_by) === String(teacherUser._id);
      if (teacherOwnsLesson) {
        const lessonPatch = {};
        if (resolvedCourseId) {
          lessonPatch.course_id = new ObjectId(resolvedCourseId);
        }
        if (groupOnly) {
          lessonPatch.group_id = new ObjectId(String(group._id));
        }
        if (Object.keys(lessonPatch).length) {
          await lessonsRepository.update(lesson._id, lessonPatch);
        }
      }

      if (!resolvedCourseId && lesson.course_id) {
        const parentCourse = await coursesRepository.findById(lesson.course_id);
        if (parentCourse) {
          resolvedCourseId = String(parentCourse._id);
          resolvedCourseTitle = parentCourse.title;
        }
      }

      if (alreadyAssigned) {
        const refreshed = await teacherGroupsRepository.findById(groupId);
        return await this._enrichGroups(refreshed, teacherUser);
      }

      payload = {
        title: lessonData.title?.trim() || lesson.title || lesson.topic || "Teacher Lesson",
        topic: lessonData.topic?.trim() || lesson.topic || lesson.title || "Lesson",
        duration_minutes: Number(lessonData.duration_minutes) || lesson.target_duration_minutes || 15,
        programming_language: lessonData.programming_language || lesson.programming_language || "Python",
        lesson_id: realLessonId,
        course_id: resolvedCourseId,
        course_title: resolvedCourseTitle,
        group_only: Boolean(groupOnly || lesson.group_id),
      };
    } else {
      payload = {
        title: lessonData.title?.trim() || lessonData.topic?.trim() || "Teacher Lesson",
        topic: lessonData.topic?.trim() || lessonData.title?.trim() || "Python Iteration",
        duration_minutes: Number(lessonData.duration_minutes) || 15,
        programming_language: lessonData.programming_language || "Python",
        lesson_id: null,
        course_id: resolvedCourseId,
        course_title: resolvedCourseTitle,
        group_only: groupOnly,
      };
    }

    const updated = await teacherGroupsRepository.addLesson(groupId, payload);
    return await this._enrichGroups(updated, teacherUser);
  }

  async removeLessonFromGroup(teacherUser, groupId, lessonEntryId) {
    const group = await teacherGroupsRepository.findById(groupId);
    if (!group) {
      const error = new Error("Class group not found");
      error.statusCode = 404;
      throw error;
    }

    this._assertGroupOwner(group, teacherUser);

    const updated = await teacherGroupsRepository.removeLesson(groupId, lessonEntryId);
    return await this._enrichGroups(updated, teacherUser);
  }

  async addTaskToGroup(teacherUser, groupId, taskData) {
    const group = await teacherGroupsRepository.findById(groupId);
    if (!group) {
      const error = new Error("Class group not found");
      error.statusCode = 404;
      throw error;
    }

    this._assertGroupOwner(group, teacherUser);

    if (!taskData?.title || !String(taskData.title).trim()) {
      const error = new Error("Task title is required");
      error.statusCode = 400;
      throw error;
    }

    let lessonTitle = taskData.lesson_title || null;
    if (taskData.lesson_id && !lessonTitle) {
      const lesson = await lessonsRepository.findById(taskData.lesson_id);
      if (lesson) lessonTitle = lesson.topic || lesson.title || null;
    }

    const payload = {
      title: String(taskData.title).trim(),
      description: taskData.description ? String(taskData.description).trim() : "",
      due_date: taskData.due_date ? new Date(taskData.due_date) : null,
      lesson_id: taskData.lesson_id ? String(taskData.lesson_id) : null,
      lesson_title: lessonTitle,
      course_id: taskData.course_id ? String(taskData.course_id) : null,
      status: "assigned",
      submissions: [],
    };

    const updated = await teacherGroupsRepository.addTask(groupId, payload);
    return await this._enrichGroups(updated, teacherUser);
  }

  async updateTaskStatus(teacherUser, groupId, taskId, status) {
    const group = await teacherGroupsRepository.findById(groupId);
    if (!group) {
      const error = new Error("Class group not found");
      error.statusCode = 404;
      throw error;
    }

    this._assertGroupOwner(group, teacherUser);

    if (!["assigned", "completed"].includes(status)) {
      const error = new Error("Status must be assigned or completed");
      error.statusCode = 400;
      throw error;
    }

    const updated = await teacherGroupsRepository.updateTaskStatus(groupId, taskId, status);
    if (!updated) {
      const error = new Error("Task not found");
      error.statusCode = 404;
      throw error;
    }
    return await this._enrichGroups(updated, teacherUser);
  }

  async deleteTaskFromGroup(teacherUser, groupId, taskId) {
    const group = await teacherGroupsRepository.findById(groupId);
    if (!group) {
      const error = new Error("Class group not found");
      error.statusCode = 404;
      throw error;
    }

    this._assertGroupOwner(group, teacherUser);

    const updated = await teacherGroupsRepository.removeTask(groupId, taskId);
    return await this._enrichGroups(updated, teacherUser);
  }

  async submitTask(studentUser, groupId, taskId, data = {}) {
    const group = await teacherGroupsRepository.findById(groupId);
    if (!group) {
      const error = new Error("Class group not found");
      error.statusCode = 404;
      throw error;
    }

    const isMember = (group.students || []).some((s) => sameId(s, studentUser._id));
    if (!isMember) {
      const error = new Error("Only enrolled students in this class group can submit tasks");
      error.statusCode = 403;
      throw error;
    }

    const taskExists = (group.tasks || []).some((t) => sameId(t, taskId));
    if (!taskExists) {
      const error = new Error("Task not found");
      error.statusCode = 404;
      throw error;
    }

    const studentName =
      studentUser.first_name || studentUser.last_name
        ? `${studentUser.first_name || ""} ${studentUser.last_name || ""}`.trim()
        : studentUser.name || "Student";

    const updated = await teacherGroupsRepository.saveTaskSubmission(groupId, taskId, {
      student_id: studentUser._id,
      student_name: studentName,
      response_text: typeof data?.response_text === "string" ? data.response_text.trim().slice(0, 5000) : "",
      submitted_at: new Date(),
    });
    return await this._enrichGroups(updated, studentUser);
  }

  async sendMessage(currentUser, groupId, messageText) {
    if (typeof messageText !== 'string' || !messageText.trim() || messageText.length > 5000) {
      const error = new Error("Message text cannot be empty");
      error.statusCode = 400;
      throw error;
    }

    const group = await teacherGroupsRepository.findById(groupId);
    if (!group) {
      const error = new Error("Class group not found");
      error.statusCode = 404;
      throw error;
    }

    const isTeacher = sameId(group.teacher_id, currentUser._id);
    const isStudent = (group.students || []).some((s) => sameId(s, currentUser._id));

    if (!isTeacher && !isStudent && currentUser.role !== "admin") {
      const error = new Error("You are not a member of this class group");
      error.statusCode = 403;
      throw error;
    }

    const senderName =
      currentUser.first_name || currentUser.last_name
        ? `${currentUser.first_name || ""} ${currentUser.last_name || ""}`.trim()
        : currentUser.name || "Member";

    const messagePayload = {
      sender_id: currentUser._id,
      sender_name: senderName,
      sender_role: currentUser.role || (isTeacher ? "teacher" : "student"),
      sender_image: currentUser.profile_image || null,
      message: messageText.trim(),
      created_at: new Date(),
    };

    const updated = await teacherGroupsRepository.addMessage(groupId, messagePayload);
    // Return latest message
    const msgs = updated.messages;
    return msgs[msgs.length - 1];
  }

  async getGroupMessages(currentUser, groupId) {
    const group = await this.getGroupDetails(currentUser, groupId);
    return group.messages || [];
  }
}

export default new TeacherGroupsService();
