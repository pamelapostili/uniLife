import { UniLifeTheme } from "@/constants/theme";

export type Categoria = {
  titulo: string;
  color: string;
  icon: string;
};

export const CATEGORIAS: Categoria[] = [
  {
    titulo: "Citas",
    color: UniLifeTheme.brand.pink,
    icon: "heart-outline",
  },
  {
    titulo: "Socializar",
    color: UniLifeTheme.brand.accent,
    icon: "people-outline",
  },
  {
    titulo: "Hacer amigos",
    color: UniLifeTheme.brand.blue,
    icon: "person-add-outline",
  },
  {
    titulo: "Club de lectura",
    color: UniLifeTheme.brand.secondary,
    icon: "book-outline",
  },
  {
    titulo: "Club de deporte",
    color: UniLifeTheme.brand.amber,
    icon: "fitness-outline",
  },
  {
    titulo: "Reto deportivo",
    color: UniLifeTheme.brand.secondary,
    icon: "trophy-outline",
  },
];
