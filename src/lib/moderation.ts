import { useQuery, type QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";

export type ReportTargetType = "post" | "comment" | "profile" | "message" | "event";

export const REPORT_REASONS = [
  "Spam ou publicité",
  "Contenu inapproprié ou choquant",
  "Harcèlement ou propos haineux",
  "Fausse identité ou arnaque",
  "Autre",
] as const;

/** Identifiants des membres que j'ai bloqués ou qui m'ont bloqué (leurs contenus sont masqués). */
export function useBlockedIds() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["blocked-ids", user?.id],
    enabled: !!user,
    staleTime: 60_000,
    queryFn: async (): Promise<string[]> => {
      const { data, error } = await (supabase as any).rpc("blocked_user_ids");
      if (error) return [];
      return (data ?? []) as string[];
    },
  });
}

/** Est-ce que J'AI bloqué ce membre ? */
export function useIBlocked(targetUserId?: string) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["i-blocked", user?.id, targetUserId],
    enabled: !!user && !!targetUserId && user.id !== targetUserId,
    queryFn: async (): Promise<boolean> => {
      const { data } = await (supabase as any)
        .from("user_blocks")
        .select("blocked_id")
        .eq("blocker_id", user!.id)
        .eq("blocked_id", targetUserId)
        .maybeSingle();
      return !!data;
    },
  });
}

export async function blockMember(blockerId: string, blockedId: string) {
  const { error } = await (supabase as any)
    .from("user_blocks")
    .insert({ blocker_id: blockerId, blocked_id: blockedId });
  if (error && error.code !== "23505") throw error; // 23505 = déjà bloqué
}

export async function unblockMember(blockerId: string, blockedId: string) {
  const { error } = await (supabase as any)
    .from("user_blocks")
    .delete()
    .eq("blocker_id", blockerId)
    .eq("blocked_id", blockedId);
  if (error) throw error;
}

export async function reportContent(p: {
  reporterId: string;
  targetType: ReportTargetType;
  targetId: string;
  targetUserId?: string | null;
  reason: string;
  details?: string;
}) {
  const { error } = await (supabase as any).from("content_reports").insert({
    reporter_id: p.reporterId,
    target_type: p.targetType,
    target_id: p.targetId,
    target_user_id: p.targetUserId ?? null,
    reason: p.reason,
    details: p.details?.trim() ? p.details.trim().slice(0, 1000) : null,
  });
  if (error) throw error;
}

/** Après un blocage / déblocage : on recharge le fil, l'exploration et les messages. */
export function refreshAfterBlockChange(qc: QueryClient) {
  for (const key of [
    "blocked-ids",
    "i-blocked",
    "conversations",
    "reels",
    "feed-foryou",
    "feed-following",
    "explore-posts",
    "user-posts",
  ]) {
    qc.invalidateQueries({ queryKey: [key] });
  }
}
