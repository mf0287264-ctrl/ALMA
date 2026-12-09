import { ObjectId } from 'mongodb';
import { db } from '../../DB/db.connection.js';

const toObjectId = (val) => {
  if (val == null || val === '') return null;
  if (val instanceof ObjectId) return val;
  if (typeof val === 'string' && ObjectId.isValid(val) && String(new ObjectId(val)) === val) {
    return new ObjectId(val);
  }
  return val;
};

const idForms = (val) => {
  if (val == null || val === '') return [];
  const str = String(val);
  return ObjectId.isValid(str) && String(new ObjectId(str)) === str
    ? [new ObjectId(str), str]
    : [val];
};

const normalizeRelationalIds = (data = {}) => {
  const normalized = { ...data };
  for (const field of ['course_id', 'module_id', 'lesson_id']) {
    if (field in normalized && normalized[field] !== undefined) {
      normalized[field] = toObjectId(normalized[field]);
    }
  }
  return normalized;
};

class AssessmentsRepository {
  get collection() {
    return db.collection('assessments');
  }

  async create(data) {
    const result = await this.collection.insertOne({
      ...normalizeRelationalIds(data),
      created_at: new Date(),
      updated_at: new Date()
    });
    return await this.findById(result.insertedId);
  }

  async findAll(filter = {}) {
    const query = { ...filter };
    for (const field of ['course_id', 'module_id', 'lesson_id']) {
      const value = query[field];
      if (!value) continue;
      if (typeof value === 'string' || value instanceof ObjectId) {
        query[field] = { $in: idForms(value) };
      } else if (typeof value === 'object' && Array.isArray(value.$in)) {
        const expanded = [];
        const seen = new Set();
        for (const item of value.$in) {
          for (const form of idForms(item)) {
            const key = `${form instanceof ObjectId ? 'oid' : typeof form}:${String(form)}`;
            if (!seen.has(key)) {
              seen.add(key);
              expanded.push(form);
            }
          }
        }
        query[field] = { ...value, $in: expanded };
      }
    }
    return await this.collection.find(query).limit(200).toArray();
  }

  async findById(id) {
    const queryId = typeof id === 'string' && ObjectId.isValid(id) ? new ObjectId(id) : id;
    return await this.collection.findOne({ _id: queryId });
  }

  async update(id, data) {
    const queryId = typeof id === 'string' && ObjectId.isValid(id) ? new ObjectId(id) : id;
    await this.collection.updateOne(
      { _id: queryId },
      { $set: { ...normalizeRelationalIds(data), updated_at: new Date() } }
    );
    return await this.findById(id);
  }

  async delete(id) {
    const queryId = typeof id === 'string' && ObjectId.isValid(id) ? new ObjectId(id) : id;
    return await this.collection.deleteOne({ _id: queryId });
  }

  get submissionsCollection() {
    return db.collection('assessment_submissions');
  }

  async saveSubmission(data) {
    const sId = typeof data.student_id === 'string' && ObjectId.isValid(data.student_id) ? new ObjectId(data.student_id) : data.student_id;
    const aId = typeof data.assessment_id === 'string' && ObjectId.isValid(data.assessment_id) ? new ObjectId(data.assessment_id) : data.assessment_id;
    const cId = data.course_id && typeof data.course_id === 'string' && ObjectId.isValid(data.course_id) ? new ObjectId(data.course_id) : data.course_id;

    const doc = {
      ...data,
      student_id: sId,
      assessment_id: aId,
      course_id: cId,
      submitted_at: new Date(),
      created_at: new Date(),
      updated_at: new Date(),
    };

    const res = await this.submissionsCollection.insertOne(doc);
    return { ...doc, _id: res.insertedId };
  }

  async findLatestSubmission(studentId, assessmentId) {
    const sId = typeof studentId === 'string' && ObjectId.isValid(studentId) ? new ObjectId(studentId) : studentId;
    const aId = typeof assessmentId === 'string' && ObjectId.isValid(assessmentId) ? new ObjectId(assessmentId) : assessmentId;

    return await this.submissionsCollection.findOne(
      { student_id: sId, assessment_id: aId },
      { sort: { submitted_at: -1 } }
    );
  }

  async findSubmissionsByStudent(studentId) {
    const sId = typeof studentId === 'string' && ObjectId.isValid(studentId) ? new ObjectId(studentId) : studentId;
    return await this.submissionsCollection.find({ student_id: sId }).toArray();
  }
}

export default new AssessmentsRepository();
