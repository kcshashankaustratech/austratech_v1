import { z } from 'zod';
import { passwordSchema } from './password.js';

const email = z.string().trim().toLowerCase().email().max(254);
const code = z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code');

export const loginBody = z.object({ email, password: z.string().min(1).max(128) });

export const mfaVerifyBody = z
  .object({ mfaToken: z.string().min(1), code: code.optional(), recoveryCode: z.string().trim().min(6).max(32).optional() })
  .refine((b) => !!b.code !== !!b.recoveryCode, { message: 'Provide either code or recoveryCode' });

export const mfaEnrollStartBody = z.object({ mfaToken: z.string().min(1) });
export const mfaEnrollFinishBody = z.object({ mfaToken: z.string().min(1), code });
export const mfaEnableBody = z.object({ code });

export const forgotBody = z.object({ email });
export const resetBody = z.object({ token: z.string().min(20).max(200), password: passwordSchema });
export const changePasswordBody = z.object({ currentPassword: z.string().min(1).max(128), newPassword: passwordSchema });
