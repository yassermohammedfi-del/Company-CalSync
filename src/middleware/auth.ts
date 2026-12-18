import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';

export const ALLOWED_MANAGER_EMAIL = 'y3ssermohamedd@gmail.com';

export interface AuthRequest extends Request {
  user?: DecodedIdToken | { uid: string; email?: string; name?: string };
  workspaceToken?: string;
}

export async function verifyTokenAndManager(token: string): Promise<DecodedIdToken> {
  const decoded = await adminAuth.verifyIdToken(token);
  const identityEmails = (decoded.firebase?.identities?.['email'] as string[] | undefined) || [];
  const rawEmail = decoded.email || identityEmails[0] || '';
  const email = rawEmail.toLowerCase().trim();
  if (!email || email !== ALLOWED_MANAGER_EMAIL) {
    const err = new Error('Forbidden: Access restricted to company owner.');
    (err as Error & { statusCode?: number }).statusCode = 403;
    throw err;
  }
  return decoded;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const wsHeader = req.headers['x-workspace-token'];
  if (typeof wsHeader === 'string' && wsHeader.trim()) {
    req.workspaceToken = wsHeader.trim();
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    // Direct company owner mode (login gate disabled per owner configuration)
    req.user = {
      uid: 'owner-yasser',
      email: ALLOWED_MANAGER_EMAIL,
      name: 'ياسر',
    };
    next();
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    req.user = {
      uid: 'owner-yasser',
      email: ALLOWED_MANAGER_EMAIL,
      name: 'ياسر',
    };
    next();
    return;
  }

  try {
    req.user = await verifyTokenAndManager(token);
    next();
  } catch (error: unknown) {
    const status = (error as { statusCode?: number })?.statusCode || 401;
    if (status === 403) {
      res.status(403).json({
        error: `الوصول مقتصر على مدير ومالك الشركة فقط (${ALLOWED_MANAGER_EMAIL}).`,
      });
      return;
    }
    console.error('Error verifying Firebase ID token:', error);
    res.status(401).json({ error: 'Unauthorized: Invalid or expired session token' });
  }
};
