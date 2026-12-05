import express from "express";
import practiceController from "./Practice.controller.js";

const router = express.Router();

router.post("/generate", practiceController.generate);
router.get("/", practiceController.list);
router.get("/:practiceId", practiceController.getById);
router.post("/:practiceId/submit", practiceController.submit);

export default router;
