import { database_connect, db } from './db.connection.js';
import { seedCourses } from './seedCourses.js';
import { hashPassword } from '../Utils/argon2.util.js';

import Admin from './Models/Admin.model.js';
import Teacher from './Models/Teacher.model.js';
import Parent from './Models/Parent.model.js';
import Student from './Models/Student.model.js';
import Course from './Models/Course.model.js';
import Module from './Models/Module.model.js';
import Lesson from './Models/Lesson.model.js';
import TeacherGroup from './Models/TeacherGroup.model.js';
import Achievement from './Models/Achievement.model.js';
import AssessmentSubmission from './Models/AssessmentSubmission.model.js';
import QuizAttempt from './Models/QuizAttempt.model.js';
import Post from './Models/Post.model.js';
import ParentMessage from './Models/ParentMessage.model.js';
import StudentMessage from './Models/StudentMessage.model.js';
import StudentLessonSession from './Models/StudentLessonSession.model.js';
import LessonGeneration from './Models/LessonGeneration.model.js';

async function seedAllSystem() {
  console.log('=== 1. Connecting to MongoDB Atlas & seeding platform courses ===');
  await seedCourses();

  console.log('=== 2. Seeding test users across all dashboards ===');
  const adminPasswordHash = await hashPassword('Admin@12345');
  const teacherPasswordHash = await hashPassword('Teacher@12345');
  const parentPasswordHash = await hashPassword('Parent@12345');
  const studentPasswordHash = await hashPassword('Student@12345');

  // --- ADMIN ---
  const admin = await Admin.findOneAndUpdate(
    { email: 'admin@alma.edu' },
    {
      $set: {
        first_name: 'Mohamed',
        last_name: 'Farid',
        email: 'admin@alma.edu',
        password_hash: adminPasswordHash,
        admin_code: 'ADM-0001',
        permissions: ['manage_users', 'verify_teachers', 'manage_courses', 'view_analytics', 'manage_system'],
        role: 'admin',
        is_active: true,
        last_login_at: new Date(),
      },
    },
    { upsert: true, new: true }
  );

  // --- TEACHERS ---
  const teacherSara = await Teacher.findOneAndUpdate(
    { email: 'teacher.sara@alma.edu' },
    {
      $set: {
        first_name: 'Sara',
        last_name: 'Hassan',
        email: 'teacher.sara@alma.edu',
        password_hash: teacherPasswordHash,
        teacher_code: 'TCH-1001',
        specialization: 'Computer Science & Python',
        school_name: 'ALMA STEM Academy',
        phone_number: '+201001112233',
        role: 'teacher',
        is_active: true,
        is_verified: true,
        teacher_verified_at: new Date(),
        teacher_verified_by: admin._id,
      },
    },
    { upsert: true, new: true }
  );

  const teacherOmar = await Teacher.findOneAndUpdate(
    { email: 'teacher.omar@alma.edu' },
    {
      $set: {
        first_name: 'Omar',
        last_name: 'Nabil',
        email: 'teacher.omar@alma.edu',
        password_hash: teacherPasswordHash,
        teacher_code: 'TCH-1002',
        specialization: 'Algorithms & Web Development',
        school_name: 'ALMA STEM Academy',
        phone_number: '+201004445566',
        role: 'teacher',
        is_active: true,
        is_verified: true,
        teacher_verified_at: new Date(),
        teacher_verified_by: admin._id,
      },
    },
    { upsert: true, new: true }
  );

  // --- PARENTS ---
  const parentKhaled = await Parent.findOneAndUpdate(
    { email: 'parent.khaled@alma.edu' },
    {
      $set: {
        first_name: 'Khaled',
        last_name: 'Mansour',
        email: 'parent.khaled@alma.edu',
        password_hash: parentPasswordHash,
        parent_code: 'PAR-2001',
        phone_number: '+201112223344',
        national_id: '28504120101234',
        relation: 'father',
        role: 'parent',
        is_active: true,
        privacy_settings: {
          show_alma_questions: true,
          show_session_times: true,
          weekly_report_email: true,
        },
        alert_rules: {
          streak_broken: true,
          new_struggling_concept: true,
          session_abandoned: false,
          new_achievement: true,
          delivery_channel: 'email',
        },
      },
    },
    { upsert: true, new: true }
  );

  const parentMona = await Parent.findOneAndUpdate(
    { email: 'parent.mona@alma.edu' },
    {
      $set: {
        first_name: 'Mona',
        last_name: 'Adel',
        email: 'parent.mona@alma.edu',
        password_hash: parentPasswordHash,
        parent_code: 'PAR-2002',
        phone_number: '+201223334455',
        national_id: '28709180105678',
        relation: 'mother',
        role: 'parent',
        is_active: true,
        privacy_settings: {
          show_alma_questions: false,
          show_session_times: true,
          weekly_report_email: true,
        },
        alert_rules: {
          streak_broken: true,
          new_struggling_concept: true,
          session_abandoned: true,
          new_achievement: true,
          delivery_channel: 'sms',
        },
      },
    },
    { upsert: true, new: true }
  );

  // --- TEACHER-CREATED COURSE ---
  const aiCourse = await Course.findOneAndUpdate(
    { title: 'AI & Machine Learning Foundations' },
    {
      $set: {
        title: 'AI & Machine Learning Foundations',
        description: 'Explore how intelligent systems learn from data, build simple classifiers, and practice responsible AI.',
        subject: 'Artificial Intelligence',
        grade_level: 'Grade 10',
        curriculum: 'ALMA STEM Track',
        language: 'en',
        status: 'published',
        created_by: teacherSara._id,
      },
    },
    { upsert: true, new: true }
  );

  const aiModule = await Module.findOneAndUpdate(
    { course_id: aiCourse._id, title: 'How Machines Learn' },
    {
      $set: {
        course_id: aiCourse._id,
        title: 'How Machines Learn',
        description: 'Supervised learning, training datasets, and evaluating model accuracy.',
        order: 1,
        learning_objectives: ['Differentiate rule-based code and ML', 'Understand training vs test data', 'Measure prediction accuracy'],
        status: 'published',
      },
    },
    { upsert: true, new: true }
  );

  const aiLesson = await Lesson.findOneAndUpdate(
    { course_id: aiCourse._id, module_id: aiModule._id, topic: 'Introduction to Supervised Learning' },
    {
      $set: {
        course_id: aiCourse._id,
        module_id: aiModule._id,
        topic: 'Introduction to Supervised Learning',
        programming_language: 'Python',
        grade_level: 'Grade 10',
        target_duration_minutes: 18,
        current_version_no: 1,
        approved_version_no: 1,
        versions: [
          {
            version_no: 1,
            state: 'APPROVED',
            title: 'Introduction to Supervised Learning',
            introduction: [
              { type: 'paragraph', text: 'Supervised learning teaches a computer by showing it labeled examples.' },
            ],
            sections: [
              {
                order: 1,
                title: 'Features and Labels',
                purpose: 'Explain inputs (features) and expected outputs (labels)',
                covers_objectives: aiModule.learning_objectives,
                blocks: [
                  { type: 'paragraph', text: 'A dataset pairs each input feature vector with a target label.' },
                  { type: 'code', language: 'python', code: 'dataset = [({"hours": 2}, "Pass"), ({"hours": 0}, "Fail")]\nprint(dataset)' },
                ],
              },
            ],
            conclusion: [
              { type: 'paragraph', text: 'You now know how labeled examples drive supervised machine learning.' },
            ],
            segments: [],
          },
        ],
      },
    },
    { upsert: true, new: true }
  );

  // Fetch all courses and lessons for enrollments
  const allCourses = await Course.find({}).lean();
  const pythonCourse = allCourses.find((c) => c.title === 'Intro to Python') || allCourses[0];
  const dataCourse = allCourses.find((c) => c.title === 'Data Basics') || allCourses[1] || allCourses[0];
  const webCourse = allCourses.find((c) => c.title === 'Web Foundations') || allCourses[2] || allCourses[0];
  const algoCourse = allCourses.find((c) => c.title === 'Algorithms Lab') || allCourses[3] || allCourses[0];

  const pythonLessons = await Lesson.find({ course_id: pythonCourse._id }).limit(4).lean();
  const completedLessonIds = pythonLessons.slice(0, 2).map((l) => l._id);

  // --- STUDENTS ---
  const studentYoussef = await Student.findOneAndUpdate(
    { email: 'student.youssef@alma.edu' },
    {
      $set: {
        first_name: 'Youssef',
        last_name: 'Khaled',
        email: 'student.youssef@alma.edu',
        password_hash: studentPasswordHash,
        student_code: 'STU-3001',
        grade_level: 'Grade 8',
        school_name: 'ALMA STEM Academy',
        role: 'student',
        is_active: true,
        national_id: '31105140109876',
        address: 'Cairo, Egypt',
        parent_phone: parentKhaled.phone_number,
        parent_id: parentKhaled._id,
        guardian_verified_at: new Date(),
        guardian_verified_by: admin._id,
        parent_name: `${parentKhaled.first_name} ${parentKhaled.last_name}`,
        parent_email: parentKhaled.email,
        parent_national_id: parentKhaled.national_id,
        parent_relation: parentKhaled.relation,
        learning_for: 'me',
        age_group: '13-15',
        coding_experience: 'beginner',
        learning_styles: ['visual', 'hands-on'],
        gender: 'male',
        quiz_answers: [{ q: 'goal', a: 'Build games and AI apps' }],
        current_streak: 5,
        longest_streak: 12,
        lessons_completed: completedLessonIds.length,
        struggling_concepts: [
          {
            concept_id: 'zero_indexing',
            concept_label: 'Zero-Based Indexing',
            times_tested: 4,
            times_wrong: 2,
            last_diagnosed_misconception: 'Assumes first list element is at index 1 instead of 0',
          },
        ],
        enrolled_courses: [pythonCourse._id, dataCourse._id, aiCourse._id],
        completed_courses: [],
        completed_lessons: completedLessonIds,
        teacher_id: teacherSara._id,
        class_name: 'Grade 8 - Python Innovators',
        achievements: [
          {
            achievement_id: 'first_python_milestone',
            course_id: pythonCourse._id,
            course_title: pythonCourse.title,
            title: 'Python Starter',
            description: 'Completed your first Python variables and loops lessons.',
            badge_icon: 'trophy',
            badge_color: 'bg-[#ffa11f]',
            category: 'Milestone',
            awarded_at: new Date(),
          },
        ],
      },
    },
    { upsert: true, new: true }
  );

  const studentLayla = await Student.findOneAndUpdate(
    { email: 'student.layla@alma.edu' },
    {
      $set: {
        first_name: 'Layla',
        last_name: 'Mona',
        email: 'student.layla@alma.edu',
        password_hash: studentPasswordHash,
        student_code: 'STU-3002',
        grade_level: 'Grade 9',
        school_name: 'ALMA STEM Academy',
        role: 'student',
        is_active: true,
        national_id: '31008220104321',
        address: 'Giza, Egypt',
        parent_phone: parentMona.phone_number,
        parent_id: parentMona._id,
        guardian_verified_at: new Date(),
        guardian_verified_by: admin._id,
        parent_name: `${parentMona.first_name} ${parentMona.last_name}`,
        parent_email: parentMona.email,
        parent_national_id: parentMona.national_id,
        parent_relation: parentMona.relation,
        learning_for: 'me',
        age_group: '14-16',
        coding_experience: 'intermediate',
        learning_styles: ['interactive', 'reading'],
        gender: 'female',
        quiz_answers: [{ q: 'goal', a: 'Master algorithms and web design' }],
        current_streak: 8,
        longest_streak: 14,
        lessons_completed: 6,
        struggling_concepts: [
          {
            concept_id: 'binary_search_bounds',
            concept_label: 'Binary Search Midpoint Bounds',
            times_tested: 3,
            times_wrong: 1,
            last_diagnosed_misconception: 'Off-by-one when updating high = mid - 1',
          },
        ],
        enrolled_courses: [pythonCourse._id, dataCourse._id, webCourse._id, algoCourse._id],
        completed_courses: [pythonCourse._id],
        completed_lessons: completedLessonIds,
        teacher_id: teacherOmar._id,
        class_name: 'Grade 9 - Algorithms & Web',
        achievements: [
          {
            achievement_id: 'python_course_complete',
            course_id: pythonCourse._id,
            course_title: pythonCourse.title,
            title: 'Python Graduate',
            description: 'Successfully completed the Intro to Python course.',
            badge_icon: 'award',
            badge_color: 'bg-[#10b981]',
            category: 'Course Completion',
            awarded_at: new Date(),
          },
        ],
      },
    },
    { upsert: true, new: true }
  );

  const studentAdam = await Student.findOneAndUpdate(
    { email: 'student.adam@alma.edu' },
    {
      $set: {
        first_name: 'Adam',
        last_name: 'Tarek',
        email: 'student.adam@alma.edu',
        password_hash: studentPasswordHash,
        student_code: 'STU-3003',
        grade_level: 'Grade 10',
        school_name: 'ALMA STEM Academy',
        role: 'student',
        is_active: true,
        address: 'Alexandria, Egypt',
        parent_phone: parentKhaled.phone_number,
        parent_id: parentKhaled._id,
        guardian_verified_at: new Date(),
        guardian_verified_by: admin._id,
        parent_name: `${parentKhaled.first_name} ${parentKhaled.last_name}`,
        parent_email: parentKhaled.email,
        parent_relation: parentKhaled.relation,
        learning_for: 'me',
        age_group: '15-17',
        coding_experience: 'intermediate',
        learning_styles: ['project-based', 'visual'],
        gender: 'male',
        current_streak: 3,
        longest_streak: 7,
        lessons_completed: 3,
        enrolled_courses: [algoCourse._id, aiCourse._id, webCourse._id],
        completed_courses: [],
        completed_lessons: [aiLesson._id],
        teacher_id: teacherSara._id,
        class_name: 'Grade 10 - AI Builders',
      },
    },
    { upsert: true, new: true }
  );

  // Link parents <-> children & student social connections
  await Parent.updateOne({ _id: parentKhaled._id }, { $set: { children: [studentYoussef._id, studentAdam._id] } });
  await Parent.updateOne({ _id: parentMona._id }, { $set: { children: [studentLayla._id] } });

  await Student.updateOne(
    { _id: studentYoussef._id },
    { $set: { friends: [studentLayla._id], following: [studentLayla._id, studentAdam._id], followers: [studentLayla._id] } }
  );
  await Student.updateOne(
    { _id: studentLayla._id },
    { $set: { friends: [studentYoussef._id], following: [studentYoussef._id], followers: [studentYoussef._id, studentAdam._id] } }
  );
  await Student.updateOne(
    { _id: studentAdam._id },
    { $set: { following: [studentLayla._id], followers: [studentYoussef._id] } }
  );

  console.log('=== 3. Seeding Teacher Groups ===');
  const pythonGroup = await TeacherGroup.findOneAndUpdate(
    { class_code: 'PY-G8-2026' },
    {
      $set: {
        name: 'Grade 8 - Python Innovators',
        description: 'Interactive Python coding cohort led by Ms. Sara Hassan.',
        subject: 'Computer Science',
        grade_level: 'Grade 8',
        class_code: 'PY-G8-2026',
        teacher_id: teacherSara._id,
        teacher_name: `${teacherSara.first_name} ${teacherSara.last_name}`,
        students: [studentYoussef._id, studentAdam._id],
        lessons: [
          {
            title: 'Variables & Input Lab',
            topic: 'What is a Variable?',
            duration_minutes: 15,
            programming_language: 'Python',
            lesson_id: pythonLessons[0]?._id?.toString() || null,
          },
          {
            title: 'Supervised Learning Intro',
            topic: 'Introduction to Supervised Learning',
            duration_minutes: 18,
            programming_language: 'Python',
            lesson_id: aiLesson._id.toString(),
          },
        ],
        tasks: [
          {
            title: 'Build a Temperature Converter',
            description: 'Write a Python script using input() and arithmetic operators to convert Celsius to Fahrenheit.',
            due_date: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
            status: 'assigned',
          },
        ],
        messages: [
          {
            sender_id: teacherSara._id,
            sender_name: 'Sara Hassan',
            sender_role: 'teacher',
            message: 'Welcome everyone! Complete the Variables lesson before Thursday.',
          },
          {
            sender_id: studentYoussef._id,
            sender_name: 'Youssef Khaled',
            sender_role: 'student',
            message: 'Got it Ms. Sara! I already finished the first two lessons.',
          },
        ],
      },
    },
    { upsert: true, new: true }
  );

  const algoGroup = await TeacherGroup.findOneAndUpdate(
    { class_code: 'ALG-G9-2026' },
    {
      $set: {
        name: 'Grade 9 - Algorithms & Web',
        description: 'Problem solving, binary search, and web foundations cohort.',
        subject: 'Computer Science',
        grade_level: 'Grade 9',
        class_code: 'ALG-G9-2026',
        teacher_id: teacherOmar._id,
        teacher_name: `${teacherOmar.first_name} ${teacherOmar.last_name}`,
        students: [studentLayla._id],
        lessons: [
          {
            title: 'Binary Search Deep Dive',
            topic: 'Binary Search on Sorted Data',
            duration_minutes: 18,
            programming_language: 'Python',
          },
        ],
        tasks: [
          {
            title: 'Compare Linear vs Binary Search',
            description: 'Submit your complexity comparison table and Python implementation.',
            due_date: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
            status: 'assigned',
          },
        ],
        messages: [
          {
            sender_id: teacherOmar._id,
            sender_name: 'Omar Nabil',
            sender_role: 'teacher',
            message: 'Great progress on the Data Basics quiz, Layla!',
          },
        ],
      },
    },
    { upsert: true, new: true }
  );

  await Student.updateOne({ _id: studentYoussef._id }, { $set: { enrolled_groups: [pythonGroup._id] } });
  await Student.updateOne({ _id: studentAdam._id }, { $set: { enrolled_groups: [pythonGroup._id] } });
  await Student.updateOne({ _id: studentLayla._id }, { $set: { enrolled_groups: [algoGroup._id] } });

  console.log('=== 4. Seeding Achievements ===');
  await Achievement.findOneAndUpdate(
    { student_id: studentYoussef._id, title: 'Python Starter' },
    {
      $set: {
        student_id: studentYoussef._id,
        course_id: pythonCourse._id,
        title: 'Python Starter',
        description: 'Completed initial Python programming milestones.',
        badge_icon: 'trophy',
        badge_color: 'bg-[#ffa11f]',
        category: 'Milestone',
        awarded_at: new Date(),
      },
    },
    { upsert: true, new: true }
  );

  await Achievement.findOneAndUpdate(
    { student_id: studentLayla._id, title: 'Python Graduate' },
    {
      $set: {
        student_id: studentLayla._id,
        course_id: pythonCourse._id,
        title: 'Python Graduate',
        description: 'Finished all modules in Intro to Python with top marks.',
        badge_icon: 'award',
        badge_color: 'bg-[#10b981]',
        category: 'Course Completion',
        awarded_at: new Date(),
      },
    },
    { upsert: true, new: true }
  );

  console.log('=== 5. Seeding Posts across dashboards ===');
  const post1 = await Post.findOneAndUpdate(
    { title: 'Welcome to ALMA Academy 2026!' },
    {
      $set: {
        title: 'Welcome to ALMA Academy 2026!',
        content: 'New interactive Python, Algorithms, and AI Foundations courses are now live for all students!',
        author_id: admin._id,
        author_role: 'admin',
        author_model: 'Admin',
        author_name: `${admin.first_name} ${admin.last_name}`,
        tags: ['announcement', 'welcome', 'courses'],
        visibility: 'public',
        likes: [
          { user_id: teacherSara._id, role: 'teacher', name: 'Sara Hassan' },
          { user_id: studentYoussef._id, role: 'student', name: 'Youssef Khaled' },
        ],
        likes_count: 2,
        bookmarks: [{ user_id: studentYoussef._id, role: 'student' }],
        bookmarks_count: 1,
      },
    },
    { upsert: true, new: true }
  );

  await Post.findOneAndUpdate(
    { title: 'Tip: Mastering Python range()' },
    {
      $set: {
        title: 'Tip: Mastering Python range()',
        content: 'Remember: range(start, stop, step) always excludes the stop value! Try range(1, 6) to print 1 through 5.',
        author_id: teacherSara._id,
        author_role: 'teacher',
        author_model: 'Teacher',
        author_name: 'Sara Hassan',
        tags: ['python', 'loops', 'tips'],
        visibility: 'public',
        likes: [{ user_id: studentLayla._id, role: 'student', name: 'Layla Mona' }],
        likes_count: 1,
      },
    },
    { upsert: true, new: true }
  );

  await Post.findOneAndUpdate(
    { title: 'Just earned my Python Graduate badge!' },
    {
      $set: {
        title: 'Just earned my Python Graduate badge!',
        content: 'Finished Intro to Python today and started Algorithms Lab. Binary search is super cool!',
        author_id: studentLayla._id,
        author_role: 'student',
        author_model: 'Student',
        author_name: 'Layla Mona',
        tags: ['milestone', 'python', 'algorithms'],
        visibility: 'public',
        likes: [
          { user_id: studentYoussef._id, role: 'student', name: 'Youssef Khaled' },
          { user_id: parentMona._id, role: 'parent', name: 'Mona Adel' },
        ],
        likes_count: 2,
      },
    },
    { upsert: true, new: true }
  );

  await Student.updateOne({ _id: studentYoussef._id }, { $set: { bookmarks: [post1._id] } });

  console.log('=== 6. Seeding Parent & Student Messages ===');
  await ParentMessage.findOneAndUpdate(
    { from_parent_id: parentKhaled._id, subject: 'Question about Youssef Python progress' },
    {
      $set: {
        from_parent_id: parentKhaled._id,
        from_parent_name: 'Khaled Mansour',
        from_parent_email: parentKhaled.email,
        type: 'teacher',
        to_teacher_id: teacherSara._id,
        to_teacher_name: 'Sara Hassan',
        inquiry_type: 'Academic progress',
        related_child_id: studentYoussef._id,
        related_child_name: 'Youssef Khaled',
        subject: 'Question about Youssef Python progress',
        message: 'Hello Ms. Sara, how is Youssef doing with zero-based indexing this week?',
        status: 'Replied',
        reply: 'Hi Mr. Khaled! Youssef is doing great and improving quickly with practice exercises.',
        read: true,
      },
    },
    { upsert: true, new: true }
  );

  await ParentMessage.findOneAndUpdate(
    { from_parent_id: parentMona._id, subject: 'Weekly summary email preference' },
    {
      $set: {
        from_parent_id: parentMona._id,
        from_parent_name: 'Mona Adel',
        from_parent_email: parentMona.email,
        type: 'support',
        inquiry_type: 'Account settings',
        related_child_id: studentLayla._id,
        related_child_name: 'Layla Mona',
        subject: 'Weekly summary email preference',
        message: 'Could we receive weekly progress reports on Fridays?',
        status: 'Received',
        read: false,
      },
    },
    { upsert: true, new: true }
  );

  await StudentMessage.findOneAndUpdate(
    { sender_id: studentYoussef._id, receiver_id: studentLayla._id, message: 'Hey Layla! Can you share tips for the Python Loops quiz?' },
    {
      $set: {
        sender_id: studentYoussef._id,
        receiver_id: studentLayla._id,
        message: 'Hey Layla! Can you share tips for the Python Loops quiz?',
        read: true,
        read_at: new Date(),
      },
    },
    { upsert: true, new: true }
  );

  await StudentMessage.findOneAndUpdate(
    { sender_id: studentLayla._id, receiver_id: studentYoussef._id, message: 'Sure! Focus on range(start, stop, step) and remember stop is exclusive.' },
    {
      $set: {
        sender_id: studentLayla._id,
        receiver_id: studentYoussef._id,
        message: 'Sure! Focus on range(start, stop, step) and remember stop is exclusive.',
        read: false,
      },
    },
    { upsert: true, new: true }
  );

  console.log('=== 7. Seeding Student Lesson Sessions & AI Lesson Generations ===');
  await StudentLessonSession.findOneAndUpdate(
    { session_id: 'sess-youssef-python-001' },
    {
      $set: {
        session_id: 'sess-youssef-python-001',
        student_id: studentYoussef._id,
        lesson_id: (pythonLessons[0]?._id || aiLesson._id).toString(),
        current_section_order: 2,
        personalized_greeting: 'Welcome back Youssef! You are on a 5-day streak. Ready to review variables?',
        checkpoint_logs: [
          {
            section_order: 1,
            selected_answer: 'x = 10',
            is_correct: true,
            detected_misconception: null,
            routed_to_remediation: false,
          },
        ],
        dialogue_logs: [
          {
            section_order: 1,
            question: 'Why does Python not need int before a variable name?',
            spoken_answer: 'Python is dynamically typed, so it figures out the type automatically from the value you assign!',
          },
        ],
        status: 'active',
      },
    },
    { upsert: true, new: true }
  );

  await LessonGeneration.findOneAndUpdate(
    { job_id: 'gen-job-ai-001' },
    {
      $set: {
        job_id: 'gen-job-ai-001',
        requested_by: teacherSara._id,
        course_id: aiCourse._id,
        module_id: aiModule._id,
        topic: 'Introduction to Supervised Learning',
        programming_language: 'Python',
        grade_level: 'Grade 10',
        model: 'gemini-2.5-flash',
        objectives: ['Understand features and labels', 'Build a simple training dataset'],
        target_duration_minutes: 18,
        desired_depth: 'comprehensive',
        status: 'completed',
        current_step: 'completed',
        progress_percent: 1.0,
        step_message: 'Lesson generated and validated successfully.',
        lesson_id: aiLesson._id.toString(),
        completed_at: new Date(),
      },
    },
    { upsert: true, new: true }
  );

  console.log('=== 8. Seeding Assessment Submissions & Quiz Attempts ===');
  const pythonAssessment = await db.collection('assessments').findOne({ course_id: pythonCourse._id });
  if (pythonAssessment) {
    await AssessmentSubmission.findOneAndUpdate(
      { student_id: studentYoussef._id, assessment_id: pythonAssessment._id },
      {
        $set: {
          student_id: studentYoussef._id,
          assessment_id: pythonAssessment._id,
          course_id: pythonCourse._id,
          earned_points: 85,
          total_points: pythonAssessment.total_points || 100,
          score_percent: 85,
          correct_count: 7,
          total_questions: pythonAssessment.questions?.length || 8,
          passing_score: pythonAssessment.passing_score || 60,
          passed: true,
          breakdown: (pythonAssessment.questions || []).slice(0, 2).map((q) => ({
            question_text: q.question_text,
            selected_answer: q.correct_answer,
            correct_answer: q.correct_answer,
            is_correct: true,
            points: q.points,
            explanation: q.explanation || '',
          })),
          submitted_at: new Date(),
        },
      },
      { upsert: true, new: true }
    );
  }

  const pythonQuiz = await db.collection('quizzes').findOne({ course_id: pythonCourse._id });
  if (pythonQuiz) {
    await QuizAttempt.findOneAndUpdate(
      { student_id: studentLayla._id, quiz_id: pythonQuiz._id },
      {
        $set: {
          student_id: studentLayla._id,
          quiz_id: pythonQuiz._id,
          course_id: pythonCourse._id,
          score: 5,
          total_questions: pythonQuiz.questions?.length || 5,
          score_percent: 100,
          answers: { 0: 0, 1: 0, 2: 1, 3: 0, 4: 0 },
          completed_at: new Date(),
        },
      },
      { upsert: true, new: true }
    );
  }

  console.log('=== Full-system Atlas seeding complete! ===');
}

seedAllSystem()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Full-system seeding failed:', err);
    process.exit(1);
  });
