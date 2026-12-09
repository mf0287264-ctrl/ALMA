import { z } from 'zod';

export const createCourseSchema = z.object({
  title: z.string().min(1, 'Title is required'),
  description: z.string().optional().default(''),
  subject: z.string().min(1, 'Subject is required'),
  grade_level: z.string().min(1, 'Grade level is required'),
  curriculum: z.string().optional().default('General'),
  language: z.string().default('en'),
  status: z.enum(['draft', 'published', 'archived']).default('draft'),
  created_by: z.string().optional().nullable().default(null),
  group_id: z.string().optional().nullable(),
  course_image: z.string().optional().nullable()
});

// Updates must never re-apply create-time defaults (that would silently reset status or ownership).
export const updateCourseSchema = z.object({
  title: z.string().min(1).optional(),
  description: z.string().optional(),
  subject: z.string().min(1).optional(),
  grade_level: z.string().min(1).optional(),
  curriculum: z.string().optional(),
  language: z.string().optional(),
  status: z.enum(['draft', 'published', 'archived']).optional(),
  group_id: z.string().optional().nullable(),
  course_image: z.string().optional().nullable()
});

