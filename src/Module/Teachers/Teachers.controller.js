import teachersService from './Teachers.service.js';

class TeachersController {
  async create(req, res, next) {
    try {
      const result = await teachersService.createTeacher(req.body);
      res.status(201).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  async login(req, res, next) {
    try {
      const result = await teachersService.login(req.body);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  async getProfile(req, res, next) {
    try {
      res.status(200).json({ success: true, data: req.authUser });
    } catch (error) {
      next(error);
    }
  }

  async getDashboardSummary(req, res, next) {
    try {
      const data = await teachersService.getDashboardSummary(req.authUser);
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async getAll(req, res, next) {
    try {
      const teachers = await teachersService.getAllTeachers(req.query);
      res.status(200).json({ success: true, data: teachers });
    } catch (error) {
      next(error);
    }
  }

  async getById(req, res, next) {
    try {
      const teacher = await teachersService.getTeacherById(req.params.id);
      res.status(200).json({ success: true, data: teacher });
    } catch (error) {
      next(error);
    }
  }

  async update(req, res, next) {
    try {
      const teacherId = req.authUser?.role === 'admin' && req.params.id ? req.params.id : req.authUser?._id;
      const teacher = await teachersService.updateTeacher(teacherId, req.body);
      res.status(200).json({ success: true, data: teacher });
    } catch (error) {
      next(error);
    }
  }

  async delete(req, res, next) {
    try {
      const teacherId = req.authUser?.role === 'admin' && req.params.id ? req.params.id : req.authUser?._id;
      await teachersService.deleteTeacher(teacherId);
      res.status(200).json({ success: true, message: 'Teacher deleted successfully' });
    } catch (error) {
      next(error);
    }
  }
}

export default new TeachersController();
