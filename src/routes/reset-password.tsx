import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Eye, EyeOff, ArrowLeft } from "lucide-react";
import { VideoBackground } from "@/components/VideoBackground";

export const Route = createFileRoute("/reset-password")({
  head: () => ({ meta: [{ title: "Nouveau mot de passe — TORQUE" }] }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const navigate = useNavigate();
  const [ready, setReady] = useState(false);
  const [waited, setWaited] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // Le lien reçu par e-mail ouvre une session temporaire de récupération.
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY" || (event === "SIGNED_IN" && session)) setReady(true);
    });
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) setReady(true);
    });
    const timer = setTimeout(() => setWaited(true), 4000);
    return () => {
      sub.subscription.unsubscribe();
      clearTimeout(timer);
    };
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8) {
      toast.error("Ton mot de passe doit faire au moins 8 caractères.");
      return;
    }
    if (password !== confirm) {
      toast.error("Les deux mots de passe ne sont pas identiques.");
      return;
    }
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) {
      toast.error(
        /same/i.test(error.message)
          ? "Choisis un mot de passe différent de l'ancien."
          : "Erreur : " + error.message
      );
      return;
    }
    toast.success("Mot de passe modifié ! Bienvenue sur TORQUE.");
    navigate({ to: "/feed" });
  };

  const inputClass =
    "w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-foreground placeholder:text-muted-foreground text-sm focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary/50 transition backdrop-blur-sm";

  return (
    <div className="min-h-screen relative text-foreground flex flex-col overflow-hidden bg-background">
      <VideoBackground />
      <div className="relative z-10 flex-1 flex flex-col justify-center px-6 pt-8 pb-6">
        <div className="max-w-sm mx-auto w-full space-y-4">
          <Link to="/login" className="inline-flex items-center gap-2 text-sm text-muted-foreground">
            <ArrowLeft className="w-4 h-4" /> Retour à la connexion
          </Link>

          <h1 className="text-2xl font-black">Nouveau mot de passe</h1>

          {ready ? (
            <form onSubmit={submit} className="space-y-3">
              <div className="relative">
                <input
                  className={inputClass + " pr-11"}
                  type={show ? "text" : "password"}
                  placeholder="Nouveau mot de passe (8 caractères minimum)"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={busy}
                  autoComplete="new-password"
                />
                <button
                  type="button"
                  onClick={() => setShow(!show)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition"
                >
                  {show ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                </button>
              </div>
              <input
                className={inputClass}
                type={show ? "text" : "password"}
                placeholder="Confirme le mot de passe"
                required
                minLength={8}
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                disabled={busy}
                autoComplete="new-password"
              />
              <button
                type="submit"
                disabled={busy}
                className="w-full px-4 py-3 rounded-xl bg-gradient-to-r from-primary to-primary/80 text-primary-foreground font-semibold text-sm disabled:opacity-50 active:scale-95 transition duration-150"
              >
                {busy ? "Enregistrement..." : "Enregistrer le mot de passe"}
              </button>
            </form>
          ) : waited ? (
            <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-4 text-sm text-amber-200 space-y-2">
              <p>Ce lien est invalide ou a expiré. Redemande un e-mail depuis la page de connexion.</p>
              <Link to="/login" className="font-semibold text-amber-100 underline">
                Retour à la connexion
              </Link>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Vérification du lien...</p>
          )}
        </div>
      </div>
    </div>
  );
}
