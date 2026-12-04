import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import {
    ActivityIndicator,
    Image,
    Modal,
    Pressable,
    ScrollView,
    StyleSheet,
    Switch,
    Text,
    TextInput,
    TouchableOpacity,
    View,
    useWindowDimensions} from "react-native";
import AppAlert, { type AppAlertType } from "../components/AppAlert";
import PageFooter from "../components/PageFooter";
import { useMainColumnCardStyle } from "../components/pageCard";
import { UniLifeTheme } from "../constants/theme";
import { CATEGORIAS } from "../lib/categorias";
import { INTERESES } from "../lib/intereses";
import { validarContrasena } from "../lib/password";
import { supabase } from "../lib/supabase";
import { useUser } from "../lib/user-context";
import { useThemePreference } from "../lib/theme-preference";
import { esAdminProfesores } from "../lib/profesores";

export default function PerfilScreen() {
  const { user, profile, loading, signOut, refreshProfile } = useUser();
  const router = useRouter();
  const { scheme, setScheme } = useThemePreference();
  const dark = scheme === "dark";
  const palette = dark ? UniLifeTheme.dark : UniLifeTheme.light;
  const mainColumnCardStyle = useMainColumnCardStyle(palette);
  const wide = useWindowDimensions().width >= 700;

  const [editVisible, setEditVisible] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [nombre, setNombre] = useState("");
  const [bio, setBio] = useState("");
  const [interesesSeleccionados, setInteresesSeleccionados] = useState<string[]>([]);

  const [menuVisible, setMenuVisible] = useState(false);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [changingPassword, setChangingPassword] = useState(false);
  const [alertInfo, setAlertInfo] = useState<{ title: string; message?: string; type: AppAlertType } | null>(null);
  const [adminProfesores, setAdminProfesores] = useState(false);

  function showAlert(title: string, message?: string, type: AppAlertType = "error") {
    setAlertInfo({ title, message, type });
  }

  useEffect(() => {
    if (!loading && !user) {
      router.replace("/login");
    }
  }, [loading, user]);

  useEffect(() => {
    let active = true;
    if (!user) {
      setAdminProfesores(false);
      return () => { active = false; };
    }
    void esAdminProfesores(user.id)
      .then((isAdmin) => { if (active) setAdminProfesores(isAdmin); })
      .catch(() => { if (active) setAdminProfesores(false); });
    return () => { active = false; };
  }, [user]);

  function openEdit() {
    setNombre(profile?.full_name ?? "");
    setBio(profile?.bio ?? "");
    setInteresesSeleccionados(profile?.interests ?? []);
    setEditVisible(true);
  }

  function toggleInteres(interes: string) {
    setInteresesSeleccionados((prev) =>
      prev.includes(interes) ? prev.filter((i) => i !== interes) : [...prev, interes]
    );
  }

  function showErrorMsg(msg: string) {
    showAlert("No se pudo completar", msg, "error");
  }

  async function cambiarContrasena() {
    if (!newPassword || !confirmNewPassword) {
      showAlert("Completa los campos", "Ingresa y confirma tu nueva contraseña.");
      return;
    }

    if (newPassword !== confirmNewPassword) {
      showAlert("Contraseñas no coinciden", "Verifica que ambas contraseñas sean iguales.");
      return;
    }

    const errorContrasena = validarContrasena(newPassword);
    if (errorContrasena) {
      showAlert("Contraseña insegura", errorContrasena);
      return;
    }

    setChangingPassword(true);
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    setChangingPassword(false);

    if (error) {
      showAlert("No se pudo cambiar la contraseña", error.message);
      return;
    }

    setPasswordVisible(false);
    setNewPassword("");
    setConfirmNewPassword("");
    showAlert("Contraseña actualizada", "Tu contraseña se cambió correctamente.", "success");
  }

  async function guardarPerfil() {
    if (!user) return;

    setSavingProfile(true);
    // Conservamos la membresía a grupos (CATEGORIAS), que se maneja aparte
    // desde /grupo/[categoria], para no expulsar al usuario de sus grupos
    // solo por editar sus intereses personales aquí.
    const gruposActuales = (profile?.interests ?? []).filter((i) =>
      CATEGORIAS.some((c) => c.titulo === i)
    );
    const interests = Array.from(new Set([...interesesSeleccionados, ...gruposActuales]));

    const { error } = await supabase
      .from("profiles")
      .update({
        full_name: nombre.trim() || null,
        bio: bio.trim() || null,
        interests,
        updated_at: new Date().toISOString(),
      })
      .eq("id", user.id);

    setSavingProfile(false);

    if (error) {
      showErrorMsg(`No se pudo guardar: ${error.message}`);
      return;
    }

    await refreshProfile();
    setEditVisible(false);
  }

  async function cambiarFoto() {
    if (!user) return;

    const permiso = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permiso.granted) {
      showErrorMsg("Necesitamos acceso a tus fotos para cambiar tu foto de perfil.");
      return;
    }

    const resultado = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.7,
    });

    if (resultado.canceled || !resultado.assets?.length) {
      return;
    }

    setUploadingPhoto(true);
    try {
      const asset = resultado.assets[0];
      const ext = asset.uri.split(".").pop()?.toLowerCase() || "jpg";
      const contentType = asset.mimeType ?? `image/${ext === "jpg" ? "jpeg" : ext}`;
      const path = `${user.id}/avatar.${ext}`;

      const response = await fetch(asset.uri);
      const arrayBuffer = await response.arrayBuffer();

      const { error: uploadError } = await supabase.storage
        .from("avatars")
        .upload(path, arrayBuffer, { contentType, upsert: true });

      if (uploadError) throw uploadError;

      const { data: publicUrlData } = supabase.storage.from("avatars").getPublicUrl(path);
      const avatarUrl = `${publicUrlData.publicUrl}?t=${Date.now()}`;

      const { error: updateError } = await supabase
        .from("profiles")
        .update({ avatar_url: avatarUrl, updated_at: new Date().toISOString() })
        .eq("id", user.id);

      if (updateError) throw updateError;

      await refreshProfile();
    } catch (e: any) {
      showErrorMsg(`No se pudo subir la foto: ${e.message ?? e}`);
    } finally {
      setUploadingPhoto(false);
    }
  }

  if (loading || !user) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={UniLifeTheme.swatches.hex_324f40} />
      </View>
    );
  }

  const intereses = profile?.interests ?? [];
  const misGrupos = CATEGORIAS.filter((c) => intereses.includes(c.titulo));

  return (
    <ScrollView style={[styles.container, mainColumnCardStyle]} contentContainerStyle={styles.content}>
      <View style={[styles.headerCard, wide && styles.headerCardWide, { backgroundColor: palette.surface, borderColor: palette.border }]}>
        <TouchableOpacity style={styles.menuButton} onPress={() => setMenuVisible(true)} hitSlop={10}>
          <Ionicons name="ellipsis-vertical" size={22} color={UniLifeTheme.swatches.hex_334155} />
        </TouchableOpacity>

        <TouchableOpacity onPress={cambiarFoto} disabled={uploadingPhoto} style={[styles.avatarWrap, wide && styles.avatarWrapWide]} accessibilityRole="button" accessibilityLabel="Cambiar foto de perfil">
          <Image
            source={{
              uri:
                profile?.avatar_url ||
                `https://api.dicebear.com/6.x/initials/svg?seed=${encodeURIComponent(
                  profile?.full_name ?? user.email ?? "user"
                )}`,
            }}
            style={styles.avatar}
          />
          <View style={[styles.avatarEditBadge, { borderColor: palette.surface }]}>
            {uploadingPhoto ? (
              <ActivityIndicator size="small" color={UniLifeTheme.swatches.hex_fff} />
            ) : (
              <Ionicons name="camera" size={16} color={UniLifeTheme.swatches.hex_fff} />
            )}
          </View>
        </TouchableOpacity>

        <View style={[styles.headerInfo, wide && styles.headerInfoWide]}>
          <Text style={styles.profileKicker}>PERFIL DE ESTUDIANTE</Text>
          <Text style={[styles.name, { color: palette.text }]}>{profile?.full_name ?? user.email?.split("@")[0]}</Text>
          <Text style={[styles.emailText, { color: palette.textMuted }]}>{user.email}</Text>
          <Text style={[styles.bio, wide && styles.bioWide, { color: palette.textMuted }]}>
            {profile?.bio ?? "Actualiza tu biografía para que otros te conozcan mejor."}
          </Text>

          <TouchableOpacity style={styles.button} onPress={openEdit} accessibilityRole="button" accessibilityLabel="Editar perfil">
            <Ionicons name="create-outline" size={18} color={UniLifeTheme.swatches.hex_fff} />
            <Text style={styles.buttonText}>Editar perfil</Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={[styles.sectionCard, styles.appearanceCard, { backgroundColor: palette.surface, borderColor: palette.border }]}>
        <View style={styles.appearanceCopy}>
          <Text style={[styles.sectionTitle, { color: palette.text, marginBottom: 4 }]}>Apariencia</Text>
          <Text style={{ color: palette.textMuted, fontSize: 13 }}>Usar modo oscuro</Text>
        </View>
        <Switch
          value={dark}
          onValueChange={(enabled) => { void setScheme(enabled ? "dark" : "light"); }}
          trackColor={{ false: palette.border, true: UniLifeTheme.brand.secondary }}
          thumbColor={palette.surface}
          accessibilityLabel="Activar modo oscuro"
        />
      </View>

      <View style={[styles.infoSections, wide && styles.infoSectionsWide]}>
      <View style={[styles.sectionCard, wide && styles.sectionCardWide, { backgroundColor: palette.surface, borderColor: palette.border }]}>
        <Text style={[styles.sectionTitle, { color: palette.text }]}>Mis grupos</Text>
        {misGrupos.length > 0 ? (
          <View style={styles.tagsRow}>
            {misGrupos.map((item) => (
              <TouchableOpacity
                key={item.titulo}
                style={[styles.tag, { backgroundColor: item.color }]}
                onPress={() => router.push(`/grupo/${encodeURIComponent(item.titulo)}`)}
              >
                <Ionicons name={item.icon as any} size={14} color={UniLifeTheme.swatches.hex_fff} />
                <Text style={[styles.tagText, styles.tagTextLight]}>{item.titulo}</Text>
              </TouchableOpacity>
            ))}
          </View>
        ) : (
          <Text style={styles.emptyText}>Aún no te has unido a ningún grupo. Explora Inicio para encontrar uno.</Text>
        )}
      </View>

      <View style={[styles.sectionCard, wide && styles.sectionCardWide, { backgroundColor: palette.surface, borderColor: palette.border }]}>
        <Text style={[styles.sectionTitle, { color: palette.text }]}>Mis intereses</Text>
        {intereses.length > 0 ? (
          <View style={styles.tagsRow}>
            {intereses.map((item) => (
              <View key={item} style={styles.tag}>
                <Text style={styles.tagText}>{item}</Text>
              </View>
            ))}
          </View>
        ) : (
          <Text style={styles.emptyText}>Aún no agregas intereses. Toca &quot;Editar perfil&quot; para añadirlos.</Text>
        )}
      </View>
      </View>

      <Modal visible={editVisible} animationType="fade" transparent onRequestClose={() => setEditVisible(false)}>
        <Pressable style={styles.modalOverlay} onPress={() => setEditVisible(false)}>
          <Pressable style={styles.modalContainer} onPress={(e) => e.stopPropagation()}>
            <Text style={styles.modalTitle}>Editar perfil</Text>

            <TextInput
              placeholder="Nombre completo"
              value={nombre}
              onChangeText={setNombre}
              style={styles.modalInput}
            />

            <TextInput
              placeholder="Biografía"
              value={bio}
              onChangeText={setBio}
              multiline
              style={styles.modalDescription}
            />

            <Text style={styles.interesesLabel}>Intereses</Text>
            <View style={styles.interesesGrid}>
              {INTERESES.map((interes) => {
                const activo = interesesSeleccionados.includes(interes);
                return (
                  <TouchableOpacity
                    key={interes}
                    onPress={() => toggleInteres(interes)}
                    style={[styles.interesChip, activo && styles.interesChipActivo]}
                  >
                    <Text style={[styles.interesChipTexto, activo && styles.interesChipTextoActivo]}>
                      {interes}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.modalButtons}>
              <TouchableOpacity style={styles.cancelarBtn} onPress={() => setEditVisible(false)}>
                <Text style={styles.cancelarTexto}>Cancelar</Text>
              </TouchableOpacity>

              <TouchableOpacity style={styles.guardarBtn} onPress={guardarPerfil} disabled={savingProfile}>
                {savingProfile ? (
                  <ActivityIndicator color={UniLifeTheme.swatches.hex_fff} />
                ) : (
                  <>
                    <Ionicons name="checkmark" size={18} color={UniLifeTheme.brand.onPrimary} />
                    <Text style={styles.guardarTexto}>Guardar</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={menuVisible} animationType="fade" transparent onRequestClose={() => setMenuVisible(false)}>
        <Pressable style={styles.modalOverlay} onPress={() => setMenuVisible(false)}>
          <Pressable style={styles.menuContainer} onPress={(e) => e.stopPropagation()}>
            <Text style={styles.menuTitle}>Configuración</Text>

            <View style={styles.menuEmailRow}>
              <Ionicons name="mail-outline" size={18} color={UniLifeTheme.swatches.hex_64748b} />
              <Text style={styles.menuEmailText}>{user.email}</Text>
            </View>

            {adminProfesores && (
              <TouchableOpacity
                style={styles.menuItem}
                onPress={() => {
                  setMenuVisible(false);
                  router.push("/profesores-admin");
                }}
              >
                <Ionicons name="school-outline" size={20} color={UniLifeTheme.swatches.hex_334155} />
                <Text style={styles.menuItemText}>Administrar profesores</Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={styles.menuItem}
              onPress={() => {
                setMenuVisible(false);
                openEdit();
              }}
            >
              <Ionicons name="create-outline" size={20} color={UniLifeTheme.swatches.hex_334155} />
              <Text style={styles.menuItemText}>Editar perfil</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.menuItem}
              onPress={() => {
                setMenuVisible(false);
                setNewPassword("");
                setConfirmNewPassword("");
                setPasswordVisible(true);
              }}
            >
              <Ionicons name="lock-closed-outline" size={20} color={UniLifeTheme.swatches.hex_334155} />
              <Text style={styles.menuItemText}>Cambiar contraseña</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.menuItem, styles.menuItemDanger]}
              onPress={() => {
                setMenuVisible(false);
                signOut();
              }}
            >
              <Ionicons name="log-out-outline" size={20} color={UniLifeTheme.swatches.hex_ef3340} />
              <Text style={[styles.menuItemText, styles.menuItemTextDanger]}>Cerrar sesión</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={passwordVisible} animationType="fade" transparent onRequestClose={() => setPasswordVisible(false)}>
        <Pressable style={styles.modalOverlay} onPress={() => setPasswordVisible(false)}>
          <Pressable style={styles.modalContainer} onPress={(e) => e.stopPropagation()}>
            <Text style={styles.modalTitle}>Cambiar contraseña</Text>

            <TextInput
              placeholder="Nueva contraseña"
              value={newPassword}
              onChangeText={setNewPassword}
              secureTextEntry
              style={styles.modalInput}
            />

            <TextInput
              placeholder="Confirmar nueva contraseña"
              value={confirmNewPassword}
              onChangeText={setConfirmNewPassword}
              secureTextEntry
              style={styles.modalInput}
            />

            <Text style={styles.passwordHint}>
              Mínimo 8 caracteres, con mayúscula, minúscula, número y símbolo.
            </Text>

            <View style={styles.modalButtons}>
              <TouchableOpacity style={styles.cancelarBtn} onPress={() => setPasswordVisible(false)}>
                <Text style={styles.cancelarTexto}>Cancelar</Text>
              </TouchableOpacity>

              <TouchableOpacity style={styles.guardarBtn} onPress={cambiarContrasena} disabled={changingPassword}>
                {changingPassword ? (
                  <ActivityIndicator color={UniLifeTheme.swatches.hex_fff} />
                ) : (
                  <>
                    <Ionicons name="checkmark" size={18} color={UniLifeTheme.brand.onPrimary} />
                    <Text style={styles.guardarTexto}>Guardar</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <AppAlert
        visible={alertInfo !== null}
        type={alertInfo?.type}
        title={alertInfo?.title ?? ""}
        message={alertInfo?.message}
        onClose={() => setAlertInfo(null)}
      />
      <PageFooter />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: UniLifeTheme.light.background,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  content: {
    padding: UniLifeTheme.space.x4,
    paddingBottom: 32,
    width: "100%",
    maxWidth: 900,
    alignSelf: "center",
  },
  headerCard: {
    backgroundColor: UniLifeTheme.light.surface,
    borderRadius: UniLifeTheme.radius.large,
    padding: 20,
    marginBottom: UniLifeTheme.space.x4,
    position: "relative",
    borderWidth: 1,
    borderColor: UniLifeTheme.light.border,
    ...UniLifeTheme.shadow.card,
  },
  headerCardWide: { flexDirection: "row", alignItems: "center", gap: 26, padding: 28 },
  menuButton: {
    position: "absolute",
    top: 14,
    right: 14,
    zIndex: 1,
    padding: 6,
  },
  emailText: {
    color: UniLifeTheme.swatches.hex_64748b,
    fontSize: 13,
    marginTop: 2,
  },
  avatarWrap: {
    alignSelf: "center",
    marginBottom: 12,
    position: "relative",
    borderWidth: 3,
    borderColor: UniLifeTheme.brand.secondary,
    borderRadius: 62,
    padding: 3,
  },
  avatarWrapWide: { marginBottom: 0 },
  avatar: {
    width: 108,
    height: 108,
    borderRadius: 54,
  },
  avatarEditBadge: {
    position: "absolute",
    bottom: 0,
    right: 0,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: UniLifeTheme.brand.primary,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 2,
    borderColor: UniLifeTheme.swatches.hex_fff,
  },
  headerInfo: {
    alignItems: "center",
    flex: 1,
  },
  headerInfoWide: { alignItems: "flex-start" },
  profileKicker: { color: UniLifeTheme.brand.primary, fontSize: 10, letterSpacing: 1.15, fontWeight: "800", marginBottom: 5 },
  name: {
    fontSize: 25,
    fontWeight: "800",
    color: UniLifeTheme.light.text,
  },
  role: {
    color: UniLifeTheme.swatches.hex_64748b,
    marginTop: 4,
    fontSize: 14,
  },
  bio: {
    color: UniLifeTheme.light.textMuted,
    marginTop: 8,
    textAlign: "center",
    lineHeight: 20,
  },
  bioWide: { textAlign: "left" },
  button: {
    marginTop: 14,
    backgroundColor: UniLifeTheme.brand.primary,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: UniLifeTheme.radius.pill,
    minHeight: 44,
  },
  buttonText: {
    color: UniLifeTheme.swatches.hex_fff,
    fontWeight: "600",
    marginLeft: 6,
  },
  sectionCard: {
    backgroundColor: UniLifeTheme.light.surface,
    borderRadius: UniLifeTheme.radius.medium,
    padding: 16,
    marginBottom: UniLifeTheme.space.x4,
    borderWidth: 1,
    borderColor: UniLifeTheme.light.border,
    ...UniLifeTheme.shadow.card,
  },
  infoSections: { width: "100%" },
  infoSectionsWide: { flexDirection: "row", alignItems: "stretch", justifyContent: "space-between", gap: 14 },
  sectionCardWide: { flex: 1 },
  appearanceCard: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  appearanceCopy: { flex: 1 },
  sectionTitle: {
    fontSize: 16,
    fontWeight: "700",
    marginBottom: 10,
    color: UniLifeTheme.light.text,
  },
  tagsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
  },
  tag: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: UniLifeTheme.swatches.hex_e8f0e9,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginRight: 8,
    marginBottom: 8,
  },
  tagText: {
    color: UniLifeTheme.brand.primaryDark,
    fontWeight: "600",
  },
  tagTextLight: {
    color: UniLifeTheme.swatches.hex_fff,
    marginLeft: 6,
  },
  statsRow: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  statBox: {
    flex: 1,
    backgroundColor: UniLifeTheme.swatches.hex_f8fafc,
    borderRadius: 12,
    padding: 12,
    marginHorizontal: 4,
    alignItems: "center",
  },
  statValue: {
    fontSize: 18,
    fontWeight: "700",
    color: UniLifeTheme.swatches.hex_111827,
  },
  statLabel: {
    marginTop: 4,
    color: UniLifeTheme.swatches.hex_64748b,
    fontSize: 12,
  },
  activityItem: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 8,
  },
  activityText: {
    marginLeft: 8,
    color: UniLifeTheme.swatches.hex_334155,
  },
  buttonSecondary: {
    backgroundColor: UniLifeTheme.swatches.hex_94a3b8,
  },
  emptyText: {
    color: UniLifeTheme.swatches.hex_94a3b8,
    fontSize: 13,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: UniLifeTheme.swatches.rgba_rgba_0_0_0_0_45,
    justifyContent: "center",
    alignItems: "center",
  },
  modalContainer: {
    width: "85%",
    backgroundColor: UniLifeTheme.light.surface,
    borderRadius: UniLifeTheme.radius.large,
    padding: 20,
    maxWidth: 520,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: "700",
    textAlign: "center",
    marginBottom: 16,
    color: UniLifeTheme.swatches.hex_334155,
  },
  modalInput: {
    borderWidth: 1,
    borderColor: UniLifeTheme.swatches.hex_e2e8f0,
    borderRadius: 10,
    padding: 12,
    marginBottom: 12,
  },
  modalDescription: {
    borderWidth: 1,
    borderColor: UniLifeTheme.swatches.hex_e2e8f0,
    borderRadius: 10,
    padding: 12,
    height: 80,
    textAlignVertical: "top",
    marginBottom: 12,
  },
  interesesLabel: {
    fontWeight: "600",
    color: UniLifeTheme.swatches.hex_475569,
    marginBottom: 8,
  },
  interesesGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    marginBottom: 12,
  },
  interesChip: {
    borderWidth: 1,
    borderColor: UniLifeTheme.swatches.hex_d1d5db,
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 7,
    marginRight: 8,
    marginBottom: 8,
    backgroundColor: UniLifeTheme.swatches.hex_f8fafc,
  },
  interesChipActivo: {
    backgroundColor: UniLifeTheme.brand.primary,
    borderColor: UniLifeTheme.brand.primary,
  },
  interesChipTexto: {
    color: UniLifeTheme.swatches.hex_64748b,
    fontWeight: "600",
    fontSize: 13,
  },
  interesChipTextoActivo: {
    color: UniLifeTheme.swatches.hex_fff,
  },
  modalButtons: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 5,
  },
  cancelarBtn: {
    flex: 1,
    marginRight: 8,
    borderWidth: 1,
    borderColor: UniLifeTheme.swatches.hex_cbd5e1,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: "center",
  },
  cancelarTexto: {
    fontWeight: "600",
    color: UniLifeTheme.swatches.hex_475569,
  },
  guardarBtn: {
    flex: 1,
    marginLeft: 8,
    backgroundColor: UniLifeTheme.swatches.hex_324f40,
    borderRadius: 10,
    paddingVertical: 12,
    justifyContent: "center",
    alignItems: "center",
    flexDirection: "row",
  },
  guardarTexto: {
    color: UniLifeTheme.brand.onPrimary,
    fontWeight: "700",
    marginLeft: 5,
  },
  passwordHint: {
    fontSize: 12,
    color: UniLifeTheme.swatches.hex_64748b,
    marginBottom: 12,
  },
  menuContainer: {
    width: "85%",
    maxWidth: 340,
    backgroundColor: UniLifeTheme.swatches.hex_fff,
    borderRadius: 18,
    paddingVertical: 10,
    paddingHorizontal: 8,
  },
  menuTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: UniLifeTheme.swatches.hex_334155,
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 4,
  },
  menuEmailRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingBottom: 10,
    marginBottom: 4,
    borderBottomWidth: 1,
    borderBottomColor: UniLifeTheme.swatches.hex_f1f5f9,
  },
  menuEmailText: {
    marginLeft: 8,
    color: UniLifeTheme.swatches.hex_64748b,
    fontSize: 13,
    flexShrink: 1,
  },
  menuItem: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 13,
    borderRadius: 10,
  },
  menuItemText: {
    marginLeft: 12,
    fontSize: 15,
    fontWeight: "600",
    color: UniLifeTheme.swatches.hex_334155,
  },
  menuItemDanger: {
    marginTop: 4,
    borderTopWidth: 1,
    borderTopColor: UniLifeTheme.swatches.hex_f1f5f9,
  },
  menuItemTextDanger: {
    color: UniLifeTheme.swatches.hex_ef3340,
  },
});
