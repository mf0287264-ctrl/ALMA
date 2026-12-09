import practiceService from "./Practice.service.js";

class PracticeController {
  async generate(req, res, next) {
    try {
      const set = await practiceService.generatePracticeSet(req.body, req.authUser, {
        authHeader: req.headers.authorization,
      });
      res.status(201).json({ success: true, ...set, data: set });
    } catch (error) {
      next(error);
    }
  }

  async list(req, res, next) {
    try {
      const sets = await practiceService.listPracticeSets(req.query, req.authUser, {
        authHeader: req.headers.authorization,
      });
      res.status(200).json({ success: true, data: sets });
    } catch (error) {
      next(error);
    }
  }

  async getById(req, res, next) {
    try {
      const set = await practiceService.getPracticeSet(req.params.practiceId, {
        authHeader: req.headers.authorization,
      });
      res.status(200).json({ success: true, ...set, data: set });
    } catch (error) {
      next(error);
    }
  }

  async update(req, res, next) {
    try {
      const set = await practiceService.updatePracticeSet(req.params.practiceId, req.body);
      res.status(200).json({ success: true, ...set, data: set });
    } catch (error) {
      next(error);
    }
  }

  async delete(req, res, next) {
    try {
      const result = await practiceService.deletePracticeSet(req.params.practiceId);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  async submit(req, res, next) {
    try {
      const result = await practiceService.submitSolution(req.params.practiceId, req.body, req.authUser, {
        authHeader: req.headers.authorization,
      });
      res.status(200).json({ success: true, ...result, data: result });
    } catch (error) {
      next(error);
    }
  }
}

export default new PracticeController();
