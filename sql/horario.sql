-- Horario de clases de cada estudiante (lo llena el escáner con IA o a mano).
-- Run this in Supabase SQL editor (Project → SQL Editor → New query)

CREATE TABLE IF NOT EXISTS public.horario_clases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  materia text NOT NULL,
  grado text NOT NULL DEFAULT '',
  grupo text NOT NULL DEFAULT '',
  tutor text NOT NULL DEFAULT '',
  profesor text,
  salon text,
  dia smallint NOT NULL CHECK (dia BETWEEN 1 AND 7),   -- 1 = lunes ... 7 = domingo
  hora_inicio time NOT NULL,
  hora_fin time NOT NULL,
  color text,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE public.horario_clases
  ADD COLUMN IF NOT EXISTS grupo text NOT NULL DEFAULT '';

ALTER TABLE public.horario_clases
  ADD COLUMN IF NOT EXISTS grado text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS tutor text NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_horario_clases_user ON public.horario_clases (user_id, dia, hora_inicio);

ALTER TABLE public.horario_clases ENABLE ROW LEVEL SECURITY;

-- Cada estudiante solo ve y modifica su propio horario.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'horario_clases' AND policyname = 'horario own rows'
  ) THEN
    CREATE POLICY "horario own rows" ON public.horario_clases
      FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
  END IF;
END$$;

-- End of script
