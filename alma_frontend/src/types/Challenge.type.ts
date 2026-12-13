export type ChallengeMode = "mcq" | "coding" | "bug_hunt";
export type ChallengeLanguage = "python" | "javascript";
export type ChallengeDifficulty = "easy" | "medium" | "hard";
export type ChallengeState = "generating" | "invited" | "waiting" | "countdown" | "active" | "intermission" | "completed" | "cancelled" | "declined" | "expired" | "failed";
export type LiveConnection = "connecting" | "connected" | "reconnecting" | "polling" | "offline";

export interface ChallengeParticipant {
  id: string;
  name: string;
  student_code: string | null;
  profile_image: string | null;
  ready: boolean;
  online: boolean;
}
export interface ChallengeSettings {
  mode: ChallengeMode;
  language: ChallengeLanguage;
  topic: string;
  difficulty: ChallengeDifficulty;
  adaptive: boolean;
  rounds: 3 | 5 | 7;
  round_seconds: number;
  source: "trial" | "ai";
  format?: "single" | "best_of_three";
}
export interface SandboxEvaluation {
  passed: boolean;
  passed_tests: number;
  total_tests: number;
  execution_ms: number;
  error: string | null;
  public_results: Array<{ args: unknown[]; expected: unknown; actual: unknown; passed: boolean }>;
}
export interface ChallengeQuestion {
  id: string;
  type: ChallengeMode;
  topic: string;
  title: string;
  prompt: string;
  code?: string;
  options?: string[];
  starter_code?: string;
  examples?: Array<{ args: unknown[]; expected: unknown }>;
  total_tests?: number;
  correct_index?: number;
  explanation?: string;
  bug_description?: string;
}
export interface ChallengeRoom {
  id: string;
  revision: number;
  state: ChallengeState;
  host_id: string;
  invitee_id: string;
  me_id: string;
  participants: ChallengeParticipant[];
  settings: ChallengeSettings;
  scores: Record<string, number>;
  current_round: number;
  winner_id: string | null;
  reason: string | null;
  created_at: string;
  phase_ends_at: string;
  server_time: string;
  xp_earned: number;
  generation?: { step: string; message: string } | null;
  series_id?: string | null;
  series_game?: number | null;
  series?: RivalrySeries;
  league_id?: string | null;
  league_name?: string | null;
  question?: ChallengeQuestion | null;
  my_answer?: { option_index: number; passed: boolean } | null;
  my_submission?: { request_id: string; status: "running" | "finished" | "error"; evaluation?: SandboxEvaluation; error?: string } | null;
  my_attempts?: number;
  round_winner_id?: string | null;
  round_reason?: string | null;
  round_results?: Array<{ index: number; winner_id: string | null; started_at: string | null; ended_at: string | null; reason: string | null; question?: ChallengeQuestion }>;
}
export interface ChallengeFeed {
  challenges: ChallengeRoom[];
  league_invitations?: Array<{ id: string; name: string; owner_name: string }>;
  league_invitation_count?: number;
  server_time: string;
}
export interface ChallengeCatalog {
  topics: Array<{ id: string; title: string; description: string }>;
  friends: Array<ChallengeParticipant & { recommended_difficulty: ChallengeDifficulty }>;
  coding_languages: ChallengeLanguage[];
  mcq_languages: ChallengeLanguage[];
  points_per_round: number;
  xp_per_point: number;
  recommended_difficulty: ChallengeDifficulty;
  ai_available: boolean;
  leagues?: Array<{ id: string; name: string; member_ids: string[] }>;
  modes?: ChallengeMode[];
  rivalries_available?: boolean;
}

export interface RivalryWeek {
  key: string;
  current_key: string;
  starts_at: string;
  ends_at: string;
  previous_key: string;
}
export interface LeagueStanding {
  id: string;
  name: string;
  student_code: string | null;
  rank: number;
  points: number;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  round_points: number;
  round_difference: number;
}
export interface RivalryLeague {
  id: string;
  name: string;
  state: "active" | "archived";
  owner_id: string;
  me_id: string;
  my_status: "accepted" | "invited" | "declined";
  members: Array<{ id: string; name: string; student_code: string | null; status: "accepted" | "invited" | "declined" }>;
  created_at: string;
  rules: { win_points: number; draw_points: number; opponent_limit: number };
  week: RivalryWeek;
  standings: LeagueStanding[];
}
export interface RivalrySeries {
  id: string;
  revision: number;
  state: "active" | "completed" | "cancelled" | "expired";
  me_id: string;
  participants: Array<{ id: string; name: string; student_code: string | null }>;
  settings: ChallengeSettings;
  league_id: string | null;
  league_name: string | null;
  game_ids: string[];
  games: Array<{ id: string; number: number; state: "playing" | "completed" | "cancelled"; winner_id: string | null; scores: Record<string, number> }>;
  wins: Record<string, number>;
  round_scores: Record<string, number>;
  current_game_id: string;
  winner_id: string | null;
  reason: string | null;
  preparing_next: boolean;
  counts_for_league: boolean;
  next_game_ready: boolean;
  created_at: string;
  completed_at: string | null;
  expires_at: string;
}
export interface RivalryFeed {
  leagues: RivalryLeague[];
  series: RivalrySeries[];
  week: RivalryWeek;
  server_time: string;
}
