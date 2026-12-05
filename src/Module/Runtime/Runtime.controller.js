import runtimeService from "./Runtime.service.js";

class RuntimeController {
  async getStudent(req, res, next) {
    try {
      const profile = await runtimeService.getStudentProfile(req.params.studentId, req.authUser, {
        authHeader: req.headers.authorization,
      });
      res.status(200).json({ success: true, ...profile, data: profile });
    } catch (error) {
      next(error);
    }
  }

  async startLesson(req, res, next) {
    try {
      const session = await runtimeService.startLessonSession(req.params.lessonId, req.body, req.authUser, {
        authHeader: req.headers.authorization,
      });
      res.status(200).json({ success: true, ...session, data: session });
    } catch (error) {
      next(error);
    }
  }

  async getSession(req, res, next) {
    try {
      const session = await runtimeService.getRuntimeSession(req.params.sessionId, req.authUser, {
        authHeader: req.headers.authorization,
      });
      res.status(200).json({ success: true, ...session, data: session });
    } catch (error) {
      next(error);
    }
  }

  async getSlideAudio(req, res, next) {
    try {
      const bundle = await runtimeService.getSlideAudioBundle(
        req.params.lessonId,
        req.params.segmentOrder,
        req.body,
        req.authUser,
        { authHeader: req.headers.authorization },
      );
      res.status(200).json({ success: true, ...bundle, data: bundle });
    } catch (error) {
      next(error);
    }
  }

  async answerCheckpoint(req, res, next) {
    try {
      const result = await runtimeService.answerCheckpoint(req.params.lessonId, req.body, req.authUser, {
        authHeader: req.headers.authorization,
      });
      res.status(200).json({ success: true, ...result, data: result });
    } catch (error) {
      next(error);
    }
  }

  async askAlma(req, res, next) {
    try {
      const result = await runtimeService.askAlma(req.params.lessonId, req.body, req.authUser, {
        authHeader: req.headers.authorization,
      });
      res.status(200).json({ success: true, ...result, data: result });
    } catch (error) {
      next(error);
    }
  }

  async startLiveInterrupt(req, res, next) {
    try {
      const result = await runtimeService.startLiveInterrupt(req.params.lessonId, req.body, req.authUser, {
        authHeader: req.headers.authorization,
      });
      res.status(200).json({ success: true, ...result, data: result });
    } catch (error) {
      next(error);
    }
  }

  async endLiveInterrupt(req, res, next) {
    try {
      const result = await runtimeService.endLiveInterrupt(req.params.lessonId, req.body, req.authUser, {
        authHeader: req.headers.authorization,
      });
      res.status(200).json({ success: true, ...result, data: result });
    } catch (error) {
      next(error);
    }
  }

  async completeLesson(req, res, next) {
    try {
      const result = await runtimeService.completeLessonSession(req.params.lessonId, req.body, req.authUser, {
        authHeader: req.headers.authorization,
      });
      res.status(200).json({ success: true, ...result, data: result });
    } catch (error) {
      next(error);
    }
  }
}

export default new RuntimeController();
