import { Session, User } from "@supabase/supabase-js";
import { createContext, useContext, useEffect, useState } from "react";
import { supabase } from "./supabase";

type Profile = {
  id: string;
  full_name?: string;
  avatar_url?: string;
  bio?: string;
  interests?: string[];
  latitude?: number;
  longitude?: number;
};

type UserContextValue = {
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
};

const UserContext = createContext<UserContextValue | undefined>(undefined);

function makeFallbackProfile(userId: string, email?: string | null, metadataFullName?: string | null): Profile {
  return {
    id: userId,
    full_name: metadataFullName || (email ? email.split("@")[0] : "Usuario"),
    avatar_url: `https://api.dicebear.com/6.x/initials/svg?seed=${encodeURIComponent(email ?? "user")}`,
    bio: "Este usuario aún no tiene biografía.",
    interests: ["Lectura", "Tecnología", "Café"],
  };
}

async function fetchProfile(userId: string, email?: string | null, metadataFullName?: string | null): Promise<Profile> {
  const { data, error } = await supabase
    .from("profiles")
    .select("id, full_name, avatar_url, bio, interests, latitude, longitude")
    .eq("id", userId)
    .single();

  if (!error && data) {
    return data as Profile;
  }

  const fallback = makeFallbackProfile(userId, email, metadataFullName);

  // No existía la fila en la BD (p. ej. primer login tras confirmar cuenta): la creamos de verdad.
  const { error: upsertError } = await supabase.from("profiles").upsert({
    id: fallback.id,
    full_name: fallback.full_name,
    avatar_url: fallback.avatar_url,
    bio: fallback.bio,
    interests: fallback.interests,
  });

  if (upsertError) {
    console.warn("[profiles.upsert fallback] ", upsertError.message);
  }

  return fallback;
}

export function UserProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    let sessionTimeout: ReturnType<typeof setTimeout> | undefined;
    let profileRequestId = 0;

    function refreshProfileInBackground(nextUser: User) {
      const requestId = ++profileRequestId;
      // Primero se pinta un perfil básico. La app no debe esperar la consulta
      // de la tabla profiles para quitar el cargador de inicio.
      setProfile(makeFallbackProfile(nextUser.id, nextUser.email, nextUser.user_metadata?.full_name));
      // La consulta se inicia después del callback de Auth para evitar esperar
      // trabajo de red mientras Supabase está notificando el cambio de sesión.
      setTimeout(() => {
        if (!mounted || requestId !== profileRequestId) return;
        void fetchProfile(nextUser.id, nextUser.email, nextUser.user_metadata?.full_name)
          .then((nextProfile) => {
            if (mounted && requestId === profileRequestId) setProfile(nextProfile);
          })
          .catch((error) => console.warn("[profiles.load] No se pudo cargar el perfil; se conserva el perfil básico.", error));
      }, 0);
    }

    async function loadSession() {
      try {
        const sessionRequest = supabase.auth.getSession();
        const { data } = await Promise.race([
          sessionRequest,
          new Promise<never>((_, reject) => {
            sessionTimeout = setTimeout(() => reject(new Error("La lectura de sesión excedió el tiempo de espera.")), 10000);
          }),
        ]);
        if (!mounted) return;

        setSession(data.session);
        setUser(data.session?.user ?? null);
        if (data.session?.user) refreshProfileInBackground(data.session.user);
        else setProfile(null);
      } catch (error) {
        if (!mounted) return;
        console.warn("[auth.getSession] No se pudo restaurar la sesión; se abrirá UniLife sin iniciar sesión.", error);
        setSession(null);
        setUser(null);
        setProfile(null);
      } finally {
        if (sessionTimeout) clearTimeout(sessionTimeout);
        if (mounted) setLoading(false);
      }
    }

    void loadSession();

    const { data } = supabase.auth.onAuthStateChange(
      (_event, newSession) => {
        setSession(newSession);
        setUser(newSession?.user ?? null);

        if (newSession?.user) {
          refreshProfileInBackground(newSession.user);
        } else {
          profileRequestId += 1;
          setProfile(null);
        }
      }
    );

    return () => {
      mounted = false;
      if (sessionTimeout) clearTimeout(sessionTimeout);
      (data as any)?.subscription?.unsubscribe?.();
    };
  }, []);

  async function refreshProfile() {
    if (!user) {
      return;
    }

    const profileData = await fetchProfile(user.id, user.email);
    setProfile(profileData);
  }

  async function signOut() {
    await supabase.auth.signOut();
    setUser(null);
    setSession(null);
    setProfile(null);
  }

  return (
    <UserContext.Provider
      value={{
        user,
        session,
        profile,
        loading,
        signOut,
        refreshProfile,
      }}
    >
      {children}
    </UserContext.Provider>
  );
}

export function useUser() {
  const context = useContext(UserContext);
  if (!context) {
    throw new Error("useUser must be used within UserProvider");
  }
  return context;
}
