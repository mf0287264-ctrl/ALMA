import crypto from 'crypto';
import lessonGenerationsRepository from './LessonGenerations.repository.js';
import lessonsRepository from '../Lessons/Lessons.repository.js';
import { WHITEBOARD_GENERATION_DEFAULTS } from '../../Whiteboard/generationDefaults.js';
import { runLessonGeneration } from './generationWorker.js';
import { validateGenerationInput, scheduleGeneration } from '../../Security/generation.js';
import { aiJsonRequest, isAiBackendConfigured, resolveFastApiModel } from '../../Utils/aiClient.js';
import { normalizeAiLessonToDocument } from '../../Utils/aiNormalizer.js';

class LessonGenerationsService {
  async createGenerationRequest(data, { authHeader, fetchImpl } = {}) {
    validateGenerationInput(data);
    data = { ...data, whiteboard_generation: { ...structuredClone(WHITEBOARD_GENERATION_DEFAULTS), ...data?.whiteboard_generation } };
    data.programming_language = data.programming_language || 'Python';
    data.grade_level = data.grade_level || 'Grade 8';
    const provider =
      typeof data.provider === 'string' && data.provider.trim()
        ? data.provider.trim().toLowerCase()
        : 'gemini';
    if (data.model === null) {
      data.model = null;
    } else if (typeof data.model === 'string' && data.model.trim()) {
      data.model = data.model.trim();
    } else {
      data.model =
        provider === 'gemini'
          ? process.env.GEMINI_MODEL || 'gemini-2.5-flash-lite'
          : null;
    }
    // Credentials are server configuration, never job metadata.
    for (const field of ['api_key', 'gemini_api_key', 'geminiApiKey', 'hf_api_token']) delete data[field];

    if (isAiBackendConfigured()) {
      const payload = {
        topic: data.topic.trim(),
        subject: data.subject || data.subject_area || 'Computer Science',
        programming_language: data.programming_language,
        grade_level: data.grade_level,
        desired_depth: data.desired_depth || 'standard',
        target_duration_minutes: Number(data.target_duration_minutes ?? data.duration ?? 15),
        objectives: data.objectives || data.learning_objectives || [],
        learning_objectives: data.learning_objectives || data.objectives || [],
        prerequisites: data.prerequisites ?? '',
        curriculum_standard: data.curriculum_standard ?? null,
        scope_constraints: data.scope_constraints ?? null,
        special_instructions: data.special_instructions ?? null,
        reference_notes: data.reference_notes ?? null,
        course_id: data.course_id || null,
        module_id: data.module_id || null,
        requested_by: data.requested_by || null,
        provider,
        model: resolveFastApiModel(data.model, provider),
        test_mode: Boolean(data.test_mode),
        ...(data.max_slides != null ? { max_slides: Number(data.max_slides) } : {}),
        whiteboard_generation: data.whiteboard_generation,
      };

      const remote = await aiJsonRequest('/api/v1/lesson-generations', {
        method: 'POST',
        body: payload,
        authHeader,
        fetchImpl,
      });
      const remoteJob = remote?.data || remote;
      const jobRecord = {
        ...data,
        job_id: remoteJob?.job_id || data.job_id || `job_${crypto.randomBytes(5).toString('hex')}`,
        lesson_id: remoteJob?.lesson_id || null,
        status: remoteJob?.status || 'pending',
        current_step: remoteJob?.current_step || 'queued',
        progress_percent: remoteJob?.progress_percent ?? 0.0,
        step_message: remoteJob?.step_message || 'Generation queued on AI service...',
        error: remoteJob?.error || null,
        provider: payload.provider,
        model: payload.model,
        test_mode: payload.test_mode,
      };
      return await lessonGenerationsRepository.create(jobRecord);
    }

    data.job_id = data.job_id || `job_${crypto.randomBytes(5).toString('hex')}`;
    data.status = data.status || 'pending';
    data.current_step = data.current_step || 'queued';
    data.progress_percent = data.progress_percent ?? 0.0;
    data.step_message = data.step_message || 'Generation initialized...';
    if (!process.env.GEMINI_API_KEY && !process.env.LESSON_GENERATION_EXTERNAL_WORKER) {
      data.status = 'failed';
      data.current_step = 'failed';
      data.error = 'The lesson generation service is not connected. Ask your administrator to configure the model provider.';
      data.step_message = data.error;
    }
    const job = await lessonGenerationsRepository.create(data);
    if (process.env.GEMINI_API_KEY && job.status === 'pending') {
      try { scheduleGeneration(() => runLessonGeneration(job)); }
      catch { return await lessonGenerationsRepository.update(job._id, { status: 'failed', current_step: 'failed', error: 'The generation queue is full. Try again shortly.' }); }
    }
    return job;
  }

  async _syncCompletedLessonFromJob(job, remoteLessonId, { authHeader, fetchImpl } = {}) {
    if (!remoteLessonId) return job;
    try {
      const aiLesson = await aiJsonRequest(`/api/v1/lessons/${encodeURIComponent(remoteLessonId)}`, {
        method: 'GET',
        authHeader,
        fetchImpl,
      });
      const lookupId = job.target_lesson_id || remoteLessonId;
      const existing = await lessonsRepository.findById(lookupId);
      const normalized = normalizeAiLessonToDocument(aiLesson, existing, {
        course_id: job.course_id || null,
        module_id: job.module_id || null,
        created_by: job.requested_by || null,
        teacher_feedback: job.teacher_feedback || null,
        forceNextVersion: Boolean(job.target_lesson_id && existing),
      });
      const saved = await lessonsRepository.upsertByLessonId(
        normalized.lesson_id || remoteLessonId,
        normalized,
      );
      const savedId = saved?._id ? String(saved._id) : remoteLessonId;
      return await lessonGenerationsRepository.update(job.job_id, {
        lesson_id: savedId,
        ai_lesson_id: remoteLessonId,
      });
    } catch {
      return job;
    }
  }

  async getAllGenerations(filter, { authHeader, fetchImpl } = {}) {
    const localJobs = await lessonGenerationsRepository.findAll(filter);
    if (!isAiBackendConfigured()) return localJobs;
    try {
      const remote = await aiJsonRequest('/api/v1/lesson-generations', {
        method: 'GET',
        authHeader,
        fetchImpl,
      });
      const remoteList = Array.isArray(remote) ? remote : Array.isArray(remote?.data) ? remote.data : [];
      const byJobId = new Map(localJobs.map((j) => [j.job_id, j]));
      for (const r of remoteList) {
        if (!r?.job_id) continue;
        const local = byJobId.get(r.job_id);
        if (local) {
          let updated = await lessonGenerationsRepository.update(local.job_id, {
            status: r.status || local.status,
            current_step: r.current_step || local.current_step,
            progress_percent: r.progress_percent ?? local.progress_percent,
            step_message: r.step_message || local.step_message,
            error: r.error ?? local.error,
            completed_at: r.completed_at || local.completed_at || null,
          });
          if (
            (updated?.status || r.status) === 'completed' &&
            r.lesson_id &&
            (!updated?.ai_synced_lesson_id || !updated?.lesson_id)
          ) {
            updated = await this._syncCompletedLessonFromJob(updated, r.lesson_id, { authHeader, fetchImpl });
            if (updated?.lesson_id) {
              updated = await lessonGenerationsRepository.update(local.job_id, {
                ai_synced_lesson_id: r.lesson_id,
              });
            }
          }
          byJobId.set(r.job_id, updated);
        } else if (!filter?.requested_by || String(r.requested_by || '') === String(filter.requested_by)) {
          byJobId.set(r.job_id, r);
        }
      }
      return [...byJobId.values()].sort(
        (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime(),
      );
    } catch {
      return localJobs;
    }
  }

  async getGenerationById(id, options = {}) {
    const generation = await lessonGenerationsRepository.findById(id);
    if (!generation) {
      if (isAiBackendConfigured()) {
        return await this.getGenerationByJobId(id, options);
      }
      const error = new Error('Lesson generation job not found');
      error.statusCode = 404;
      throw error;
    }
    return generation;
  }

  async getGenerationByJobId(jobId, { authHeader, fetchImpl } = {}) {
    let generation = await lessonGenerationsRepository.findByJobId(jobId);

    if (isAiBackendConfigured()) {
      try {
        const remote = await aiJsonRequest(`/api/v1/lesson-generations/job/${encodeURIComponent(jobId)}`, {
          method: 'GET',
          authHeader,
          fetchImpl,
        });
        const remoteJob = remote?.data || remote;
        if (remoteJob?.job_id) {
          const patch = {
            status: remoteJob.status || generation?.status || 'pending',
            current_step: remoteJob.current_step || generation?.current_step || 'queued',
            progress_percent: remoteJob.progress_percent ?? generation?.progress_percent ?? 0,
            step_message: remoteJob.step_message || generation?.step_message || 'Processing...',
            error: remoteJob.error ?? null,
            completed_at: remoteJob.completed_at || (remoteJob.status === 'completed' ? new Date() : null),
          };
          if (generation) {
            generation = await lessonGenerationsRepository.update(jobId, patch);
          } else {
            generation = await lessonGenerationsRepository.create({
              ...remoteJob,
              ...patch,
            });
          }

          if (remoteJob.status === 'completed' && remoteJob.lesson_id && (!generation.ai_synced_lesson_id || !generation.lesson_id)) {
            generation = await this._syncCompletedLessonFromJob(generation, remoteJob.lesson_id, { authHeader, fetchImpl });
            if (generation?.lesson_id) {
              generation = await lessonGenerationsRepository.update(jobId, {
                ai_synced_lesson_id: remoteJob.lesson_id,
              });
            }
          }
        }
      } catch (err) {
        if (!generation) throw err;
      }
    }

    if (!generation) {
      const error = new Error('Lesson generation job not found');
      error.statusCode = 404;
      throw error;
    }
    return generation;
  }

  async updateGeneration(id, data) {
    const generation = await lessonGenerationsRepository.update(id, data);
    if (!generation) {
      const error = new Error('Lesson generation job not found');
      error.statusCode = 404;
      throw error;
    }
    return generation;
  }

  async deleteGeneration(id) {
    const generation = await lessonGenerationsRepository.delete(id);
    if (!generation) {
      const error = new Error('Lesson generation job not found');
      error.statusCode = 404;
      throw error;
    }
    return generation;
  }
}

export default new LessonGenerationsService();
