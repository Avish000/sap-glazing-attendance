import { z } from 'zod';
import {
  ATTENDANCE_LOCATIONS,
  ATTENDANCE_STATUSES,
  MONTH_PATTERN,
  TIME_PATTERN,
  USER_ALLOWED_STATUSES,
  USER_ID_PATTERN,
  USER_ROLES,
} from './constants';
import { isValidCalendarDate, timeToMinutes } from './datetime';

const optionalTimeSchema = z
  .union([
    z.string().trim().regex(TIME_PATTERN, 'Use valid HH:mm time format.'),
    z.literal(''),
    z.null(),
  ])
  .transform((val) => (val === '' || val === undefined ? null : val));

const dateSchema = z
  .string()
  .trim()
  .refine(isValidCalendarDate, 'Invalid date. Use YYYY-MM-DD.');

export const loginSchema = z
  .object({
    userId: z
      .string()
      .trim()
      .min(2, 'Enter your User ID or Name.')
      .max(80, 'User ID or Name is too long.'),
    password: z.string().min(1, 'Password is required.').max(128),
  })
  .strict();

export const createUserSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Name must be at least 2 characters.')
      .max(80, 'Name must be at most 80 characters.'),
    department: z
      .string()
      .trim()
      .min(2, 'Role / Department must be at least 2 characters.')
      .max(60, 'Role / Department must be at most 60 characters.'),
    role: z.enum(USER_ROLES).default('user'),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters.')
      .max(128, 'Password must be at most 128 characters.'),
  })
  .strict();

export const updateUserSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Name must be at least 2 characters.')
      .max(80, 'Name must be at most 80 characters.')
      .optional(),
    department: z
      .string()
      .trim()
      .min(2, 'Role / Department must be at least 2 characters.')
      .max(60, 'Role / Department must be at most 60 characters.')
      .optional(),
    role: z.enum(USER_ROLES).optional(),
    isActive: z.boolean().optional(),
    password: z
      .string()
      .min(8, 'New password must be at least 8 characters.')
      .max(128, 'New password must be at most 128 characters.')
      .optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide at least one field to update.',
  });

const optionalLatSchema = z.number().finite().min(-90).max(90).nullable().optional();
const optionalLngSchema = z.number().finite().min(-180).max(180).nullable().optional();

export const userMarkAttendanceSchema = z
  .object({
    action: z.enum(['check_in', 'check_out', 'save', 'auto_check_in', 'on_leave']).default('save'),
    checkIn: optionalTimeSchema.optional(),
    checkOut: optionalTimeSchema.optional(),
    status: z.enum(USER_ALLOWED_STATUSES).optional(),
    location: z.enum(ATTENDANCE_LOCATIONS).optional(),
    areaNote: z.string().trim().max(120, 'Area note must be at most 120 characters.').optional(),
    latitude: optionalLatSchema,
    longitude: optionalLngSchema,
    notes: z.string().trim().max(400, 'Notes must be at most 400 characters.').optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.checkIn && data.checkOut) {
      const start = timeToMinutes(data.checkIn);
      const end = timeToMinutes(data.checkOut);
      if (start !== null && end !== null && end < start) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['checkOut'],
          message: 'Check-out time cannot be earlier than check-in time.',
        });
      }
    }
  });

export const userEditAttendanceSchema = z
  .object({
    checkIn: optionalTimeSchema.optional(),
    checkOut: optionalTimeSchema.optional(),
    status: z.enum(USER_ALLOWED_STATUSES).optional(),
    latitude: optionalLatSchema,
    longitude: optionalLngSchema,
    notes: z.string().trim().max(400, 'Notes must be at most 400 characters.').optional(),
    reason: z.string().trim().max(200, 'Reason must be at most 200 characters.').optional(),
  })
  .strict();

export const adminCreateAttendanceSchema = z
  .object({
    userId: z
      .string()
      .trim()
      .toUpperCase()
      .regex(USER_ID_PATTERN, 'Invalid User ID.'),
    date: dateSchema,
    checkIn: optionalTimeSchema.optional(),
    checkOut: optionalTimeSchema.optional(),
    status: z.enum(ATTENDANCE_STATUSES),
    location: z.enum(ATTENDANCE_LOCATIONS).default('Office'),
    areaNote: z.string().trim().max(120, 'Area note must be at most 120 characters.').default(''),
    notes: z.string().trim().max(400, 'Notes must be at most 400 characters.').default(''),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.checkIn && data.checkOut) {
      const start = timeToMinutes(data.checkIn);
      const end = timeToMinutes(data.checkOut);
      if (start !== null && end !== null && end < start) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['checkOut'],
          message: 'Check-out time cannot be earlier than check-in time.',
        });
      }
    }
  });

export const adminUpdateAttendanceSchema = z
  .object({
    checkIn: optionalTimeSchema.optional(),
    checkOut: optionalTimeSchema.optional(),
    status: z.enum(ATTENDANCE_STATUSES).optional(),
    location: z.enum(ATTENDANCE_LOCATIONS).optional(),
    areaNote: z.string().trim().max(120, 'Area note must be at most 120 characters.').optional(),
    latitude: optionalLatSchema,
    longitude: optionalLngSchema,
    notes: z.string().trim().max(400, 'Notes must be at most 400 characters.').optional(),
    reason: z.string().trim().max(200, 'Reason must be at most 200 characters.').optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide at least one field to update.',
  });

export const monthParamSchema = z
  .string()
  .trim()
  .regex(MONTH_PATTERN, 'Month must be YYYY-MM.');

export const objectIdSchema = z
  .string()
  .trim()
  .regex(/^[0-9a-f]{24}$/i, 'Invalid record ID.');

export const userIdParamSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(USER_ID_PATTERN, 'Invalid User ID.');
