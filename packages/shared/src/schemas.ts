import { z } from 'zod';
import { MAX_ANSWER_CHARS } from './constants';
import { SLUG_RE } from './slug';
import { SCORING_TIER_IDS } from './tiers';

/* ---------- API request schemas (the server validates every body with these) ---------- */

export const CreateRunRequestSchema = z.object({ mode: z.enum(['daily', 'practice']) }).strict();

export const AnswerRequestSchema = z
  .object({
    text: z.string().max(MAX_ANSWER_CHARS * 2),
    attemptId: z
      .string()
      .min(8)
      .max(64)
      .regex(/^[A-Za-z0-9_-]+$/),
    suggestionId: z
      .string()
      .min(8)
      .max(64)
      .regex(/^[A-Za-z0-9_-]+$/)
      .optional(),
    final: z.boolean().optional(),
  })
  .strict()
  .refine((v) => v.suggestionId !== undefined || v.final === true || v.text.trim().length > 0, {
    message: 'text is empty',
  })
  .refine((v) => v.text.trim().length <= MAX_ANSWER_CHARS, { message: 'text is too long' });

export const RunIdSchema = z.string().regex(/^(d-\d{4}-\d{2}-\d{2}|p-[A-Za-z0-9_-]{16,32})$/);
export const RoundIndexSchema = z.coerce.number().int().min(0).max(6);

/* ---------- Content authoring schema: one JSON file per prompt in packages/content/prompts/<id>.json ---------- */

const slug = z.string().regex(SLUG_RE).max(48);
const scoringTier = z.enum(SCORING_TIER_IDS);

export const AnswerFileSchema = z
  .object({
    /** Defaults to slugify(display). Set it only to resolve a slug clash. */
    id: slug.optional(),
    display: z.string().min(1).max(80),
    aliases: z.array(z.string().min(1).max(MAX_ANSWER_CHARS)).max(30).default([]),
    /** Omit for the prompt's default tier (veryrare). */
    tier: scoringTier.optional(),
    /** Required on the jackpot answer, forbidden elsewhere. One verifiable sentence. */
    fact: z.string().min(20).max(160).optional(),
    noFuzzy: z.boolean().optional(),
  })
  .strict();

export const PromptFileSchema = z
  .object({
    id: slug,
    slot: z.number().int().min(1).max(7),
    text: z
      .string()
      .regex(/^Name (a|an|one|something) .+\.$/)
      .max(90),
    label: z.string().min(2).max(28),
    category: z.string().min(2).max(24),
    scope: z.string().min(10).max(200),
    asOf: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    difficulty: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    /** Number of answers the plan asks for. The validator warns under 80% of it. */
    target: z.number().int().min(40),
    strip: z
      .object({ prefix: z.array(z.string()).default([]), suffix: z.array(z.string()).default([]) })
      .strict()
      .default({ prefix: [], suffix: [] }),
    sources: z.array(z.string().url()).min(1),
    /** Ranked head and any answer that needs an explicit id, tier, fact or noFuzzy. */
    answers: z.array(AnswerFileSchema).min(12),
    /** Long tail at the default tier. Each entry is "Display|alias|alias". */
    tail: z.array(z.string().min(1).max(400)).default([]),
    ambiguous: z.array(z.object({ text: z.string().min(1), answers: z.array(slug).min(2) }).strict()).default([]),
    notes: z.string().max(2000).optional(),
  })
  .strict();

export type AnswerFile = z.infer<typeof AnswerFileSchema>;
export type PromptFile = z.infer<typeof PromptFileSchema>;
export type AnswerRequestInput = z.infer<typeof AnswerRequestSchema>;
