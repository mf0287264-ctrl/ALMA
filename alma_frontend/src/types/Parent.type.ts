export interface StrugglingConceptSummary {
  concept_id: string;
  concept_label: string;
  times_tested?: number;
  times_wrong?: number;
  last_diagnosed_misconception?: string | null;
}

export interface LinkedChildSummary {
  _id: string;
  student_id: string;
  first_name: string;
  last_name: string;
  email?: string | null;
  student_code?: string;
  grade_level?: string;
  school_name?: string | null;
  profile_image?: string | null;
  xp?: number;
  level?: number;
  current_streak?: number;
  longest_streak?: number;
  lessons_completed?: number;
  enrolled_courses_count?: number;
  completed_courses_count?: number;
  status?: string;
  on_track?: boolean;
  struggling_concepts?: StrugglingConceptSummary[];
}

export interface DialogueLogItem {
  section_order?: number;
  question: string;
  spoken_answer?: string;
  asked_at?: string;
}

export interface LessonSessionSummary {
  session_id: string;
  lesson_id?: string;
  lesson_title?: string;
  course_name?: string;
  status: "active" | "completed" | "abandoned";
  current_section_order?: number;
  total_sections?: number;
  completed_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  checkpoint_logs?: Array<{
    section_order?: number;
    selected_answer?: string;
    is_correct: boolean;
    detected_misconception?: string | null;
    answered_at?: string;
  }>;
  dialogue_logs?: DialogueLogItem[];
}

export interface ParentAchievement {
  _id?: string;
  achievement_id?: string | null;
  title: string;
  description?: string;
  badge_icon?: string;
  badge_color?: string;
  category: string;
  course_title?: string | null;
  awarded_at?: string | null;
}

export interface EnrolledCourseProgress {
  course_id: string;
  title: string;
  category?: string;
  level?: string;
  completed_lessons: number;
  total_lessons: number;
  progress_percent: number;
  is_completed: boolean;
}

export interface ChildQuizAttempt {
  _id: string;
  quiz_id?: string | null;
  title: string;
  score: number;
  total_questions: number;
  score_percent: number;
  completed_at?: string | null;
}

export interface ChildAssessmentSubmission {
  _id: string;
  assessment_id?: string | null;
  title: string;
  score_percent: number;
  passed: boolean;
  submitted_at?: string | null;
}

export interface ParentTeacherSummary {
  _id: string;
  first_name?: string;
  last_name?: string;
  name?: string;
  specialization?: string;
  school_name?: string | null;
  profile_image?: string | null;
  email?: string;
}

export interface ParentCheer {
  _id: string;
  message: string;
  achievement_title?: string | null;
  created_at: string;
}

export interface ParentPrivacySettings {
  show_alma_questions: boolean;
  show_session_times: boolean;
  weekly_report_email: boolean;
}

export interface ParentAlertRules {
  streak_broken: boolean;
  new_struggling_concept: boolean;
  session_abandoned: boolean;
  new_achievement: boolean;
  delivery_channel: "email" | "sms";
}

export interface ChildProgress extends LinkedChildSummary {
  xp: number;
  level: number;
  current_streak: number;
  longest_streak: number;
  lessons_completed: number;
  checkpoint_accuracy: number | null;
  checkpoints_correct: number;
  checkpoints_total: number;
  quiz_average?: number | null;
  assessment_average?: number | null;
  weekly_activity?: Record<string, number>;
  enrolled_courses?: EnrolledCourseProgress[];
  struggling_concepts?: StrugglingConceptSummary[];
  sessions?: LessonSessionSummary[];
  quiz_attempts?: ChildQuizAttempt[];
  assessment_submissions?: ChildAssessmentSubmission[];
  achievements?: ParentAchievement[];
  teachers?: ParentTeacherSummary[];
  cheers?: ParentCheer[];
  privacy_settings?: ParentPrivacySettings;
}

export interface ParentDashboardSummary {
  parent: {
    _id: string;
    first_name: string;
    last_name: string;
    email: string;
    parent_code?: string;
    relation?: string;
    privacy_settings: ParentPrivacySettings;
    alert_rules: ParentAlertRules;
  };
  children: LinkedChildSummary[];
  selected_child_id: string | null;
  selected_child_progress: ChildProgress | null;
  summary_stats: {
    children_count: number;
    total_lessons_completed: number;
    total_struggling_concepts: number;
    messages_count: number;
    replied_messages_count: number;
  };
}
