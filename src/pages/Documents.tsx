import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useEntity } from "@/contexts/EntityContext";
import PageHeader from "@/components/PageHeader";
import EmptyState from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { FileCheck, FileText, FolderOpen, Loader2, Upload, Download, Trash2, Zap } from "lucide-react";
import { ListBlockSkeleton } from "@/components/skeletons/PageSkeletons";
import { toast } from "sonner";
import { useTranslation } from "@/contexts/I18nContext";
import type { Tables } from "@/integrations/supabase/types";
import { getFriendlyErrorMessage } from "@/lib/errors/friendlyError";

type DocumentRow = Tables<"documents"> & {
  properties?: Pick<Tables<"properties">, "name"> | null;
};
type PropertyPickRow = Pick<Tables<"properties">, "id" | "name">;

function documentErrorMessage(
  err: unknown,
  t: (key: string, vars?: Record<string, string | number>) => string,
): string {
  const e = err as { message?: string } | null;
  const msg = (e?.message ?? "").toLowerCase();
  if (msg.includes("document_quota_exceeded")) {
    return t("documents.quotaExceeded");
  }
  return getFriendlyErrorMessage(err);
}

async function cleanupUploadedDocument(
  path: string,
  t: (key: string, vars?: Record<string, string | number>) => string,
): Promise<void> {
  try {
    const { error } = await supabase.storage.from("documents").remove([path]);
    if (error) throw error;
  } catch (e) {
    // Best-effort cleanup. The DB write failed, so the file may become orphaned.
    // We keep this non-blocking and avoid noisy errors.
    if (import.meta.env.DEV) {
      console.warn("Storage cleanup failed for uploaded document:", { path, e });
    }
    toast(t("documents.storageCleanupTitle"), {
      description: t("documents.storageCleanupDesc"),
      duration: 5000,
    });
  }
}

export default function Documents() {
  const { currentEntity } = useEntity();
  const { t } = useTranslation();
  const [items, setItems] = useState<DocumentRow[]>([]);
  const [props, setProps] = useState<PropertyPickRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [propertyId, setPropertyId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  const load = useCallback(async () => {
    if (!currentEntity) return;
    setLoading(true);
    const [{ data: d }, { data: p }] = await Promise.all([
      supabase
        .from("documents")
        .select("*, properties(name)")
        .eq("entity_id", currentEntity.id)
        .is("deleted_at", null)
        .order("created_at", { ascending: false }),
      supabase.from("properties").select("id,name").eq("entity_id", currentEntity.id),
    ]);
    setItems((d ?? []) as DocumentRow[]); setProps((p ?? []) as PropertyPickRow[]); setLoading(false);
  }, [currentEntity]);
  useEffect(() => { load(); }, [load]);

  const upload = async () => {
    if (!currentEntity || !file) return toast.error(t("documents.pickFile"));
    setUploading(true);
    const safeExt = (() => {
      const n = file.name ?? "";
      const dot = n.lastIndexOf(".");
      const ext = dot >= 0 ? n.slice(dot).toLowerCase() : "";
      const allowed = new Set([".pdf", ".jpg", ".jpeg", ".png", ".webp"]);
      return allowed.has(ext) ? ext : "";
    })();
    const path = `${currentEntity.id}/documents/${crypto.randomUUID()}-${Date.now()}${safeExt}`;
    const { error: upErr } = await supabase.storage.from("documents").upload(path, file);
    if (upErr) { setUploading(false); return toast.error(getFriendlyErrorMessage(upErr)); }
    const { error } = await supabase.from("documents").insert({
      entity_id: currentEntity.id, property_id: propertyId || null,
      name: name || file.name, file_url: path, mime_type: file.type, size_bytes: file.size,
    });
    setUploading(false);
    if (error) {
      await cleanupUploadedDocument(path, t);
      return toast.error(documentErrorMessage(error, t));
    }
    toast.success(t("common.uploaded")); setOpen(false); setFile(null); setName(""); setPropertyId(""); load();
  };

  const download = async (path: string, filename: string) => {
    const SIGNED_URL_TTL_DOWNLOAD = 60;
    const { data, error } = await supabase.storage.from("documents").createSignedUrl(path, SIGNED_URL_TTL_DOWNLOAD);
    if (error || !data) return toast.error(t("documents.downloadFail"));
    const a = document.createElement("a"); a.href = data.signedUrl; a.download = filename; a.target="_blank"; a.click();
  };

  const del = async (id: string, _path: string) => {
    const { data: userRes } = await supabase.auth.getUser();
    const userId = userRes?.user?.id ?? null;
    const { error } = await supabase
      .from("documents")
      .update({ deleted_at: new Date().toISOString(), deleted_by: userId } as never)
      .eq("id", id);
    if (error) return toast.error(getFriendlyErrorMessage(error));
    toast.success(t("common.deleted")); load();
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("documents.title")}
        onAdd={() => setOpen(true)}
        addLabel={t("documents.upload")}
        addButtonVariant="outline"
      />
      {loading ? (
        <ListBlockSkeleton rows={5} height={76} minHeight={280} />
      ) :
       items.length === 0 ? (
         <EmptyState
           icon={FileText}
           title={t("documents.emptyTitle")}
           description={t("documents.emptyDesc")}
           action={{ label: t("documents.emptyPrimaryCta"), onClick: () => setOpen(true) }}
           valueChips={[
             { label: t("documents.emptyChipCentral"), Icon: FolderOpen },
             { label: t("documents.emptyChipCompliance"), Icon: FileCheck },
             { label: t("documents.emptyChipAccess"), Icon: Zap },
           ]}
         />
       ) :
       <ul className="space-y-2">
         {items.map((d) => (
           <li key={d.id} className="card-surface flex items-center gap-3 p-4">
             <div className="grid h-10 w-10 place-items-center rounded-xl bg-primary-soft text-primary">
               <FileText className="h-5 w-5"/>
             </div>
             <div className="min-w-0 flex-1">
               <div className="truncate text-sm font-semibold">{d.name}</div>
               <div className="text-xs text-muted-foreground">{d.properties?.name ?? "—"} • {((d.size_bytes ?? 0)/1024).toFixed(0)} KB</div>
             </div>
             <Button variant="ghost" size="icon" onClick={() => download(d.file_url, d.name)} aria-label={t("common.download")}><Download className="h-4 w-4"/></Button>
             <Button variant="ghost" size="icon" onClick={() => del(d.id, d.file_url)} aria-label={t("common.delete")}><Trash2 className="h-4 w-4 text-danger"/></Button>
           </li>
         ))}
       </ul>}

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" className="rounded-t-3xl">
          <SheetHeader><SheetTitle>{t("documents.uploadDoc")}</SheetTitle></SheetHeader>
          <div className="space-y-3 py-4">
            <div className="space-y-1.5"><Label>{t("documents.file")}</Label>
              <Input type="file" onChange={(e) => { const f = e.target.files?.[0] ?? null; setFile(f); if (!name && f) setName(f.name); }} />
            </div>
            <div className="space-y-1.5"><Label>{t("common.name")}</Label>
              <Input value={name} onChange={(e)=>setName(e.target.value)} maxLength={200}/>
            </div>
            <div className="space-y-1.5"><Label>{t("documents.propertyOpt")}</Label>
              <Select value={propertyId} onValueChange={setPropertyId}>
                <SelectTrigger><SelectValue placeholder={t("common.none")}/></SelectTrigger>
                <SelectContent>{props.map(p=> <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <Button className="w-full rounded-xl" disabled={uploading || !file} onClick={upload}>
              {uploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin"/> : <Upload className="mr-2 h-4 w-4"/>}
              {t("documents.upload")}
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
