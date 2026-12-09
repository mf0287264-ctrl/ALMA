import { z } from 'zod';

const optionalTrimmedString = (max = 500) =>
  z.preprocess(
    (val) => (typeof val === 'string' && val.trim() === '' ? null : val),
    z.string().trim().max(max).optional().nullable()
  );

const optionalEmail = z.preprocess(
  (val) => (typeof val === 'string' && val.trim() === '' ? null : val),
  z.string().trim().toLowerCase().max(254).email('Invalid child email').optional().nullable()
);

const privacySettingsSchema = z.object({
  show_alma_questions: z.boolean().optional(),
  show_session_times: z.boolean().optional(),
  weekly_report_email: z.boolean().optional()
});

const alertRulesSchema = z.object({
  streak_broken: z.boolean().optional(),
  new_struggling_concept: z.boolean().optional(),
  session_abandoned: z.boolean().optional(),
  new_achievement: z.boolean().optional(),
  delivery_channel: z.enum(['email', 'sms']).optional()
});

export const createParentSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  first_name: z.string().trim().min(1).max(100).optional().default('Parent'),
  last_name: z.string().trim().min(1).max(100).optional().default('User'),
  email: z.string().trim().toLowerCase().max(254).email('Invalid email address'),
  password: z.string().min(12, 'Use a password with at least 12 characters.').max(128),
  phone_number: optionalTrimmedString(500),
  national_id: optionalTrimmedString(500),
  profile_image: optionalTrimmedString(500),
  relation: z.enum(['father', 'mother', 'guardian']).optional().default('guardian'),
  child_email: optionalEmail,
  child_student_code: optionalTrimmedString(500),
  privacy_settings: privacySettingsSchema.optional(),
  alert_rules: alertRulesSchema.optional()
});

export const loginParentSchema = z.object({
  email: z.string().trim().toLowerCase().max(254).email('Invalid email address'),
  password: z.string().min(1, 'Password is required').max(128)
});

export const updateParentSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  first_name: z.string().trim().min(1).max(100).optional(),
  last_name: z.string().trim().min(1).max(100).optional(),
  email: z.string().trim().toLowerCase().max(254).email('Invalid email address').optional(),
  password: z.string().min(12, 'Use a password with at least 12 characters.').max(128).optional(),
  phone_number: optionalTrimmedString(500),
  national_id: optionalTrimmedString(500),
  profile_image: optionalTrimmedString(500),
  relation: z.enum(['father', 'mother', 'guardian']).optional(),
  privacy_settings: privacySettingsSchema.optional(),
  alert_rules: alertRulesSchema.optional()
});

export const linkChildSchema = z.object({
  identifier: optionalTrimmedString(500),
  child_email: optionalEmail,
  child_student_code: optionalTrimmedString(500),
  student_code: optionalTrimmedString(500),
  parent_phone: optionalTrimmedString(500)
}).refine(
  (data) => Boolean(data.identifier || data.child_email || data.child_student_code || data.student_code),
  {
    message: 'Student code or child email is required'
  }
);

export const unlinkChildSchema = z.object({
  child_id: z.string().min(1, 'Child ID is required')
});

export const sendMessageSchema = z.object({
  type: z.enum(['teacher', 'support']).optional().default('teacher'),
  teacher_id: optionalTrimmedString(500),
  inquiry_type: z.string().max(500).optional().default('General inquiry'),
  related_child_id: optionalTrimmedString(500),
  subject: z.string().trim().min(1, 'Subject is required').max(200),
  message: z.string().trim().min(1, 'Message is required').max(2000)
});

export const cheerChildSchema = z.object({
  message: z.string().trim().min(1).max(500).optional().default('Well done! Keep up the great work!'),
  achievement_title: optionalTrimmedString(200)
});
