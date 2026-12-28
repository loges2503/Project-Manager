import { z } from 'zod';
import mongoose from 'mongoose';
import { TASK_PRIORITIES, TASK_STATUSES } from '../models/Task.js';

export function isValidObjectId(value) {
  return typeof value === 'string' && mongoose.Types.ObjectId.isValid(value);
}

const objectIdSchema = z
  .string()
  .trim()
  .refine(isValidObjectId, 'Invalid ID format.');

// Accepts "YYYY-MM-DD" or ISO timestamp strings, or null / empty string to clear
const optionalDueDateSchema = z
  .union([z.string().trim(), z.null()])
  .optional()
  .transform((value, ctx) => {
    if (value === undefined) return undefined;
    if (value === null || value === '') return null;

    const parsedDate = new Date(value.length === 10 ? `${value}T00:00:00.000Z` : value);
    if (Number.isNaN(parsedDate.getTime())) {
      ctx.addIssue({
        code: 'custom',
        message: 'Due date must be a valid date (YYYY-MM-DD).',
      });
      return z.NEVER;
    }
    return parsedDate;
  });

const optionalAssigneeSchema = z
  .union([z.string().trim(), z.null()])
  .optional()
  .transform((value, ctx) => {
    if (value === undefined) return undefined;
    if (value === null || value === '') return null;
    if (!isValidObjectId(value)) {
      ctx.addIssue({
        code: 'custom',
        message: 'Invalid assignee ID format.',
      });
      return z.NEVER;
    }
    return value;
  });

export const createProjectSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Project name must be at least 2 characters.')
    .max(100, 'Project name must be 100 characters or fewer.'),
  description: z
    .string()
    .trim()
    .max(500, 'Description must be 500 characters or fewer.')
    .optional()
    .default(''),
});

export const addMemberSchema = z.object({
  email: z
    .email('Please enter a valid member email address.')
    .transform((value) => value.trim().toLowerCase()),
});

export const createTaskSchema = z.object({
  projectId: objectIdSchema,
  title: z
    .string()
    .trim()
    .min(1, 'Task title is required.')
    .max(160, 'Task title must be 160 characters or fewer.'),
  description: z
    .string()
    .trim()
    .max(2000, 'Description must be 2000 characters or fewer.')
    .optional()
    .default(''),
  status: z.enum(TASK_STATUSES).optional().default('todo'),
  priority: z.enum(TASK_PRIORITIES).optional().default('medium'),
  dueDate: optionalDueDateSchema,
  assigneeId: optionalAssigneeSchema,
});

export const updateTaskSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, 'Task title cannot be empty.')
      .max(160, 'Task title must be 160 characters or fewer.')
      .optional(),
    description: z
      .string()
      .trim()
      .max(2000, 'Description must be 2000 characters or fewer.')
      .optional(),
    status: z.enum(TASK_STATUSES).optional(),
    priority: z.enum(TASK_PRIORITIES).optional(),
    dueDate: optionalDueDateSchema,
    assigneeId: optionalAssigneeSchema,
  })
  .refine(
    (data) => Object.values(data).some((val) => val !== undefined),
    'Provide at least one field to update.'
  );
