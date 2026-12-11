import { Link } from "@tanstack/react-router";
import { Home, Map, Compass, PlusSquare, MessageCircle, User } from "lucide-react";
import { useConversations, unreadConversationCount } from "@/lib/conversations";

const tabs = [
  { to: "/feed", icon: Home, label: "Feed" },
  { to: "/map", icon: Map, label: "Carte" },
  { to: "/explore", icon: Compass, label: "Explorer" },
  { to: "/create-post", icon: PlusSquare, label: "Post" },
  { to: "/chat", icon: MessageCircle, label: "Messages" },
  { to: "/profile", icon: User, label: "Profil" },
];

export function BottomNav() {
  // Écoute en direct des nouveaux messages pour afficher la pastille "non lus"
  const { data: conversations } = useConversations({ listen: true });
  const unread = unreadConversationCount(conversations);

  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-50 border-t border-white/5 bg-background/80 backdrop-blur-md"
      style={{ paddingBottom: "max(0px, env(safe-area-inset-bottom))" }}
    >
      <div className="flex items-center justify-around max-w-2xl mx-auto">
        {tabs.map(({ to, icon: Icon, label }) => (
          <Link
            key={to}
            to={to as any}
            className="flex-1 py-3 px-2 flex flex-col items-center gap-0.5 text-xs font-semibold text-muted-foreground hover:text-foreground transition"
            activeProps={{
              className:
                "flex-1 py-3 px-2 flex flex-col items-center gap-0.5 text-xs font-semibold text-primary transition",
            }}
          >
            <span className="relative">
              <Icon className="w-6 h-6 [.text-primary_&]:drop-shadow-[0_0_8px_oklch(0.62_0.21_255_/_0.7)]" />
              {to === "/chat" && unread > 0 && (
                <span className="absolute -top-1 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-primary text-primary-foreground text-[10px] font-bold flex items-center justify-center">
                  {unread > 9 ? "9+" : unread}
                </span>
              )}
            </span>
            <span className="text-[10px]">{label}</span>
          </Link>
        ))}
      </div>
    </nav>
  );
}