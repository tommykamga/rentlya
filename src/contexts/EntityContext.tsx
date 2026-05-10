/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext, useEffect, useLayoutEffect, useState, ReactNode, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "./AuthContext";
import type { app_role, country_code, currency_code, entity_type } from "@/types/db";

export type Entity = {
  id: string;
  name: string;
  country: country_code;
  currency: currency_code;
  type: entity_type;
  contact_email: string | null;
  contact_phone: string | null;
  role?: app_role;
};

type EntityRow = Omit<Entity, "role">;
type MembershipRow = {
  role: app_role;
  entity_id: string;
  entities: EntityRow | null;
};

type Ctx = {
  entities: Entity[];
  /** Entité sélectionnée (dropdown) — alias explicite pour l’UI financière. */
  activeEntity: Entity | null;
  currentEntity: Entity | null;
  setCurrentEntityId: (id: string) => void;
  refresh: () => Promise<void>;
  loading: boolean;
};

const EntityContext = createContext<Ctx>({
  entities: [],
  activeEntity: null,
  currentEntity: null,
  setCurrentEntityId: () => {},
  refresh: async () => {},
  loading: true,
});

const KEY = "rentaly.currentEntityId";

export function EntityProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [entities, setEntities] = useState<Entity[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(() => localStorage.getItem(KEY));
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!user) { setEntities([]); setLoading(false); return; }
    setLoading(true);
    const { data: memberships } = await supabase
      .from("entity_users")
      .select("role, entity_id, entities(*)")
      .eq("user_id", user.id);
    const list: Entity[] = ((memberships ?? []) as unknown as MembershipRow[])
      .filter((m) => !!m.entities)
      .map((m) => ({ ...(m.entities as EntityRow), role: m.role }));
    setEntities(list);
    if (list.length && (!currentId || !list.find((e) => e.id === currentId))) {
      setCurrentId(list[0].id);
      localStorage.setItem(KEY, list[0].id);
    }
    setLoading(false);
  }, [user, currentId]);

  // Dès qu’un utilisateur est connu, on repasse en chargement avant le paint : sinon une frame
  // avec entities=[] et loading=false fait croire à AppLayout qu’il n’y a aucune entité (refresh
  // n’a pas encore tourné), ce qui déclenche /onboarding puis, si des entités existent, / (Accueil).
  useLayoutEffect(() => {
    if (user?.id) setLoading(true);
  }, [user?.id]);

  useEffect(() => { refresh(); }, [user]); // eslint-disable-line

  const setCurrentEntityId = (id: string) => {
    setCurrentId(id);
    localStorage.setItem(KEY, id);
  };

  const currentEntity = entities.find((e) => e.id === currentId) ?? null;

  return (
    <EntityContext.Provider
      value={{
        entities,
        activeEntity: currentEntity,
        currentEntity,
        setCurrentEntityId,
        refresh,
        loading,
      }}
    >
      {children}
    </EntityContext.Provider>
  );
}

export const useEntity = () => useContext(EntityContext);
