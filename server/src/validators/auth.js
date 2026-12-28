import { z } from 'zod';

export const registerSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Name must be at least 2 characters.')
    .max(80, 'Name must be 80 characters or fewer.'),
  email: z
    .email('Please enter a valid email address.')
    .transform((value) => value.trim().toLowerCase()),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters.')
    .max(128, 'Password must be 128 characters or fewer.'),
});

export const loginSchema = z.object({
  email: z
    .email('Please enter a valid email address.')
    .transform((value) => value.trim().toLowerCase()),
  password: z.string().min(1, 'Password is required.'),
});

// Helper to turn Zod validation issues into a clean error response
export function formatZodError(error) {
  return {
    error: error.issues[0]?.message || 'Invalid input.',
    details: error.issues.map((issue) => ({
      field: issue.path.join('.'),
      message: issue.message,
    })),
  };
}
