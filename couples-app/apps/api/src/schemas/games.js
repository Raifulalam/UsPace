const { z } = require('zod');
const { zB64Bytes, zB64Len, zObjectId } = require('../utils/b64');

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)), 'Invalid date');
const sealed = (max) => ({ keyVersion: z.number().int().min(1), nonce: zB64Bytes(24), ciphertext: zB64Len(24, max) });

module.exports = {
  day,
  dayParam: z.object({ day }).strict(),
  idParam: z.object({ id: zObjectId }).strict(),
  dailyPut: z.object(sealed(4000)).strict(),
  favorite: z.object({ favorite: z.boolean() }).strict(),
  dailyHistory: z.object({ before: day.optional(), limit: z.coerce.number().int().min(1).max(60).default(30), favorite: z.enum(['true']).optional() }).strict(),
  quizCreate: z.object({ clientQuizId: z.string().uuid(), ...sealed(20000), key: z.object({ nonce: zB64Bytes(24), ciphertext: zB64Len(24, 2000) }).strict() }).strict(),
  quizGuess: z.object(sealed(2000)).strict(),
  noteCreate: z.object({ clientNoteId: z.string().uuid(), ...sealed(12000), deliverAt: z.string().datetime(), mediaIds: z.array(zObjectId).max(1).optional() }).strict(),
  noteList: z.object({ box: z.enum(['inbox', 'sent']).default('inbox'), before: zObjectId.optional(), limit: z.coerce.number().int().min(1).max(50).default(20) }).strict(),
  milestoneCreate: z.object({ clientId: z.string().uuid(), date: day, repeat: z.enum(['none', 'yearly']).default('none'), ...sealed(1000) }).strict(),
  moodPut: z.object(sealed(1000)).strict(),
};
