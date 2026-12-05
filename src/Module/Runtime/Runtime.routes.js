import express from "express";
import runtimeController from "./Runtime.controller.js";

const router = express.Router();

router.get("/students/:studentId", runtimeController.getStudent);
router.get("/sessions/:sessionId", runtimeController.getSession);
router.post("/lessons/:lessonId/start", runtimeController.startLesson);
router.post("/lessons/:lessonId/segments/:segmentOrder/audio", runtimeController.getSlideAudio);
router.post("/lessons/:lessonId/checkpoints/answer", runtimeController.answerCheckpoint);
router.post("/lessons/:lessonId/ask-alma", runtimeController.askAlma);
router.post("/lessons/:lessonId/live-interrupt/start", runtimeController.startLiveInterrupt);
router.post("/lessons/:lessonId/live-interrupt/end", runtimeController.endLiveInterrupt);
router.post("/lessons/:lessonId/complete", runtimeController.completeLesson);

export default router;
