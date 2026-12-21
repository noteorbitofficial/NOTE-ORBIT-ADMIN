import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { and, eq, gte, sql } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { adminRoles, adminUsers, auditLogs, loginHistory, profiles } from '../db/schema.ts';
import { hasPermission, isSuspiciousLoginPattern } from '../lib/domain.ts';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  admin?: {
    id: number;
    uid: string;
    email: string;
    name: string;
    roleKey: string;
    roleName: string;
    permissions: string[];
    avatarUrl: string;
    phone: string;
    twoFactorEnabled: boolean;
  };
}

const OWNER_EMAIL = 'noteorbit.official@gmail.com';

async function recordLoginEvent(params: {
  email: string;
  uid?: string;
  success: boolean;
  failureReason?: string;
  req: Request;
}) {
  try {
    const ip = String(params.req.ip || params.req.headers['x-forwarded-for'] || '').slice(0, 80);
    const ua = String(params.req.headers['user-agent'] || '').slice(0, 240);
    let isSuspicious = false;

    if (!params.success) {
      const fifteenMinAgo = new Date(Date.now() - 15 * 60_000);
      const [{ failures }] = await db
        .select({ failures: sql<number>`count(*)::int` })
        .from(loginHistory)
        .where(
          and(
            eq(loginHistory.success, false),
            gte(loginHistory.createdAt, fifteenMinAgo),
            eq(loginHistory.email, params.email || 'unknown'),
          ),
        );
      isSuspicious = isSuspiciousLoginPattern(failures + 1, 5);
    }

    await db.insert(loginHistory).values({
      email: params.email || 'unknown',
      uid: params.uid ?? '',
      success: params.success,
      failureReason: params.failureReason ?? '',
      ipAddress: ip,
      userAgent: ua,
      isSuspicious,
    });

    if (isSuspicious) {
      await db.insert(auditLogs).values({
        actorEmail: params.email || 'unknown',
        actorRole: 'unknown',
        action: 'SUSPICIOUS_LOGIN_ACTIVITY',
        resourceType: 'security',
        resourceId: params.email || 'unknown',
        metadata: { failureReason: params.failureReason ?? '', ip },
        ipAddress: ip,
      });
    }
  } catch (err) {
    console.error('Failed to record login history:', err);
  }
}

export const requireAdmin = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing bearer token' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Empty bearer token' });
    return;
  }

  let decoded: DecodedIdToken;
  try {
    decoded = await adminAuth.verifyIdToken(token);
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    await recordLoginEvent({ email: 'invalid-token', success: false, failureReason: 'invalid_or_expired_token', req });
    res.status(401).json({ error: 'Unauthorized: Invalid or expired session token' });
    return;
  }

  const email = (decoded.email ?? '').toLowerCase();
  if (!email) {
    await recordLoginEvent({ email: 'missing-email', uid: decoded.uid, success: false, failureReason: 'missing_verified_email', req });
    res.status(403).json({ error: 'Forbidden: Verified email required' });
    return;
  }

  try {
    req.user = decoded;

    await db
      .insert(profiles)
      .values({
        uid: decoded.uid,
        email,
        displayName: decoded.name ?? email.split('@')[0],
        avatarUrl: decoded.picture ?? '',
      })
      .onConflictDoUpdate({
        target: profiles.uid,
        set: {
          email,
          displayName: decoded.name ?? email.split('@')[0],
          updatedAt: new Date(),
        },
      });

    let rows = await db
      .select({
        id: adminUsers.id,
        uid: adminUsers.uid,
        email: adminUsers.email,
        name: adminUsers.name,
        phone: adminUsers.phone,
        avatarUrl: adminUsers.avatarUrl,
        status: adminUsers.status,
        twoFactorEnabled: adminUsers.twoFactorEnabled,
        lockedUntil: adminUsers.lockedUntil,
        lastLoginAt: adminUsers.lastLoginAt,
        roleKey: adminRoles.key,
        roleName: adminRoles.name,
        permissions: adminRoles.permissions,
      })
      .from(adminUsers)
      .innerJoin(adminRoles, eq(adminUsers.roleId, adminRoles.id))
      .where(eq(adminUsers.email, email))
      .limit(1);

    // Bootstrap first owner/admin safely if no matching admin exists yet and either email matches owner or table is empty
    if (rows.length === 0) {
      const [{ count }] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(adminUsers);

      if (email === OWNER_EMAIL || count === 0) {
        const [superRole] = await db
          .select()
          .from(adminRoles)
          .where(eq(adminRoles.key, 'super_admin'))
          .limit(1);

        if (superRole) {
          await db
            .insert(adminUsers)
            .values({
              uid: decoded.uid,
              email,
              name: decoded.name ?? 'KRN TRADER Admin',
              avatarUrl: decoded.picture ?? '/src/assets/images/avatar_admin_profile_1797837478660.jpg',
              roleId: superRole.id,
              status: 'active',
              lastLoginAt: new Date(),
            })
            .onConflictDoUpdate({
              target: adminUsers.email,
              set: { uid: decoded.uid, lastLoginAt: new Date(), updatedAt: new Date() },
            });

          rows = await db
            .select({
              id: adminUsers.id,
              uid: adminUsers.uid,
              email: adminUsers.email,
              name: adminUsers.name,
              phone: adminUsers.phone,
              avatarUrl: adminUsers.avatarUrl,
              status: adminUsers.status,
              twoFactorEnabled: adminUsers.twoFactorEnabled,
              lockedUntil: adminUsers.lockedUntil,
              lastLoginAt: adminUsers.lastLoginAt,
              roleKey: adminRoles.key,
              roleName: adminRoles.name,
              permissions: adminRoles.permissions,
            })
            .from(adminUsers)
            .innerJoin(adminRoles, eq(adminUsers.roleId, adminRoles.id))
            .where(eq(adminUsers.email, email))
            .limit(1);
        }
      }
    }

    if (rows.length === 0) {
      await recordLoginEvent({ email, uid: decoded.uid, success: false, failureReason: 'not_an_admin', req });
      res.status(403).json({
        error: 'Access denied. Your account is not assigned an administrator role.',
      });
      return;
    }

    const adminRecord = rows[0];
    if (adminRecord.status !== 'active') {
      await recordLoginEvent({ email, uid: decoded.uid, success: false, failureReason: 'account_suspended', req });
      res.status(403).json({ error: 'Administrator account is suspended.' });
      return;
    }

    if (adminRecord.lockedUntil && new Date(adminRecord.lockedUntil).getTime() > Date.now()) {
      await recordLoginEvent({ email, uid: decoded.uid, success: false, failureReason: 'account_locked', req });
      res.status(423).json({ error: 'Administrator account is temporarily locked due to repeated failed attempts.' });
      return;
    }

    // Bind Firebase UID and log login history when new session window starts
    const thirtyMinAgo = Date.now() - 30 * 60_000;
    const isFreshLogin =
      adminRecord.uid !== decoded.uid || !adminRecord.lastLoginAt || new Date(adminRecord.lastLoginAt).getTime() < thirtyMinAgo;

    if (isFreshLogin) {
      await db
        .update(adminUsers)
        .set({ uid: decoded.uid, failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date(), updatedAt: new Date() })
        .where(eq(adminUsers.id, adminRecord.id));
      await recordLoginEvent({ email, uid: decoded.uid, success: true, req });
    }

    req.admin = {
      id: adminRecord.id,
      uid: decoded.uid,
      email: adminRecord.email,
      name: adminRecord.name,
      roleKey: adminRecord.roleKey,
      roleName: adminRecord.roleName,
      permissions: Array.isArray(adminRecord.permissions) ? adminRecord.permissions : [],
      avatarUrl: adminRecord.avatarUrl,
      phone: adminRecord.phone,
      twoFactorEnabled: Boolean(adminRecord.twoFactorEnabled),
    };

    next();
  } catch (error) {
    console.error('Admin auth lookup failed:', error);
    res.status(500).json({ error: 'Authentication verification failed.' });
  }
};

export const requirePermission = (permission: string) => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.admin) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    if (!hasPermission(req.admin.permissions, permission)) {
      res.status(403).json({ error: `Forbidden: Missing permission "${permission}"` });
      return;
    }
    next();
  };
};
