import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { RequireAuth, useAuth } from "@/lib/auth";
import { PageShell } from "@/components/layout/Header";
import {
  Send, ArrowLeft, SquarePen, Palette, Check, X, Plus, Camera, Image as ImageIcon, Timer,
  Flag, Bell, BellOff, MoreVertical, Search, Mail, MailOpen, ShieldAlert,
} from "lucide-react";
import { useState, useEffect, useRef } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { callApi } from "@/lib/push";
import { ModerationSheet } from "@/components/social/ModerationSheet";
import {
  useConversations,
  conversationsKey,
  sortConversations,
  listTime,
  markConversationRead,
  updateConversationSettings,
  type ConversationItem,
} from "@/lib/conversations";
import {
  NormalMedia,
  ViewOnceTile,
  ViewOnceViewer,
  checkPickedFile,
  friendlyUploadError,
  prepareUpload,
} from "@/components/social/PrivateMedia";

export const Route = createFileRoute("/chat")({
  head: () => ({ meta: [{ title: "Messages — TORQUE" }] }),
  validateSearch: z.object({ with: z.string().optional() }),
  component: () => <RequireAuth><ChatPage /></RequireAuth>,
});

// Fonds d'écran disponibles (les clés doivent rester identiques à celles du script SQL).
const WALLPAPERS: Record<string, { label: string; css: string }> = {
  default: { label: "Classique", css: "none" },
  midnight: { label: "Minuit", css: "linear-gradient(160deg,#0b1020 0%,#16233f 100%)" },
  carbon: { label: "Carbone", css: "repeating-linear-gradient(45deg,#0c0c0f 0 6px,#14141a 6px 12px)" },
  sunset: { label: "Sunset", css: "linear-gradient(160deg,#1b0f1f 0%,#4a1d3a 55%,#a8442b 100%)" },
  circuit: {
    label: "Circuit",
    css: "linear-gradient(115deg,transparent 0 46%,rgba(0,122,255,.2) 46% 54%,transparent 54% 100%),linear-gradient(160deg,#08080c,#10131c)",
  },
  neon: {
    label: "Néon",
    css: "radial-gradient(circle at 20% 10%,rgba(0,122,255,.35),transparent 45%),radial-gradient(circle at 85% 90%,rgba(168,85,247,.3),transparent 45%),linear-gradient(#07070b,#07070b)",
  },
  forest: { label: "Forêt", css: "linear-gradient(160deg,#07140f 0%,#0f2a1e 100%)" },
  steel: { label: "Acier", css: "linear-gradient(160deg,#101216 0%,#2a2f38 100%)" },
};

function startOfDay(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

function dayLabel(iso: string) {
  const d = new Date(iso);
  const diff = Math.round((startOfDay(new Date()) - startOfDay(d)) / 86400000);
  if (diff === 0) return "Aujourd'hui";
  if (diff === 1) return "Hier";
  return d.toLocaleDateString("fr-BE", { weekday: "long", day: "numeric", month: "long" });
}

function timeLabel(iso: string) {
  return new Date(iso).toLocaleTimeString("fr-BE", { hour: "2-digit", minute: "2-digit" });
}

function Avatar({ profile, size = 40 }: { profile: any; size?: number }) {
  const label = (profile?.display_name ?? profile?.username ?? "?").slice(0, 2).toUpperCase();
  return profile?.avatar_url ? (
    <img
      src={profile.avatar_url}
      alt=""
      style={{ width: size, height: size }}
      className="rounded-full object-cover flex-shrink-0 border border-white/10"
    />
  ) : (
    <div
      style={{ width: size, height: size }}
      className="rounded-full bg-gradient-to-br from-primary to-primary/40 flex items-center justify-center font-bold text-xs flex-shrink-0"
    >
      {label}
    </div>
  );
}

type ChatTab = "all" | "unread" | "favorites";

function SheetAction({
  icon: Icon,
  label,
  onClick,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="w-full flex items-center gap-3 px-3 py-3 rounded-xl hover:bg-white/5 active:bg-white/10 transition text-left text-sm font-medium"
    >
      <Icon className="w-5 h-5 text-primary" />
      {label}
    </button>
  );
}

function ChatPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const { with: withUserId } = Route.useSearch();
  const navigate = Route.useNavigate();
  // Un lien "Message" depuis un profil (?with=user_id) ouvre directement la conversation,
  // même si aucun message n'a encore été échangé avec cette personne.
  const [selectedUserId, setSelectedUserId] = useState<string | null>(withUserId ?? null);
  const [tab, setTab] = useState<ChatTab>("all");
  const [search, setSearch] = useState("");
  const [menuFor, setMenuFor] = useState<ConversationItem | null>(null);

  useEffect(() => {
    if (withUserId) setSelectedUserId(withUserId);
  }, [withUserId]);

  // Liste des conversations : une ligne par personne, avec non lus, favoris et sourdine
  const { data: conversations = [] } = useConversations();

  const listKey = conversationsKey(user?.id);

  const settingMutation = useMutation({
    mutationFn: (v: {
      otherId: string;
      patch: { pinned?: boolean; muted?: boolean; marked_unread?: boolean };
    }) => updateConversationSettings(user!.id, v.otherId, v.patch),
    onMutate: async (v) => {
      await qc.cancelQueries({ queryKey: listKey });
      const previous = qc.getQueryData<ConversationItem[]>(listKey);
      if (previous) {
        qc.setQueryData<ConversationItem[]>(
          listKey,
          sortConversations(
            previous.map((c) =>
              c.other_id === v.otherId
                ? {
                    ...c,
                    ...v.patch,
                    unread_count:
                      v.patch.marked_unread === true && c.unread_count === 0 ? 1 : c.unread_count,
                  }
                : c
            )
          )
        );
      }
      return { previous };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.previous) qc.setQueryData(listKey, ctx.previous);
      toast.error("Action impossible, réessaie.");
    },
    onSettled: () => qc.invalidateQueries({ queryKey: listKey }),
  });

  const readMutation = useMutation({
    mutationFn: (otherId: string) => markConversationRead(otherId),
    onSettled: () => qc.invalidateQueries({ queryKey: listKey }),
  });

  if (selectedUserId) {
    return (
      <Conversation
        myId={user!.id}
        otherId={selectedUserId}
        onBack={() => {
          setSelectedUserId(null);
          navigate({ search: {} });
          qc.invalidateQueries({ queryKey: listKey });
        }}
      />
    );
  }

  const unreadCount = conversations.filter((c) => c.unread_count > 0).length;
  const term = search.trim().toLowerCase();
  const visible = conversations.filter((c) => {
    if (tab === "unread" && c.unread_count === 0) return false;
    if (tab === "favorites" && !c.pinned) return false;
    if (term) {
      const name = (c.profile?.display_name ?? "").toLowerCase();
      const handle = (c.profile?.username ?? "").toLowerCase();
      if (!name.includes(term) && !handle.includes(term)) return false;
    }
    return true;
  });

  const tabs: { key: ChatTab; label: string }[] = [
    { key: "all", label: "Tous" },
    { key: "unread", label: unreadCount > 0 ? `Non lus (${unreadCount})` : "Non lus" },
    { key: "favorites", label: "Favoris" },
  ];

  const emptyMessage =
    term !== ""
      ? { title: "Aucun résultat", text: "Aucune conversation ne correspond à ta recherche." }
      : tab === "unread"
        ? { title: "Tout est lu", text: "Rien dans le rétroviseur : tu es à jour. 🏁" }
        : { title: "Aucun favori", text: "Ouvre les options ⋯ d'une conversation pour la mettre en favori : elle restera en pole position." };

  return (
    <PageShell>
      <div className="max-w-2xl mx-auto">
        <div className="px-4 py-3 border-b border-white/5 flex items-center justify-between">
          <h1 className="text-lg font-bold">Messages</h1>
          <Link
            to={"/search-users" as any}
            className="p-2 hover:bg-white/5 rounded-full transition"
            aria-label="Nouveau message"
          >
            <SquarePen className="w-5 h-5" />
          </Link>
        </div>

        {conversations.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-24 px-8 text-center gap-3">
            <p className="text-lg font-bold">Aucun message</p>
            <p className="text-sm text-muted-foreground">
              Trouve des passionnés et lance la discussion : rasso, mécanique, bons plans…
            </p>
            <Link
              to={"/search-users" as any}
              className="mt-2 px-6 py-2.5 bg-primary text-primary-foreground rounded-full font-semibold text-sm"
            >
              Trouver des membres
            </Link>
          </div>
        ) : (
          <>
            <div className="px-4 pt-3 pb-2 space-y-2">
              {conversations.length > 5 && (
                <div className="relative">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Rechercher une conversation"
                    className="w-full bg-white/5 rounded-full pl-9 pr-4 py-2 text-sm outline-none focus:ring-1 focus:ring-primary/60"
                  />
                </div>
              )}
              <div className="flex gap-2">
                {tabs.map((t) => (
                  <button
                    key={t.key}
                    onClick={() => setTab(t.key)}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold transition ${
                      tab === t.key
                        ? "bg-primary text-primary-foreground"
                        : "bg-white/5 text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {visible.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 px-8 text-center gap-2">
                <p className="text-base font-bold">{emptyMessage.title}</p>
                <p className="text-sm text-muted-foreground">{emptyMessage.text}</p>
              </div>
            ) : (
              <div className="divide-y divide-white/5">
                {visible.map((conv) => {
                  const unread = conv.unread_count > 0;
                  const name = conv.profile?.display_name ?? conv.profile?.username ?? "Membre";
                  const preview = conv.last_has_media
                    ? conv.last_media_type === "video"
                      ? "Vidéo"
                      : "Photo"
                    : (conv.last_content ?? "");
                  return (
                    <div key={conv.other_id} className="flex items-center hover:bg-white/5 transition">
                      <button
                        onClick={() => setSelectedUserId(conv.other_id)}
                        className="flex-1 min-w-0 flex items-center gap-3 pl-4 pr-2 py-3 text-left"
                      >
                        <div className="relative flex-shrink-0">
                          <Avatar profile={conv.profile} size={48} />
                          {unread && !conv.muted && (
                            <span className="absolute -top-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-primary border-2 border-background" />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5">
                            <p className={`text-sm truncate ${unread ? "font-bold" : "font-semibold"}`}>{name}</p>
                            {conv.pinned && <Flag className="w-3 h-3 text-primary flex-shrink-0" />}
                            {conv.muted && <BellOff className="w-3 h-3 text-muted-foreground flex-shrink-0" />}
                          </div>
                          <p
                            className={`text-xs truncate mt-0.5 ${
                              unread ? "text-foreground font-medium" : "text-muted-foreground"
                            }`}
                          >
                            {conv.last_sender_id === user!.id ? "Toi : " : ""}
                            {preview}
                          </p>
                        </div>
                        <div className="flex flex-col items-end gap-1 flex-shrink-0">
                          <span
                            className={`text-[11px] ${
                              unread && !conv.muted ? "text-primary font-semibold" : "text-muted-foreground"
                            }`}
                          >
                            {listTime(conv.last_created_at)}
                          </span>
                          {unread && (
                            <span
                              className={`min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-bold flex items-center justify-center ${
                                conv.muted ? "bg-white/15 text-foreground" : "bg-primary text-primary-foreground"
                              }`}
                            >
                              {conv.unread_count > 99 ? "99+" : conv.unread_count}
                            </span>
                          )}
                        </div>
                      </button>
                      <button
                        onClick={() => setMenuFor(conv)}
                        aria-label="Options de la conversation"
                        className="p-3 text-muted-foreground hover:text-foreground transition"
                      >
                        <MoreVertical className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>

      {menuFor && (
        <div
          className="fixed inset-0 z-[60] flex items-end justify-center bg-black/60"
          onClick={() => setMenuFor(null)}
        >
          <div
            className="w-full max-w-2xl rounded-t-3xl bg-card border-t border-white/10 p-4 space-y-1"
            style={{ paddingBottom: "max(2rem, env(safe-area-inset-bottom))" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 px-2 pb-3 mb-2 border-b border-white/5">
              <Avatar profile={menuFor.profile} size={36} />
              <p className="font-semibold text-sm truncate">
                {menuFor.profile?.display_name ?? menuFor.profile?.username ?? "Membre"}
              </p>
            </div>
            <SheetAction
              icon={Flag}
              label={menuFor.pinned ? "Retirer des favoris" : "Ajouter aux favoris"}
              onClick={() => {
                settingMutation.mutate({ otherId: menuFor.other_id, patch: { pinned: !menuFor.pinned } });
                setMenuFor(null);
              }}
            />
            <SheetAction
              icon={menuFor.muted ? Bell : BellOff}
              label={menuFor.muted ? "Réactiver les notifications" : "Mettre en sourdine"}
              onClick={() => {
                settingMutation.mutate({ otherId: menuFor.other_id, patch: { muted: !menuFor.muted } });
                setMenuFor(null);
              }}
            />
            {menuFor.unread_count > 0 ? (
              <SheetAction
                icon={MailOpen}
                label="Marquer comme lu"
                onClick={() => {
                  readMutation.mutate(menuFor.other_id);
                  setMenuFor(null);
                }}
              />
            ) : (
              <SheetAction
                icon={Mail}
                label="Marquer comme non lu"
                onClick={() => {
                  settingMutation.mutate({ otherId: menuFor.other_id, patch: { marked_unread: true } });
                  setMenuFor(null);
                }}
              />
            )}
          </div>
        </div>
      )}
    </PageShell>
  );
}

function Conversation({
  myId,
  otherId,
  onBack,
}: {
  myId: string;
  otherId: string;
  onBack: () => void;
}) {
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const [showWallpapers, setShowWallpapers] = useState(false);
  const [preview, setPreview] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const firstScroll = useRef(true);
  const [file, setFile] = useState<File | null>(null);
  const [filePreview, setFilePreview] = useState<string | null>(null);
  const [viewOnce, setViewOnce] = useState(false);
  const [showAttach, setShowAttach] = useState(false);
  const [viewer, setViewer] = useState<{ url: string; type: string } | null>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);

  // Messages reçus en direct (presque instantané), en plus de la vérification régulière
  useEffect(() => {
    const channel = supabase
      .channel(`dm-${myId}-${otherId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages", filter: `receiver_id=eq.${myId}` },
        () => {
          qc.invalidateQueries({ queryKey: ["messages", myId, otherId] });
          qc.invalidateQueries({ queryKey: ["conversations", myId] });
        }
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [myId, otherId, qc]);

  useEffect(() => {
    return () => {
      if (filePreview) URL.revokeObjectURL(filePreview);
    };
  }, [filePreview]);

  const viewsKey = ["message-views", myId];
  const { data: openedIds = [] } = useQuery({
    queryKey: viewsKey,
    refetchInterval: 20000,
    queryFn: async () => {
      const { data } = await supabase.from("message_views").select("message_id").eq("user_id", myId);
      return (data ?? []).map((v: any) => String(v.message_id));
    },
  });
  const opened = new Set(openedIds);

  const pickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    setShowAttach(false);
    if (!f) return;
    if (!(await checkPickedFile(f))) return;
    setFile(f);
    setFilePreview(URL.createObjectURL(f));
    setViewOnce(false);
  };

  const clearFile = () => {
    setFile(null);
    setFilePreview(null);
    setViewOnce(false);
  };

  const openViewOnce = async (m: any) => {
    try {
      const r = await callApi<{ url: string }>("dm-media-url", { message_id: m.id });
      setViewer({ url: r.url, type: m.media_type });
    } catch (e: any) {
      toast.error(e?.message ?? "Impossible d'ouvrir ce média");
    } finally {
      qc.invalidateQueries({ queryKey: viewsKey });
    }
  };

  // Une seule ligne par paire de personnes : on trie les deux identifiants (même ordre que dans la base).
  const [userA, userB] = [myId, otherId].sort();

  const { data: otherProfile } = useQuery({
    queryKey: ["profile", otherId],
    queryFn: async () => {
      const { data } = await supabase
        .from("profiles")
        .select("*")
        .eq("user_id", otherId)
        .maybeSingle();
      return data;
    },
  });

  const handle = otherProfile?.display_name ?? otherProfile?.username ?? "Membre";

  const { data: messages = [] } = useQuery({
    queryKey: ["messages", myId, otherId],
    refetchInterval: 10000,
    queryFn: async () => {
      // Les 200 derniers messages (rapide même sur une très longue discussion)
      const { data } = await supabase
        .from("messages")
        .select("*")
        .or(
          `and(sender_id.eq.${myId},receiver_id.eq.${otherId}),and(sender_id.eq.${otherId},receiver_id.eq.${myId})`
        )
        .order("created_at", { ascending: false })
        .limit(200);
      return (data ?? []).slice().reverse();
    },
  });

  const [showModeration, setShowModeration] = useState(false);

  // Conversation ouverte = lue (à l'ouverture, puis à chaque nouveau message reçu pendant qu'on la regarde)
  useEffect(() => {
    markConversationRead(otherId).then(() => {
      qc.invalidateQueries({ queryKey: conversationsKey(myId) });
    });
  }, [otherId, myId, messages.length, qc]);

  // Fond d'écran de la discussion (fond actif + éventuelle proposition en attente)
  const wallpaperKey = ["chat-wallpaper", userA, userB];
  const { data: wp } = useQuery({
    queryKey: wallpaperKey,
    refetchInterval: 15000,
    queryFn: async () => {
      const { data } = await supabase
        .from("chat_wallpapers")
        .select("*")
        .eq("user_a", userA)
        .eq("user_b", userB)
        .maybeSingle();
      return data;
    },
  });

  const activeKey = wp?.wallpaper && WALLPAPERS[wp.wallpaper] ? wp.wallpaper : "default";
  const pendingKey = wp?.proposed_wallpaper && WALLPAPERS[wp.proposed_wallpaper] ? wp.proposed_wallpaper : null;
  const proposedByMe = wp?.proposed_by === myId;
  const incoming = !!pendingKey && !proposedByMe;
  const shownKey = preview && incoming ? (pendingKey as string) : activeKey;

  useEffect(() => {
    setPreview(false);
  }, [pendingKey]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: firstScroll.current ? "auto" : "smooth" });
    if (messages.length > 0) firstScroll.current = false;
  }, [messages]);

  const send = useMutation({
    mutationFn: async () => {
      const caption = text.trim();
      if (!caption && !file) return;
      let mediaPath: string | null = null;
      let mediaType: "image" | "video" | null = null;

      if (file) {
        const { blob, ext, isVideo } = await prepareUpload(file);
        const path = `${myId}/${otherId}/${crypto.randomUUID()}.${ext}`;
        const { error: uploadError } = await supabase.storage
          .from("chat-media")
          .upload(path, blob, { contentType: blob.type || file.type || undefined, upsert: false });
        if (uploadError) throw uploadError;
        mediaPath = path;
        mediaType = isVideo ? "video" : "image";
      }

      const { error } = await supabase.from("messages").insert({
        sender_id: myId,
        receiver_id: otherId,
        content: caption || null,
        media_path: mediaPath,
        media_type: mediaType,
        view_once: !!mediaPath && viewOnce,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      setText("");
      clearFile();
      qc.invalidateQueries({ queryKey: ["messages", myId, otherId] });
      qc.invalidateQueries({ queryKey: ["conversations", myId] });
    },
    onError: (e: any) => toast.error(friendlyUploadError(e)),
  });

  const propose = useMutation({
    mutationFn: async (key: string) => {
      const { error } = await supabase.rpc("propose_wallpaper", { p_other: otherId, p_wallpaper: key });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(`Proposition envoyée à ${handle}. Le fond changera s'il accepte.`);
      setShowWallpapers(false);
      qc.invalidateQueries({ queryKey: wallpaperKey });
    },
    onError: (e: any) => toast.error(e?.message ?? "Impossible de proposer ce fond"),
  });

  const answer = useMutation({
    mutationFn: async (accept: boolean) => {
      const { error } = await supabase.rpc("answer_wallpaper", { p_other: otherId, p_accept: accept });
      if (error) throw error;
      return accept;
    },
    onSuccess: (accept) => {
      if (incoming) toast.success(accept ? "Nouveau fond activé 🎨" : "Proposition refusée");
      qc.invalidateQueries({ queryKey: wallpaperKey });
    },
    onError: (e: any) => toast.error(e?.message ?? "Action impossible"),
  });

  return (
    <div className="h-[100dvh] bg-background flex flex-col">
      {/* En-tête */}
      <header className="shrink-0 border-b border-white/5 bg-background/90 backdrop-blur-md pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 px-3">
        <div className="max-w-2xl mx-auto flex items-center gap-2">
          <button
            onClick={onBack}
            aria-label="Retour"
            className="w-10 h-10 rounded-full bg-white/5 hover:bg-white/10 active:scale-95 flex items-center justify-center transition flex-shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <Link
            to="/u/$username"
            params={{ username: otherProfile?.username ?? otherId }}
            className="flex items-center gap-3 flex-1 min-w-0 rounded-xl px-1.5 py-1 hover:bg-white/5 transition"
          >
            <Avatar profile={otherProfile} size={40} />
            <div className="min-w-0">
              <p className="font-bold text-sm truncate leading-tight">{handle}</p>
              {otherProfile?.username && (
                <p className="text-xs text-muted-foreground truncate leading-tight">@{otherProfile.username}</p>
              )}
            </div>
          </Link>
          <button
            onClick={() => setShowWallpapers(true)}
            aria-label="Fond d'écran de la discussion"
            className="w-10 h-10 rounded-full bg-white/5 hover:bg-white/10 active:scale-95 flex items-center justify-center transition flex-shrink-0"
          >
            <Palette className="w-5 h-5" />
          </button>
          <button
            onClick={() => setShowModeration(true)}
            aria-label="Signaler ou bloquer"
            className="w-10 h-10 rounded-full bg-white/5 hover:bg-white/10 active:scale-95 flex items-center justify-center transition flex-shrink-0"
          >
            <ShieldAlert className="w-5 h-5" />
          </button>
        </div>
      </header>
      {showModeration && (
        <ModerationSheet
          target={{ type: "profile", id: otherId, userId: otherId, handle: otherProfile?.username ?? String(handle) }}
          onClose={() => setShowModeration(false)}
          onBlockChanged={onBack}
        />
      )}

      {/* Zone de messages avec fond d'écran */}
      <div
        className="flex-1 min-h-0 relative"
        style={{ backgroundImage: WALLPAPERS[shownKey].css }}
      >
        {incoming && (
          <div className="absolute top-3 inset-x-3 z-10">
            <div className="max-w-2xl mx-auto flex items-center gap-3 rounded-2xl bg-[#12151c]/95 border border-white/10 backdrop-blur p-3 shadow-lg">
              <button
                onClick={() => setPreview((p) => !p)}
                className="w-10 h-12 rounded-lg border border-white/10 bg-background flex-shrink-0 flex items-end justify-center pb-0.5"
                style={{ backgroundImage: WALLPAPERS[pendingKey as string].css }}
                aria-label="Aperçu du fond"
              >
                <span className="text-[9px] font-semibold bg-black/60 rounded px-1">
                  {preview ? "Retour" : "Aperçu"}
                </span>
              </button>
              <p className="flex-1 text-sm leading-tight">
                <span className="font-semibold">{handle}</span> propose le fond «&nbsp;
                {WALLPAPERS[pendingKey as string].label}&nbsp;»
              </p>
              <button
                onClick={() => answer.mutate(false)}
                disabled={answer.isPending}
                className="px-3 py-2 rounded-full text-xs font-semibold bg-white/10 hover:bg-white/15 transition disabled:opacity-50"
              >
                Refuser
              </button>
              <button
                onClick={() => answer.mutate(true)}
                disabled={answer.isPending}
                className="px-3 py-2 rounded-full text-xs font-semibold bg-primary text-primary-foreground transition disabled:opacity-50"
              >
                Accepter
              </button>
            </div>
          </div>
        )}

        {!!pendingKey && proposedByMe && (
          <div className="absolute top-3 inset-x-3 z-10">
            <div className="max-w-2xl mx-auto flex items-center gap-3 rounded-2xl bg-[#12151c]/95 border border-white/10 backdrop-blur px-4 py-2.5 shadow-lg">
              <p className="flex-1 text-xs text-muted-foreground">
                En attente de la réponse de {handle} pour le fond «&nbsp;{WALLPAPERS[pendingKey].label}&nbsp;»
              </p>
              <button
                onClick={() => answer.mutate(false)}
                disabled={answer.isPending}
                className="px-3 py-1.5 rounded-full text-xs font-semibold bg-white/10 hover:bg-white/15 transition disabled:opacity-50"
              >
                Annuler
              </button>
            </div>
          </div>
        )}

        <div className={`h-full overflow-y-auto px-3 pb-4 ${pendingKey ? "pt-20" : "pt-4"}`}>
          <div className="max-w-2xl mx-auto">
            {messages.length === 0 && (
              <p className="text-center text-sm text-muted-foreground py-16">
                Dis bonjour à {handle} 👋
              </p>
            )}
            {messages.map((msg: any, i: number) => {
              const isMine = msg.sender_id === myId;
              const prev = messages[i - 1];
              const showDay = !prev || dayLabel(prev.created_at) !== dayLabel(msg.created_at);
              const grouped = !!prev && prev.sender_id === msg.sender_id && !showDay;
              return (
                <div key={msg.id}>
                  {showDay && (
                    <div className="flex justify-center my-4">
                      <span className="text-[11px] font-semibold text-muted-foreground bg-black/40 backdrop-blur rounded-full px-3 py-1 capitalize">
                        {dayLabel(msg.created_at)}
                      </span>
                    </div>
                  )}
                  <div className={`flex ${isMine ? "justify-end" : "justify-start"} ${grouped ? "mt-0.5" : "mt-2"}`}>
                    <div className={`max-w-[78%] flex flex-col ${isMine ? "items-end" : "items-start"}`}>
                      {msg.media_path && (
                        <div className="mb-1">
                          {msg.view_once ? (
                            <ViewOnceTile
                              mine={isMine}
                              opened={opened.has(String(msg.id))}
                              type={msg.media_type}
                              onOpen={() => openViewOnce(msg)}
                            />
                          ) : (
                            <NormalMedia action="dm-media-url" messageId={String(msg.id)} type={msg.media_type} />
                          )}
                        </div>
                      )}
                      {msg.content ? (
                        <div
                          className={`px-3.5 py-2 rounded-2xl text-[15px] leading-snug shadow-sm break-words ${
                            isMine
                              ? "bg-primary text-primary-foreground rounded-br-md"
                              : "bg-[#1a1d24] border border-white/5 text-foreground rounded-bl-md"
                          }`}
                        >
                          <span className="whitespace-pre-wrap">{msg.content}</span>
                          <span
                            className={`ml-2 text-[10px] align-bottom whitespace-nowrap ${
                              isMine ? "text-white/60" : "text-muted-foreground"
                            }`}
                          >
                            {timeLabel(msg.created_at)}
                          </span>
                        </div>
                      ) : (
                        <span className="text-[10px] text-muted-foreground mx-1">{timeLabel(msg.created_at)}</span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
            <div ref={bottomRef} />
          </div>
        </div>
      </div>

      {/* Zone de saisie */}
      <div className="shrink-0 border-t border-white/5 bg-background/90 backdrop-blur-md px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="max-w-2xl mx-auto">
          {file && filePreview && (
            <div className="flex items-center gap-3 mb-3 p-2.5 rounded-2xl bg-white/5 border border-white/10">
              {file.type.startsWith("video/") ? (
                <video src={filePreview} muted className="w-14 h-14 rounded-xl object-cover bg-black" />
              ) : (
                <img src={filePreview} alt="" className="w-14 h-14 rounded-xl object-cover" />
              )}
              <div className="flex-1 min-w-0">
                <p className="text-xs font-semibold truncate">{file.type.startsWith("video/") ? "Vidéo prête" : "Photo prête"}</p>
                <div className="flex gap-2 mt-1.5">
                  <button
                    onClick={() => setViewOnce(false)}
                    className={`px-3 py-1 rounded-full text-[11px] font-semibold border transition ${
                      !viewOnce ? "bg-primary/20 border-primary/40 text-primary" : "bg-white/5 border-white/10 text-muted-foreground"
                    }`}
                  >
                    Normal
                  </button>
                  <button
                    onClick={() => setViewOnce(true)}
                    className={`px-3 py-1 rounded-full text-[11px] font-semibold border transition flex items-center gap-1 ${
                      viewOnce ? "bg-primary/20 border-primary/40 text-primary" : "bg-white/5 border-white/10 text-muted-foreground"
                    }`}
                  >
                    <Timer className="w-3 h-3" /> Vue unique
                  </button>
                </div>
              </div>
              <button onClick={clearFile} aria-label="Retirer" className="w-8 h-8 rounded-full hover:bg-white/10 flex items-center justify-center flex-shrink-0">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {showAttach && (
            <div className="flex gap-2 mb-3">
              <button
                onClick={() => galleryRef.current?.click()}
                className="flex-1 flex items-center justify-center gap-2 py-3 rounded-2xl bg-white/5 border border-white/10 text-sm font-semibold hover:bg-white/10 transition"
              >
                <ImageIcon className="w-4 h-4" /> Galerie
              </button>
              <button
                onClick={() => cameraRef.current?.click()}
                className="flex-1 flex items-center justify-center gap-2 py-3 rounded-2xl bg-white/5 border border-white/10 text-sm font-semibold hover:bg-white/10 transition"
              >
                <Camera className="w-4 h-4" /> Appareil photo
              </button>
            </div>
          )}

          <input ref={galleryRef} type="file" accept="image/*,video/*" className="hidden" onChange={pickFile} />
          <input ref={cameraRef} type="file" accept="image/*,video/*" capture="environment" className="hidden" onChange={pickFile} />

          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowAttach((v) => !v)}
              aria-label="Ajouter une photo ou une vidéo"
              className={`w-11 h-11 rounded-full flex items-center justify-center transition flex-shrink-0 ${
                showAttach ? "bg-primary text-primary-foreground" : "bg-white/5 hover:bg-white/10"
              }`}
            >
              <Plus className={`w-5 h-5 transition ${showAttach ? "rotate-45" : ""}`} />
            </button>
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && !send.isPending && send.mutate()}
              placeholder={file ? "Ajouter une légende..." : "Écrire un message..."}
              enterKeyHint="send"
              maxLength={2000}
              className="flex-1 bg-white/5 border border-white/10 rounded-full px-4 py-3 text-[16px] focus:outline-none focus:border-primary"
            />
            <button
              onClick={() => send.mutate()}
              disabled={(!text.trim() && !file) || send.isPending}
              aria-label="Envoyer"
              className="w-11 h-11 bg-primary rounded-full flex items-center justify-center disabled:opacity-40 active:scale-95 transition flex-shrink-0"
            >
              {send.isPending ? (
                <span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
              ) : (
                <Send className="w-4 h-4 text-white" />
              )}
            </button>
          </div>
        </div>
      </div>

      <ViewOnceViewer viewer={viewer} onClose={() => setViewer(null)} />

      {/* Choix du fond d'écran */}
      {showWallpapers && (
        <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center" role="dialog" aria-modal="true">
          <button
            className="absolute inset-0 bg-black/60"
            onClick={() => setShowWallpapers(false)}
            aria-label="Fermer"
          />
          <div className="relative w-full max-w-md bg-[#101319] border border-white/10 rounded-t-3xl sm:rounded-3xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
            <div className="flex items-center justify-between mb-1">
              <h2 className="font-bold">Fond d'écran</h2>
              <button
                onClick={() => setShowWallpapers(false)}
                aria-label="Fermer"
                className="w-8 h-8 rounded-full hover:bg-white/10 flex items-center justify-center transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-muted-foreground mb-4">
              Le fond change pour vous deux, seulement si {handle} accepte ta proposition.
            </p>
            <div className="grid grid-cols-4 gap-3">
              {Object.entries(WALLPAPERS).map(([key, w]) => {
                const isActive = key === activeKey;
                const isPending = key === pendingKey && proposedByMe;
                return (
                  <button
                    key={key}
                    onClick={() => !isActive && propose.mutate(key)}
                    disabled={propose.isPending}
                    className="flex flex-col items-center gap-1.5 group disabled:opacity-60"
                  >
                    <div
                      className={`relative w-full aspect-[3/4] rounded-xl border bg-background overflow-hidden flex items-center justify-center ${
                        isActive ? "border-primary" : "border-white/10 group-hover:border-white/30"
                      }`}
                      style={{ backgroundImage: w.css }}
                    >
                      {isActive && (
                        <span className="w-6 h-6 rounded-full bg-primary flex items-center justify-center">
                          <Check className="w-3.5 h-3.5 text-white" />
                        </span>
                      )}
                      {isPending && (
                        <span className="text-[9px] font-semibold bg-black/70 rounded px-1">En attente</span>
                      )}
                    </div>
                    <span className="text-[11px] text-muted-foreground group-hover:text-foreground transition">
                      {w.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
