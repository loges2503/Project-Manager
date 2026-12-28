import express from 'express';
import bcrypt from 'bcrypt';
import { User } from '../models/User.js';
import { signAuthToken } from '../utils/jwt.js';
import { requireAuth } from '../middleware/auth.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { registerSchema, loginSchema, formatZodError } from '../validators/auth.js';

const router = express.Router();

const SALT_ROUNDS = 10;

// Limit login attempts: max 10 requests per 15 minutes per IP
const loginLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'Too many login attempts. Please wait 15 minutes and try again.',
});

// Also limit registration slightly to prevent spam accounts
const registerLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 15,
  message: 'Too many sign-up attempts. Please wait a bit and try again.',
});

// POST /api/auth/register
router.post('/register', registerLimiter, async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json(formatZodError(parsed.error));
  }

  const { name, email, password } = parsed.data;

  const existing = await User.findOne({ email });
  if (existing) {
    return res.status(409).json({ error: 'An account with this email already exists.' });
  }

  const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);
  const user = await User.create({ name, email, passwordHash });
  const token = signAuthToken(user._id.toString());

  return res.status(201).json({
    token,
    user: user.toPublicJSON(),
  });
});

// POST /api/auth/login
router.post('/login', loginLimiter, async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json(formatZodError(parsed.error));
  }

  const { email, password } = parsed.data;

  const user = await User.findOne({ email });
  if (!user) {
    // Use the same message for wrong email and wrong password
    return res.status(401).json({ error: 'Invalid email or password.' });
  }

  const passwordMatches = await bcrypt.compare(password, user.passwordHash);
  if (!passwordMatches) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }

  const token = signAuthToken(user._id.toString());

  return res.json({
    token,
    user: user.toPublicJSON(),
  });
});

// GET /api/auth/me (protected)
router.get('/me', requireAuth, (req, res) => {
  return res.json({
    user: req.user.toPublicJSON(),
  });
});

// POST /api/auth/logout
// JWTs are stateless, so the client logs out by deleting its stored token.
router.post('/logout', (_req, res) => {
  return res.json({ message: 'Logged out successfully.' });
});

export default router;
