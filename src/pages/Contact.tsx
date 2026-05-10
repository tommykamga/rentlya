import { useState } from "react";
import PageHeader from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { useTranslation } from "@/contexts/I18nContext";

export default function Contact() {
  const { t } = useTranslation();
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  return (
    <div className="space-y-4">
      <PageHeader title={t("contact.title")} back />
      <form className="card-surface space-y-3 p-5" onSubmit={(e)=>{e.preventDefault(); toast.success(t("contact.thanks")); setSubject(""); setMessage("");}}>
        <div className="space-y-1.5"><Label>{t("contact.subject")}</Label><Input value={subject} onChange={(e)=>setSubject(e.target.value)} maxLength={150} required/></div>
        <div className="space-y-1.5"><Label>{t("contact.message")}</Label><Textarea value={message} onChange={(e)=>setMessage(e.target.value)} maxLength={1000} required rows={6}/></div>
        <Button type="submit" className="w-full rounded-xl">{t("contact.send")}</Button>
      </form>
    </div>
  );
}
