import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useEntity } from "@/contexts/EntityContext";
import PageHeader from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { UserPlus, X } from "lucide-react";
import { ListBlockSkeleton } from "@/components/skeletons/PageSkeletons";
import { toast } from "sonner";
import type { app_role } from "@/types/db";
import { useTranslation } from "@/contexts/I18nContext";
import { track } from "@/lib/analytics/track";
import type { Tables } from "@/integrations/supabase/types";

type EntityUserRow = Pick<Tables<"entity_users">, "role" | "user_id"> & {
  profiles?: Pick<Tables<"profiles">, "email" | "full_name"> | null;
};
type InvitationRow = Tables<"invitations">;

function isValidEmail(v: string): boolean {
  const s = v.trim();
  if (!s) return false;
  // Basic, permissive check. Real validation happens server-side.
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
}

function inviteErrorMessage(
  err: unknown,
  t: (key: string, vars?: Record<string, string | number>) => string,
): string {
  const e = err as { code?: string; message?: string } | null;
  const code = e?.code ?? null;
  const msg = (e?.message ?? "").toLowerCase();

  if (msg.includes("invitation_quota_exceeded")) {
    return t("users.inviteErrorQuota");
  }

  if (code === "23505") return t("users.inviteErrorDuplicate");

  if (code === "42501" || msg.includes("row level security") || msg.includes("permission denied")) {
    return t("users.inviteErrorNoRights");
  }

  return t("users.inviteErrorGeneric");
}

export default function Users() {
  const { currentEntity } = useEntity();
  const { t } = useTranslation();
  const [members, setMembers] = useState<EntityUserRow[]>([]);
  const [invites, setInvites] = useState<InvitationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<app_role>("viewer");

  const load = useCallback(async () => {
    if (!currentEntity) return;
    setLoading(true);
    const [{ data: m }, { data: i }] = await Promise.all([
      supabase.from("entity_users").select("role, user_id, profiles:user_id(email, full_name)").eq("entity_id", currentEntity.id),
      supabase.from("invitations").select("*").eq("entity_id", currentEntity.id).eq("status", "pending"),
    ]);
    setMembers((m ?? []) as EntityUserRow[]); setInvites((i ?? []) as InvitationRow[]); setLoading(false);
  }, [currentEntity]);
  useEffect(() => { load(); }, [load]);

  const invite = async () => {
    if (!currentEntity) return;
    if (!email.trim()) return;
    if (!isValidEmail(email)) {
      toast.error(t("users.inviteEmailInvalid"));
      return;
    }
    const currentUserRole = currentEntity.role ?? "viewer";
    if (currentUserRole !== "owner" && role === "owner") {
      toast.error(t("users.inviteOwnerNotAllowed"));
      return;
    }
    const { error } = await supabase.from("invitations").insert({
      entity_id: currentEntity.id, email: email.trim(), role, invited_by: (await supabase.auth.getUser()).data.user!.id,
    });
    if (error) return toast.error(inviteErrorMessage(error, t));
    void track("invite.sent", { role });
    toast.success(t("users.inviteCreated"));
    setOpen(false); setEmail(""); load();
  };

  const revoke = async (id: string) => {
    await supabase.from("invitations").update({ status: "revoked" }).eq("id", id);
    load();
  };

  return (
    <div className="space-y-4">
      <PageHeader title={t("users.title")} back onAdd={() => setOpen(true)} addLabel={t("users.invite")} />
      {loading ? (
        <div className="space-y-4">
          <div className="space-y-2">
            <Skeleton className="h-4 w-28" />
            <ListBlockSkeleton rows={4} height={72} minHeight={200} />
          </div>
          <div className="space-y-2">
            <Skeleton className="h-4 w-36" />
            <ListBlockSkeleton rows={2} height={72} minHeight={120} />
          </div>
        </div>
      ) :
       <>
         <section>
           <h2 className="mb-2 text-sm font-semibold text-muted-foreground">{t("users.members")}</h2>
           <ul className="card-surface divide-y divide-border/60">
             {members.map((m) => (
               <li key={m.user_id} className="flex items-center justify-between p-4">
                 <div>
                   <div className="font-semibold">{m.profiles?.full_name ?? m.profiles?.email ?? t("users.memberFallback")}</div>
                   <div className="text-xs text-muted-foreground">{m.profiles?.email}</div>
                 </div>
                 <span className="stat-pill bg-primary-soft text-primary">{t(`users.roles.${m.role}`)}</span>
               </li>
             ))}
           </ul>
         </section>
         {invites.length > 0 && (
           <section>
             <h2 className="mb-2 text-sm font-semibold text-muted-foreground">{t("users.pendingInvites")}</h2>
             <ul className="card-surface divide-y divide-border/60">
               {invites.map((i) => (
                 <li key={i.id} className="flex items-center justify-between p-4">
                   <div>
                     <div className="font-semibold">{i.email}</div>
                     <div className="text-xs text-muted-foreground">{t(`users.roles.${i.role}`)}</div>
                   </div>
                   <Button variant="ghost" size="icon" onClick={() => revoke(i.id)} aria-label={t("common.delete")}><X className="h-4 w-4"/></Button>
                 </li>
               ))}
             </ul>
           </section>
         )}
       </>}

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" className="rounded-t-3xl">
          <SheetHeader><SheetTitle>{t("users.inviteMember")}</SheetTitle></SheetHeader>
          <div className="space-y-3 py-4">
            <div className="space-y-1.5">
              <Label>{t("common.email")}</Label>
              <Input type="email" value={email} onChange={(e)=>setEmail(e.target.value)} maxLength={200}/>
              <p className="text-[11px] text-muted-foreground">Expire après 14 jours.</p>
            </div>
            <div className="space-y-1.5"><Label>{t("users.role")}</Label>
              <Select value={role} onValueChange={(v)=>setRole(v as app_role)}>
                <SelectTrigger><SelectValue/></SelectTrigger>
                <SelectContent>
                  {(currentEntity?.role ?? "viewer") === "owner" && (
                    <SelectItem value="owner">{t("users.roles.owner")}</SelectItem>
                  )}
                  <SelectItem value="manager">{t("users.roles.manager")}</SelectItem>
                  <SelectItem value="accountant">{t("users.roles.accountant")}</SelectItem>
                  <SelectItem value="viewer">{t("users.roles.viewer")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <Button className="w-full rounded-xl" onClick={invite}><UserPlus className="mr-2 h-4 w-4"/>{t("users.sendInvite")}</Button>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
