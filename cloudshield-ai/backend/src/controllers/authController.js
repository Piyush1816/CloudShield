import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { query, withTransaction } from '../config/db.js';
import { AppError, asyncHandler } from '../utils/errors.js';
import { signAuthToken, setAuthCookie, clearAuthCookie } from '../middleware/auth.js';
import { DEMO_EMAIL, DEMO_PASSWORD, seedDemoDatabase, seedDemoUser } from '../database/seed.js';

export const register = asyncHandler(async (req, res) => {
  const { name, email, password, seedDemoProjects } = req.body;

  const result = await withTransaction(async (client) => {
    const existing = await client.query('SELECT id FROM users WHERE email = $1', [email]);
    if (existing.rows.length > 0) {
      throw new AppError('An account with this email already exists.', 409, 'EMAIL_EXISTS');
    }

    const userId = crypto.randomUUID();
    const passwordHash = await bcrypt.hash(password, 10);
    const userRes = await client.query(
      `INSERT INTO users (id, name, email, password_hash, role)
       VALUES ($1, $2, $3, $4, 'owner')
       RETURNING id, name, email, role, notification_preferences, created_at`,
      [userId, name, email, passwordHash]
    );

    if (seedDemoProjects) {
      await seedDemoUser(client, { userId, name, email, passwordHash });
    }

    await client.query(
      `INSERT INTO audit_logs (id, user_id, action, details, is_demo)
       VALUES ($1, $2, 'USER_REGISTERED', $3, $4)`,
      [crypto.randomUUID(), userId, JSON.stringify({ email, seedDemoProjects: Boolean(seedDemoProjects) }), Boolean(seedDemoProjects)]
    );

    return userRes.rows[0];
  });

  const token = signAuthToken(result);
  setAuthCookie(res, token);

  res.status(201).json({
    success: true,
    data: {
      user: result,
      token,
    },
  });
});

export const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  const userRes = await query('SELECT * FROM users WHERE email = $1', [email]);
  if (userRes.rows.length === 0) {
    throw new AppError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
  }

  const user = userRes.rows[0];
  const valid = await bcrypt.compare(password, user.password_hash);
  if (!valid) {
    throw new AppError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
  }

  const token = signAuthToken(user);
  setAuthCookie(res, token);

  await query(
    `INSERT INTO audit_logs (id, user_id, action, details) VALUES ($1, $2, 'USER_LOGIN', $3)`,
    [crypto.randomUUID(), user.id, JSON.stringify({ email: user.email })]
  );

  res.json({
    success: true,
    data: {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        notification_preferences: user.notification_preferences,
        created_at: user.created_at,
      },
      token,
    },
  });
});

export const demoSession = asyncHandler(async (_req, res) => {
  await seedDemoDatabase();
  const userRes = await query(
    'SELECT id, name, email, role, notification_preferences, created_at FROM users WHERE email = $1',
    [DEMO_EMAIL]
  );
  if (userRes.rows.length === 0) {
    throw new AppError('Demo account initialization failed.', 500, 'DEMO_INIT_ERROR');
  }
  const user = userRes.rows[0];
  const token = signAuthToken(user);
  setAuthCookie(res, token);

  res.json({
    success: true,
    data: {
      user,
      token,
      isDemoSession: true,
      demoCredentialsHint: { email: DEMO_EMAIL, password: DEMO_PASSWORD },
    },
  });
});

export const logout = asyncHandler(async (_req, res) => {
  clearAuthCookie(res);
  res.json({ success: true, data: { loggedOut: true } });
});

export const me = asyncHandler(async (req, res) => {
  res.json({
    success: true,
    data: {
      user: req.user,
      isDemoUser: req.user.email === DEMO_EMAIL,
    },
  });
});

export const updateProfile = asyncHandler(async (req, res) => {
  const { name, notificationPreferences } = req.body;
  const updated = await query(
    `UPDATE users
     SET name = COALESCE($1, name),
         notification_preferences = COALESCE($2::jsonb, notification_preferences)
     WHERE id = $3
     RETURNING id, name, email, role, notification_preferences, created_at`,
    [name || null, notificationPreferences ? JSON.stringify(notificationPreferences) : null, req.user.id]
  );
  res.json({ success: true, data: { user: updated.rows[0] } });
});
