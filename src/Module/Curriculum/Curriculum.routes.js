import express from "express";
import path from "node:path";
import multer from "multer";
import { aiMultipartRequest, isAiBackendConfigured } from "../../Utils/aiClient.js";
import { httpError } from "../../Security/input.js";

const router = express.Router();

const ALLOWED_EXTENSIONS = new Set([".pdf", ".txt", ".md"]);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter(_req, file, cb) {
    const ext = path.extname(file.originalname || "").toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      return cb(
        httpError(400, "Upload a PDF, TXT, or MD curriculum document (max 10 MB)."),
      );
    }
    cb(null, true);
  },
});

router.post(
  "/extract",
  (req, res, next) => {
    upload.single("file")(req, res, (err) => {
      if (err) {
        return next(
          err.statusCode
            ? err
            : httpError(400, err.message || "Invalid curriculum file upload."),
        );
      }
      next();
    });
  },
  async (req, res, next) => {
    try {
      if (!req.file) {
        throw httpError(400, "Attach a PDF, TXT, or MD curriculum file.");
      }
      if (!isAiBackendConfigured()) {
        throw httpError(503, "AI service is not configured.");
      }
      const aiResult = await aiMultipartRequest("/api/v1/curriculum/extract", {
        buffer: req.file.buffer,
        filename: req.file.originalname || "curriculum.pdf",
        mimeType: req.file.mimetype || "application/pdf",
        fieldName: "file",
        authHeader: req.headers.authorization,
      });
      res.status(200).json({
        success: true,
        ...aiResult,
        data: aiResult,
      });
    } catch (error) {
      next(error);
    }
  },
);

export default router;
