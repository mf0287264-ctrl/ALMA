import express from 'express';
import lessonsController from './Lessons.controller.js';
import achievementsController from '../Achievements/Achievements.controller.js';
import { authenticate, optionalAuthenticate } from '../../Middleware/auth.middleware.js';

const router = express.Router();

router.get('/my-lessons', optionalAuthenticate, lessonsController.getMyLessons);
router.get('/sync/all', lessonsController.syncAll);
router.post('/generate', lessonsController.generate);
router.post('/:id/complete', authenticate, achievementsController.completeLesson);
router.patch('/:id/settings', lessonsController.updateSettings);
router.put('/:id/edit', lessonsController.editVersion);
router.post('/:id/approve', lessonsController.approve);
router.post('/:id/reject', lessonsController.reject);
router.post('/:id/regenerate', lessonsController.regenerate);
router.post('/:id/synthesize-audio', lessonsController.synthesizeAudio);
router.post('/', lessonsController.create);
router.get('/', lessonsController.getAll);
router.get('/:id', lessonsController.getById);
router.put('/:id', lessonsController.update);
router.delete('/:id', lessonsController.delete);

export default router;

