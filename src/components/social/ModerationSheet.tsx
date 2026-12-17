import { useState } from "react";
import { createPortal } from "react-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Flag, ShieldOff, ShieldCheck, ChevronLeft } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import {
  REPORT_REASONS,
  blockMember,
  unblockMember,
  reportContent,
  refreshAfterBlockChange,
  useIBlocked,
  type ReportTargetType,
} from "@/lib/moderation";

export type ModerationTarget = {
  type: ReportTargetType;
  id: string;
  userId: string;
  handle: string;
};

type Step = "menu" | "report" | "block";

// Fenêtre "Signaler / Bloquer" (obligatoire pour les stores d'applications : contenu publié par des membres).
export function ModerationSheet({
  target,
  onClose,
  onBlockChanged,
}: {
  target: ModerationTarget;
  onClose: () => void;
  onBlockChanged?: () => void;
}) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const { data: iBlocked = false } = useIBlocked(target.userId);
  const [step, setStep] = useState<Step>("menu");
  const [reason, setReason] = useState<string>("");
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);

  if (typeof document === "undefined" || !user) return null;

  const what =
    target.type === "post"
      ? "cette publication"
      : target.type === "comment"
        ? "ce commentaire"
        : target.type === "message"
          ? "ce message"
          : target.type === "event"
            ? "ce rassemblement"
            : "ce profil";

  const sendReport = async () => {
    if (!reason) {
      toast.error("Choisis un motif.");
      return;
    }
    setBusy(true);
    try {
      await reportContent({
        reporterId: user.id,
        targetType: target.type,
        targetId: target.id,
        targetUserId: target.userId,
        reason,
        details,
      });
      toast.success("Merci, ton signalement a bien été envoyé. Nous allons l'examiner.");
      onClose();
    } catch {
      toast.error("Envoi impossible, réessaie.");
    } finally {
      setBusy(false);
    }
  };

  const toggleBlock = async () => {
    setBusy(true);
    try {
      if (iBlocked) {
        await unblockMember(user.id, target.userId);
        toast.success(`@${target.handle} est débloqué.`);
      } else {
        await blockMember(user.id, target.userId);
        toast.success(`@${target.handle} est bloqué. Vous ne verrez plus vos contenus.`);
      }
      refreshAfterBlockChange(qc);
      onBlockChanged?.();
      onClose();
    } catch {
      toast.error("Action impossible, réessaie.");
    } finally {
      setBusy(false);
    }
  };

  const rowClass =
    "w-full flex items-center gap-3 px-3 py-3 rounded-xl hover:bg-white/5 active:bg-white/10 transition text-left text-sm font-medium";

  return createPortal(
    <div className="fixed inset-0 z-[95] flex items-end justify-center bg-black/60" onClick={() => !busy && onClose()}>
      <div
        className="w-full max-w-lg rounded-t-3xl bg-[#101319] border-t border-white/10 p-4 space-y-1"
        style={{ paddingBottom: "max(1.5rem, env(safe-area-inset-bottom))" }}
        onClick={(e) => e.stopPropagation()}
      >
        {step === "menu" && (
          <>
            <p className="px-3 pb-2 text-xs text-muted-foreground">@{target.handle}</p>
            <button className={rowClass} onClick={() => setStep("report")}>
              <Flag className="w-5 h-5 text-primary" />
              Signaler {what}
            </button>
            {iBlocked ? (
              <button className={rowClass} onClick={toggleBlock} disabled={busy}>
                <ShieldCheck className="w-5 h-5 text-primary" />
                Débloquer @{target.handle}
              </button>
            ) : (
              <button className={`${rowClass} text-red-400`} onClick={() => setStep("block")}>
                <ShieldOff className="w-5 h-5" />
                Bloquer @{target.handle}
              </button>
            )}
            <button className={`${rowClass} text-muted-foreground`} onClick={onClose}>
              Annuler
            </button>
          </>
        )}

        {step === "report" && (
          <>
            <button className="flex items-center gap-1 px-2 pb-2 text-sm text-muted-foreground" onClick={() => setStep("menu")}>
              <ChevronLeft className="w-4 h-4" /> Retour
            </button>
            <p className="px-3 pb-1 font-semibold">Pourquoi signaler {what} ?</p>
            <div className="space-y-1">
              {REPORT_REASONS.map((r) => (
                <button
                  key={r}
                  onClick={() => setReason(r)}
                  className={`${rowClass} ${reason === r ? "bg-primary/15 text-primary" : ""}`}
                >
                  <span
                    className={`w-4 h-4 rounded-full border flex-shrink-0 ${
                      reason === r ? "bg-primary border-primary" : "border-white/30"
                    }`}
                  />
                  {r}
                </button>
              ))}
            </div>
            <textarea
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              rows={2}
              maxLength={1000}
              placeholder="Précisions (facultatif)"
              className="w-full mt-2 bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-primary resize-none"
            />
            <button
              onClick={sendReport}
              disabled={busy || !reason}
              className="w-full mt-2 py-3 rounded-xl bg-primary text-primary-foreground text-sm font-semibold disabled:opacity-50"
            >
              {busy ? "Envoi..." : "Envoyer le signalement"}
            </button>
          </>
        )}

        {step === "block" && (
          <>
            <p className="px-3 font-semibold">Bloquer @{target.handle} ?</p>
            <p className="px-3 pb-2 text-xs text-muted-foreground">
              Vous ne verrez plus vos publications respectives et vous ne pourrez plus vous écrire. Tu pourras le
              débloquer depuis son profil.
            </p>
            <div className="flex gap-2 pt-1">
              <button
                onClick={() => setStep("menu")}
                disabled={busy}
                className="flex-1 py-3 rounded-xl border border-white/10 bg-white/5 text-sm font-semibold disabled:opacity-50"
              >
                Annuler
              </button>
              <button
                onClick={toggleBlock}
                disabled={busy}
                className="flex-1 py-3 rounded-xl bg-red-600 text-white text-sm font-semibold disabled:opacity-60"
              >
                {busy ? "..." : "Bloquer"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body
  );
}
