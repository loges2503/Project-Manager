import { z } from 'zod';
import { isValidObjectId } from './projectTask.js';

const chatMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z
    .string()
    .trim()
    .min(1, 'Message cannot be empty.')
    .max(2000, 'Message must be 2000 characters or fewer.'),
});

export const chatRequestSchema = z.object({
  messages: z
    .array(chatMessageSchema)
    .min(1, 'Send at least one message.')
    .max(30, 'Conversation history is too long. Please start a new chat.')
    .refine(
      (messages) => messages.length === 0 || messages[messages.length - 1].role === 'user',
      'The last message must be from the user.'
    ),
  projectId: z
    .string()
    .trim()
    .optional()
    .refine(
      (value) => !value || isValidObjectId(value),
      'Invalid project ID.'
    ),
});
