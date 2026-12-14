import { z } from 'zod';

/**
 * Request-body schemas for the auth endpoints (SD3.2: Zod validation at the
 * boundary; unknown fields rejected by explicit object shape).
 */

/** UC1/UC2: employee ID or email + password. At least one identifier is required. */
export const loginRequestSchema = z
  .object({
    employeeId: z.string().min(1).optional(),
    email: z.string().email().optional(),
    password: z.string().min(1),
  })
  .refine((body) => body.employeeId !== undefined || body.email !== undefined, {
    message: 'Either employeeId or email is required',
  });

export type LoginRequest = z.infer<typeof loginRequestSchema>;

/** UC3: the refresh token to rotate. */
export const refreshRequestSchema = z.object({
  refreshToken: z.string().min(1),
});

export type RefreshRequest = z.infer<typeof refreshRequestSchema>;

/** Maps a validated LoginRequest to the domain identifier (employee ID or email). */
export function loginIdentifier(request: LoginRequest): string {
  return request.employeeId ?? request.email ?? '';
}
