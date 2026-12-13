import { ObjectId } from 'mongodb';
import { db } from '../../DB/db.connection.js';

const lessonIdFilter = (id) => {
  const str = String(id);
  const clauses = [{ _id: str }, { lesson_id: str }];
  if (ObjectId.isValid(str) && String(new ObjectId(str)) === str) {
    clauses.unshift({ _id: new ObjectId(str) });
  }
  return { $or: clauses };
};

class LessonsRepository {
  get collection() {
    return db.collection('lessons');
  }

  async create(data) {
    const courseId = data.course_id && typeof data.course_id === 'string' && ObjectId.isValid(data.course_id)
      ? new ObjectId(data.course_id)
      : data.course_id;

    const moduleId = data.module_id && typeof data.module_id === 'string' && ObjectId.isValid(data.module_id)
      ? new ObjectId(data.module_id)
      : data.module_id;

    const result = await this.collection.insertOne({
      ...data,
      course_id: courseId,
      module_id: moduleId,
      created_at: new Date(),
      updated_at: new Date()
    });
    return await this.findById(result.insertedId);
  }

  async upsertByLessonId(lessonId, data) {
    const existing = lessonId ? await this.findById(lessonId) : null;
    const courseId = data.course_id && typeof data.course_id === 'string' && ObjectId.isValid(data.course_id)
      ? new ObjectId(data.course_id)
      : data.course_id ?? existing?.course_id ?? null;
    const moduleId = data.module_id && typeof data.module_id === 'string' && ObjectId.isValid(data.module_id)
      ? new ObjectId(data.module_id)
      : data.module_id ?? existing?.module_id ?? null;

    if (existing) {
      const { _id, ...rest } = data;
      await this.collection.updateOne(
        { _id: existing._id },
        { $set: { ...rest, course_id: courseId, module_id: moduleId, updated_at: new Date() } }
      );
      return await this.findById(existing._id);
    }

    const created = await this.collection.insertOne({
      ...data,
      lesson_id: lessonId || data.lesson_id || null,
      course_id: courseId,
      module_id: moduleId,
      created_at: new Date(),
      updated_at: new Date()
    });
    return await this.findById(created.insertedId);
  }

  async findAll(filter = {}, { summary = false } = {}) {
    const query = { ...filter };
    // Keep course and module constraints together while accepting both stored ID types.
    for (const field of ['course_id', 'module_id']) {
      const value = query[field];
      if (typeof value === 'string' && ObjectId.isValid(value)) {
        query[field] = { $in: [new ObjectId(value), value] };
      }
    }
    // Whiteboard scenes are large. List screens only need the lesson outline,
    // so `summary` leaves the scenes and plans out of the response.
    const projection = summary
      ? { 'versions.sections.whiteboard.scenes': 0, 'versions.sections.whiteboard.plan': 0 }
      : {};
    return await this.collection.find(query, { projection }).limit(200).toArray();
  }

  async findById(id) {
    if (!id) return null;
    if (id instanceof ObjectId) {
      return await this.collection.findOne({ $or: [{ _id: id }, { lesson_id: id.toHexString() }] });
    }
    return await this.collection.findOne(lessonIdFilter(id));
  }

  async findByIds(ids = []) {
    if (!ids.length) return [];
    const queryIds = ids.flatMap(id => typeof id === 'string' && ObjectId.isValid(id) ? [new ObjectId(id), id] : [id]);
    const stringIds = ids.map(id => String(id));
    return await this.collection.find({
      $or: [{ _id: { $in: queryIds } }, { lesson_id: { $in: stringIds } }]
    }).toArray();
  }

  async findByCourseIds(courseIds = []) {
    if (!courseIds || courseIds.length === 0) return [];
    const validIds = courseIds.map(id => typeof id === 'string' && ObjectId.isValid(id) ? new ObjectId(id) : id);
    const stringIds = courseIds.map(id => id.toString());
    return await this.collection.find({
      $or: [
        { course_id: { $in: validIds } },
        { course_id: { $in: stringIds } }
      ]
    }).toArray();
  }

  async findTeacherLessons(teacherId = null) {
    if (teacherId) {
      const tId = typeof teacherId === 'string' && ObjectId.isValid(teacherId) ? new ObjectId(teacherId) : teacherId;
      const results = await this.collection.find({
        $or: [
          { created_by: tId },
          { created_by: teacherId.toString() }
        ]
      }).toArray();
      return results;
    }
    return [];
  }

  async update(id, data) {
    const existing = await this.findById(id);
    if (!existing) return null;
    const { _id, ...rest } = data;
    await this.collection.updateOne(
      { _id: existing._id },
      { $set: { ...rest, updated_at: new Date() } }
    );
    return await this.findById(existing._id);
  }

  async attachNarrationAudio(id, { versionIndex, versionNo, segmentIndex, sectionIndex, script, audioUrl, audioTiming }) {
    const version = `versions.${versionIndex}`;
    const objectId = ObjectId.isValid(String(id)) ? new ObjectId(String(id)) : id;
    for (const [index, kind, textKey] of [[segmentIndex, 'segments', 'narration_text'], [sectionIndex, 'sections', 'whiteboard.narration']]) {
      if (index < 0) continue;
      const target = `${version}.${kind}.${index}`;
      const audio = kind === 'sections' ? `${target}.whiteboard` : target;
      await this.collection.updateOne(
        { _id: objectId, [`${version}.version_no`]: versionNo, [`${target}.${textKey}`]: script },
        { $set: { [`${audio}.audio_url`]: audioUrl, [`${audio}.audio_timing`]: audioTiming || null, updated_at: new Date() } },
      );
    }
  }

  async delete(id) {
    const existing = await this.findById(id);
    if (!existing) return { deletedCount: 0 };
    return await this.collection.deleteOne({ _id: existing._id });
  }
}

export default new LessonsRepository();
