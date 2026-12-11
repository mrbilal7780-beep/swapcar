import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";

export type ConversationProfile = {
  user_id: string;
  display_name: string | null;
  username: string | null;
  avatar_url: string | null;
};

export type ConversationItem = {
  other_id: string;
  last_message_id: string;
  last_content: string | null;
  last_has_media: boolean;
  last_media_type: string | null;
  last_sender_id: string;
  last_created_at: string;
  unread_count: number;
  pinned: boolean;
  muted: boolean;
  marked_unread: boolean;
  profile: ConversationProfile | null;
};

export const conversationsKey = (uid?: string) => ["conversations", uid] as const;

/** Favoris en premier, puis le plus récent. */
export function sortConversations(list: ConversationItem[]): ConversationItem[] {
  return [...list].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return new Date(b.last_created_at).getTime() - new Date(a.last_created_at).getTime();
  });
}

/** Nombre de conversations avec des messages non lus (hors sourdine). */
export function unreadConversationCount(list?: ConversationItem[]): number {
  return (list ?? []).filter((c) => !c.muted && c.unread_count > 0).length;
}

function startOfDay(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** Heure si c'est aujourd'hui, "Hier", jour de la semaine (< 7 jours), sinon date courte. */
export function listTime(iso: string): string {
  const d = new Date(iso);
  const diff = Math.round((startOfDay(new Date()) - startOfDay(d)) / 86400000);
  if (diff <= 0) return d.toLocaleTimeString("fr-BE", { hour: "2-digit", minute: "2-digit" });
  if (diff === 1) return "Hier";
  if (diff < 7) return d.toLocaleDateString("fr-BE", { weekday: "short" });
  return d.toLocaleDateString("fr-BE", { day: "2-digit", month: "2-digit" });
}

/**
 * Liste des conversations (calculée côté base : une ligne par personne, avec non lus,
 * favoris et sourdine). `listen: true` ajoute l'écoute en direct des nouveaux messages.
 */
export function useConversations(options: { listen?: boolean } = {}) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const uid = user?.id;

  const query = useQuery({
    queryKey: conversationsKey(uid),
    enabled: !!uid,
    staleTime: 10_000,
    refetchInterval: 60_000,
    queryFn: async (): Promise<ConversationItem[]> => {
      const { data, error } = await (supabase as any).rpc("my_conversations", { p_limit: 100 });
      if (error) throw error;
      const rows = (data ?? []) as Omit<ConversationItem, "profile">[];
      if (!rows.length) return [];
      const { data: profiles } = await supabase
        .from("profiles")
        .select("user_id, display_name, username, avatar_url")
        .in(
          "user_id",
          rows.map((r) => r.other_id)
        );
      const map = new Map((profiles ?? []).map((p: any) => [p.user_id, p as ConversationProfile]));
      return rows.map((r) => ({ ...r, profile: map.get(r.other_id) ?? null }));
    },
  });

  useEffect(() => {
    if (!options.listen || !uid) return;
    const channel = supabase
      .channel(`convos-${uid}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages", filter: `receiver_id=eq.${uid}` },
        () => {
          qc.invalidateQueries({ queryKey: conversationsKey(uid) });
        }
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [options.listen, uid, qc]);

  return query;
}

/** Marque la conversation comme lue (heure du serveur). */
export async function markConversationRead(otherId: string) {
  await (supabase as any).rpc("mark_conversation_read", { p_other: otherId });
}

/** Favori / sourdine / non lu. */
export async function updateConversationSettings(
  userId: string,
  otherId: string,
  patch: { pinned?: boolean; muted?: boolean; marked_unread?: boolean }
) {
  const { error } = await (supabase as any)
    .from("conversation_settings")
    .upsert(
      { user_id: userId, other_id: otherId, ...patch, updated_at: new Date().toISOString() },
      { onConflict: "user_id,other_id" }
    );
  if (error) throw error;
}
