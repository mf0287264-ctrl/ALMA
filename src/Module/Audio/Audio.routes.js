import express from "express";
import { aiAudioStreamRequest, isAiBackendConfigured } from "../../Utils/aiClient.js";
import { httpError } from "../../Security/input.js";

const router = express.Router();
const SAFE_AUDIO_FILE = /^[a-zA-Z0-9._-]+\.(mp3|wav|ogg|m4a)$/i;

router.get("/:filename", async (req, res, next) => {
  try {
    const { filename } = req.params;
    if (!filename || !SAFE_AUDIO_FILE.test(filename) || filename.includes("..")) {
      throw httpError(404, "Audio file not found.");
    }
    if (!isAiBackendConfigured()) {
      throw httpError(503, "AI audio service is not configured.");
    }
    const result = await aiAudioStreamRequest(filename, {
      rangeHeader: req.headers.range,
    });
    res.status(result.status);
    res.setHeader("Content-Type", result.contentType);
    res.setHeader("Accept-Ranges", result.acceptRanges || "bytes");
    res.setHeader("Cache-Control", "public, max-age=86400");
    if (result.contentLength) res.setHeader("Content-Length", result.contentLength);
    if (result.contentRange) res.setHeader("Content-Range", result.contentRange);
    res.send(result.buffer);
  } catch (error) {
    next(error);
  }
});

export default router;
