import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';

export const ALLOWED_MANAGER_EMAIL =
  process.env.ALLOWED_MANAGER_EMAIL?.trim().toLowerCase() || '';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  workspaceToken?: string;
}

export async function verifyTokenAndManager(
  token: string,
): Promise<DecodedIdToken> {
  const decoded = await adminAuth.verifyIdToken(token);

  const identityEmails =
    (decoded.firebase?.identities?.['email'] as string[] | undefined) || [];

  const rawEmail = decoded.email || identityEmails[0] || '';
  const email = rawEmail.toLowerCase().trim();

  if (!ALLOWED_MANAGER_EMAIL) {
    throw new Error('ALLOWED_MANAGER_EMAIL is not configured.');
  }

  if (!email || email !== ALLOWED_MANAGER_EMAIL) {
    const err = new Error(
      'Forbidden: Access restricted to company owner.',
    );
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

  // No token means no access. Never create an automatic owner session.
  if (!authHeader?.startsWith('Bearer ')) {
    res.status(401).json({
      error: 'Unauthorized: Authentication required.',
    });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();

  if (!token) {
    res.status(401).json({
      error: 'Unauthorized: Authentication token is missing.',
    });
    return;
  }

  if (!ALLOWED_MANAGER_EMAIL) {
    console.error('ALLOWED_MANAGER_EMAIL is not configured.');
    res.status(500).json({
      error: 'Server authentication is not configured.',
    });
    return;
  }

  try {
    req.user = await verifyTokenAndManager(token);
    next();
  } catch (error: unknown) {
    const status =
      (error as { statusCode?: number })?.statusCode || 401;

    if (status === 403) {
      res.status(403).json({
        error: 'الوصول مقتصر على مدير ومالك الشركة فقط.',
      });
      return;
    }

    console.error('Error verifying Firebase ID token:', error);

    res.status(401).json({
      error: 'Unauthorized: Invalid or expired session token.',
    });
  }
};
