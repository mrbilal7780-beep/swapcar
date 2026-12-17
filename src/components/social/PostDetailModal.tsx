import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft } from "lucide-react";
import { PostCard, type FeedPost } from "@/components/social/PostCard";

// Visionneuse plein écran (comme Instagram) pour une publication ou un réel ouvert depuis un profil :
// - occupe tout l'écran, média en grand, j'aime / commentaires / partage en dessous ;
// - se ferme avec la flèche retour, en glissant vers le bas, avec le bouton "retour" du téléphone
//   ou avec la touche Échap.
export function PostDetailModal({ post, onClose }: { post: FeedPost; onClose: () => void }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const startY = useRef<number | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [dragY, setDragY] = useState(0);
  const [dragging, setDragging] = useState(false);

  // Fermer = revenir en arrière dans l'historique (le bouton retour du téléphone fait pareil).
  const close = useCallback(() => {
    if (typeof window !== "undefined" && window.history.state?.torqueViewer) {
      window.history.back();
    } else {
      onCloseRef.current();
    }
  }, []);

  useEffect(() => {
    window.history.pushState({ torqueViewer: true }, "");
    const onPop = () => onCloseRef.current();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("popstate", onPop);
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("popstate", onPop);
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [close]);

  // Glisser vers le bas (depuis le haut du contenu) pour fermer
  const onTouchStart = (e: React.TouchEvent) => {
    if ((scrollRef.current?.scrollTop ?? 0) <= 0) {
      startY.current = e.touches[0].clientY;
      setDragging(true);
    }
  };
  const onTouchMove = (e: React.TouchEvent) => {
    if (startY.current == null) return;
    const dy = e.touches[0].clientY - startY.current;
    if (dy > 0) {
      setDragY(dy);
    } else {
      startY.current = null;
      setDragging(false);
      setDragY(0);
    }
  };
  const onTouchEnd = () => {
    const shouldClose = dragY > 110;
    startY.current = null;
    setDragging(false);
    setDragY(0);
    if (shouldClose) close();
  };

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[60] bg-black flex flex-col animate-in fade-in duration-200"
      style={{
        transform: dragY ? `translateY(${dragY}px)` : undefined,
        opacity: dragY ? Math.max(0.4, 1 - dragY / 500) : 1,
        transition: dragging ? "none" : "transform 0.2s ease, opacity 0.2s ease",
      }}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="flex items-center gap-2 px-2 pb-1 bg-black"
        style={{ paddingTop: "max(0.5rem, env(safe-area-inset-top))" }}
      >
        <button
          onClick={close}
          aria-label="Retour"
          className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-white/10 active:bg-white/20 transition"
        >
          <ArrowLeft className="w-6 h-6" />
        </button>
        <span className="font-semibold text-sm">{post.media_type === "video" ? "Réel" : "Publication"}</span>
      </div>

      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto overscroll-contain"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
      >
        <div className="max-w-lg mx-auto">
          <PostCard post={post} detail onDeleted={close} />
        </div>
      </div>
    </div>,
    document.body
  );
}
