import { ObjectId } from 'mongodb';
import { db } from '../../DB/db.connection.js';

class ParentsRepository {
  get collection() {
    return db.collection('parents');
  }

  get messagesCollection() {
    return db.collection('parent_messages');
  }

  get cheersCollection() {
    return db.collection('parent_cheers');
  }

  _idForms(id) {
    if (!id) return [];
    const str = String(id);
    return ObjectId.isValid(str) ? [new ObjectId(str), str] : [str];
  }

  async findByEmail(email) {
    if (!email) return null;
    const doc = await this.collection.findOne({ email: email.toLowerCase().trim() });
    return doc ? { ...doc, role: 'parent' } : null;
  }

  async create(data) {
    const result = await this.collection.insertOne({
      ...data,
      created_at: new Date(),
      updated_at: new Date()
    });
    return await this.findById(result.insertedId);
  }

  async findAll(filter = {}) {
    const docs = await this.collection.find(filter, { projection: { password_hash: 0 } }).limit(200).toArray();
    return docs.map((d) => ({ ...d, role: 'parent' }));
  }

  async findById(id) {
    if (!id) return null;
    const queryId = typeof id === 'string' ? new ObjectId(id) : id;
    const doc = await this.collection.findOne({ _id: queryId }, { projection: { password_hash: 0 } });
    return doc ? { ...doc, role: 'parent' } : null;
  }

  async update(id, data) {
    if (!id) return null;
    const queryId = typeof id === 'string' ? new ObjectId(id) : id;
    await this.collection.updateOne(
      { _id: queryId },
      { $set: { ...data, updated_at: new Date() } }
    );
    return await this.findById(id);
  }

  async updateCredentials(id, data) {
    const clean = { ...data };
    delete clean.auth_version;
    const doc = await this.collection.findOneAndUpdate({ _id: new ObjectId(String(id)) }, { $set: { ...clean, updated_at: new Date() }, $inc: { auth_version: 1 } }, { returnDocument: 'after', projection: { password_hash: 0 } });
    return doc ? { ...doc, role: 'parent' } : null;
  }

  async updateDocumentById(id, data, options = {}) {
    return await this.update(id, data);
  }

  async delete(id) {
    if (!id) return null;
    const queryId = typeof id === 'string' ? new ObjectId(id) : id;
    return await this.collection.deleteOne({ _id: queryId });
  }

  async addChild(parentId, childId) {
    const pId = typeof parentId === 'string' ? new ObjectId(parentId) : parentId;
    const cId = typeof childId === 'string' ? new ObjectId(childId) : childId;
    await this.collection.updateOne(
      { _id: pId },
      { 
        $addToSet: { children: cId },
        $set: { updated_at: new Date() }
      }
    );
    return await this.findById(parentId);
  }

  async removeChild(parentId, childId) {
    const pId = typeof parentId === 'string' ? new ObjectId(parentId) : parentId;
    const cId = typeof childId === 'string' ? new ObjectId(childId) : childId;
    await this.collection.updateOne(
      { _id: pId },
      {
        $pull: { children: { $in: [cId, String(cId)] } },
        $set: { updated_at: new Date() }
      }
    );
    await db.collection('students').updateOne(
      { _id: cId, parent_id: { $in: [pId, String(pId)] } },
      {
        $set: {
          parent_id: null,
          parent_name: null,
          parent_phone: null,
          parent_email: null,
          parent_relation: null,
          guardian_verified_at: null,
          guardian_verified_by: null,
          updated_at: new Date()
        }
      }
    );
    return await this.findById(parentId);
  }

  async findChildrenDetails(childrenIds = [], parentId) {
    const clauses = [];
    if (Array.isArray(childrenIds) && childrenIds.length > 0) {
      const objectIds = childrenIds
        .filter((id) => id && ObjectId.isValid(String(id)))
        .map((id) => new ObjectId(String(id)));
      if (objectIds.length > 0) {
        clauses.push({ _id: { $in: objectIds } });
      }
    }
    if (parentId) {
      clauses.push({ parent_id: { $in: this._idForms(parentId) } });
    }
    if (clauses.length === 0) return [];
    return await db.collection('students').find(
      clauses.length === 1 ? clauses[0] : { $or: clauses },
      { projection: { password_hash: 0 } }
    ).toArray();
  }

  async getChildSessions(studentId) {
    const forms = this._idForms(studentId);
    return await db.collection('student_lesson_sessions')
      .find({ student_id: { $in: forms } })
      .sort({ updated_at: -1, created_at: -1 })
      .limit(100)
      .toArray();
  }

  async getChildAchievements(studentId) {
    const forms = this._idForms(studentId);
    return await db.collection('achievements')
      .find({ student_id: { $in: forms } })
      .sort({ awarded_at: -1, created_at: -1 })
      .limit(100)
      .toArray();
  }

  async getChildQuizAttempts(studentId) {
    const forms = this._idForms(studentId);
    return await db.collection('quiz_attempts')
      .find({ student_id: { $in: forms } })
      .sort({ completed_at: -1, created_at: -1 })
      .limit(50)
      .toArray();
  }

  async getChildAssessmentSubmissions(studentId) {
    const forms = this._idForms(studentId);
    return await db.collection('assessment_submissions')
      .find({ student_id: { $in: forms } })
      .sort({ submitted_at: -1, created_at: -1 })
      .limit(50)
      .toArray();
  }

  async getChildGroups(studentId) {
    const forms = this._idForms(studentId);
    return await db.collection('teachergroups')
      .find({ students: { $in: forms } })
      .limit(50)
      .toArray();
  }

  async getCoursesByIds(courseIds = []) {
    const objectIds = [...new Set(courseIds.map((id) => String(id)))]
      .filter((id) => ObjectId.isValid(id))
      .map((id) => new ObjectId(id));
    if (objectIds.length === 0) return [];
    return await db.collection('courses')
      .find({ _id: { $in: objectIds } })
      .toArray();
  }

  async getLessonsByCourseIds(courseIds = []) {
    const forms = [...new Set(courseIds.map((id) => String(id)))].flatMap((id) => this._idForms(id));
    if (forms.length === 0) return [];
    return await db.collection('lessons')
      .find(
        { course_id: { $in: forms } },
        { projection: { title: 1, topic: 1, course_id: 1, status: 1, current_version_no: 1, sections: 1, 'versions.version_no': 1, 'versions.state': 1, 'versions.sections.title': 1 } }
      )
      .toArray();
  }

  async getLessonsByIds(lessonIds = []) {
    const unique = [...new Set(lessonIds.map((id) => String(id)).filter(Boolean))];
    if (unique.length === 0) return [];
    const objIds = unique.filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id));
    return await db.collection('lessons')
      .find(
        {
          $or: [
            ...(objIds.length ? [{ _id: { $in: objIds } }] : []),
            { _id: { $in: unique } },
            { lesson_id: { $in: unique } }
          ]
        },
        { projection: { title: 1, topic: 1, course_id: 1, lesson_id: 1, sections: 1, current_version_no: 1, 'versions.version_no': 1, 'versions.sections.title': 1 } }
      )
      .toArray();
  }

  async getTeachersByIds(teacherIds = []) {
    const objectIds = [...new Set(teacherIds.map((id) => String(id)))]
      .filter((id) => ObjectId.isValid(id))
      .map((id) => new ObjectId(id));
    if (objectIds.length === 0) return [];
    return await db.collection('teachers')
      .find(
        { _id: { $in: objectIds } },
        { projection: { password_hash: 0 } }
      )
      .toArray();
  }

  async saveCheer(cheerData) {
    const doc = {
      ...cheerData,
      created_at: new Date()
    };
    const res = await this.cheersCollection.insertOne(doc);
    return { ...doc, _id: res.insertedId };
  }

  async getCheersByChild(parentId, childId) {
    return await this.cheersCollection
      .find({
        parent_id: { $in: this._idForms(parentId) },
        student_id: { $in: this._idForms(childId) }
      })
      .sort({ created_at: -1 })
      .limit(20)
      .toArray();
  }

  async saveMessage(messageData) {
    const doc = {
      ...messageData,
      created_at: new Date(),
      read: false
    };
    const res = await this.messagesCollection.insertOne(doc);
    return { ...doc, _id: res.insertedId };
  }

  async getMessagesByParent(parentId) {
    const forms = this._idForms(parentId);
    return await this.messagesCollection
      .find({ from_parent_id: { $in: forms } })
      .sort({ created_at: -1 })
      .toArray();
  }
}

export default new ParentsRepository();
