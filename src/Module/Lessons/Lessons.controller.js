import lessonsService from './Lessons.service.js';

class LessonsController {
  async getMyLessons(req, res, next) {
    try {
      const data = await lessonsService.getMyLessons(req.authUser);
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async generate(req, res, next) {
    try {
      const job = await lessonsService.generateLessonNested(req.body, req.authUser, {
        authHeader: req.headers.authorization,
      });
      res.status(202).json({
        success: true,
        job_id: job.job_id,
        lesson_id: job.lesson_id || null,
        data: job,
      });
    } catch (error) {
      next(error);
    }
  }

  async syncAll(req, res, next) {
    try {
      const lessons = await lessonsService.syncAllLessons(req.authUser, {
        authHeader: req.headers.authorization,
      });
      res.status(200).json({ success: true, count: lessons.length, data: lessons });
    } catch (error) {
      next(error);
    }
  }

  async editVersion(req, res, next) {
    try {
      const lesson = await lessonsService.editLessonVersion(req.params.id, req.body, {
        authHeader: req.headers.authorization,
      });
      res.status(201).json({ success: true, data: lesson });
    } catch (error) {
      next(error);
    }
  }

  async approve(req, res, next) {
    try {
      const lesson = await lessonsService.approveLessonVersion(req.params.id, req.body, {
        authHeader: req.headers.authorization,
      });
      res.status(200).json({ success: true, data: lesson });
    } catch (error) {
      next(error);
    }
  }

  async reject(req, res, next) {
    try {
      const lesson = await lessonsService.rejectLessonVersion(req.params.id, req.body, {
        authHeader: req.headers.authorization,
      });
      res.status(200).json({ success: true, data: lesson });
    } catch (error) {
      next(error);
    }
  }

  async regenerate(req, res, next) {
    try {
      const job = await lessonsService.regenerateLessonVersion(req.params.id, req.body, req.authUser, {
        authHeader: req.headers.authorization,
      });
      res.status(202).json({
        success: true,
        job_id: job.job_id,
        lesson_id: job.lesson_id || null,
        data: job,
      });
    } catch (error) {
      next(error);
    }
  }

  async synthesizeAudio(req, res, next) {
    try {
      const result = await lessonsService.synthesizeLessonAudio(req.params.id, req.query, {
        authHeader: req.headers.authorization,
      });
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  async updateSettings(req, res, next) {
    try {
      const lesson = await lessonsService.updateLessonSettings(req.params.id, req.body);
      res.status(200).json({ success: true, data: lesson });
    } catch (error) {
      next(error);
    }
  }

  async create(req, res, next) {
    try {
      const lesson = await lessonsService.createLesson(req.body);
      res.status(201).json({ success: true, data: lesson });
    } catch (error) {
      next(error);
    }
  }

  async getAll(req, res, next) {
    try {
      // ?summary=true returns the outline without whiteboard scenes (fast list screens)
      const { summary, ...filter } = req.query;
      const lessons = await lessonsService.getAllLessons(filter, {
        summary: summary === 'true' || summary === '1'
      }, req.authUser);
      res.status(200).json({ success: true, data: lessons });
    } catch (error) {
      next(error);
    }
  }

  async getById(req, res, next) {
    try {
      const lesson = await lessonsService.getLessonById(req.params.id, req.authUser, {
        authHeader: req.headers.authorization,
      });
      res.status(200).json({ success: true, data: lesson });
    } catch (error) {
      next(error);
    }
  }

  async update(req, res, next) {
    try {
      const lesson = await lessonsService.updateLesson(req.params.id, req.body);
      res.status(200).json({ success: true, data: lesson });
    } catch (error) {
      next(error);
    }
  }

  async delete(req, res, next) {
    try {
      await lessonsService.deleteLesson(req.params.id);
      res.status(200).json({ success: true, message: 'Lesson deleted successfully' });
    } catch (error) {
      next(error);
    }
  }
}

export default new LessonsController();

