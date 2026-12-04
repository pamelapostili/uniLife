import { UniLifeTheme } from "../constants/theme";
import { Platform, useWindowDimensions } from "react-native";

/** Estilo común para el panel principal de las pantallas privadas. */
export function pageCardStyle(palette: typeof UniLifeTheme.light | typeof UniLifeTheme.dark) {
  return {
    flex: 1,
    width: "100%" as const,
    maxWidth: UniLifeTheme.layout.navigationMax,
    alignSelf: "center" as const,
    marginTop: UniLifeTheme.space.x4,
    marginBottom: UniLifeTheme.space.x4,
    backgroundColor: palette.surface,
    borderColor: palette.border,
    borderWidth: 1,
    borderRadius: UniLifeTheme.radius.page,
    shadowColor: UniLifeTheme.light.text,
    shadowOpacity: 0.06,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 5 },
    elevation: 2,
  };
}

/** Keep the main social pages at 640 px without shrinking their shared header. */
export function useMainColumnCardStyle(palette: typeof UniLifeTheme.light | typeof UniLifeTheme.dark) {
  const { width } = useWindowDimensions();
  const shellWidth = Math.min(width, UniLifeTheme.layout.contentMax);
  const hasRightRail = Platform.OS === "web" && width >= 1200;
  const scenePadding = width < UniLifeTheme.layout.tabletBreakpoint ? UniLifeTheme.space.x2 : UniLifeTheme.space.x6;
  const unusedColumnSpace = (UniLifeTheme.layout.navigationMax - UniLifeTheme.layout.desktopContentWidth - UniLifeTheme.layout.desktopRightRailWidth - UniLifeTheme.space.x8) / 2;

  if (hasRightRail) {
    return {
      ...pageCardStyle(palette),
      width: UniLifeTheme.layout.desktopContentWidth,
      maxWidth: UniLifeTheme.layout.desktopContentWidth,
      alignSelf: "flex-start" as const,
      marginLeft: Math.max(0, (shellWidth - UniLifeTheme.layout.navigationMax) / 2 + unusedColumnSpace - scenePadding),
    };
  }

  return pageCardStyle(palette);
}
