import TeacherGroup from "../../DB/Models/TeacherGroup.model.js";
import "../../DB/Models/Teacher.model.js";
import "../../DB/Models/Student.model.js";
import "../../DB/Models/Course.model.js";

const populateGroup = (query) =>
  query
    .populate("teacher_id", "first_name last_name email teacher_code profile_image specialization")
    .populate("students", "first_name last_name email student_code profile_image grade_level current_streak lessons_completed")
    .populate("courses", "title description subject grade_level curriculum language status group_id created_by");

class TeacherGroupsRepository {
  async create(data) {
    const created = await TeacherGroup.create(data);
    return await this.findById(created._id);
  }

  async findById(id) {
    return await populateGroup(TeacherGroup.findById(id));
  }

  async findByCode(classCode) {
    return await populateGroup(
      TeacherGroup.findOne({ class_code: classCode.trim().toUpperCase() })
    );
  }

  async findByTeacherId(teacherId) {
    return await populateGroup(
      TeacherGroup.find({ teacher_id: teacherId }).sort({ created_at: -1 })
    );
  }

  async findByStudentId(studentId) {
    return await populateGroup(
      TeacherGroup.find({ students: studentId }).sort({ created_at: -1 })
    );
  }

  async addStudent(groupId, studentId) {
    return await populateGroup(
      TeacherGroup.findByIdAndUpdate(
        groupId,
        { $addToSet: { students: studentId } },
        { new: true }
      )
    );
  }

  async removeStudent(groupId, studentId) {
    return await populateGroup(
      TeacherGroup.findByIdAndUpdate(
        groupId,
        { $pull: { students: studentId } },
        { new: true }
      )
    );
  }

  async addCourse(groupId, courseId) {
    return await populateGroup(
      TeacherGroup.findByIdAndUpdate(
        groupId,
        { $addToSet: { courses: courseId } },
        { new: true }
      )
    );
  }

  async removeCourse(groupId, courseId) {
    return await populateGroup(
      TeacherGroup.findByIdAndUpdate(
        groupId,
        {
          $pull: {
            courses: courseId,
            lessons: { course_id: String(courseId) },
          },
        },
        { new: true }
      )
    );
  }

  async addLesson(groupId, lessonData) {
    return await populateGroup(
      TeacherGroup.findByIdAndUpdate(
        groupId,
        { $push: { lessons: lessonData } },
        { new: true }
      )
    );
  }

  async removeLesson(groupId, lessonEntryId) {
    return await populateGroup(
      TeacherGroup.findByIdAndUpdate(
        groupId,
        {
          $pull: {
            lessons: {
              $or: [{ _id: lessonEntryId }, { lesson_id: String(lessonEntryId) }],
            },
          },
        },
        { new: true }
      )
    );
  }

  async addTask(groupId, taskData) {
    return await populateGroup(
      TeacherGroup.findByIdAndUpdate(
        groupId,
        { $push: { tasks: taskData } },
        { new: true }
      )
    );
  }

  async updateTaskStatus(groupId, taskId, status) {
    return await populateGroup(
      TeacherGroup.findOneAndUpdate(
        { _id: groupId, "tasks._id": taskId },
        { $set: { "tasks.$.status": status } },
        { new: true }
      )
    );
  }

  async removeTask(groupId, taskId) {
    return await populateGroup(
      TeacherGroup.findByIdAndUpdate(
        groupId,
        { $pull: { tasks: { _id: taskId } } },
        { new: true }
      )
    );
  }

  async saveTaskSubmission(groupId, taskId, submission) {
    await TeacherGroup.updateOne(
      { _id: groupId, "tasks._id": taskId },
      { $pull: { "tasks.$.submissions": { student_id: submission.student_id } } }
    );
    return await populateGroup(
      TeacherGroup.findOneAndUpdate(
        { _id: groupId, "tasks._id": taskId },
        { $push: { "tasks.$.submissions": submission } },
        { new: true }
      )
    );
  }

  async addMessage(groupId, messageData) {
    return await populateGroup(
      TeacherGroup.findByIdAndUpdate(
        groupId,
        { $push: { messages: messageData } },
        { new: true }
      )
    );
  }

  async update(groupId, data) {
    return await populateGroup(TeacherGroup.findByIdAndUpdate(groupId, data, { new: true }));
  }

  async delete(groupId) {
    return await TeacherGroup.findByIdAndDelete(groupId);
  }
}

export default new TeacherGroupsRepository();
