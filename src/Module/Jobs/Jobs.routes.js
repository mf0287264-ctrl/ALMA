import express from "express";
import lessonGenerationsController from "../LessonGenerations/LessonGenerations.controller.js";

const router = express.Router();

router.get("/", lessonGenerationsController.getAll);
router.get("/:jobId", lessonGenerationsController.getByJobId);

export default router;
