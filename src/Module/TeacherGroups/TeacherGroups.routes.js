import express from "express";
import teacherGroupsController from "./TeacherGroups.controller.js";
import { authenticate } from "../../Middleware/auth.middleware.js";

const router = express.Router();

// 1. Create a new class group (Teacher only)
router.post("/", authenticate, teacherGroupsController.createGroup);

// 2. Get my groups (Teacher gets authored groups; Student gets joined groups)
router.get("/my-groups", authenticate, teacherGroupsController.getMyGroups);

// 3. Join a group with class code (Student)
router.post("/join", authenticate, teacherGroupsController.joinWithCode);

// 4. Get group details (Teacher & enrolled students)
router.get("/:id", authenticate, teacherGroupsController.getGroupById);

// 5. Add a student directly to group (Teacher only)
router.post("/:id/students", authenticate, teacherGroupsController.addStudentDirect);

// 6. Remove a student from group (Teacher only)
router.delete("/:id/students/:studentId", authenticate, teacherGroupsController.removeStudent);

// 7. Add or remove courses linked to group (Teacher only)
router.post("/:id/courses", authenticate, teacherGroupsController.addCourse);
router.delete("/:id/courses/:courseId", authenticate, teacherGroupsController.removeCourse);

// 8. Add or remove lesson in group (Teacher only)
router.post("/:id/lessons", authenticate, teacherGroupsController.addLesson);
router.delete("/:id/lessons/:lessonId", authenticate, teacherGroupsController.removeLesson);

// 9. Tasks: add, toggle status, delete (Teacher only), and submit (Student)
router.post("/:id/tasks", authenticate, teacherGroupsController.addTask);
router.patch("/:id/tasks/:taskId", authenticate, teacherGroupsController.updateTaskStatus);
router.delete("/:id/tasks/:taskId", authenticate, teacherGroupsController.deleteTask);
router.post("/:id/tasks/:taskId/submit", authenticate, teacherGroupsController.submitTask);

// 10. Send message to group chat
router.post("/:id/messages", authenticate, teacherGroupsController.sendMessage);

// 11. Get group chat message history
router.get("/:id/messages", authenticate, teacherGroupsController.getMessages);

export default router;
