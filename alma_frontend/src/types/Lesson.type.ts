import type { AudioTiming } from "./Whiteboard.type";

export interface LessonBlock {
  type: "paragraph" | "code" | "callout" | "list";
  text?: string | null;
  callout_type?: "tip" | "warning" | "note" | null;
  items?: string[];
  language?: string;
  code?: string | null;
  expected_output?: string | null;
}

export interface LessonCheckpoint {
  concept_tag?: string | null;
  question_text: string;
  code_snippet?: string | null;
  options: string[];
  correct_answer: string;
  misconception_map?: Record<string, string>;
  explanation: string;
}

export interface SpeechSegment {
  topic_title?: string;
  order_in_topic?: number;
  order_in_lesson: number;
  title: string;
  narration_text: string;
  word_count?: number;
  est_seconds: number;
  attached_code?: string | null;
  attached_code_language?: string | null;
  audio_file?: string | null;
  audio_url?: string | null;
  audio_timing?: AudioTiming | null;
  whiteboard?: unknown;
  board_start_seconds?: number;
  board_end_seconds?: number;
}

export interface LessonSegmentation {
  lesson_title: string;
  total_segments: number;
  est_total_duration_minutes: number;
  topics?: {
    topic_title: string;
    order: number;
    purpose: string;
    segments: SpeechSegment[];
  }[];
}

export interface StudentVisibility {
  introduction: boolean;
  explanations: boolean;
  examples: boolean;
  whiteboard: boolean;
  checkpoints: boolean;
  exercises: boolean;
  conclusion: boolean;
}

export interface LessonSection {
  order: number;
  title: string;
  purpose?: string;
  covers_objectives?: string[];
  blocks?: LessonBlock[];
  whiteboard?: unknown;
  diagnostic_check?: LessonCheckpoint | null;
  remediation_blocks?: LessonBlock[];
  hidden?: boolean;
}

export interface LessonVersion {
  version_no?: number;
  state?: string;
  title?: string;
  introduction?: LessonBlock[];
  sections?: LessonSection[];
  conclusion?: LessonBlock[];
  segments?: SpeechSegment[];
  teacher_feedback?: string | null;
  created_at?: string;
}

export interface LessonSummary {
  _id: string;
  lesson_id?: string;
  topic: string;
  title?: string;
  course_id?: string;
  course_title?: string;
  module_id?: string;
  module_title?: string;
  programming_language?: string;
  grade_level?: string;
  target_duration_minutes?: number;
  status?: string;
  order?: number;
  student_visibility?: Partial<StudentVisibility>;
  current_state?: string;
  current_version_no?: number;
  approved_version_no?: number | null;
  versions_count?: number;
  has_whiteboard?: boolean;
  section_count?: number;
  version_no?: number;
  is_practice?: boolean;
  is_group_lesson?: boolean;
  is_available?: boolean;
}

export interface LessonDocument extends LessonSummary {
  versions?: LessonVersion[];
  sections?: LessonSection[];
  blocks?: LessonBlock[];
  whiteboard?: unknown;
  diagnostic_check?: LessonCheckpoint | null;
  content?: {
    title?: string;
    introduction?: LessonBlock[];
    sections?: LessonSection[];
    conclusion?: LessonBlock[];
  };
  segmentation?: LessonSegmentation | null;
  validation_report?: Record<string, unknown> | null;
  spec?: Record<string, unknown> | null;
}

export interface PlayerLesson extends LessonSummary {
  version_no: number;
  sections: LessonSection[];
  introduction: LessonBlock[];
  conclusion: LessonBlock[];
  segments?: SpeechSegment[];
}
