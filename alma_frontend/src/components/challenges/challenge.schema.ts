import { z } from "zod";

export const challengeSchema = z.object({
  friend_id: z.string().regex(/^[a-f\d]{24}$/i, "Choose a friend to challenge."),
  mode: z.enum(["mcq", "coding", "bug_hunt"]),
  language: z.enum(["python", "javascript"]),
  topic: z.enum(["mixed", "variables", "conditionals", "loops", "functions", "arrays"]),
  difficulty: z.enum(["adaptive", "easy", "medium", "hard"]),
  rounds: z.union([z.literal(3), z.literal(5), z.literal(7)]),
  source: z.enum(["trial", "ai"]),
  format: z.enum(["single", "best_of_three"]).optional(),
  league_id: z.string().uuid().optional(),
});
export type ChallengeInput = z.infer<typeof challengeSchema>;
